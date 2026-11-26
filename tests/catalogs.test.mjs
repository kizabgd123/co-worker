import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OPENAI_PRESETS,
  FALLBACK_GEMINI_MODELS,
  ANTIGRAVITY_BASE_MODELS,
  FALLBACK_ANTIGRAVITY_MODELS,
  FALLBACK_MISTRAL_MODELS,
  FALLBACK_HF_MODELS,
  FALLBACK_OLLAMA_CLOUD_MODELS,
  listGeminiModels,
  listOllamaCloudModels,
  listLocalModels,
  listMistralModels,
  listHuggingFaceModels,
  getGeminiModelsCached,
  getMistralModelsCached,
  getAntigravityModels
} from '../side-panel/catalogs.js';

test('FALLBACK catalogs expose expected default models and presets', () => {
  assert.ok(Array.isArray(FALLBACK_GEMINI_MODELS) && FALLBACK_GEMINI_MODELS.length >= 10);
  const ids = FALLBACK_GEMINI_MODELS.map((m) => m.id);
  for (const id of ['gemini-4-hydrogen', 'gemini-4-argon', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemma-4-31b-it']) {
    assert.ok(ids.includes(id), `Missing ${id}`);
  }
  assert.equal(FALLBACK_GEMINI_MODELS.find((m) => m.id === 'gemma-4-31b-it')?.vision, true);

  assert.deepEqual(
    FALLBACK_ANTIGRAVITY_MODELS.map((m) => m.id),
    ['antigravity-preview-09-2026', 'deep-research-preview-04-2026', 'deep-research-max-preview-04-2026']
  );
  assert.equal(getAntigravityModels().models.length, 3);
  assert.ok(ANTIGRAVITY_BASE_MODELS.some((m) => m.id === 'gemini-4-carbon'));

  assert.ok(FALLBACK_MISTRAL_MODELS.length > 0);
  assert.equal(FALLBACK_MISTRAL_MODELS.find((m) => m.id === 'mistral-large-latest')?.vision, true);
  assert.ok(FALLBACK_HF_MODELS.length > 0);
  assert.ok(FALLBACK_OLLAMA_CLOUD_MODELS.some((m) => m.id === 'qwen3-coder:480b-cloud'));
  assert.equal(OPENAI_PRESETS.ollama_local.endpoint, 'http://localhost:11434/v1');
  assert.equal(OPENAI_PRESETS.openrouter.endpoint, 'https://openrouter.ai/api/v1');
});

test('listGeminiModels returns fallback when no apiKey', async () => {
  const result = await listGeminiModels({ apiKey: '' });
  assert.ok(result.models.length >= 10);
  assert.equal(result.error, 'no_api_key');
});

test('listGeminiModels parses paginated v1beta/models response with x-goog-api-key header and filters generateContent', async () => {
  const seenHeaders = [];
  let pageCalls = 0;
  const mockFetch = async (url, init) => {
    seenHeaders.push(init?.headers || {});
    pageCalls++;
    if (pageCalls === 1) {
      return new Response(JSON.stringify({
        models: [
          { name: 'models/gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000000 },
          { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] }
        ],
        nextPageToken: 'p2'
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      models: [
        { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent', 'countTokens'] }
      ]
    }), { status: 200 });
  };

  const result = await listGeminiModels({ apiKey: 'AIzaTestKey', fetchImpl: mockFetch });
  assert.equal(seenHeaders[0]['x-goog-api-key'], 'AIzaTestKey');
  const ids = result.models.map((m) => m.id);
  assert.deepEqual(ids, ['gemini-4-hydrogen', 'gemini-3.8-flash']);
  assert.ok(!result.error);
});

test('listGeminiModels handles HTTP and network errors cleanly', async () => {
  const err401 = await listGeminiModels({
    apiKey: 'bad',
    fetchImpl: async () => new Response('Unauthorized', { status: 401 })
  });
  assert.equal(err401.error, 'http_401');
  assert.ok(err401.models.length >= 10);

  const errNet = await listGeminiModels({
    apiKey: 'key',
    fetchImpl: async () => { throw new Error('Network down'); }
  });
  assert.match(errNet.error, /Network down/);
});

test('listOllamaCloudModels filters completion capability and supports authenticated and public fetches', async () => {
  let capturedHeaders = null;
  const mockResponse = {
    models: [
      { name: 'nomic-embed-text:latest', capabilities: ['embedding'] },
      { name: 'qwen3:32b', capabilities: ['completion'], details: { parameter_size: '32B' } },
      { name: 'gemma3:27b', capabilities: ['completion', 'vision'], details: { parameter_size: '27B' } }
    ]
  };
  const authRes = await listOllamaCloudModels({
    apiKey: 'ollama_xxx',
    fetchImpl: async (_url, init) => {
      capturedHeaders = init?.headers;
      return new Response(JSON.stringify(mockResponse), { status: 200 });
    }
  });
  assert.equal(capturedHeaders.Authorization, 'Bearer ollama_xxx');
  assert.deepEqual(authRes.models.map((m) => m.id), ['gemma3:27b', 'qwen3:32b']);
  assert.equal(authRes.models.find((m) => m.id === 'gemma3:27b')?.vision, true);

  const publicRes = await listOllamaCloudModels({
    apiKey: '',
    fetchImpl: async (_url, init) => {
      capturedHeaders = init?.headers;
      return new Response(JSON.stringify({ models: [{ model: 'llama3.3:70b' }] }), { status: 200 });
    }
  });
  assert.equal(capturedHeaders.Authorization, undefined);
  assert.deepEqual(publicRes.models.map((m) => m.id), ['llama3.3:70b']);
  assert.equal(publicRes.note, 'public_list');
});

test('listLocalModels queries /api/tags for Ollama and /v1/models for OpenAI-compatible servers', async () => {
  const urls = [];
  const ollamaRes = await listLocalModels({
    endpoint: 'http://localhost:11434/v1',
    fetchImpl: async (url) => {
      urls.push(url);
      return new Response(JSON.stringify({ models: [{ name: 'qwen2.5-coder:7b' }] }), { status: 200 });
    }
  });
  assert.equal(urls[0], 'http://localhost:11434/api/tags');
  assert.deepEqual(ollamaRes.models.map((m) => m.id), ['qwen2.5-coder:7b']);

  const openaiRes = await listLocalModels({
    endpoint: 'http://localhost:1234/v1',
    apiKey: 'lm-key',
    fetchImpl: async (url) => {
      urls.push(url);
      return new Response(JSON.stringify({ data: [{ id: 'mistral-7b-instruct' }] }), { status: 200 });
    }
  });
  assert.equal(urls[1], 'http://localhost:1234/v1/models');
  assert.deepEqual(openaiRes.models.map((m) => m.id), ['mistral-7b-instruct']);
});

test('listMistralModels and listHuggingFaceModels parse API model lists cleanly', async () => {
  const noKeyMistral = await listMistralModels({ apiKey: '' });
  assert.equal(noKeyMistral.error, 'no_api_key');

  const mistralRes = await listMistralModels({
    apiKey: 'mst-xxx',
    fetchImpl: async () => new Response(JSON.stringify({
      data: [{ id: 'mistral-large-latest', name: 'Mistral Large' }, { id: 'codestral-latest' }]
    }), { status: 200 })
  });
  assert.deepEqual(mistralRes.models.map((m) => m.id), ['codestral-latest', 'mistral-large-latest']);

  const noKeyHf = await listHuggingFaceModels({ apiKey: '' });
  assert.equal(noKeyHf.error, 'no_api_key');

  const hfRes = await listHuggingFaceModels({
    apiKey: 'hf_123',
    fetchImpl: async () => new Response(JSON.stringify({
      data: [{ id: 'Qwen/Qwen2.5-72B-Instruct' }]
    }), { status: 200 })
  });
  assert.deepEqual(hfRes.models.map((m) => m.id), ['Qwen/Qwen2.5-72B-Instruct']);
});

test('getGeminiModelsCached and getMistralModelsCached honor TTL and force refresh', async () => {
  let fetchCount = 0;
  const mockFetch = async () => {
    fetchCount++;
    return new Response(JSON.stringify({
      models: [{ name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'] }]
    }), { status: 200 });
  };

  const fresh = { models: [{ id: 'cached-model', name: 'Cached' }], fetchedAt: Date.now() - 1000 };
  const fromCache = await getGeminiModelsCached({ apiKey: 'k', cachedCatalog: fresh, fetchImpl: mockFetch });
  assert.equal(fetchCount, 0);
  assert.deepEqual(fromCache, fresh);

  await getGeminiModelsCached({ apiKey: 'k', cachedCatalog: fresh, fetchImpl: mockFetch, force: true });
  assert.equal(fetchCount, 1);

  const stale = { models: [], fetchedAt: Date.now() - 2 * 60 * 60 * 1000 };
  await getGeminiModelsCached({ apiKey: 'k', cachedCatalog: stale, fetchImpl: mockFetch });
  assert.equal(fetchCount, 2);

  let mFetch = 0;
  const mFresh = { models: [{ id: 'mistral-small-latest', name: 'MS' }], fetchedAt: Date.now() - 500 };
  const mCache = await getMistralModelsCached({
    apiKey: 'm',
    cachedCatalog: mFresh,
    fetchImpl: async () => { mFetch++; return new Response('{}', { status: 200 }); }
  });
  assert.equal(mFetch, 0);
  assert.deepEqual(mCache, mFresh);
});
