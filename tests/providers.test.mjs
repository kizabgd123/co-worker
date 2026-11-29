import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_MODELS,
  OLLAMA_CLOUD_ENDPOINT,
  OLLAMA_CLOUD_MODELS,
  generateResponse,
  testConnection,
  fetchOllamaModels,
  parseSseLines,
  supportsVision,
  buildDeterministicResponse
} from '../side-panel/providers.js';
import { MENTAL_MODELS } from '../side-panel/models.js';

test('GEMINI_MODELS and supportsVision expose updated Gemini 4 catalog and strict vision capabilities', () => {
  const ids = GEMINI_MODELS.map((m) => m.id);
  assert.deepEqual(ids, [
    'gemini-4-hydrogen',
    'gemini-4-argon',
    'gemini-4-neon',
    'gemini-4-carbon',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite'
  ]);
  for (const m of GEMINI_MODELS) {
    assert.ok(typeof m.label === 'string' && m.label.length > 0);
    assert.ok(typeof m.tier === 'string' && m.tier.length > 0);
  }
  assert.equal(GEMINI_MODELS.find((m) => m.id === 'gemini-3.1-flash-lite')?.isLegacy, true);

  assert.equal(supportsVision('gemini'), true);
  assert.equal(supportsVision('openai_compatible'), true);
  assert.equal(supportsVision('colab'), true);
  assert.equal(supportsVision('huggingface'), false);
  assert.equal(supportsVision('window_ai'), false);
  assert.equal(supportsVision('deterministic'), false);
  assert.equal(supportsVision(''), false);
  assert.equal(supportsVision(null), false);
});

test('deterministic mode never calls fetch, marks isOfflineFallback, and warns on screenshot', async () => {
  let called = 0;
  const mockFetch = async () => { called++; throw new Error('Should not run'); };
  const res = await generateResponse({
    userMessage: 'Test',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'deterministic', geminiApiKey: 'secret-key' },
    fetchImpl: mockFetch
  });
  assert.equal(called, 0);
  assert.equal(res.ok, true);
  assert.equal(res.isOfflineFallback, true);
  assert.equal(res.provider, 'deterministic');
  assert.equal(res.model, 'offline');
  assert.ok(Number.isFinite(res.latencyMs) && res.latencyMs >= 0);
  assert.equal(res.visionSkippedWarning, undefined);

  const withShot = await generateResponse({
    userMessage: 'Pogledaj ekran',
    model: MENTAL_MODELS.PromptArchitect,
    settings: { provider: 'deterministic' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg' } },
    fetchImpl: mockFetch
  });
  assert.equal(called, 0);
  assert.equal(withShot.ok, true);
  assert.equal(withShot.isOfflineFallback, true);
  assert.equal(withShot.visionSkippedWarning, true);

  const detText = buildDeterministicResponse('Zašto pada API?', MENTAL_MODELS.FiveWhys);
  assert.match(detText, /5 Whys/);
  assert.doesNotMatch(detText, /gemini-3\.8-flash/);
});

test('failed provider is NOT called twice and testConnection fails honestly on 400/401/404/429', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 });
  };
  const ping = await testConnection({
    settings: { provider: 'gemini', geminiApiKey: 'bad', geminiModel: 'gemini-4-hydrogen' },
    fetchImpl: mockFetch
  });
  assert.equal(calls, 1);
  assert.equal(ping.ok, false);
  assert.equal(ping.status, 400);
  assert.equal(ping.isOfflineFallback, false);
  assert.match(ping.errorMessage, /API key not valid|400/);

  for (const [status, pattern] of [
    [401, /401|ključ|dozvol/i],
    [403, /403|ključ|dozvol/i],
    [404, /404|model|pronađen/i],
    [429, /429|limit|kvota/i]
  ]) {
    let providerCalls = 0;
    const res = await generateResponse({
      userMessage: 'Zdravo',
      model: MENTAL_MODELS.Coworker,
      settings: { provider: 'gemini', geminiApiKey: 'AIzaTest', geminiModel: 'gemini-4-hydrogen' },
      fetchImpl: async () => {
        providerCalls++;
        return new Response(JSON.stringify({ error: { message: `Status ${status}` } }), { status });
      }
    });
    assert.equal(providerCalls, 1);
    assert.equal(res.ok, false);
    assert.equal(res.status, status);
    assert.equal(res.isOfflineFallback, false);
    assert.match(res.errorMessage, pattern);
  }

  // Deterministic testConnection reports info/offline cleanly without calling fetch
  let detCalls = 0;
  const detPing = await testConnection({
    settings: { provider: 'deterministic' },
    fetchImpl: async () => { detCalls++; throw new Error('Must not call'); }
  });
  assert.equal(detCalls, 0);
  assert.equal(detPing.ok, true);
  assert.equal(detPing.isOfflineFallback, true);
  assert.equal(detPing.provider, 'deterministic');

  // Missing API key never calls fetch
  let keyCalls = 0;
  const missingKeyRes = await generateResponse({
    userMessage: 'Test',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: '   ' },
    fetchImpl: async () => { keyCalls++; return new Response('{}', { status: 200 }); }
  });
  assert.equal(keyCalls, 0);
  assert.equal(missingKeyRes.ok, false);
  assert.equal(missingKeyRes.errorCode, 'missing_api_key');
});

