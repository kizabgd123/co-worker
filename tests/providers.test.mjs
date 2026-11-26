import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_MODELS,
  generateResponse,
  testConnection,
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


test('V3 providers: Ollama Cloud, Mistral, HF Router v1, Gemini thought streaming, AsyncIterable LM, and Auto fallback', async () => {
  const encoder = new TextEncoder();

  // 1. Ollama Cloud SSE with reasoning_content + vision image_url
  let capturedOllamaUrl = '';
  let capturedOllamaInit = null;
  const ollamaStream = new ReadableStream({
    start(c) {
      c.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"Analiziram korake..."}}]}\n\n'));
      c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Konačan "}}]}\n\n'));
      c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"odgovor"}}]}\n\ndata: [DONE]\n\n'));
      c.close();
    }
  });
  const reasonings = [];
  const ollamaRes = await generateResponse({
    userMessage: 'Pogledaj ekran',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'ollama_cloud', ollamaCloudApiKey: 'oll_key', ollamaCloudModel: 'qwen3:32b' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,OLIMG', mimeType: 'image/jpeg' } },
    onToken: () => {},
    onReasoning: (r) => reasonings.push(r),
    fetchImpl: async (url, init) => {
      capturedOllamaUrl = url;
      capturedOllamaInit = init;
      return new Response(ollamaStream, { status: 200 });
    }
  });
  assert.equal(capturedOllamaUrl, 'https://ollama.com/v1/chat/completions');
  assert.equal(capturedOllamaInit.headers.Authorization, 'Bearer oll_key');
  const ollamaBody = JSON.parse(capturedOllamaInit.body);
  assert.equal(ollamaBody.max_tokens, 4096);
  assert.equal(ollamaBody.messages.at(-1).content[1].type, 'image_url');
  assert.equal(ollamaRes.ok, true);
  assert.equal(ollamaRes.text, 'Konačan odgovor');
  assert.equal(ollamaRes.reasoning, 'Analiziram korake...');
  assert.deepEqual(reasonings, ['Analiziram korake...']);

  // 2. Mistral SSE + missing key
  const mistralMissing = await generateResponse({
    userMessage: 'Hi',
    settings: { provider: 'mistral', mistralApiKey: '' },
    fetchImpl: async () => { throw new Error('Must not fetch'); }
  });
  assert.equal(mistralMissing.ok, false);
  assert.equal(mistralMissing.errorCode, 'missing_api_key');

  let mistralUrl = '';
  const mistralRes = await generateResponse({
    userMessage: 'Hi Mistral',
    settings: { provider: 'mistral', mistralApiKey: 'mst_123', mistralModel: 'mistral-large-latest' },
    onToken: () => {},
    fetchImpl: async (url) => {
      mistralUrl = url;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Bonjour!' } }] }), { status: 200 });
    }
  });
  assert.equal(mistralUrl, 'https://api.mistral.ai/v1/chat/completions');
  assert.equal(mistralRes.ok, true);
  assert.equal(mistralRes.text, 'Bonjour!');

  // 3. HF uses unified router.huggingface.co/v1/chat/completions and 4096 tokens
  let hfUrl = '';
  let hfBody = null;
  await generateResponse({
    userMessage: 'Hi HF',
    settings: { provider: 'huggingface', hfToken: 'hf_tok', hfModel: 'Qwen/Qwen2.5-72B-Instruct' },
    fetchImpl: async (url, init) => {
      hfUrl = url;
      hfBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK HF' } }] }), { status: 200 });
    }
  });
  assert.equal(hfUrl, 'https://router.huggingface.co/v1/chat/completions');
  assert.equal(hfBody.max_tokens, 4096);

  // 4. Gemini thought parts collected in reasoning without polluting text
  const gemReasonings = [];
  const gemRes = await generateResponse({
    userMessage: 'Misli',
    settings: { provider: 'gemini', geminiApiKey: 'AIzaK', geminiModel: 'gemini-4-hydrogen' },
    onToken: () => {},
    onReasoning: (r) => gemReasonings.push(r),
    fetchImpl: async () => new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"Korak 1. "}]}}]}\n\n'));
          c.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"Rezultat."}]}}]}\n\n'));
          c.close();
        }
      }),
      { status: 200 }
    )
  });
  assert.equal(gemRes.ok, true);
  assert.equal(gemRes.text, 'Rezultat.');
  assert.equal(gemRes.reasoning, 'Korak 1.');
  assert.deepEqual(gemReasonings, ['Korak 1. ']);

  // 5. Chrome Built-in AI AsyncIterable promptStreaming
  const prevLm = globalThis.LanguageModel;
  try {
    globalThis.LanguageModel = {
      async availability() { return 'available'; },
      async params() { return { defaultTopK: 3 }; },
      async create() {
        return {
          async *promptStreaming() {
            yield 'Deo A ';
            yield 'Deo B';
          },
          destroy() {}
        };
      }
    };
    const tokens = [];
    const asyncRes = await generateResponse({
      userMessage: 'Async test',
      settings: { provider: 'window_ai' },
      onToken: (full) => tokens.push(full)
    });
    assert.equal(asyncRes.ok, true);
    assert.equal(asyncRes.text, 'Deo A Deo B');
    assert.deepEqual(tokens, ['Deo A ', 'Deo A Deo B']);
  } finally {
    if (prevLm === undefined) delete globalThis.LanguageModel;
    else globalThis.LanguageModel = prevLm;
  }

  // 6. Auto fallback chain records attempts and falls back transparently
  const autoRes = await generateResponse({
    userMessage: 'Auto test',
    settings: {
      provider: 'auto',
      geminiApiKey: 'AIzaK',
      ollamaCloudApiKey: 'oll_k',
      autoFallbackOrder: ['gemini', 'ollama_cloud', 'deterministic']
    },
    fetchImpl: async (url) => {
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Preuzeo Ollama Cloud' } }] }), { status: 200 });
    }
  });
  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.provider, 'ollama_cloud');
  assert.equal(autoRes.text, 'Preuzeo Ollama Cloud');
  assert.equal(autoRes.attempts.length, 2);
  assert.equal(autoRes.attempts[0].provider, 'gemini');
  assert.equal(autoRes.attempts[0].status, 429);
  assert.equal(autoRes.attempts[1].provider, 'ollama_cloud');
  assert.equal(autoRes.attempts[1].ok, true);
});

