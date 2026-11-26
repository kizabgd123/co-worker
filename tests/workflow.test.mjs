import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKFLOW_STORAGE_KEY,
  RetryableError,
  FatalError,
  runConversationWorkflow,
  getIncompleteRuns,
  clearAllRuns
} from '../side-panel/workflow.js';

function createMemoryStorage(initial = {}) {
  const db = new Map(Object.entries(initial));
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (db.has(k)) out[k] = structuredClone(db.get(k));
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) db.set(k, structuredClone(v));
    }
  };
}

function successFn(text = 'Odgovor modela') {
  return async () => ({ ok: true, text, provider: 'gemini', model: 'gemini-4-hydrogen', latencyMs: 10 });
}

function failFn(status, errorCode = 'rate_limited') {
  return async () => ({ ok: false, errorMessage: `Error ${status}`, status, errorCode });
}

// --- Error classes ---

test('RetryableError and FatalError have correct names and properties', () => {
  const re = new RetryableError('Too many requests', { status: 429, errorCode: 'rate_limited' });
  assert.equal(re.name, 'RetryableError');
  assert.equal(re.status, 429);
  assert.equal(re.errorCode, 'rate_limited');

  const fe = new FatalError('Bad request', { status: 400, errorCode: 'bad_request' });
  assert.equal(fe.name, 'FatalError');
  assert.equal(fe.status, 400);
  assert.equal(fe.errorCode, 'bad_request');
});

// --- Successful execution ---

test('runConversationWorkflow: succeeds on first try and cleans up checkpoint', async () => {
  const storage = createMemoryStorage();
  const steps = [];

  const result = await runConversationWorkflow({
    userMessage: 'Zdravo',
    generateResponseFn: successFn('Uspešan odgovor'),
    settings: { provider: 'gemini', geminiApiKey: 'key' },
    storageArea: storage,
    onStep: (name) => steps.push(name)
  });

  assert.equal(result.ok, true);
  assert.equal(result.text, 'Uspešan odgovor');
  assert.ok(typeof result.runId === 'string' && result.runId.length > 0);
  assert.ok(steps.includes('INIT'));
  assert.ok(steps.includes('DISPATCH'));
  assert.ok(steps.includes('DONE'));

  // Checkpoint should be deleted after success
  const incomplete = await getIncompleteRuns(storage);
  assert.equal(incomplete.length, 0, 'No incomplete runs after success');
});

// --- Retry behavior ---

test('runConversationWorkflow: retries on 429 and succeeds on second attempt', async () => {
  const storage = createMemoryStorage();
  let calls = 0;

  const result = await runConversationWorkflow({
    userMessage: 'Test',
    generateResponseFn: async (opts) => {
      calls++;
      if (calls === 1) return { ok: false, errorMessage: 'Rate limited', status: 429, errorCode: 'rate_limited' };
      return { ok: true, text: 'Uspelo!', provider: 'gemini', model: 'gemini-4-hydrogen', latencyMs: 5 };
    },
    settings: { provider: 'gemini', geminiApiKey: 'key' },
    storageArea: storage
  });

  assert.equal(result.ok, true);
  assert.equal(result.text, 'Uspelo!');
  assert.ok(calls >= 2, `Expected >=2 calls, got ${calls}`);
});

test('runConversationWorkflow: does NOT retry on 401 (FatalError)', async () => {
  const storage = createMemoryStorage();
  let calls = 0;

  const result = await runConversationWorkflow({
    userMessage: 'Test',
    generateResponseFn: async () => {
      calls++;
      return { ok: false, errorMessage: 'Unauthorized', status: 401, errorCode: 'unauthorized' };
    },
    settings: { provider: 'gemini', geminiApiKey: 'bad' },
    storageArea: storage
  });

  assert.equal(result.ok, false);
  assert.equal(calls, 1, 'Should only call once for 401');
});

test('runConversationWorkflow: does NOT retry on 400 (FatalError)', async () => {
  const storage = createMemoryStorage();
  let calls = 0;

  const result = await runConversationWorkflow({
    userMessage: 'Test',
    generateResponseFn: async () => {
      calls++;
      return { ok: false, errorMessage: 'Bad request', status: 400, errorCode: 'bad_request' };
    },
    settings: {},
    storageArea: storage
  });

  assert.equal(result.ok, false);
  assert.equal(calls, 1, 'Should only call once for 400');
});

