/**
 * Co-Thinker v2 — AI provajderi (Gemini 4 REST + SSE, OpenAI/Ollama, Hugging Face, Chrome Built-in AI, Offline),
 * podrška za Vision (multimodalne slike) i precizna dijagnostika grešaka.
 */

import { MENTAL_MODELS, buildSystemPrompt } from './models.js';

const DEFAULT_TIMEOUT_MS = 45000;
const MAX_STREAM_DURATION_MS = 300000;
const MAX_HISTORY_TURNS = 10;
const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const DEFAULT_OPENAI_ENDPOINT = 'http://localhost:11434/v1';
const DEFAULT_OPENAI_MODEL = 'gemma2:latest';
const DEFAULT_HF_MODEL = 'google/gemma-2-2b-it';
const HF_CHAT_COMPLETIONS_URL = 'https://router.huggingface.co/hf-inference/v1/chat/completions';

export const OLLAMA_CLOUD_ENDPOINT = 'https://ollama.com/v1';
export const OLLAMA_CLOUD_TAGS_URL = 'https://ollama.com/api/tags';
export const OLLAMA_CLOUD_MODELS = Object.freeze([
  'gemma4:31b',
  'deepseek-v4.1-flash',
  'minimax-m3',
  'deepseek-v3.1:671b-cloud',
  'gpt-oss:20b'
]);

const RETRYABLE_FALLBACK_ERRORS = new Set(['rate_limited', 'timeout', 'network_error', 'server_error']);
const VISION_PROVIDERS = new Set(['gemini', 'openai_compatible', 'ollama_cloud']);

export const GEMINI_MODELS = Object.freeze([
  Object.freeze({
    id: 'gemini-4-hydrogen',
    label: 'gemini-4-hydrogen (Podrazumevani — brz i uravnotežen)',
    tier: 'free'
  }),
  Object.freeze({
    id: 'gemini-4-argon',
    label: 'gemini-4-argon (Efikasno rezonovanje i kodiranje)',
    tier: 'free'
  }),
  Object.freeze({
    id: 'gemini-4-neon',
    label: 'gemini-4-neon (Napredni zadaci, Paid tier)',
    tier: 'paid'
  }),
  Object.freeze({
    id: 'gemini-4-carbon',
    label: 'gemini-4-carbon (Najdublja analiza)',
    tier: 'paid'
  }),
  Object.freeze({
    id: 'gemini-3.5-flash-lite',
    label: 'gemini-3.5-flash-lite (Ultra-brz za lake zadatke)',
    tier: 'free'
  }),
  Object.freeze({
    id: 'gemini-3.1-flash-lite',
    label: 'gemini-3.1-flash-lite (Legacy brzi model)',
    tier: 'legacy',
    isLegacy: true
  })
]);

/**
 * Vraća true samo za provajdere koji u ovoj implementaciji podržavaju vizuelni unos (screenshot).
 */
export function supportsVision(provider) {
  if (typeof provider !== 'string' || !provider.trim()) {
    return false;
  }
  return VISION_PROVIDERS.has(resolveProviderName(provider));
}

function resolveProviderName(rawProvider) {
  if (typeof rawProvider !== 'string' || !rawProvider.trim()) {
    return 'gemini';
  }
  const trimmed = rawProvider.trim();
  return trimmed === 'colab' ? 'openai_compatible' : trimmed;
}