test('Gemini 4 omits temperature, sends x-goog-api-key header, attaches inline_data image, and streams SSE', async () => {
  let capturedUrl = '';
  let capturedInit = null;
  const encoder = new TextEncoder();
  const sseChunks = [
    'data: {"candidates":[{"content":{"parts":[{"text":"Zdravo "}]}}]}\n\n',
    'data: {"candidates":[{"content":{"parts":[{"text":"svete!"}]}}]}\n\n'
  ];
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(sseChunks[0].slice(0, 20)));
      controller.enqueue(encoder.encode(sseChunks[0].slice(20) + sseChunks[1]));
      controller.close();
    }
  });
  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };

  const tokens = [];
  const res = await generateResponse({
    userMessage: 'Šta je na slici?',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest', geminiModel: 'gemini-4-hydrogen' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg' } },
    onToken: (full) => tokens.push(full),
    fetchImpl: mockFetch
  });

  assert.equal(res.ok, true);
  assert.equal(res.isOfflineFallback, false);
  assert.equal(res.visionSkippedWarning, undefined);
  assert.equal(res.text, 'Zdravo svete!');
  assert.deepEqual(tokens, ['Zdravo ', 'Zdravo svete!']);
  assert.match(capturedUrl, /:streamGenerateContent\?alt=sse$/);
  assert.doesNotMatch(capturedUrl, /AIzaTest/);
  assert.doesNotMatch(capturedUrl, /[?&]key=/);
  assert.equal(capturedInit.headers['x-goog-api-key'], 'AIzaTest');
  const body = JSON.parse(capturedInit.body);
  assert.equal(body.generationConfig.temperature, undefined);
  assert.equal(body.generationConfig.topP, undefined);
  assert.equal(body.generationConfig.topK, undefined);
  assert.equal(body.generationConfig.maxOutputTokens, 32768);
  const lastParts = body.contents.at(-1).parts;
  assert.equal(lastParts[1].inline_data.data, 'AAAA');
  assert.equal(lastParts[1].inline_data.mime_type, 'image/jpeg');
});

test('Gemini custom model resolution, 3.5-flash-lite vs legacy 3.1-flash-lite config, and split UTF-8 SSE chunks', async () => {
  const requests = [];
  const encoder = new TextEncoder();
  // Split a multi-byte Serbian word "rešenje" ("š" is 2 UTF-8 bytes) across chunks
  const fullEvent = 'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"razmišljam"},{"text":"rešenje čćžšđ"}]}}]}\n\n';
  const fullBytes = encoder.encode(fullEvent);
  const splitPoint = fullEvent.indexOf('š') > -1 ? encoder.encode(fullEvent.slice(0, fullEvent.indexOf('š'))).length + 1 : 40;

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(fullBytes.slice(0, splitPoint));
      controller.enqueue(fullBytes.slice(splitPoint));
      controller.close();
    }
  });

  const customRes = await generateResponse({
    userMessage: 'Test custom',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaK', geminiModel: 'custom', geminiCustomModel: '  gemini-4-custom-exp  ' },
    onToken: () => {},
    fetchImpl: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
  });
  assert.equal(customRes.ok, true);
  assert.equal(customRes.model, 'gemini-4-custom-exp');
  assert.equal(customRes.text, 'rešenje čćžšđ');
  assert.match(requests[0].url, /models\/gemini-4-custom-exp:streamGenerateContent\?alt=sse/);
  assert.equal(requests[0].body.generationConfig.temperature, undefined);
  assert.equal(requests[0].body.generationConfig.maxOutputTokens, 32768);

  // Empty custom model falls back to gemini-4-hydrogen; non-streaming uses :generateContent
  const fallbackRes = await generateResponse({
    userMessage: 'Test empty custom',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaK', geminiModel: 'custom', geminiCustomModel: '   ' },
    fetchImpl: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 });
    }
  });
  assert.equal(fallbackRes.model, 'gemini-4-hydrogen');
  assert.match(requests[1].url, /models\/gemini-4-hydrogen:generateContent$/);
  assert.equal(requests[1].body.generationConfig.maxOutputTokens, 32768);

  // gemini-3.5-flash-lite omits temperature/topP/topK and uses 32768; gemini-3.1-flash-lite uses 8192
  await generateResponse({
    userMessage: 'Lite 3.5',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaK', geminiModel: 'gemini-3.5-flash-lite' },
    fetchImpl: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 });
    }
  });
  assert.equal(requests[2].body.generationConfig.temperature, undefined);
  assert.equal(requests[2].body.generationConfig.topP, undefined);
  assert.equal(requests[2].body.generationConfig.topK, undefined);
  assert.equal(requests[2].body.generationConfig.maxOutputTokens, 32768);

  await generateResponse({
    userMessage: 'Legacy 3.1',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaK', geminiModel: 'gemini-3.1-flash-lite' },
    fetchImpl: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 });
    }
  });
  assert.equal(requests[3].body.generationConfig.maxOutputTokens, 8192);
});

