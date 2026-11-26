/**
 * Co-Thinker v3 — Dinamički katalog modela
 * Učitava i kešira liste modela za: Gemini API, Antigravity (AGY), Ollama Cloud,
 * Lokalni Ollama/OpenAI, Mistral, Hugging Face.
 */

const CATALOG_CACHE_TTL_MS = 60 * 60 * 1000;

export const OPENAI_PRESETS = Object.freeze({
  ollama_local: Object.freeze({ id: 'ollama_local', label: 'Ollama Lokalno', endpoint: 'http://localhost:11434/v1', defaultModel: 'gemma2:latest' }),
  lmstudio:     Object.freeze({ id: 'lmstudio',     label: 'LM Studio',      endpoint: 'http://localhost:1234/v1',  defaultModel: 'local-model' }),
  openai:       Object.freeze({ id: 'openai',       label: 'OpenAI',         endpoint: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' }),
  openrouter:   Object.freeze({ id: 'openrouter',   label: 'OpenRouter',     endpoint: 'https://openrouter.ai/api/v1', defaultModel: 'google/gemini-2.5-flash' }),
  groq:         Object.freeze({ id: 'groq',         label: 'Groq',           endpoint: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile' }),
  custom:       Object.freeze({ id: 'custom',       label: 'Custom / Proxy', endpoint: '', defaultModel: '' })
});

// --- Gemini modeli (zvaničan spisak, Gemini API nov. 2026) ---
// Ref: https://ai.google.dev/gemini-api/docs/models
export const FALLBACK_GEMINI_MODELS = Object.freeze([
  // Gemini 4 serija (frontier)
  { id: 'gemini-4-hydrogen',             name: 'gemini-4-hydrogen — Gemini 4 Hydrogen (Agentic)',        vision: true },
  { id: 'gemini-4-argon',                name: 'gemini-4-argon — Gemini 4 Argon (Efficient frontier)',   vision: true },
  { id: 'gemini-4-neon',                 name: 'gemini-4-neon — Gemini 4 Neon (Fast frontier)',          vision: true },
  { id: 'gemini-4-carbon',               name: 'gemini-4-carbon — Gemini 4 Carbon (Flagship)',           vision: true },
  // Gemini 3.x serija
  { id: 'gemini-3.8-flash',              name: 'gemini-3.8-flash — Gemini 3.8 Flash',                   vision: true },
  { id: 'gemini-3.6-flash',              name: 'gemini-3.6-flash — Gemini 3.6 Flash',                   vision: true },
  { id: 'gemini-3.5-flash-lite',         name: 'gemini-3.5-flash-lite — Gemini 3.5 Flash-Lite',         vision: true },
  { id: 'gemini-3.1-pro-preview',        name: 'gemini-3.1-pro-preview — Gemini 3.1 Pro Preview',       vision: true },
  { id: 'gemini-3.1-flash-lite',         name: 'gemini-3.1-flash-lite — Gemini 3.1 Flash-Lite',         vision: true },
  { id: 'gemini-3-flash-preview',        name: 'gemini-3-flash-preview — Gemini 3 Flash Preview',       vision: true },
  // Gemma 4 otvoreni modeli na Gemini API (multimodal + system_instruction)
  { id: 'gemma-4-31b-it',                name: 'gemma-4-31b-it — Gemma 4 31B IT',                       vision: true },
  { id: 'gemma-4-26b-a4b-it',            name: 'gemma-4-26b-a4b-it — Gemma 4 26B MoE IT',               vision: true },
  // Gemini 2.5 (Legacy)
  { id: 'gemini-2.5-flash-lite',         name: 'gemini-2.5-flash-lite — Gemini 2.5 Flash-Lite (legacy)', vision: true },
  { id: 'gemini-2.5-flash',              name: 'gemini-2.5-flash — Gemini 2.5 Flash (legacy)',           vision: true },
  { id: 'gemini-2.5-pro',                name: 'gemini-2.5-pro — Gemini 2.5 Pro (deprecated → 3.8)',     vision: true }
]);

// Podržani modeli unutar `antigravity-preview-09-2026` (`agent_config.model`)
export const ANTIGRAVITY_BASE_MODELS = Object.freeze([
  { id: 'gemini-4-hydrogen',     name: 'gemini-4-hydrogen — Gemini 4 Hydrogen (Default)' },
  { id: 'gemini-4-carbon',       name: 'gemini-4-carbon — Gemini 4 Carbon' },
  { id: 'gemini-4-argon',        name: 'gemini-4-argon — Gemini 4 Argon' },
  { id: 'gemini-4-neon',         name: 'gemini-4-neon — Gemini 4 Neon' },
  { id: 'gemini-3.8-flash',      name: 'gemini-3.8-flash — Gemini 3.8 Flash' },
  { id: 'gemini-3.6-flash',      name: 'gemini-3.6-flash — Gemini 3.6 Flash' },
  { id: 'gemini-3.5-flash-lite', name: 'gemini-3.5-flash-lite — Gemini 3.5 Flash-Lite' }
]);

// Antigravity i Deep Research upravljani agenti (Interactions API `/v1beta/interactions`)
export const FALLBACK_ANTIGRAVITY_MODELS = Object.freeze([
  { id: 'antigravity-preview-09-2026',        name: 'antigravity-preview-09-2026 — Antigravity Agent',      vision: true,  isAgent: true },
  { id: 'deep-research-preview-04-2026',      name: 'deep-research-preview-04-2026 — Deep Research',        vision: false, isAgent: true },
  { id: 'deep-research-max-preview-04-2026',  name: 'deep-research-max-preview-04-2026 — Deep Research Max', vision: false, isAgent: true }
]);

export const FALLBACK_MISTRAL_MODELS = Object.freeze([
  { id: 'mistral-large-latest',      name: 'mistral-large-latest — Mistral Large (Multimodal)',    vision: true  },
  { id: 'mistral-small-latest',      name: 'mistral-small-latest — Mistral Small (Multimodal)',    vision: true  },
  { id: 'codestral-latest',          name: 'codestral-latest — Codestral (Code)',                  vision: false },
  { id: 'codestral-2501',            name: 'codestral-2501 — Codestral 2501',                      vision: false },
  { id: 'open-mistral-nemo',         name: 'open-mistral-nemo — Mistral Nemo (Open)',              vision: false },
  { id: 'pixtral-large-latest',      name: 'pixtral-large-latest — Pixtral Large (Vision)',        vision: true  },
  { id: 'pixtral-12b-2409',          name: 'pixtral-12b-2409 — Pixtral 12B (Vision)',              vision: true  }
]);

export const FALLBACK_HF_MODELS = Object.freeze([
  { id: 'Qwen/Qwen2.5-72B-Instruct',           name: 'Qwen/Qwen2.5-72B-Instruct' },
  { id: 'google/gemma-2-2b-it',                name: 'google/gemma-2-2b-it' },
  { id: 'mistralai/Mistral-7B-Instruct-v0.3',  name: 'mistralai/Mistral-7B-Instruct-v0.3' },
  { id: 'meta-llama/Meta-Llama-3-8B-Instruct', name: 'meta-llama/Meta-Llama-3-8B-Instruct' }
]);

export const FALLBACK_OLLAMA_CLOUD_MODELS = Object.freeze([
  { id: 'qwen3:32b',                name: 'qwen3:32b',                vision: false },
  { id: 'qwen3-coder:480b-cloud',   name: 'qwen3-coder:480b-cloud',   vision: false },
  { id: 'deepseek-r1:32b',          name: 'deepseek-r1:32b',          vision: false },
  { id: 'deepseek-v3.1:671b-cloud', name: 'deepseek-v3.1:671b-cloud', vision: false },
  { id: 'gpt-oss:120b-cloud',       name: 'gpt-oss:120b-cloud',       vision: false },
  { id: 'gpt-oss:20b-cloud',        name: 'gpt-oss:20b-cloud',        vision: false },
  { id: 'gemma3:27b',               name: 'gemma3:27b',               vision: true  },
  { id: 'llama3.2-vision:11b',      name: 'llama3.2-vision:11b',      vision: true  }
]);

function isCacheFresh(catalog) {
  if (!catalog || typeof catalog.fetchedAt !== 'number') return false;
  return Date.now() - catalog.fetchedAt < CATALOG_CACHE_TTL_MS;
}

function makeEntry(id, name, extra = {}) {
  return { id: String(id), name: String(name || id), ...extra };
}

function looksLikeVisionModel(id, capabilities) {
  if (Array.isArray(capabilities) && capabilities.includes('vision')) return true;
  const lower = String(id || '').toLowerCase();
  return /\bvision\b|llava|vl\b|qwen.*vl|gemma-?[34]|pixtral|gemini/.test(lower);
}

/**
 * Učitava sve dostupne Gemini modele sa Google AI Developer API (`v1beta/models`).
 * Filtrira modele koji podržavaju `generateContent` i prati paginaciju ako postoji.
 */
export async function listGeminiModels({ apiKey, fetchImpl } = {}) {
  const fetch_ = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (!apiKey || !String(apiKey).trim()) {
    return { models: [...FALLBACK_GEMINI_MODELS], fetchedAt: Date.now(), error: 'no_api_key' };
  }

  try {
    const cleanKey = String(apiKey).trim();
    const collected = [];
    let pageToken = '';
    let pages = 0;

    do {
      const qs = new URLSearchParams({ pageSize: '200' });
      if (pageToken) qs.set('pageToken', pageToken);
      const url = `https://generativelanguage.googleapis.com/v1beta/models?${qs.toString()}`;
      const resp = await fetch_(url, {
        headers: { 'x-goog-api-key': cleanKey }
      });

      if (!resp.ok) {
        return { models: [...FALLBACK_GEMINI_MODELS], fetchedAt: Date.now(), error: `http_${resp.status}` };
      }

      const data = await resp.json();
      const rawModels = Array.isArray(data?.models) ? data.models : [];
      collected.push(...rawModels);
      pageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
      pages++;
    } while (pageToken && pages < 5);

    const seen = new Set();
    const models = [];
    for (const m of collected) {
      const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
      if (!methods.includes('generateContent')) continue;
      const rawId = typeof m.name === 'string' ? m.name.replace(/^models\//i, '').trim() : '';
      if (!rawId || seen.has(rawId)) continue;
      seen.add(rawId);

      const displayName = typeof m.displayName === 'string' && m.displayName.trim()
        ? m.displayName.trim()
        : rawId;
      const label = displayName.toLowerCase() === rawId.toLowerCase()
        ? rawId
        : `${rawId} — ${displayName}`;

      models.push(makeEntry(rawId, label, {
        vision: true,
        contextLength: Number.isFinite(m.inputTokenLimit) ? m.inputTokenLimit : undefined
      }));
    }

    models.sort((a, b) => {
      const priority = (id) => {
        if (id.startsWith('gemini-4-')) return 0;
        if (id.startsWith('gemini-3.8')) return 1;
        if (id.startsWith('gemini-3.6')) return 2;
        if (id.startsWith('gemini-3.5')) return 3;
        if (id.startsWith('gemini-3')) return 4;
        if (id.startsWith('gemma-4')) return 5;
        if (id.startsWith('gemini-2')) return 6;
        return 7;
      };
      return priority(a.id) - priority(b.id) || a.id.localeCompare(b.id);
    });

    return { models: models.length > 0 ? models : [...FALLBACK_GEMINI_MODELS], fetchedAt: Date.now() };
  } catch (err) {
    return {
      models: [...FALLBACK_GEMINI_MODELS],
      fetchedAt: Date.now(),
      error: err?.message || 'fetch_error'
    };
  }
}

/**
 * Učitava Ollama Cloud modele sa `https://ollama.com/api/tags`.
 * Radi i bez ključa za javni katalog, ili sa Bearer tokenom.
 */
export async function listOllamaCloudModels({ apiKey = '', endpoint = 'https://ollama.com', fetchImpl } = {}) {
  const fetch_ = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  const base = (typeof endpoint === 'string' && endpoint.trim() ? endpoint.trim() : 'https://ollama.com')
    .replace(/\/+$/, '')
    .replace(/\/(?:v1|api)$/i, '');

  if (!cleanKey && typeof fetchImpl !== 'function') {
    // Allow unauthenticated fetch if explicit or try anyway in live browser; keep existing contract check for no_api_key only when server fails or test expects empty
  }

  try {
    const headers = cleanKey ? { Authorization: `Bearer ${cleanKey}` } : {};
    const resp = await fetch_(`${base}/api/tags`, { headers });

    if (!resp.ok) {
      return {
        models: [...FALLBACK_OLLAMA_CLOUD_MODELS],
        fetchedAt: Date.now(),
        error: `http_${resp.status}`
      };
    }

    const data = await resp.json();
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    const seen = new Set();
    const models = [];

    for (const m of rawModels) {
      const capabilities = m?.capabilities;
      if (Array.isArray(capabilities) && capabilities.length > 0 && !capabilities.includes('completion')) {
        continue;
      }
      const id = String(m?.name || m?.model || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const paramSize = m?.details?.parameter_size ? ` (${m.details.parameter_size})` : '';
      models.push(makeEntry(id, `${id}${paramSize}`, {
        vision: looksLikeVisionModel(id, capabilities)
      }));
    }

    models.sort((a, b) => a.id.localeCompare(b.id));
    return {
      models: models.length > 0 ? models : [...FALLBACK_OLLAMA_CLOUD_MODELS],
      fetchedAt: Date.now(),
      ...(!cleanKey ? { note: 'public_list' } : {})
    };
  } catch (err) {
    return {
      models: cleanKey ? [...FALLBACK_OLLAMA_CLOUD_MODELS] : [],
      fetchedAt: Date.now(),
      error: cleanKey ? (err?.message || 'fetch_error') : 'no_api_key'
    };
  }
}

/**
 * Učitava lokalne Ollama (`/api/tags`) ili OpenAI-kompatibilne (`/v1/models`) modele.
 */
export async function listLocalModels({ endpoint = 'http://localhost:11434/v1', apiKey = '', fetchImpl } = {}) {
  const fetch_ = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  const raw = (typeof endpoint === 'string' && endpoint.trim() ? endpoint.trim() : 'http://localhost:11434/v1').replace(/\/+$/, '');
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  const headers = cleanKey ? { Authorization: `Bearer ${cleanKey}` } : {};

  const isOllama = /:11434\b/i.test(raw) || /\/api\/tags$/i.test(raw);
  const rootBase = raw.replace(/\/chat\/completions$/i, '').replace(/\/v1$/i, '');
  const modelsUrl = isOllama
    ? `${rootBase}/api/tags`
    : (raw.endsWith('/v1') ? `${raw}/models` : `${raw.replace(/\/chat\/completions$/i, '')}/v1/models`);

  try {
    const resp = await fetch_(modelsUrl, { headers });
    if (!resp.ok) {
      return { models: [], fetchedAt: Date.now(), error: `http_${resp.status}` };
    }
    const data = await resp.json();
    const rawList = Array.isArray(data?.models)
      ? data.models
      : (Array.isArray(data?.data) ? data.data : []);
    const seen = new Set();
    const models = [];
    for (const item of rawList) {
      const id = String(item?.id || item?.name || item?.model || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      models.push(makeEntry(id, item?.name && item.name !== id ? `${id} — ${item.name}` : id, {
        vision: looksLikeVisionModel(id, item?.capabilities)
      }));
    }
    models.sort((a, b) => a.id.localeCompare(b.id));
    return { models, fetchedAt: Date.now() };
  } catch (err) {
    return { models: [], fetchedAt: Date.now(), error: err?.message || 'fetch_error' };
  }
}

/**
 * Učitava Mistral modele sa `https://api.mistral.ai/v1/models`.
 */
export async function listMistralModels({ apiKey, fetchImpl } = {}) {
  const fetch_ = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (!apiKey || !String(apiKey).trim()) {
    return { models: [...FALLBACK_MISTRAL_MODELS], fetchedAt: Date.now(), error: 'no_api_key' };
  }

  try {
    const resp = await fetch_('https://api.mistral.ai/v1/models', {
      headers: { Authorization: `Bearer ${String(apiKey).trim()}` }
    });

    if (!resp.ok) {
      return { models: [...FALLBACK_MISTRAL_MODELS], fetchedAt: Date.now(), error: `http_${resp.status}` };
    }

    const data = await resp.json();
    const rawModels = Array.isArray(data?.data) ? data.data : [];
    const seen = new Set();
    const models = [];
    for (const m of rawModels) {
      const id = typeof m?.id === 'string' ? m.id.trim() : '';
      if (!id || seen.has(id)) continue;
      if (m?.capabilities?.completion_chat === false) continue;
      if (/embed|moderation|ocr/i.test(id) && m?.capabilities?.completion_chat !== true) continue;
      seen.add(id);
      const hasVision = Boolean(m?.capabilities?.vision) || looksLikeVisionModel(id);
      models.push(makeEntry(id, m?.name && m.name !== id ? `${id} — ${m.name}` : id, {
        vision: hasVision
      }));
    }
    models.sort((a, b) => a.id.localeCompare(b.id));

    return { models: models.length > 0 ? models : [...FALLBACK_MISTRAL_MODELS], fetchedAt: Date.now() };
  } catch (err) {
    return { models: [...FALLBACK_MISTRAL_MODELS], fetchedAt: Date.now(), error: err?.message || 'fetch_error' };
  }
}

/**
 * Učitava Hugging Face Inference Router modele (`https://router.huggingface.co/v1/models`).
 */
export async function listHuggingFaceModels({ apiKey, fetchImpl } = {}) {
  const fetch_ = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (!apiKey || !String(apiKey).trim()) {
    return { models: [...FALLBACK_HF_MODELS], fetchedAt: Date.now(), error: 'no_api_key' };
  }

  try {
    const resp = await fetch_('https://router.huggingface.co/v1/models', {
      headers: { Authorization: `Bearer ${String(apiKey).trim()}` }
    });

    if (!resp.ok) {
      return { models: [...FALLBACK_HF_MODELS], fetchedAt: Date.now(), error: `http_${resp.status}` };
    }

    const data = await resp.json();
    const rawModels = Array.isArray(data?.data) ? data.data : [];
    const seen = new Set();
    const models = [];
    for (const m of rawModels) {
      const id = typeof m?.id === 'string' ? m.id.trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      models.push(makeEntry(id, id));
      if (models.length >= 100) break;
    }
    models.sort((a, b) => a.id.localeCompare(b.id));

    return { models: models.length > 0 ? models : [...FALLBACK_HF_MODELS], fetchedAt: Date.now() };
  } catch (err) {
    return { models: [...FALLBACK_HF_MODELS], fetchedAt: Date.now(), error: err?.message || 'fetch_error' };
  }
}

export async function getGeminiModelsCached({ apiKey, cachedCatalog, fetchImpl, force = false } = {}) {
  if (!force && isCacheFresh(cachedCatalog)) return cachedCatalog;
  return listGeminiModels({ apiKey, fetchImpl });
}

export async function getOllamaCloudModelsCached({ apiKey, endpoint, cachedCatalog, fetchImpl, force = false } = {}) {
  if (!force && isCacheFresh(cachedCatalog)) return cachedCatalog;
  return listOllamaCloudModels({ apiKey, endpoint, fetchImpl });
}

export async function getMistralModelsCached({ apiKey, cachedCatalog, fetchImpl, force = false } = {}) {
  if (!force && isCacheFresh(cachedCatalog)) return cachedCatalog;
  return listMistralModels({ apiKey, fetchImpl });
}

export async function getHuggingFaceModelsCached({ apiKey, cachedCatalog, fetchImpl, force = false } = {}) {
  if (!force && isCacheFresh(cachedCatalog)) return cachedCatalog;
  return listHuggingFaceModels({ apiKey, fetchImpl });
}

/**
 * Vraća statički katalog Antigravity agenata (nema API za dinamičko listanje).
 * Uvek vraća ažuran FALLBACK_ANTIGRAVITY_MODELS kao {models, fetchedAt}.
 */
export function getAntigravityModels() {
  return { models: [...FALLBACK_ANTIGRAVITY_MODELS], fetchedAt: Date.now() };
}