test('V3 Antigravity & Deep Research (Interactions API): vision, SSE step deltas, key fallback, JSON steps, and background ping cancel', async () => {
  const encoder = new TextEncoder();

  // 1. Missing API key returns missing_api_key without fetching
  const missingKeyRes = await generateResponse({
    userMessage: 'Pokreni agenta',
    settings: { provider: 'antigravity', geminiApiKey: '', antigravityApiKey: '' },
    fetchImpl: async () => { throw new Error('Must not fetch without API key'); }
  });
  assert.equal(missingKeyRes.ok, false);
  assert.equal(missingKeyRes.errorCode, 'missing_api_key');

  // 2. Vision support per agent
  assert.equal(supportsVision('antigravity', { antigravityModel: 'antigravity-preview-09-2026' }), true);
  assert.equal(supportsVision('antigravity', { antigravityModel: 'deep-research-preview-04-2026' }), false);

  // 3. Antigravity SSE streaming with step.start + step.delta + interaction.completed + multi-turn history + image
  let capturedUrl = '';
  let capturedInit = null;
  const agyStream = new ReadableStream({
    start(c) {
      c.enqueue(encoder.encode('data: {"event_type":"step.start","step":{"type":"thought","content":[{"text":"Planiram proveru. "}]}}\n\n'));
      c.enqueue(encoder.encode('data: {"event_type":"step.delta","delta":{"type":"thought_summary","content":{"type":"text","text":"Proveravam kod."}}}\n\n'));
      c.enqueue(encoder.encode('data: {"event_type":"step.start","step":{"type":"model_output"}}\n\n'));
      c.enqueue(encoder.encode('data: {"event_type":"step.delta","delta":{"type":"text","text":"Sve je "}}\n\n'));
      c.enqueue(encoder.encode('data: {"event_type":"step.delta","delta":{"type":"text","text":"provereno."}}\n\n'));
      c.enqueue(encoder.encode('data: {"event_type":"interaction.completed","interaction":{"id":"int_123","status":"completed"}}\n\n'));
      c.close();
    }
  });

  const agyReasonings = [];
  const agyRes = await generateResponse({
    userMessage: 'Analiziraj grešku na slici',
    model: MENTAL_MODELS.Coworker,
    history: [
      { role: 'user', content: 'Prethodni upit' },
      { role: 'assistant', content: 'Prethodni odgovor' }
    ],
    settings: {
      provider: 'agy',
      geminiApiKey: 'AIzaFallbackKey',
      antigravityApiKey: '',
      antigravityModel: 'antigravity-preview-05-2026', // Auto-upgrades to 09-2026
      antigravityBaseModel: 'gemini-4-carbon'
    },
    context: { screenshot: { dataUrl: 'data:image/png;base64,QUJDRA==', mimeType: 'image/png' } },
    onToken: () => {},
    onReasoning: (r) => agyReasonings.push(r),
    fetchImpl: async (url, init) => {
      capturedUrl = url;
      capturedInit = init;
      return new Response(agyStream, { status: 200 });
    }
  });

  assert.equal(capturedUrl, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(capturedInit.headers['x-goog-api-key'], 'AIzaFallbackKey');
  assert.equal(capturedInit.headers['Api-Revision'], '2026-05-20');
  const agyBody = JSON.parse(capturedInit.body);
  assert.equal(agyBody.agent, 'antigravity-preview-09-2026');
  assert.equal(agyBody.environment, 'remote');
  assert.equal(agyBody.stream, true);
  assert.deepEqual(agyBody.agent_config, { type: 'antigravity', model: 'gemini-4-carbon' });
  assert.equal(agyBody.input.length, 3);
  assert.equal(agyBody.input[0].type, 'user_input');
  assert.equal(agyBody.input[1].type, 'model_output');
  assert.equal(agyBody.input[2].content[1].type, 'image');
  assert.equal(agyBody.input[2].content[1].mime_type, 'image/png');
  assert.equal(agyRes.ok, true);
  assert.equal(agyRes.provider, 'antigravity');
  assert.equal(agyRes.model, 'antigravity-preview-09-2026');
  assert.equal(agyRes.text, 'Sve je provereno.');
  assert.equal(agyRes.reasoning, 'Planiram proveru. Proveravam kod.');
  assert.equal(agyReasonings.at(-1), 'Planiram proveru. Proveravam kod.');

  // 4. Non-streaming JSON response with steps[].type === 'model_output'
  const jsonRes = await generateResponse({
    userMessage: 'Kratko?',
    settings: {
      provider: 'antigravity',
      antigravityApiKey: 'AIzaOwnKey',
      antigravityModel: 'antigravity-preview-09-2026'
    },
    fetchImpl: async (_url, init) => {
      const b = JSON.parse(init.body);
      assert.equal(init.headers['x-goog-api-key'], 'AIzaOwnKey');
      assert.equal(b.input, 'Kratko?');
      return new Response(JSON.stringify({
        id: 'int_json',
        status: 'completed',
        steps: [
          { type: 'thought', content: [{ type: 'text', text: 'Razmišljam...' }] },
          { type: 'model_output', content: [{ type: 'text', text: 'JSON korak radi.' }] }
        ]
      }), { status: 200 });
    }
  });
  assert.equal(jsonRes.ok, true);
  assert.equal(jsonRes.text, 'JSON korak radi.');
  assert.equal(jsonRes.reasoning, 'Razmišljam...');

  // 5. Deep Research testConnection sets background=true, omits environment, and cancels in_progress ping
  const calls = [];
  const pingRes = await testConnection({
    settings: {
      provider: 'antigravity',
      geminiApiKey: 'AIzaDrKey',
      antigravityModel: 'deep-research-preview-04-2026'
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      if (calls.length === 1) {
        return new Response(JSON.stringify({ id: 'dr_job_1', status: 'in_progress' }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: 'cancelled' }), { status: 200 });
    }
  });
  assert.equal(pingRes.ok, true);
  assert.equal(pingRes.text, 'OK');
  assert.equal(pingRes.model, 'deep-research-preview-04-2026');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.background, true);
  assert.equal(calls[0].body.environment, undefined);
  assert.deepEqual(calls[0].body.agent_config, { type: 'deep-research', thinking_summaries: 'auto' });
  assert.equal(calls[1].url, 'https://generativelanguage.googleapis.com/v1beta/interactions/dr_job_1:cancel');
});