test('non-vision provider warns explicitly when screenshot attached and parseSseLines buffers remainder', async () => {
  assert.equal(supportsVision('gemini'), true);
  assert.equal(supportsVision('huggingface'), false);
  const seen = [];
  const rem = parseSseLines('data: {"a":1}\n\ndata: {"b":', (d) => seen.push(d));
  assert.deepEqual(seen, ['{"a":1}']);
  assert.equal(rem, 'data: {"b":');

  let capturedBody = null;
  const res = await generateResponse({
    userMessage: 'Vidi sliku',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'huggingface', hfToken: 'hf_123' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg' } },
    fetchImpl: async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Samo tekst' } }] }), { status: 200 });
    }
  });
  assert.equal(res.ok, true);
  assert.equal(res.visionSkippedWarning, true);
  assert.equal(typeof capturedBody.messages.at(-1).content, 'string');
});

test('OpenAI/Ollama uses defaults, sends image_url, streams SSE, and falls back to non-stream on stream error', async () => {
  const calls = [];
  const encoder = new TextEncoder();
  const res = await generateResponse({
    userMessage: 'Analiziraj sliku',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'openai_compatible' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,BBBB', mimeType: 'image/jpeg' } },
    onToken: () => {},
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, body });
      if (body.stream) {
        return new Response(JSON.stringify({ error: { message: 'stream not supported' } }), { status: 400 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Ollama odgovor' } }] }), { status: 200 });
    }
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'http://localhost:11434/v1/chat/completions');
  assert.equal(calls[0].body.model, 'gemma2:latest');
  assert.equal(calls[0].body.max_tokens, 4096);
  assert.equal(calls[0].body.stream, true);
  assert.equal(calls[1].body.stream, false);
  const userContent = calls[1].body.messages.at(-1).content;
  assert.equal(userContent[1].type, 'image_url');
  assert.equal(userContent[1].image_url.url, 'data:image/jpeg;base64,BBBB');
  assert.equal(res.ok, true);
  assert.equal(res.text, 'Ollama odgovor');
  assert.equal(res.visionSkippedWarning, undefined);

  // SSE streaming for OpenAI-compatible
  const sseStream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Deo 1 "}}]}\n\n'));
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Deo 2"}}]}\n\ndata: [DONE]\n\n'));
      controller.close();
    }
  });
  const tokens = [];
  const streamRes = await generateResponse({
    userMessage: 'Stream test',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'openai_compatible', colabEndpoint: 'http://localhost:1234', colabModel: 'llama3' },
    onToken: (full) => tokens.push(full),
    fetchImpl: async (url) => {
      assert.equal(url, 'http://localhost:1234/v1/chat/completions');
      return new Response(sseStream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
  });
  assert.equal(streamRes.ok, true);
  assert.equal(streamRes.text, 'Deo 1 Deo 2');
  assert.deepEqual(tokens, ['Deo 1 ', 'Deo 1 Deo 2']);

  // 401 on openai_compatible does NOT retry even with onToken
  let authCalls = 0;
  const authFail = await generateResponse({
    userMessage: 'Auth fail',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'openai_compatible', colabEndpoint: 'https://api.openai.com/v1', colabToken: 'bad' },
    onToken: () => {},
    fetchImpl: async () => {
      authCalls++;
      return new Response(JSON.stringify({ error: { message: 'Invalid token' } }), { status: 401 });
    }
  });
  assert.equal(authCalls, 1);
  assert.equal(authFail.ok, false);
  assert.equal(authFail.status, 401);

  // 400 "invalid model" on openai_compatible must NOT call fetch twice even with onToken
  let badModelCalls = 0;
  const badModelRes = await generateResponse({
    userMessage: 'Bad model',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'openai_compatible', colabModel: 'no-such-model' },
    onToken: () => {},
    fetchImpl: async () => {
      badModelCalls++;
      return new Response(JSON.stringify({ error: { message: 'invalid model' } }), { status: 400 });
    }
  });
  assert.equal(badModelCalls, 1);
  assert.equal(badModelRes.ok, false);
  assert.equal(badModelRes.status, 400);
});