function resolveGeminiModel(settings) {
  const raw = typeof settings?.geminiModel === 'string' ? settings.geminiModel.trim() : '';
  if (!raw) return DEFAULT_GEMINI_MODEL;
  if (raw === 'custom') {
    const custom = typeof settings?.geminiCustomModel === 'string'
      ? settings.geminiCustomModel.trim().replace(/^models\//i, '')
      : '';
    return custom || DEFAULT_GEMINI_MODEL;
  }
  return raw.replace(/^models\//i, '') || DEFAULT_GEMINI_MODEL;
}

function isGemini4OrLite35(modelId) {
  const id = String(modelId || '').toLowerCase();
  return id.startsWith('gemini-4-') || id === 'gemini-3.5-flash-lite';
}

function mapHistoryRole(rawRole, assistantRole) {
  return (rawRole === 'assistant' || rawRole === 'ai' || rawRole === 'model')
    ? assistantRole
    : 'user';
}

function parseScreenshotPayload(screenshot) {
  if (!screenshot || typeof screenshot !== 'object') return null;
  const raw = typeof screenshot.dataUrl === 'string' ? screenshot.dataUrl.trim() : '';
  if (!raw) return null;

  const mimeType = (typeof screenshot.mimeType === 'string' && screenshot.mimeType.trim()) || null;
  if (/^data:/i.test(raw)) {
    const match = /^data:([^;]+);base64,(.*)$/is.exec(raw);
    const data = match?.[2]?.trim() || '';
    return data ? { mimeType: mimeType || match[1] || 'image/jpeg', data, dataUrl: raw } : null;
  }

  const resolvedMime = mimeType || 'image/jpeg';
  return { mimeType: resolvedMime, data: raw, dataUrl: `data:${resolvedMime};base64,${raw}` };
}

function hasScreenshotContext(context) {
  return Boolean(parseScreenshotPayload(context?.screenshot));
}

function resolveActiveModel(model) {
  return (model && typeof model === 'object') ? model : MENTAL_MODELS.Coworker;
}

/**
 * Generiše deterministički offline odgovor kada je izabran offline režim.
 */
export function buildDeterministicResponse(userMessage, model, context = {}) {
  const activeModel = resolveActiveModel(model);
  const rawMsg = String(userMessage ?? '').trim();
  const truncated = rawMsg.length > 90 ? `${rawMsg.slice(0, 90)}…` : rawMsg;
  const pageNote = context?.pageContext?.title || context?.pageContext?.url
    ? `\n*Zakačena stranica:* ${context.pageContext.title || context.pageContext.url}\n`
    : '';

  if (activeModel.key === 'PromptArchitect') {
    return [
      `### 🎯 Prompt Architect (Offline šablon)`,
      pageNote,
      '```markdown',
      '## Uloga i cilj',
      `Specijalizovani AI agent za zadatak: ${truncated || 'definisanje i izvršenje zadatka'}`,
      '',
      '## Kontekst i činjenice',
      '- Osloni se isključivo na proverene informacije iz radnog prostora i aktivne stranice.',
      '',
      '## Ograničenja i pravila',
      '- Ne pretpostavljaj nepostojeće API-je ni fajlove; prijavi blokade odmah.',
      '',
      '## Koraci',
      '1. Analiziraj ulazne podatke i pronađi relevantna mesta.',
      '2. Predloži i primeni minimalnu, čistu izmenu.',
      '',
      '## Kriterijumi verifikacije (Definition of Done)',
      '- Svi relevantni testovi i provere sintakse prolaze bez grešaka.',
      '```',
      '',
      '*Savet:* Povežite AI provajdera u podešavanjima (npr. `gemini-4-hydrogen`) za prilagođeno generisanje i reviziju prompta.'
    ].join('\n');
  }

  if (activeModel.key === 'Coworker' || activeModel.name?.includes('Coworker') || activeModel.name?.includes('Kiza Worker')) {
    return [
      `### 🤝 Kiza Worker Rešenje`,
      pageNote,
      `Analiziram vaš zahtev u radnom kontekstu:`,
      `> *"${truncated}"*`,
      '',
      `**Ključne tačke i akcioni plan:**`,
      `1. **Definisanje cilja:** Izolovan je ključni zadatak i željeni rezultat.`,
      `2. **Strukturirani pristup:** Razdvajanje problema na neposredne korake (analiza, implementacija, verifikacija).`,
      `3. **Preporučeni sledeći korak:** Fokusirajte se na eliminaciju glavne blokade.`,
      '',
      `*Savet:* Povežite API ključ u podešavanjima (⚙️) za puni pristup modelima poput \`gemini-4-hydrogen\`.`
    ].join('\n');
  }

  const questions = Array.isArray(activeModel.questions) ? activeModel.questions : [];
  return [
    `### 💡 Kiza Worker Uvid: **${activeModel.name || activeModel.key}** ${activeModel.emoji || '💡'}`,
    pageNote,
    `Primena okvira **${activeModel.purpose || ''}** na vašu situaciju:`,
    '',
    `> *"${truncated}"*`,
    '',
    `**Ključna sokratska pitanja:**`,
    questions.map((q) => `- ${q}`).join('\n'),
    '',
    `**Sinteza:** Kroz prizmu modela *${activeModel.name || activeModel.key}*, od presudnog značaja je razdvojiti proverljive činjenice od navika i identifikovati tačku najveće poluge.`,
    '',
    `👉 *Kako biste odgovorili na ova pitanja u svetlu vašeg trenutnog zadatka?*`
  ].join('\n');
}

/**
 * Parsira potpune SSE događaje (`data: ...` razdvojene praznom linijom) i vraća nepotpun ostatak bafera.
 */
export function parseSseLines(buffer, onEvent) {
  if (typeof buffer !== 'string' || !buffer) return '';

  const separatorRegex = /\r?\n\r?\n/g;
  let lastIndex = 0;
  let match;

  while ((match = separatorRegex.exec(buffer)) !== null) {
    const rawEvent = buffer.slice(lastIndex, match.index);
    lastIndex = match.index + match[0].length;
    if (!rawEvent.trim()) continue;

    const dataLines = [];
    for (const line of rawEvent.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        const value = line.slice(5);
        dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
      }
    }

    if (dataLines.length > 0 && typeof onEvent === 'function') {
      onEvent(dataLines.join('\n'));
    }
  }

  return buffer.slice(lastIndex);
}

function makeErrorResult({ errorCode, errorMessage, status, provider, model, startedAt }) {
  const result = {
    ok: false,
    errorCode,
    errorMessage,
    provider,
    model,
    latencyMs: Math.max(0, Date.now() - startedAt),
    isOfflineFallback: false
  };
  if (Number.isFinite(status)) {
    result.status = status;
  }
  return result;
}

function makeSuccessResult({ text, provider, model, startedAt, isOfflineFallback = false, visionSkippedWarning = false, usage = null }) {
  const result = {
    ok: true,
    text,
    provider,
    model,
    latencyMs: Math.max(0, Date.now() - startedAt),
    isOfflineFallback
  };
  if (visionSkippedWarning) {
    result.visionSkippedWarning = true;
  }
  if (usage) {
    result.usage = usage;
  }
  return result;
}

function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const input = Number(raw.inputTokens ?? raw.promptTokenCount ?? raw.prompt_tokens);
  const output = Number(raw.outputTokens ?? raw.candidatesTokenCount ?? raw.completion_tokens);
  const total = Number(raw.totalTokens ?? raw.totalTokenCount ?? raw.total_tokens);
  const hasIn = Number.isFinite(input) && input >= 0;
  const hasOut = Number.isFinite(output) && output >= 0;
  const hasTot = Number.isFinite(total) && total >= 0;
  if (!hasIn && !hasOut && !hasTot) return null;
  const inVal = hasIn ? input : 0;
  const outVal = hasOut ? output : 0;
  return {
    inputTokens: inVal,
    outputTokens: outVal,
    totalTokens: hasTot ? total : (inVal + outVal)
  };
}

function extractErrorDetail(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return '';
  const trimmed = rawText.trim();
  try {
    const parsed = JSON.parse(trimmed);
    const msg = parsed?.error?.message || parsed?.message || (typeof parsed?.error === 'string' ? parsed.error : '');
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim().slice(0, 240);
    }
  } catch {
    // Nije JSON — koristi skraćen sirov tekst
  }
  return trimmed.slice(0, 240);
}

function buildHttpError({ status, rawText, provider, model, startedAt }) {
  const detail = extractErrorDetail(rawText);
  const suffix = detail ? `: ${detail}` : '.';

  const statusRules = {
    400: ['bad_request', `Neispravan zahtev ili API ključ (400)${suffix}`],
    401: ['unauthorized', `Nevažeći API ključ ili nedovoljne dozvole (401)${detail ? `: ${detail}` : '. Proverite API ključ u podešavanjima.'}`],
    403: ['forbidden', `Nevažeći API ključ ili nedovoljne dozvole (403)${detail ? `: ${detail}` : '. Proverite dozvole za API ključ u podešavanjima.'}`],
    404: ['model_not_found', `Model ili endpoint nije pronađen (404)${detail ? `: ${detail}` : '. Proverite naziv modela i URL endpointa.'}`],
    429: ['rate_limited', `Prekoračen limit zahteva / kvota (429)${detail ? `: ${detail}` : '. Sačekajte malo i pokušajte ponovo.'}`]
  };

  if (statusRules[status]) {
    const [errorCode, errorMessage] = statusRules[status];
    return makeErrorResult({ errorCode, errorMessage, status, provider, model, startedAt });
  }
  if (status >= 500) {
    return makeErrorResult({
      errorCode: 'server_error',
      errorMessage: `Privremena greška AI servera (${status})${suffix}`,
      status,
      provider,
      model,
      startedAt
    });
  }
  return makeErrorResult({
    errorCode: 'http_error',
    errorMessage: `Greška servera (${status})${suffix}`,
    status,
    provider,
    model,
    startedAt
  });
}