test('runConversationWorkflow: retries on 5xx up to MAX_RETRIES', async () => {
  const storage = createMemoryStorage();
  let calls = 0;

  const result = await runConversationWorkflow({
    userMessage: 'Test',
    generateResponseFn: async () => {
      calls++;
      return { ok: false, errorMessage: 'Server error', status: 500, errorCode: 'server_error' };
    },
    settings: {},
    storageArea: storage
  });

  assert.equal(result.ok, false);
  // MAX_RETRIES = 2, so max 3 calls total (1 original + 2 retries)
  assert.ok(calls <= 3, `Expected <=3 calls, got ${calls}`);
  assert.ok(calls >= 2, `Expected >=2 calls, got ${calls}`);
});

// --- AbortSignal cancel ---

test('runConversationWorkflow: cancel via AbortSignal before dispatch', async () => {
  const storage = createMemoryStorage();
  const controller = new AbortController();
  controller.abort();

  const result = await runConversationWorkflow({
    userMessage: 'Test',
    generateResponseFn: successFn(),
    settings: {},
    signal: controller.signal,
    storageArea: storage
  });

  assert.equal(result.ok, false);
  assert.match(result.errorMessage, /Cancel/i);
});

// --- Checkpoint persistence ---

test('runConversationWorkflow: checkpoint is written during DISPATCH', async () => {
  const storage = createMemoryStorage();
  let checkpointDuringDispatch = null;

  const result = await runConversationWorkflow({
    userMessage: 'Test',
    generateResponseFn: async () => {
      // Legit read checkpoint during execution
      const runs = await getIncompleteRuns(storage);
      checkpointDuringDispatch = runs;
      return { ok: true, text: 'OK', provider: 'gemini', model: 'g4h', latencyMs: 1 };
    },
    settings: {},
    storageArea: storage
  });

  assert.equal(result.ok, true);
  // During execution there should have been an incomplete run
  assert.ok(checkpointDuringDispatch !== null, 'Should have read checkpoint during dispatch');
  assert.ok(checkpointDuringDispatch.length > 0, 'Should have incomplete run during dispatch');
});

// --- getIncompleteRuns ---

test('getIncompleteRuns returns empty when storage is empty', async () => {
  const storage = createMemoryStorage();
  const runs = await getIncompleteRuns(storage);
  assert.deepEqual(runs, []);
});

// --- clearAllRuns ---

test('clearAllRuns removes all runs from storage', async () => {
  const storage = createMemoryStorage({
    [WORKFLOW_STORAGE_KEY]: {
      run_1: { runId: 'run_1', step: 'DISPATCH', startedAt: Date.now() }
    }
  });

  let runs = await getIncompleteRuns(storage);
  assert.equal(runs.length, 1);

  await clearAllRuns(storage);

  runs = await getIncompleteRuns(storage);
  assert.equal(runs.length, 0);
});

// --- onChunk / onReasoning callbacks ---

test('runConversationWorkflow: onChunk and onReasoning are forwarded', async () => {
  const storage = createMemoryStorage();
  const chunks = [];
  const reasonings = [];

  await runConversationWorkflow({
    userMessage: 'Test',
    generateResponseFn: async ({ onChunk, onReasoning }) => {
      if (onChunk) onChunk('Hello ');
      if (onChunk) onChunk('world!');
      if (onReasoning) onReasoning('thinking...');
      return { ok: true, text: 'Hello world!', provider: 'g', model: 'm', latencyMs: 1 };
    },
    settings: {},
    storageArea: storage,
    onChunk: (d) => chunks.push(d),
    onReasoning: (d) => reasonings.push(d)
  });

  assert.deepEqual(chunks, ['Hello ', 'world!']);
  assert.deepEqual(reasonings, ['thinking...']);
});

// --- generateResponseFn missing ---

test('runConversationWorkflow: throws TypeError if generateResponseFn missing', async () => {
  await assert.rejects(
    () => runConversationWorkflow({ userMessage: 'x', settings: {} }),
    (err) => err instanceof TypeError && /generateResponseFn/.test(err.message)
  );
});