test('AbortSignal propagates into fetchImpl and stream reader, and CORS/network + timeout return Serbian diagnostics', async () => {
  // 1. Mid-stream AbortSignal propagation even if mock stream doesn't honor fetch signal directly
  const ac = new AbortController();
  const encoder = new TextEncoder();
  let readerCancelled = false;
  const hangingStream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"Početak "}]}}]}\n\n'));
    },
    cancel() {
      readerCancelled = true;
    }
  });
  const tokens = [];
  const abortPromise = generateResponse({
    userMessage: 'Stream abort',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    signal: ac.signal,
    onToken: (full) => {
      tokens.push(full);
      ac.abort();
    },
    fetchImpl: async (_url, init) => {
      assert.ok(init.signal instanceof AbortSignal);
      return new Response(hangingStream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
  });
  const abortRes = await abortPromise;
  assert.equal(abortRes.ok, false);
  assert.equal(abortRes.errorCode, 'aborted');
  assert.equal(abortRes.isOfflineFallback, false);
  assert.equal(readerCancelled, true);
  assert.deepEqual(tokens, ['Početak ']);

  // 2. Network / CORS error
  const netRes = await generateResponse({
    userMessage: 'CORS fail',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'openai_compatible', colabEndpoint: 'http://localhost:11434/v1' },
    fetchImpl: async () => { throw new TypeError('Failed to fetch'); }
  });
  assert.equal(netRes.ok, false);
  assert.equal(netRes.errorCode, 'network_error');
  assert.match(netRes.errorMessage, /Mrežna|CORS/i);

  // 3. Inactivity timeout
  const timeoutRes = await generateResponse({
    userMessage: 'Timeout test',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    timeoutMs: 30,
    fetchImpl: async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    })
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.errorCode, 'timeout');
  assert.match(timeoutRes.errorMessage, /vreme|timeout/i);
});

