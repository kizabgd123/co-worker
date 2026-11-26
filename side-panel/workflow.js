/**
 * Co-Thinker v3 — Durable Workflow Engine
 * Step-based izvršavanje razgovora sa checkpoint/recover u chrome.storage.local,
 * retry logika (429/5xx), AbortSignal cancel, auto-fallback.
 * Inspirisano Vercel Workflow SDK paternima — zero-build ESM, MV3 kompatibilno.
 */

export const WORKFLOW_STORAGE_KEY = 'cothinker_v3_runs';

/** Maksimalni broj pokušaja za retryable greške (429, 5xx) */
const MAX_RETRIES = 2;
/** Inicijalni backoff (ms) — eksponencijalni */
const INITIAL_BACKOFF_MS = 1200;

/** Greška koja se može retryati (429 / 5xx) */
export class RetryableError extends Error {
  constructor(message, { status, errorCode } = {}) {
    super(message);
    this.name = 'RetryableError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

/** Fatalna greška — ne retryati (400, 401, 403, 404) */
export class FatalError extends Error {
  constructor(message, { status, errorCode } = {}) {
    super(message);
    this.name = 'FatalError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

/**
 * Čita runs checkpoint iz chrome.storage.local.
 * @param {object} [storageArea] - injektuje se za testove
 * @returns {Promise<Record<string, object>>}
 */
async function readRuns(storageArea) {
  const area = resolveStorageArea(storageArea);
  if (!area) return {};
  const result = await area.get(WORKFLOW_STORAGE_KEY);
  const runs = result?.[WORKFLOW_STORAGE_KEY];
  return runs && typeof runs === 'object' && !Array.isArray(runs) ? runs : {};
}

/**
 * Upisuje jedan run u checkpoint.
 */
async function writeRun(runId, runData, storageArea) {
  const area = resolveStorageArea(storageArea);
  if (!area) return;
  const runs = await readRuns(storageArea);
  runs[runId] = runData;
  // Čuva samo poslednjih 10 runs kako bi se ograničila potrošnja storage-a
  const keys = Object.keys(runs);
  if (keys.length > 10) {
    // Briše najstarije
    keys.sort((a, b) => (runs[a].startedAt ?? 0) - (runs[b].startedAt ?? 0));
    for (const k of keys.slice(0, keys.length - 10)) {
      delete runs[k];
    }
  }
  await area.set({ [WORKFLOW_STORAGE_KEY]: runs });
}

/**
 * Briše run iz checkpointa.
 */
async function deleteRun(runId, storageArea) {
  const area = resolveStorageArea(storageArea);
  if (!area) return;
  const runs = await readRuns(storageArea);
  delete runs[runId];
  await area.set({ [WORKFLOW_STORAGE_KEY]: runs });
}

function resolveStorageArea(storageArea) {
  if (storageArea && typeof storageArea.get === 'function' && typeof storageArea.set === 'function') {
    return storageArea;
  }
  if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
    return chrome.storage.local;
  }
  return null;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'));
      return;
    }
    const id = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => {
        clearTimeout(id);
        reject(new DOMException('Cancelled', 'AbortError'));
      }, { once: true });
    }
  });
}