function buildCaughtError({ err, abortReason, callerSignal, provider, model, endpoint, startedAt }) {
  if (abortReason === 'user_abort' || callerSignal?.aborted) {
    return makeErrorResult({
      errorCode: 'aborted',
      errorMessage: 'Zahtev je prekinut od strane korisnika.',
      provider,
      model,
      startedAt
    });
  }
  if (abortReason === 'timeout' || err?.name === 'TimeoutError') {
    return makeErrorResult({
      errorCode: 'timeout',
      errorMessage: 'Isteklo je vreme čekanja na odgovor servera (timeout). Proverite mrežu ili pokušajte ponovo.',
      provider,
      model,
      startedAt
    });
  }
  if (err?.name === 'AbortError') {
    return makeErrorResult({
      errorCode: 'aborted',
      errorMessage: 'Zahtev je prekinut.',
      provider,
      model,
      startedAt
    });
  }

  const detail = err?.message ? ` (${err.message})` : '';
  const errorMessage = provider === 'openai_compatible'
    ? `Mrežna ili CORS greška pri povezivanju sa ${endpoint || DEFAULT_OPENAI_ENDPOINT}. Proverite da li server radi i da li je podešen CORS (npr. OLLAMA_ORIGINS="*").${detail}`
    : `Mrežna ili CORS greška pri komunikaciji sa servisom. Proverite internet konekciju ili dozvole.${detail}`;

  return makeErrorResult({ errorCode: 'network_error', errorMessage, provider, model, startedAt });
}