test('Built-in Chrome AI (window_ai) supports global LanguageModel, legacy window.ai, and handles unavailability', async () => {
  const prevLanguageModel = globalThis.LanguageModel;
  const prevWindow = globalThis.window;

  try {
    delete globalThis.LanguageModel;
    delete globalThis.window;

    // Unavailable
    const unavail = await generateResponse({
      userMessage: 'Test',
      model: MENTAL_MODELS.Coworker,
      settings: { provider: 'window_ai' }
    });
    assert.equal(unavail.ok, false);
    assert.equal(unavail.errorCode, 'window_ai_unavailable');

    // Modern global LanguageModel as WebIDL interface constructor (typeof === 'function') with promptStreaming
    let destroyed = false;
    let capturedCreateOpts = null;
    class MockLanguageModel {
      static async availability() { return 'available'; }
      static async create(opts) {
        capturedCreateOpts = opts;
        return {
          promptStreaming() {
            return new ReadableStream({
              start(controller) {
                controller.enqueue('Zdravo ');
                controller.enqueue('iz Chrome AI');
                controller.close();
              }
            });
          },
          destroy() { destroyed = true; }
        };
      }
    }
    assert.equal(typeof MockLanguageModel, 'function');
    globalThis.LanguageModel = MockLanguageModel;

    const tokens = [];
    const modernRes = await generateResponse({
      userMessage: 'Pozdrav',
      model: MENTAL_MODELS.Coworker,
      settings: { provider: 'window_ai' },
      context: { screenshot: { dataUrl: 'data:image/jpeg;base64,AAAA' } },
      onToken: (full) => tokens.push(full)
    });
    assert.equal(modernRes.ok, true);
    assert.equal(modernRes.text, 'Zdravo iz Chrome AI');
    assert.deepEqual(tokens, ['Zdravo ', 'Zdravo iz Chrome AI']);
    assert.equal(modernRes.visionSkippedWarning, true);
    assert.equal(destroyed, true);
    assert.ok(Array.isArray(capturedCreateOpts.initialPrompts));
    assert.equal(capturedCreateOpts.initialPrompts[0].role, 'system');

    // Legacy window.ai.languageModel fallback
    delete globalThis.LanguageModel;
    let legacyDestroyed = false;
    globalThis.window = {
      ai: {
        languageModel: {
          async capabilities() { return { available: 'readily' }; },
          async create(opts) {
            assert.ok(typeof opts.systemPrompt === 'string');
            return {
              async prompt(msg) { return `Legacy: ${msg}`; },
              destroy() { legacyDestroyed = true; }
            };
          }
        }
      }
    };
    const legacyRes = await generateResponse({
      userMessage: 'Radi li?',
      model: MENTAL_MODELS.Coworker,
      settings: { provider: 'window_ai' }
    });
    assert.equal(legacyRes.ok, true);
    assert.equal(legacyRes.text, 'Legacy: Radi li?');
    assert.equal(legacyDestroyed, true);
  } finally {
    if (prevLanguageModel === undefined) delete globalThis.LanguageModel;
    else globalThis.LanguageModel = prevLanguageModel;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('pre-aborted signal, 500/empty responses, and testConnection across all providers behave cleanly', async () => {
  // Pre-aborted signal never invokes fetchImpl
  let fetchCalled = 0;
  const preAborted = new AbortController();
  preAborted.abort();
  const preAbortRes = await generateResponse({
    userMessage: 'Ne šalji',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    signal: preAborted.signal,
    fetchImpl: async () => { fetchCalled++; return new Response('{}', { status: 200 }); }
  });
  assert.equal(fetchCalled, 0);
  assert.equal(preAbortRes.ok, false);
  assert.equal(preAbortRes.errorCode, 'aborted');

  // 500 server error and 200 safety-blocked empty response
  const err500 = await generateResponse({
    userMessage: 'Server fail',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest', geminiModel: 'gemini-4-argon' },
    fetchImpl: async () => new Response('Internal error', { status: 500 })
  });
  assert.equal(err500.ok, false);
  assert.equal(err500.status, 500);
  assert.equal(err500.errorCode, 'server_error');

  const empty200 = await generateResponse({
    userMessage: 'Blocked',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest', geminiModel: 'gemini-4-carbon' },
    fetchImpl: async () => new Response(JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }), { status: 200 })
  });
  assert.equal(empty200.ok, false);
  assert.equal(empty200.errorCode, 'empty_response');

  // testConnection succeeds honestly when Gemini/OpenAI return 200 OK
  const okGeminiPing = await testConnection({
    settings: { provider: 'gemini', geminiApiKey: 'AIzaGood', geminiModel: 'gemini-4-neon' },
    fetchImpl: async (url, init) => {
      assert.match(url, /:generateContent$/);
      const body = JSON.parse(init.body);
      assert.equal(body.generationConfig.temperature, undefined);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 });
    }
  });
  assert.equal(okGeminiPing.ok, true);
  assert.equal(okGeminiPing.isOfflineFallback, false);
  assert.equal(okGeminiPing.model, 'gemini-4-neon');

  // Hugging Face missing token fails without calling fetch; 400 without stream keyword does not double-call
  let hfCalls = 0;
  const hfPing = await testConnection({
    settings: { provider: 'huggingface', hfToken: '' },
    fetchImpl: async () => { hfCalls++; return new Response('{}', { status: 200 }); }
  });
  assert.equal(hfCalls, 0);
  assert.equal(hfPing.ok, false);
  assert.equal(hfPing.errorCode, 'missing_api_key');

  const hf400 = await generateResponse({
    userMessage: 'Test',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'huggingface', hfToken: 'hf_123' },
    onToken: () => {},
    fetchImpl: async () => {
      hfCalls++;
      return new Response(JSON.stringify({ error: 'Invalid model ID' }), { status: 400 });
    }
  });
  assert.equal(hfCalls, 1);
  assert.equal(hf400.ok, false);
  assert.equal(hf400.status, 400);
});