function generateRunId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `run_${globalThis.crypto.randomUUID()}`;
  }
  return `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

/**
 * Klasifikuje grešku od generateResponse i kreira odgovarajuću instancu.
 * @param {object} result - rezultat od generateResponse
 * @returns {RetryableError|FatalError}
 */
function classifyResultError(result) {
  const { status, errorCode, errorMessage } = result;
  const msg = errorMessage || `Greška: ${errorCode || status || 'unknown'}`;

  if (status === 429 || errorCode === 'rate_limited') {
    return new RetryableError(msg, { status, errorCode });
  }
  if (status >= 500 || errorCode === 'server_error') {
    return new RetryableError(msg, { status, errorCode });
  }
  return new FatalError(msg, { status, errorCode });
}

/**
 * Pokreće ili nastavlja durable workflow razgovora.
 *
 * Koraci:
 *   1. INIT — učitaj kontekst (store, settings, model)
 *   2. DISPATCH — pozovi AI provajdera (sa retry)
 *   3. STREAM — akomulirај streaming tokens (poziva onChunk/onReasoning)
 *   4. SAVE — sačuvaj poruku u store
 *   5. DONE — briši checkpoint
 *
 * @param {object} opts
 * @param {string} opts.runId - Jedinstven ID runa (kreira se automatski ako nije prosleđen)
 * @param {string} opts.userMessage - Poruka korisnika
 * @param {Function} opts.generateResponseFn - `generateResponse` funkcija iz providers.js
 * @param {object} opts.settings - podešavanja provajdera
 * @param {object} [opts.context] - kontekst (workspace, session, screenshot...)
 * @param {AbortSignal} [opts.signal] - za cancel
 * @param {Function} [opts.onChunk] - (deltaText: string) => void, poziva se za svaki token
 * @param {Function} [opts.onReasoning] - (deltaReasoning: string) => void
 * @param {Function} [opts.onStep] - (stepName: string, stepData: object) => void
 * @param {object} [opts.storageArea] - injektuje se za testove
 * @returns {Promise<{ok: boolean, text?: string, reasoning?: string, errorMessage?: string, attempts: number[], runId: string}>}
 */
export async function runConversationWorkflow({
  runId,
  workspaceId = '',
  sessionId = '',
  forcedModelKey = null,
  userMessage,
  model,
  history = [],
  generateResponseFn,
  settings,
  context = {},
  signal,
  timeoutMs,
  fetchImpl,
  onToken,
  onChunk,
  onReasoning,
  onStep,
  storageArea
} = {}) {
  if (typeof generateResponseFn !== 'function') {
    throw new TypeError('generateResponseFn mora biti funkcija');
  }

  const resolvedRunId = typeof runId === 'string' && runId ? runId : generateRunId();
  const startedAt = Date.now();
  const attempts = [];

  const step = (name, data = {}) => {
    if (typeof onStep === 'function') {
      try { onStep(name, data); } catch (_) { /* ignoriši */ }
    }
  };

  // Checkpoint: INIT
  await writeRun(resolvedRunId, {
    runId: resolvedRunId,
    workspaceId,
    sessionId,
    forcedModelKey,
    providerChoice: settings?.provider || 'gemini',
    step: 'INIT',
    startedAt,
    userMessage: String(userMessage || '').slice(0, 500)
  }, storageArea);

  step('INIT', { runId: resolvedRunId });

  if (signal?.aborted) {
    await deleteRun(resolvedRunId, storageArea);
    return { ok: false, errorCode: 'aborted', errorMessage: 'Cancelled', attempts, runId: resolvedRunId };
  }

  // Checkpoint: DISPATCH (sa retry)
  let lastResult = null;
  let attempt = 0;

  while (attempt <= MAX_RETRIES) {
    if (signal?.aborted) {
      await deleteRun(resolvedRunId, storageArea);
      return { ok: false, errorCode: 'aborted', errorMessage: 'Cancelled', attempts, runId: resolvedRunId };
    }

    if (attempt > 0) {
      const backoffMs = INITIAL_BACKOFF_MS * (2 ** (attempt - 1));
      step('BACKOFF', { attempt, backoffMs });
      try {
        await sleep(backoffMs, signal);
      } catch {
        await deleteRun(resolvedRunId, storageArea);
        return { ok: false, errorCode: 'aborted', errorMessage: 'Cancelled', attempts, runId: resolvedRunId };
      }
    }

    await writeRun(resolvedRunId, {
      runId: resolvedRunId,
      workspaceId,
      sessionId,
      forcedModelKey,
      providerChoice: settings?.provider || 'gemini',
      step: 'DISPATCH',
      startedAt,
      attempt,
      userMessage: String(userMessage || '').slice(0, 500)
    }, storageArea);

    step('DISPATCH', { attempt });

    try {
      lastResult = await generateResponseFn({
        userMessage,
        model,
        settings,
        history,
        context,
        signal,
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        ...(fetchImpl !== undefined ? { fetchImpl } : {}),
        onToken: (fullText) => {
          if (typeof onToken === 'function') onToken(fullText);
        },
        onChunk: (delta) => {
          if (typeof onChunk === 'function') onChunk(delta);
        },
        onReasoning: (reasoningText) => {
          if (typeof onReasoning === 'function') onReasoning(reasoningText);
        }
      });

      attempts.push({
        attempt,
        provider: lastResult?.provider || settings?.provider,
        model: lastResult?.model || '',
        status: lastResult?.status,
        errorCode: lastResult?.errorCode,
        errorMessage: lastResult?.errorMessage,
        latencyMs: lastResult?.latencyMs,
        ok: lastResult?.ok
      });

      if (lastResult?.ok) {
        if (Array.isArray(lastResult.attempts) && lastResult.attempts.length > 0) {
          // Zadrži unutrašnji fallback trag ako je provider bio auto
          attempts.pop();
          attempts.push(...lastResult.attempts);
        }
        break; // uspeh
      }

      if (lastResult?.errorCode === 'aborted') {
        await deleteRun(resolvedRunId, storageArea);
        return {
          ok: false,
          errorCode: 'aborted',
          errorMessage: lastResult.errorMessage || 'Cancelled',
          provider: lastResult.provider,
          model: lastResult.model,
          attempts,
          runId: resolvedRunId
        };
      }

      // Klasifikuj grešku
      const err = classifyResultError(lastResult);
      if (err instanceof FatalError || attempt >= MAX_RETRIES) {
        break;
      }

      attempt++;
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        await deleteRun(resolvedRunId, storageArea);
        return { ok: false, errorCode: 'aborted', errorMessage: 'Cancelled', attempts, runId: resolvedRunId };
      }
      attempts.push({ attempt, error: err?.message });
      if (attempt >= MAX_RETRIES) {
        lastResult = { ok: false, errorMessage: err?.message || 'Unexpected error', errorCode: 'exception' };
        break;
      }
      attempt++;
    }
  }

  if (!lastResult?.ok) {
    // Checkpoint: FAIL — čuva error info za dijagnostiku, briše se pri novom slanju ili odbacivanju
    await writeRun(resolvedRunId, {
      runId: resolvedRunId,
      workspaceId,
      sessionId,
      forcedModelKey,
      providerChoice: settings?.provider || 'gemini',
      step: 'FAIL',
      startedAt,
      errorMessage: lastResult?.errorMessage,
      errorCode: lastResult?.errorCode,
      userMessage: String(userMessage || '').slice(0, 500)
    }, storageArea);
    step('FAIL', { errorMessage: lastResult?.errorMessage });

    return {
      ok: false,
      provider: lastResult?.provider,
      model: lastResult?.model,
      status: lastResult?.status,
      errorMessage: lastResult?.errorMessage || 'Greška AI provajdera',
      errorCode: lastResult?.errorCode,
      attempts,
      runId: resolvedRunId
    };
  }

  // Checkpoint: SAVE
  await writeRun(resolvedRunId, {
    runId: resolvedRunId,
    workspaceId,
    sessionId,
    step: 'SAVE',
    startedAt,
    provider: lastResult.provider,
    model: lastResult.model
  }, storageArea);

  step('SAVE', { provider: lastResult.provider, model: lastResult.model });

  // Checkpoint: DONE — briši
  await deleteRun(resolvedRunId, storageArea);
  step('DONE', { latencyMs: Date.now() - startedAt });

  return {
    ok: true,
    text: lastResult.text,
    reasoning: lastResult.reasoning,
    provider: lastResult.provider,
    model: lastResult.model,
    isOfflineFallback: lastResult.isOfflineFallback ?? false,
    visionSkippedWarning: lastResult.visionSkippedWarning ?? false,
    latencyMs: lastResult.latencyMs,
    attempts,
    runId: resolvedRunId
  };
}

/**
 * Čita sve nedovršene runove iz storage-a (za recovery banner).
 * @param {object} [storageArea]
 * @returns {Promise<Array<object>>}
 */
export async function getIncompleteRuns(storageArea) {
  const runs = await readRuns(storageArea);
  return Object.values(runs).filter(
    (r) => r && r.step !== 'DONE' && r.step !== 'FAIL'
  );
}

/**
 * Briše sve runove iz storage-a.
 * @param {object} [storageArea]
 */
export async function clearAllRuns(storageArea) {
  const area = resolveStorageArea(storageArea);
  if (!area) return;
  await area.set({ [WORKFLOW_STORAGE_KEY]: {} });
}