function createRequestScope(callerSignal, timeoutMs) {
  const controller = new AbortController();
  const effectiveTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  const maxTotalMs = Math.max(effectiveTimeoutMs * 6, MAX_STREAM_DURATION_MS);

  let abortReason = null;
  let inactivityTimer = null;
  let maxTimer = null;

  const onCallerAbort = () => {
    abortReason = 'user_abort';
    controller.abort(callerSignal.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      abortReason = 'user_abort';
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const resetTimer = () => {
    if (inactivityTimer !== null) clearTimeout(inactivityTimer);
    if (controller.signal.aborted) return;
    inactivityTimer = setTimeout(() => {
      abortReason = 'timeout';
      controller.abort(new Error('Request inactivity timeout'));
    }, effectiveTimeoutMs);
  };

  if (!controller.signal.aborted) {
    resetTimer();
    maxTimer = setTimeout(() => {
      abortReason = 'timeout';
      controller.abort(new Error('Request max duration timeout'));
    }, maxTotalMs);
  }

  const cleanup = () => {
    if (inactivityTimer !== null) {
      clearTimeout(inactivityTimer);
      inactivityTimer = null;
    }
    if (maxTimer !== null) {
      clearTimeout(maxTimer);
      maxTimer = null;
    }
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  };

  return {
    signal: controller.signal,
    resetTimer,
    getAbortReason: () => abortReason,
    cleanup
  };
}

function createAbortError() {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function raceWithSignal(promise, signal, onAbortAction) {
  const safePromise = Promise.resolve(promise);
  if (!signal) return safePromise;
  if (signal.aborted) {
    safePromise.catch(() => {});
    onAbortAction?.();
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      safePromise.catch(() => {});
      onAbortAction?.();
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    safePromise.then(
      (val) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function readTextStream({ body, signal, resetTimer, onChunkText }) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  const cancelReader = () => { reader.cancel().catch(() => {}); };

  try {
    while (true) {
      if (signal?.aborted) {
        cancelReader();
        throw createAbortError();
      }
      const { value, done } = await raceWithSignal(reader.read(), signal, cancelReader);
      if (done) break;
      resetTimer();
      const textChunk = typeof value === 'string'
        ? value
        : decoder.decode(value, { stream: true });
      if (textChunk) {
        onChunkText(textChunk);
      }
    }
    const tail = decoder.decode();
    if (tail) {
      onChunkText(tail);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignoriši ako je čitač već oslobođen
    }
  }
}

function tryParseJson(str) {
  try {
    return { ok: true, value: JSON.parse(str) };
  } catch {
    return { ok: false, value: null };
  }
}

async function consumeSseResponse({
  res,
  signal,
  resetTimer,
  extractDelta,
  extractJsonFallback,
  extractUsage = null,
  onToken,
  provider,
  model,
  startedAt,
  visionSkippedWarning = false,
  emptyMessage
}) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    return consumeJsonResponse({
      res,
      extractText: extractJsonFallback,
      extractUsage,
      provider,
      model,
      startedAt,
      visionSkippedWarning,
      emptyMessage,
      onToken
    });
  }

  let sseBuffer = '';
  let rawCollected = '';
  let fullText = '';
  let sawSseEvent = false;
  let apiError = null;
  let usage = null;

  const processEventData = (dataStr) => {
    if (!dataStr) return;
    sawSseEvent = true;
    if (dataStr === '[DONE]') return;

    const parsed = tryParseJson(dataStr);
    const items = parsed.ok
      ? [parsed.value]
      : dataStr.split(/\r?\n/).map(tryParseJson).filter((p) => p.ok).map((p) => p.value);

    for (const item of items) {
      if (item?.error) {
        apiError = item.error;
        return;
      }
      if (typeof extractUsage === 'function') {
        const nextUsage = normalizeUsage(extractUsage(item));
        if (nextUsage) usage = nextUsage;
      }
      const rawDelta = extractDelta(item);
      const delta = typeof rawDelta === 'string' ? rawDelta : String(rawDelta ?? '');
      if (delta) {
        fullText += delta;
        if (typeof onToken === 'function') {
          onToken(fullText);
        }
      }
    }
  };

  await readTextStream({
    body: res.body,
    signal,
    resetTimer,
    onChunkText: (chunk) => {
      rawCollected += chunk;
      sseBuffer += chunk;
      sseBuffer = parseSseLines(sseBuffer, processEventData);
    }
  });

  if (sseBuffer.trim()) {
    parseSseLines(`${sseBuffer}\n\n`, processEventData);
  }

  const isCommentOrMetadataOnlySse = !sawSseEvent && rawCollected.trim().length > 0 && rawCollected
    .split(/\r?\n/)
    .every((line) => !line.trim() || /^(?:data:|event:|id:|retry:|:)/.test(line));

  if (isCommentOrMetadataOnlySse) {
    sawSseEvent = true;
  }

  if (!sawSseEvent && rawCollected.trim()) {
    const parsed = tryParseJson(rawCollected.trim());
    if (!parsed.ok) {
      return makeErrorResult({
        errorCode: 'invalid_response',
        errorMessage: 'Neispravan SSE/JSON odgovor od servera.',
        status: 200,
        provider,
        model,
        startedAt
      });
    }
    if (parsed.value?.error) {
      apiError = parsed.value.error;
    } else {
      if (typeof extractUsage === 'function') {
        usage = normalizeUsage(extractUsage(parsed.value)) || usage;
      }
      const rawFallback = extractJsonFallback(parsed.value);
      fullText = typeof rawFallback === 'string' ? rawFallback : String(rawFallback ?? '');
      if (fullText && typeof onToken === 'function') {
        onToken(fullText);
      }
    }
  }

  if (apiError) {
    return buildHttpError({
      status: Number(apiError.code) || 500,
      rawText: JSON.stringify({ error: apiError }),
      provider,
      model,
      startedAt
    });
  }

  if (!fullText.trim()) {
    return makeErrorResult({
      errorCode: 'empty_response',
      errorMessage: emptyMessage,
      status: 200,
      provider,
      model,
      startedAt
    });
  }

  return makeSuccessResult({ text: fullText, provider, model, startedAt, visionSkippedWarning, usage });
}

async function consumeJsonResponse({
  res,
  extractText,
  extractUsage = null,
  provider,
  model,
  startedAt,
  visionSkippedWarning = false,
  emptyMessage,
  onToken
}) {
  const rawText = await res.text();
  const parsed = tryParseJson(rawText);
  if (!parsed.ok) {
    return makeErrorResult({
      errorCode: 'invalid_response',
      errorMessage: 'Neispravan JSON odgovor od servera.',
      status: 200,
      provider,
      model,
      startedAt
    });
  }

  if (parsed.value?.error) {
    return buildHttpError({
      status: Number(parsed.value.error.code) || 500,
      rawText,
      provider,
      model,
      startedAt
    });
  }

  const text = String(extractText(parsed.value) || '').trim();
  if (!text) {
    return makeErrorResult({
      errorCode: 'empty_response',
      errorMessage: emptyMessage,
      status: 200,
      provider,
      model,
      startedAt
    });
  }

  const usage = typeof extractUsage === 'function' ? normalizeUsage(extractUsage(parsed.value)) : null;

  if (typeof onToken === 'function') {
    onToken(text);
  }
  return makeSuccessResult({ text, provider, model, startedAt, visionSkippedWarning, usage });
}

function sliceHistoryTurns(history, historyLimit) {
  if (!Array.isArray(history) || history.length === 0) return [];
  const limit = Number.isInteger(historyLimit) && historyLimit >= 0
    ? historyLimit
    : MAX_HISTORY_TURNS;
  return limit === 0 ? [] : history.slice(-limit);
}

function formatGeminiContents(userMessage, history = [], screenshot = null, historyLimit = MAX_HISTORY_TURNS) {
  const contents = [];
  const recentHistory = sliceHistoryTurns(history, historyLimit);

  for (const h of recentHistory) {
    if (!h || typeof h.content !== 'string' || !h.content) continue;
    const role = mapHistoryRole(h.role, 'model');
    if (contents.length === 0 && role === 'model') continue;
    if (contents.length > 0 && contents[contents.length - 1].role === role) {
      contents[contents.length - 1].parts[0].text += `\n\n${h.content}`;
    } else {
      contents.push({ role, parts: [{ text: h.content }] });
    }
  }

  const textPart = String(userMessage ?? '');
  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts[0].text += `\n\n${textPart}`;
  } else {
    contents.push({ role: 'user', parts: [{ text: textPart }] });
  }

  if (screenshot) {
    contents[contents.length - 1].parts.push({
      inline_data: { mime_type: screenshot.mimeType, data: screenshot.data }
    });
  }

  return contents;
}

function extractGeminiText(data) {
  if (Array.isArray(data)) {
    return data.map(extractGeminiText).join('');
  }
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
}

function extractGeminiUsage(data) {
  if (Array.isArray(data)) {
    for (let i = data.length - 1; i >= 0; i--) {
      if (data[i]?.usageMetadata) return data[i].usageMetadata;
    }
    return null;
  }
  return data?.usageMetadata || null;
}

function resolveEffectiveGeminiModel(settings, model, context, isPing) {
  const selected = resolveGeminiModel(settings);
  if (
    !isPing
    && settings?.autoModelRouting === true
    && model?.key === 'NaturalReply'
    && !hasScreenshotContext(context)
    && settings?.geminiModel !== 'custom'
    && selected !== 'gemini-3.5-flash-lite'
  ) {
    return 'gemini-3.5-flash-lite';
  }
  return selected;
}

function resolveEffectiveOllamaCloudModel(settings, model, context, isPing) {
  const selected = (typeof settings?.ollamaCloudModel === 'string' && settings.ollamaCloudModel.trim())
    ? settings.ollamaCloudModel.trim()
    : OLLAMA_CLOUD_MODELS[0];
  if (
    !isPing
    && settings?.autoModelRouting === true
    && model?.key === 'NaturalReply'
    && !hasScreenshotContext(context)
    && selected === OLLAMA_CLOUD_MODELS[0]
  ) {
    return 'deepseek-v4.1-flash';
  }
  return selected;
}

async function executeGemini({
  userMessage,
  model,
  settings,
  history,
  historyLimit,
  context,
  onToken,
  scope,
  fetchImpl,
  startedAt,
  isPing = false
}) {
  const geminiModel = resolveEffectiveGeminiModel(settings, model, context, isPing);
  const apiKey = typeof settings?.geminiApiKey === 'string' ? settings.geminiApiKey.trim() : '';

  if (!apiKey) {
    return makeErrorResult({
      errorCode: 'missing_api_key',
      errorMessage: 'Nedostaje Gemini API ključ. Unesite ključ u podešavanjima ili izaberite offline režim.',
      provider: 'gemini',
      model: geminiModel,
      startedAt
    });
  }

  if (typeof fetchImpl !== 'function') {
    return makeErrorResult({
      errorCode: 'network_error',
      errorMessage: 'Fetch API nije dostupan u ovom okruženju.',
      provider: 'gemini',
      model: geminiModel,
      startedAt
    });
  }

  const useStream = !isPing && typeof onToken === 'function';
  const action = useStream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:${action}`;
  const generationConfig = isGemini4OrLite35(geminiModel)
    ? { maxOutputTokens: isPing ? 128 : 32768 }
    : { temperature: 0.7, maxOutputTokens: isPing ? 128 : 8192 };

  const screenshot = isPing ? null : parseScreenshotPayload(context?.screenshot);
  const body = isPing
    ? { contents: [{ role: 'user', parts: [{ text: 'Reply with: OK' }] }], generationConfig }
    : {
        system_instruction: { parts: [{ text: buildSystemPrompt(model, context) }] },
        contents: formatGeminiContents(userMessage, history, screenshot, historyLimit),
        generationConfig
      };

  const emptyMessage = 'Gemini nije vratio tekst (odgovor je prazan ili blokiran bezbednosnim filterom).';

  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(body),
      signal: scope.signal
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return buildHttpError({ status: res.status, rawText: errText, provider: 'gemini', model: geminiModel, startedAt });
    }

    if (useStream) {
      return await consumeSseResponse({
        res,
        signal: scope.signal,
        resetTimer: scope.resetTimer,
        extractDelta: extractGeminiText,
        extractJsonFallback: extractGeminiText,
        extractUsage: extractGeminiUsage,
        onToken,
        provider: 'gemini',
        model: geminiModel,
        startedAt,
        emptyMessage
      });
    }

    return await consumeJsonResponse({
      res,
      extractText: extractGeminiText,
      extractUsage: extractGeminiUsage,
      provider: 'gemini',
      model: geminiModel,
      startedAt,
      emptyMessage
    });
  } catch (err) {
    return buildCaughtError({
      err,
      abortReason: scope.getAbortReason(),
      callerSignal: null,
      provider: 'gemini',
      model: geminiModel,
      startedAt
    });
  }
}

function resolveOpenAICompletionsUrl(rawEndpoint) {
  const base = (typeof rawEndpoint === 'string' && rawEndpoint.trim())
    ? rawEndpoint.trim()
    : DEFAULT_OPENAI_ENDPOINT;
  const trimmed = base.replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    return { url: trimmed, displayEndpoint: trimmed };
  }
  const url = trimmed.endsWith('/v1')
    ? `${trimmed}/chat/completions`
    : `${trimmed}/v1/chat/completions`;
  return { url, displayEndpoint: trimmed };
}

function buildOpenAIMessages({ userMessage, model, history, historyLimit, context, attachImage, isPing }) {
  if (isPing) {
    return [{ role: 'user', content: 'Reply with: OK' }];
  }

  const messages = [{ role: 'system', content: buildSystemPrompt(model, context) }];
  const recentHistory = sliceHistoryTurns(history, historyLimit);
  for (const h of recentHistory) {
    if (!h || typeof h.content !== 'string' || !h.content) continue;
    messages.push({ role: mapHistoryRole(h.role, 'assistant'), content: h.content });
  }

  const screenshot = attachImage ? parseScreenshotPayload(context?.screenshot) : null;
  if (screenshot) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: String(userMessage ?? '') },
        { type: 'image_url', image_url: { url: screenshot.dataUrl } }
      ]
    });
  } else {
    messages.push({ role: 'user', content: String(userMessage ?? '') });
  }

  return messages;
}

function extractChatCompletionDelta(data) {
  if (!data || typeof data !== 'object') return '';
  return data.choices?.[0]?.delta?.content
    ?? data.choices?.[0]?.message?.content
    ?? data.message?.content
    ?? '';
}

function extractChatCompletionFull(data) {
  if (Array.isArray(data)) {
    return data[0]?.generated_text || '';
  }
  if (!data || typeof data !== 'object') return '';
  return data.choices?.[0]?.message?.content
    ?? data.choices?.[0]?.text
    ?? data.generated_text
    ?? data.message?.content
    ?? '';
}

function extractChatCompletionUsage(data) {
  if (!data || typeof data !== 'object') return null;
  return data.usage || null;
}

function isAuthLikeDetail(rawText) {
  const lower = String(rawText || '').toLowerCase();
  return lower.includes('api key') || lower.includes('unauthorized') || lower.includes('invalid token') || lower.includes('authentication');
}

async function executeChatCompletionsRequest({
  url,
  headers,
  modelId,
  messages,
  maxTokens,
  provider,
  displayEndpoint,
  visionSkippedWarning = false,
  onToken,
  scope,
  fetchImpl,
  startedAt
}) {
  if (typeof fetchImpl !== 'function') {
    return makeErrorResult({
      errorCode: 'network_error',
      errorMessage: 'Fetch API nije dostupan u ovom okruženju.',
      provider,
      model: modelId,
      startedAt
    });
  }

  const emptyMessage = 'Model je vratio prazan odgovor.';

  const sendAttempt = async (useStream) => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: modelId,
        messages,
        max_tokens: maxTokens,
        temperature: 0.7,
        stream: useStream
      }),
      signal: scope.signal
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const detail = extractErrorDetail(errText) || errText;
      const canFallbackStream = useStream
        && !isAuthLikeDetail(errText)
        && (res.status === 501 || ((res.status === 400 || res.status === 422) && /stream|sse|not\s+supported|unsupported/i.test(detail)));
      return { res, errText, isStreamUnsupported: canFallbackStream };
    }

    if (useStream) {
      return {
        result: await consumeSseResponse({
          res,
          signal: scope.signal,
          resetTimer: scope.resetTimer,
          extractDelta: extractChatCompletionDelta,
          extractJsonFallback: extractChatCompletionFull,
          extractUsage: extractChatCompletionUsage,
          onToken,
          provider,
          model: modelId,
          startedAt,
          visionSkippedWarning,
          emptyMessage
        })
      };
    }

    return {
      result: await consumeJsonResponse({
        res,
        extractText: extractChatCompletionFull,
        extractUsage: extractChatCompletionUsage,
        provider,
        model: modelId,
        startedAt,
        visionSkippedWarning,
        emptyMessage,
        onToken
      })
    };
  };

  try {
    let attempt = await sendAttempt(typeof onToken === 'function');
    if (attempt.isStreamUnsupported) {
      attempt = await sendAttempt(false);
    }
    if (attempt.result) {
      return attempt.result;
    }
    return buildHttpError({
      status: attempt.res.status,
      rawText: attempt.errText,
      provider,
      model: modelId,
      startedAt
    });
  } catch (err) {
    return buildCaughtError({
      err,
      abortReason: scope.getAbortReason(),
      callerSignal: null,
      provider,
      model: modelId,
      endpoint: displayEndpoint,
      startedAt
    });
  }
}

async function executeOpenAICompatible({
  userMessage,
  model,
  settings,
  history,
  historyLimit,
  context,
  onToken,
  scope,
  fetchImpl,
  startedAt,
  isPing = false
}) {
  const modelId = (typeof settings?.colabModel === 'string' && settings.colabModel.trim())
    ? settings.colabModel.trim()
    : DEFAULT_OPENAI_MODEL;

  const { url, displayEndpoint } = resolveOpenAICompletionsUrl(settings?.colabEndpoint);
  try {
    new URL(url);
  } catch {
    return makeErrorResult({
      errorCode: 'invalid_endpoint',
      errorMessage: `Neispravan URL za OpenAI/Ollama endpoint: "${displayEndpoint}".`,
      provider: 'openai_compatible',
      model: modelId,
      startedAt
    });
  }

  const headers = { 'Content-Type': 'application/json' };
  const token = (typeof settings?.colabToken === 'string' && settings.colabToken.trim())
    || (typeof settings?.openAiKey === 'string' && settings.openAiKey.trim())
    || '';
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return executeChatCompletionsRequest({
    url,
    headers,
    modelId,
    messages: buildOpenAIMessages({ userMessage, model, history, historyLimit, context, attachImage: !isPing, isPing }),
    maxTokens: isPing ? 32 : 4096,
    provider: 'openai_compatible',
    displayEndpoint,
    visionSkippedWarning: false,
    onToken: isPing ? undefined : onToken,
    scope,
    fetchImpl,
    startedAt
  });
}

async function executeOllamaCloud({
  userMessage,
  model,
  settings,
  history,
  historyLimit,
  context,
  onToken,
  scope,
  fetchImpl,
  startedAt,
  isPing = false
}) {
  const modelId = resolveEffectiveOllamaCloudModel(settings, model, context, isPing);
  const token = typeof settings?.ollamaCloudKey === 'string' ? settings.ollamaCloudKey.trim() : '';

  if (!token) {
    return makeErrorResult({
      errorCode: 'missing_api_key',
      errorMessage: 'Nedostaje Ollama Cloud API ključ. Unesite ključ sa ollama.com u podešavanjima.',
      provider: 'ollama_cloud',
      model: modelId,
      startedAt
    });
  }

  const { url, displayEndpoint } = resolveOpenAICompletionsUrl(OLLAMA_CLOUD_ENDPOINT);
  return executeChatCompletionsRequest({
    url,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    modelId,
    messages: buildOpenAIMessages({ userMessage, model, history, historyLimit, context, attachImage: !isPing, isPing }),
    maxTokens: isPing ? 32 : 4096,
    provider: 'ollama_cloud',
    displayEndpoint,
    visionSkippedWarning: false,
    onToken: isPing ? undefined : onToken,
    scope,
    fetchImpl,
    startedAt
  });
}

function extractModelNamesFromPayload(payload) {
  const rawList = Array.isArray(payload?.models)
    ? payload.models
    : (Array.isArray(payload?.data) ? payload.data : []);
  const seen = new Set();
  for (const entry of rawList) {
    const id = typeof entry === 'string'
      ? entry.trim()
      : String(entry?.name || entry?.model || entry?.id || '').trim();
    if (id) seen.add(id);
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b));
}

function resolveOllamaTagsAndModelsUrls(rawEndpoint) {
  const base = (typeof rawEndpoint === 'string' && rawEndpoint.trim())
    ? rawEndpoint.trim().replace(/\/+$/, '')
    : DEFAULT_OPENAI_ENDPOINT;
  const root = base.replace(/\/v1(?:\/chat\/completions)?$/i, '').replace(/\/api(?:\/tags)?$/i, '');
  const v1Base = base.endsWith('/v1') ? base : `${root}/v1`;
  return {
    tagsUrl: `${root}/api/tags`,
    modelsUrl: `${v1Base}/models`,
    root
  };
}

/**
 * Učitava listu dostupnih modela sa Ollama Cloud-a (https://ollama.com/api/tags)
 * ili lokalnog Ollama/OpenAI-kompatibilnog servera.
 */
export async function fetchOllamaModels({
  provider = 'ollama_cloud',
  endpoint = DEFAULT_OPENAI_ENDPOINT,
  apiKey = '',
  timeoutMs = 15000,
  fetchImpl = globalThis.fetch
} = {}) {
  const resolvedProvider = resolveProviderName(provider);
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';

  if (resolvedProvider === 'ollama_cloud' && !trimmedKey) {
    return {
      ok: false,
      errorCode: 'missing_api_key',
      errorMessage: 'Unesite Ollama Cloud API ključ da učitate dostupne modele.',
      models: []
    };
  }

  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      errorCode: 'network_error',
      errorMessage: 'Fetch API nije dostupan u ovom okruženju.',
      models: []
    };
  }

  const headers = {};
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }

  const scope = createRequestScope(undefined, timeoutMs);
  try {
    if (resolvedProvider === 'ollama_cloud') {
      const res = await fetchImpl(OLLAMA_CLOUD_TAGS_URL, { method: 'GET', headers, signal: scope.signal });
      if (!res.ok) {
        const raw = await res.text().catch(() => '');
        const httpErr = buildHttpError({ status: res.status, rawText: raw, provider: 'ollama_cloud', model: '', startedAt: Date.now() });
        return { ok: false, errorCode: httpErr.errorCode, errorMessage: httpErr.errorMessage, models: [] };
      }
      const data = await res.json();
      return { ok: true, models: extractModelNamesFromPayload(data) };
    }

    const { tagsUrl, modelsUrl, root } = resolveOllamaTagsAndModelsUrls(endpoint);
    try {
      new URL(tagsUrl);
    } catch {
      return { ok: false, errorCode: 'invalid_endpoint', errorMessage: `Neispravan URL endpointa: "${endpoint}".`, models: [] };
    }

    const tagsRes = await fetchImpl(tagsUrl, { method: 'GET', headers, signal: scope.signal });
    if (tagsRes.ok) {
      const data = await tagsRes.json();
      return { ok: true, models: extractModelNamesFromPayload(data) };
    }

    const modelsRes = await fetchImpl(modelsUrl, { method: 'GET', headers, signal: scope.signal });
    if (modelsRes.ok) {
      const data = await modelsRes.json();
      return { ok: true, models: extractModelNamesFromPayload(data) };
    }

    const raw = await modelsRes.text().catch(() => '');
    const httpErr = buildHttpError({ status: modelsRes.status, rawText: raw, provider: resolvedProvider, model: root, startedAt: Date.now() });
    return { ok: false, errorCode: httpErr.errorCode, errorMessage: httpErr.errorMessage, models: [] };
  } catch (err) {
    const caught = buildCaughtError({
      err,
      abortReason: scope.getAbortReason(),
      callerSignal: null,
      provider: resolvedProvider,
      model: '',
      endpoint,
      startedAt: Date.now()
    });
    return { ok: false, errorCode: caught.errorCode, errorMessage: caught.errorMessage, models: [] };
  } finally {
    scope.cleanup();
  }
}

async function executeHuggingFace({
  userMessage,
  model,
  settings,
  history,
  historyLimit,
  context,
  onToken,
  scope,
  fetchImpl,
  startedAt,
  isPing = false
}) {
  const modelId = (typeof settings?.hfModel === 'string' && settings.hfModel.trim())
    ? settings.hfModel.trim()
    : DEFAULT_HF_MODEL;
  const token = typeof settings?.hfToken === 'string' ? settings.hfToken.trim() : '';

  if (!token) {
    return makeErrorResult({
      errorCode: 'missing_api_key',
      errorMessage: 'Nedostaje Hugging Face Access Token. Unesite token u podešavanjima.',
      provider: 'huggingface',
      model: modelId,
      startedAt
    });
  }

  return executeChatCompletionsRequest({
    url: HF_CHAT_COMPLETIONS_URL,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    modelId,
    messages: buildOpenAIMessages({ userMessage, model, history, historyLimit, context, attachImage: false, isPing }),
    maxTokens: isPing ? 32 : 2048,
    provider: 'huggingface',
    displayEndpoint: HF_CHAT_COMPLETIONS_URL,
    visionSkippedWarning: !isPing && hasScreenshotContext(context),
    onToken: isPing ? undefined : onToken,
    scope,
    fetchImpl,
    startedAt
  });
}

async function createWindowAiSession({ systemPrompt, history, historyLimit, signal, isPing }) {
  const lmCandidate = globalThis.LanguageModel;
  const modernLm = lmCandidate !== null
    && (typeof lmCandidate === 'object' || typeof lmCandidate === 'function')
    && typeof lmCandidate.create === 'function'
    ? lmCandidate
    : null;
  const legacyLm = globalThis.window?.ai?.languageModel
    || globalThis.self?.ai?.languageModel
    || globalThis.ai?.languageModel
    || null;

  if (!modernLm && !legacyLm) {
    return { errorCode: 'window_ai_unavailable', errorMessage: 'Chrome Built-in AI (Prompt API / LanguageModel) nije podržan ili nije omogućen u ovom pregledaču.' };
  }

  if (modernLm) {
    const availability = typeof modernLm.availability === 'function'
      ? await raceWithSignal(modernLm.availability(), signal)
      : 'available';
    if (availability === 'unavailable' || availability === 'no') {
      return { errorCode: 'window_ai_unavailable', errorMessage: 'Chrome Built-in AI (LanguageModel) nije dostupan u ovom pregledaču.' };
    }

    const initialPrompts = [{ role: 'system', content: systemPrompt }];
    if (!isPing) {
      for (const h of sliceHistoryTurns(history, historyLimit)) {
        if (!h || typeof h.content !== 'string' || !h.content) continue;
        initialPrompts.push({ role: mapHistoryRole(h.role, 'assistant'), content: h.content });
      }
    }
    return { session: await raceWithSignal(modernLm.create({ initialPrompts, signal }), signal) };
  }

  const caps = typeof legacyLm.capabilities === 'function'
    ? await raceWithSignal(legacyLm.capabilities(), signal)
    : { available: 'readily' };
  if (caps?.available === 'no' || caps?.available === 'unavailable') {
    return { errorCode: 'window_ai_unavailable', errorMessage: 'Chrome Built-in AI model trenutno nije dostupan.' };
  }
  return { session: await raceWithSignal(legacyLm.create({ systemPrompt }), signal) };
}

async function executeWindowAi({
  userMessage,
  model,
  history,
  historyLimit,
  context,
  onToken,
  scope,
  startedAt,
  isPing = false
}) {
  const modelId = 'chrome-built-in';
  const visionSkippedWarning = !isPing && hasScreenshotContext(context);
  let session = null;

  try {
    const systemPrompt = isPing ? 'Respond concisely.' : buildSystemPrompt(model, context);
    const created = await createWindowAiSession({ systemPrompt, history, historyLimit, signal: scope.signal, isPing });
    if (created.errorCode) {
      return makeErrorResult({
        errorCode: created.errorCode,
        errorMessage: created.errorMessage,
        provider: 'window_ai',
        model: modelId,
        startedAt
      });
    }
    session = created.session;

    const promptInput = isPing ? 'Reply with: OK' : String(userMessage ?? '');
    if (!isPing && typeof onToken === 'function' && typeof session?.promptStreaming === 'function') {
      const stream = session.promptStreaming(promptInput, { signal: scope.signal });
      if (stream && typeof stream.getReader === 'function') {
        let fullText = '';
        await readTextStream({
          body: stream,
          signal: scope.signal,
          resetTimer: scope.resetTimer,
          onChunkText: (chunk) => {
            fullText += chunk;
            onToken(fullText);
          }
        });
        if (!fullText.trim()) {
          return makeErrorResult({
            errorCode: 'empty_response',
            errorMessage: 'Chrome Built-in AI je vratio prazan odgovor.',
            provider: 'window_ai',
            model: modelId,
            startedAt
          });
        }
        return makeSuccessResult({ text: fullText, provider: 'window_ai', model: modelId, startedAt, visionSkippedWarning });
      }
    }

    const rawOutput = await raceWithSignal(session.prompt(promptInput, { signal: scope.signal }), scope.signal);
    const text = String(rawOutput ?? '').trim();
    if (!text) {
      return makeErrorResult({
        errorCode: 'empty_response',
        errorMessage: 'Chrome Built-in AI je vratio prazan odgovor.',
        provider: 'window_ai',
        model: modelId,
        startedAt
      });
    }
    if (!isPing && typeof onToken === 'function') {
      onToken(text);
    }
    return makeSuccessResult({ text, provider: 'window_ai', model: modelId, startedAt, visionSkippedWarning });
  } catch (err) {
    return buildCaughtError({
      err,
      abortReason: scope.getAbortReason(),
      callerSignal: null,
      provider: 'window_ai',
      model: modelId,
      startedAt
    });
  } finally {
    try {
      session?.destroy?.();
    } catch {
      // Ignoriši greške pri zatvaranju sesije
    }
  }
}

async function dispatchProvider({
  userMessage,
  model,
  settings = {},
  history = [],
  historyLimit = MAX_HISTORY_TURNS,
  context = {},
  signal = undefined,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onToken = undefined,
  fetchImpl = globalThis.fetch,
  isPing = false
}) {
  const startedAt = Date.now();
  const provider = resolveProviderName(settings?.provider);

  if (provider === 'deterministic') {
    const text = isPing
      ? 'Deterministički offline režim je aktivan (bez mrežnog poziva).'
      : buildDeterministicResponse(userMessage, model, context);
    return makeSuccessResult({
      text,
      provider: 'deterministic',
      model: 'offline',
      startedAt,
      isOfflineFallback: true,
      visionSkippedWarning: !isPing && hasScreenshotContext(context)
    });
  }

  if (signal?.aborted) {
    return makeErrorResult({
      errorCode: 'aborted',
      errorMessage: 'Zahtev je prekinut od strane korisnika.',
      provider,
      model: provider === 'gemini' ? resolveGeminiModel(settings) : '',
      startedAt
    });
  }

  const scope = createRequestScope(signal, timeoutMs);
  try {
    let result;
    if (provider === 'gemini') {
      result = await executeGemini({ userMessage, model, settings, history, historyLimit, context, onToken, scope, fetchImpl, startedAt, isPing });
    } else if (provider === 'ollama_cloud') {
      result = await executeOllamaCloud({ userMessage, model, settings, history, historyLimit, context, onToken, scope, fetchImpl, startedAt, isPing });
    } else if (provider === 'openai_compatible') {
      result = await executeOpenAICompatible({ userMessage, model, settings, history, historyLimit, context, onToken, scope, fetchImpl, startedAt, isPing });
    } else if (provider === 'huggingface') {
      result = await executeHuggingFace({ userMessage, model, settings, history, historyLimit, context, onToken, scope, fetchImpl, startedAt, isPing });
    } else if (provider === 'window_ai') {
      result = await executeWindowAi({ userMessage, model, history, historyLimit, context, onToken, scope, startedAt, isPing });
    } else {
      result = makeErrorResult({
        errorCode: 'unsupported_provider',
        errorMessage: `Nepoznat AI provajder: "${provider}".`,
        provider,
        model: '',
        startedAt
      });
    }

    if (!result.ok && scope.getAbortReason() === 'user_abort' && result.errorCode !== 'aborted') {
      return makeErrorResult({
        errorCode: 'aborted',
        errorMessage: 'Zahtev je prekinut od strane korisnika.',
        provider: result.provider,
        model: result.model,
        startedAt
      });
    }
    return result;
  } finally {
    scope.cleanup();
  }
}

function resolveFallbackProvider(rawFallback, primaryProvider) {
  if (typeof rawFallback !== 'string' || !rawFallback.trim() || rawFallback.trim() === 'none') {
    return null;
  }
  const resolved = resolveProviderName(rawFallback);
  if (resolved === primaryProvider || resolved === 'deterministic') {
    return null;
  }
  return ['gemini', 'ollama_cloud', 'openai_compatible', 'huggingface', 'window_ai'].includes(resolved)
    ? resolved
    : null;
}

/**
 * Poziva izabranog AI provajdera (uz opcioni, vidljivi fallback samo na greške kvote/mreže).
 */
export async function generateResponse({
  userMessage = '',
  model = MENTAL_MODELS.Coworker,
  settings = {},
  history = [],
  historyLimit = MAX_HISTORY_TURNS,
  context = {},
  signal = undefined,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onToken = undefined,
  fetchImpl = globalThis.fetch
} = {}) {
  let streamedAnyToken = false;
  const wrappedOnToken = typeof onToken === 'function'
    ? (partial) => {
        streamedAnyToken = true;
        onToken(partial);
      }
    : undefined;

  const primaryRes = await dispatchProvider({
    userMessage,
    model,
    settings,
    history,
    historyLimit,
    context,
    signal,
    timeoutMs,
    onToken: wrappedOnToken,
    fetchImpl,
    isPing: false
  });

  if (primaryRes.ok || streamedAnyToken || signal?.aborted) {
    return primaryRes;
  }

  const primaryProvider = resolveProviderName(settings?.provider);
  const fallbackProv = resolveFallbackProvider(settings?.fallbackProvider, primaryProvider);
  if (!fallbackProv || !RETRYABLE_FALLBACK_ERRORS.has(primaryRes.errorCode)) {
    return primaryRes;
  }

  const fallbackRes = await dispatchProvider({
    userMessage,
    model,
    settings: { ...settings, provider: fallbackProv },
    history,
    historyLimit,
    context,
    signal,
    timeoutMs,
    onToken,
    fetchImpl,
    isPing: false
  });

  if (!fallbackRes.ok) {
    return primaryRes;
  }

  return {
    ...fallbackRes,
    fallbackFrom: {
      provider: primaryRes.provider,
      model: primaryRes.model,
      errorCode: primaryRes.errorCode,
      ...(Number.isFinite(primaryRes.status) ? { status: primaryRes.status } : {}),
      errorMessage: primaryRes.errorMessage
    }
  };
}

/**
 * Izvršava jednu direktnu proveru izabranog provajdera bez lažnog uspeha.
 */
export async function testConnection({
  settings = {},
  signal = undefined,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch
} = {}) {
  return dispatchProvider({
    userMessage: 'Ping',
    model: MENTAL_MODELS.Coworker,
    settings,
    history: [],
    context: {},
    signal,
    timeoutMs,
    onToken: undefined,
    fetchImpl,
    isPing: true
  });
}