test('Fix Round 1 edge cases: [DONE]/comment SSE, async pending read abort, leading assistant history, empty screenshot dataUrl, and testConnection for OpenAI/window_ai', async () => {
  const encoder = new TextEncoder();

  // 1. [DONE]-only SSE stream and comment-only SSE stream return empty_response (not invalid_response)
  const doneOnlyRes = await generateResponse({
    userMessage: 'Empty SSE',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'openai_compatible' },
    onToken: () => {},
    fetchImpl: async () => new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode('data: [DONE]\n\n'));
          c.close();
        }
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
    )
  });
  assert.equal(doneOnlyRes.ok, false);
  assert.equal(doneOnlyRes.errorCode, 'empty_response');

  const commentOnlyRes = await generateResponse({
    userMessage: 'Comment SSE',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    onToken: () => {},
    fetchImpl: async () => new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode(': keep-alive\n\n'));
          c.close();
        }
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
    )
  });
  assert.equal(commentOnlyRes.ok, false);
  assert.equal(commentOnlyRes.errorCode, 'empty_response');

  // 2. External asynchronous abort while reader.read() is pending on stalled stream + no unhandled rejection
  const externalAc = new AbortController();
  let readCount = 0;
  let cancelCount = 0;
  const stalledBody = {
    getReader() {
      return {
        read() {
          readCount++;
          return new Promise((_resolve, reject) => {
            setTimeout(() => reject(new Error('late stream failure')), 25);
          });
        },
        cancel() {
          cancelCount++;
          return Promise.resolve();
        },
        releaseLock() {}
      };
    }
  };
  setTimeout(() => externalAc.abort(), 10);
  const stalledRes = await generateResponse({
    userMessage: 'Stalled',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    signal: externalAc.signal,
    onToken: () => {},
    fetchImpl: async () => ({ ok: true, status: 200, body: stalledBody })
  });
  assert.equal(stalledRes.ok, false);
  assert.equal(stalledRes.errorCode, 'aborted');
  assert.equal(readCount, 1);
  assert.equal(cancelCount, 1);
  // Wait briefly past late rejection to ensure zero unhandledRejection
  await new Promise((r) => setTimeout(r, 35));

  // 2b. When onToken aborts signal, reader.read() is NOT invoked a second time
  const midAc = new AbortController();
  let midReadCount = 0;
  let midCancelCount = 0;
  const midBody = {
    getReader() {
      return {
        async read() {
          midReadCount++;
          return {
            done: false,
            value: encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"Prvi "}]}}]}\n\n')
          };
        },
        cancel() {
          midCancelCount++;
          return Promise.resolve();
        },
        releaseLock() {}
      };
    }
  };
  const midRes = await generateResponse({
    userMessage: 'Mid abort',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    signal: midAc.signal,
    onToken: () => { midAc.abort(); },
    fetchImpl: async () => ({ ok: true, status: 200, body: midBody })
  });
  assert.equal(midRes.ok, false);
  assert.equal(midRes.errorCode, 'aborted');
  assert.equal(midReadCount, 1);
  assert.equal(midCancelCount, 1);

  // 3. Gemini drops leading model/assistant turns from history so contents[0].role === 'user'
  let capturedGeminiBody = null;
  await generateResponse({
    userMessage: 'Sledeći korak',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    history: [
      { role: 'assistant', content: 'Pozdrav iz onboardinga' },
      { role: 'user', content: 'Zdravo' },
      { role: 'assistant', content: 'Kako mogu pomoći?' }
    ],
    fetchImpl: async (_url, init) => {
      capturedGeminiBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 });
    }
  });
  assert.equal(capturedGeminiBody.contents[0].role, 'user');
  assert.equal(capturedGeminiBody.contents[0].parts[0].text, 'Zdravo');
  assert.equal(capturedGeminiBody.contents.at(-1).role, 'user');

  // 4. Malformed/empty screenshot dataUrl does not trigger visionSkippedWarning
  const emptyShotRes = await generateResponse({
    userMessage: 'Bez slike',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'huggingface', hfToken: 'hf_123' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,   ', mimeType: 'image/jpeg' } },
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 })
  });
  assert.equal(emptyShotRes.ok, true);
  assert.equal(emptyShotRes.visionSkippedWarning, undefined);

  // 5. testConnection for openai_compatible (200 and 404) and window_ai (unavailable and available)
  const oaiOk = await testConnection({
    settings: { provider: 'openai_compatible', colabEndpoint: 'http://localhost:11434/v1', colabModel: 'gemma2:latest' },
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 })
  });
  assert.equal(oaiOk.ok, true);
  assert.equal(oaiOk.isOfflineFallback, false);
  assert.equal(oaiOk.provider, 'openai_compatible');

  const oai404 = await testConnection({
    settings: { provider: 'openai_compatible', colabEndpoint: 'http://localhost:11434/v1', colabModel: 'missing' },
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'model not found' } }), { status: 404 })
  });
  assert.equal(oai404.ok, false);
  assert.equal(oai404.status, 404);
  assert.equal(oai404.errorCode, 'model_not_found');

  const prevLm = globalThis.LanguageModel;
  const prevWin = globalThis.window;
  try {
    delete globalThis.LanguageModel;
    delete globalThis.window;
    const waiFail = await testConnection({ settings: { provider: 'window_ai' } });
    assert.equal(waiFail.ok, false);
    assert.equal(waiFail.errorCode, 'window_ai_unavailable');

    globalThis.LanguageModel = class {
      static async availability() { return 'available'; }
      static async create() {
        return { async prompt() { return 'OK'; }, destroy() {} };
      }
    };
    const waiOk = await testConnection({ settings: { provider: 'window_ai' } });
    assert.equal(waiOk.ok, true);
    assert.equal(waiOk.isOfflineFallback, false);
    assert.equal(waiOk.provider, 'window_ai');
  } finally {
    if (prevLm === undefined) delete globalThis.LanguageModel;
    else globalThis.LanguageModel = prevLm;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('Ollama Cloud uses https://ollama.com/v1, fetches /api/tags, parses token usage, trims historyLimit, and handles explicit fallback without affecting testConnection', async () => {
  assert.equal(OLLAMA_CLOUD_ENDPOINT, 'https://ollama.com/v1');
  assert.ok(Array.isArray(OLLAMA_CLOUD_MODELS) && OLLAMA_CLOUD_MODELS.length >= 3);
  assert.equal(supportsVision('ollama_cloud'), true);

  // 1. Missing Ollama Cloud key fails without fetch
  let missingKeyCalls = 0;
  const missingKey = await generateResponse({
    userMessage: 'Reply in English',
    model: MENTAL_MODELS.NaturalReply,
    settings: { provider: 'ollama_cloud', ollamaCloudKey: '  ' },
    fetchImpl: async () => { missingKeyCalls++; return new Response('{}', { status: 200 }); }
  });
  assert.equal(missingKeyCalls, 0);
  assert.equal(missingKey.ok, false);
  assert.equal(missingKey.errorCode, 'missing_api_key');

  // 2. Ollama Cloud chat completion + usage + historyLimit
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody = null;
  const cloudRes = await generateResponse({
    userMessage: 'Draft reply',
    model: MENTAL_MODELS.NaturalReply,
    settings: { provider: 'ollama_cloud', ollamaCloudKey: 'oll_secret', ollamaCloudModel: 'deepseek-v4.1-flash:cloud' },
    history: [
      { role: 'user', content: 'Old 1' },
      { role: 'assistant', content: 'Old 2' },
      { role: 'user', content: 'Recent 3' },
      { role: 'assistant', content: 'Recent 4' }
    ],
    historyLimit: 2,
    fetchImpl: async (url, init) => {
      capturedUrl = url;
      capturedAuth = init.headers.Authorization;
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'Sounds good, I will check it today.' } }],
        usage: { prompt_tokens: 45, completion_tokens: 12, total_tokens: 57 }
      }), { status: 200 });
    }
  });
  assert.equal(cloudRes.ok, true);
  assert.equal(cloudRes.provider, 'ollama_cloud');
  assert.equal(capturedUrl, 'https://ollama.com/v1/chat/completions');
  assert.equal(capturedAuth, 'Bearer oll_secret');
  assert.equal(capturedBody.model, 'deepseek-v4.1-flash:cloud');
  // system + 2 history turns + 1 user message = 4 messages
  assert.equal(capturedBody.messages.length, 4);
  assert.equal(capturedBody.messages[1].content, 'Recent 3');
  assert.deepEqual(cloudRes.usage, { inputTokens: 45, outputTokens: 12, totalTokens: 57 });

  // 3. Gemini SSE usageMetadata parsing
  const encoder = new TextEncoder();
  const gemUsageRes = await generateResponse({
    userMessage: 'Hi',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest' },
    onToken: () => {},
    fetchImpl: async () => new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"Hello"}]}}],"usageMetadata":{"promptTokenCount":20,"candidatesTokenCount":5,"totalTokenCount":25}}\n\n'));
          c.close();
        }
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
    )
  });
  assert.equal(gemUsageRes.ok, true);
  assert.deepEqual(gemUsageRes.usage, { inputTokens: 20, outputTokens: 5, totalTokens: 25 });

  // 4. fetchOllamaModels for Ollama Cloud and local Ollama
  const cloudTags = await fetchOllamaModels({
    provider: 'ollama_cloud',
    apiKey: 'oll_secret',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://ollama.com/api/tags');
      assert.equal(init.headers.Authorization, 'Bearer oll_secret');
      return new Response(JSON.stringify({ models: [{ name: 'gemma4:31b' }, { name: 'deepseek-v3.1:671b-cloud' }] }), { status: 200 });
    }
  });
  assert.equal(cloudTags.ok, true);
  assert.deepEqual(cloudTags.models, ['deepseek-v3.1:671b-cloud', 'gemma4:31b']);

  const localTags = await fetchOllamaModels({
    provider: 'openai_compatible',
    endpoint: 'http://localhost:11434/v1',
    fetchImpl: async (url) => {
      assert.equal(url, 'http://localhost:11434/api/tags');
      return new Response(JSON.stringify({ models: [{ name: 'qwen2.5:latest' }] }), { status: 200 });
    }
  });
  assert.equal(localTags.ok, true);
  assert.deepEqual(localTags.models, ['qwen2.5:latest']);

  // 5. Fallback from Gemini 429 -> Ollama Cloud in generateResponse, but NEVER in testConnection
  const fbCalls = [];
  const fbRes = await generateResponse({
    userMessage: 'Help',
    model: MENTAL_MODELS.PromptArchitect,
    settings: {
      provider: 'gemini',
      geminiApiKey: 'AIzaTest',
      fallbackProvider: 'ollama_cloud',
      ollamaCloudKey: 'oll_secret',
      ollamaCloudModel: 'gemma4:31b'
    },
    fetchImpl: async (url) => {
      fbCalls.push(url);
      if (url.includes('googleapis.com')) {
        return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Fallback OK' } }] }), { status: 200 });
    }
  });
  assert.equal(fbCalls.length, 2);
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.provider, 'ollama_cloud');
  assert.equal(fbRes.text, 'Fallback OK');
  assert.equal(fbRes.fallbackFrom.provider, 'gemini');
  assert.equal(fbRes.fallbackFrom.status, 429);

  let pingCalls = 0;
  const pingNoFb = await testConnection({
    settings: {
      provider: 'gemini',
      geminiApiKey: 'AIzaTest',
      fallbackProvider: 'ollama_cloud',
      ollamaCloudKey: 'oll_secret'
    },
    fetchImpl: async () => {
      pingCalls++;
      return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
    }
  });
  assert.equal(pingCalls, 1);
  assert.equal(pingNoFb.ok, false);
  assert.equal(pingNoFb.status, 429);

  // 6. Auto-Model routing uses lightweight model for NaturalReply (no screenshot),
  //    while ALWAYS keeping user's full selected model for PromptArchitect and screenshots
  const routedUrls = [];
  const replyRouted = await generateResponse({
    userMessage: 'Reply casually on Discord',
    model: MENTAL_MODELS.NaturalReply,
    settings: {
      provider: 'gemini',
      geminiApiKey: 'AIzaTest',
      geminiModel: 'gemini-4-hydrogen',
      autoModelRouting: true
    },
    fetchImpl: async (url) => {
      routedUrls.push(url);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Got it, shipping soon.' }] } }] }), { status: 200 });
    }
  });
  assert.equal(replyRouted.ok, true);
  assert.equal(replyRouted.model, 'gemini-3.5-flash-lite');
  assert.match(routedUrls[0], /gemini-3\.5-flash-lite/);

  const promptFull = await generateResponse({
    userMessage: 'Napravi mi prompt za Antigravity',
    model: MENTAL_MODELS.PromptArchitect,
    settings: {
      provider: 'gemini',
      geminiApiKey: 'AIzaTest',
      geminiModel: 'gemini-4-hydrogen',
      autoModelRouting: true
    },
    fetchImpl: async (url) => {
      routedUrls.push(url);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '## Goal\nDo X' }] } }] }), { status: 200 });
    }
  });
  assert.equal(promptFull.ok, true);
  assert.equal(promptFull.model, 'gemini-4-hydrogen');
  assert.match(routedUrls[1], /gemini-4-hydrogen/);

  const visionFull = await generateResponse({
    userMessage: 'Reply based on screenshot',
    model: MENTAL_MODELS.NaturalReply,
    settings: {
      provider: 'gemini',
      geminiApiKey: 'AIzaTest',
      geminiModel: 'gemini-4-hydrogen',
      autoModelRouting: true
    },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg' } },
    fetchImpl: async (url) => {
      routedUrls.push(url);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Checked screenshot.' }] } }] }), { status: 200 });
    }
  });
  assert.equal(visionFull.ok, true);
  assert.equal(visionFull.model, 'gemini-4-hydrogen');
});
