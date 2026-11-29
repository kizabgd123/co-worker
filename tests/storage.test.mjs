import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEYS,
  MAX_SNAPSHOT_TEXT_CHARS,
  createDefaultStore,
  createDefaultSettings,
  createSession,
  createWorkspace,
  migrateLegacyGeminiModel,
  migrateFromV1,
  getActiveWorkspace,
  getActiveSession,
  addWorkspace,
  deleteWorkspace,
  addSession,
  deleteSession,
  nextGoalId,
  nextMemoryId,
  upsertPageSnapshot,
  loadStore,
  saveStore,
  loadSettings,
  saveSettings
} from '../side-panel/storage.js';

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

test('createDefaultStore returns fresh isolated references', () => {
  const a = createDefaultStore();
  const b = createDefaultStore();
  a.workspaces[a.activeWorkspaceId].goals.push({ id: 'GOAL-001', goal: 'Test' });
  assert.equal(b.workspaces[b.activeWorkspaceId].goals.length, 0);
  assert.equal(createDefaultSettings().geminiModel, 'gemini-4-hydrogen');
  assert.equal(createDefaultSettings().theme, 'auto');
  assert.equal(createDefaultSettings().autoExtractMemory, true);
  assert.equal(createDefaultSettings().geminiCustomModel, '');
  assert.equal(createDefaultSettings().ollamaCloudModel, 'gemma4:31b');
  assert.equal(createDefaultSettings().ollamaCloudKey, '');
  assert.equal(createDefaultSettings().fallbackProvider, 'none');
  assert.equal(createDefaultSettings().tokenSaverMode, true);
  assert.equal(createDefaultSettings().autoModelRouting, true);
  assert.equal(MAX_SNAPSHOT_TEXT_CHARS, 6000);
});

test('migrateLegacyGeminiModel upgrades retired models and preserves current models', () => {
  const toHydrogen = [
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.5-flash',
    'gemini-3.0-flash',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-2.0-flash-exp',
    'gemini-1.5-flash',
    'gemini-1.5-pro'
  ];
  for (const model of toHydrogen) {
    assert.equal(migrateLegacyGeminiModel(model), 'gemini-4-hydrogen', `expected ${model} -> gemini-4-hydrogen`);
  }

  const toArgon = [
    'gemini-3.5-pro',
    'gemini-3.1-pro-preview',
    'gemini-3-pro-preview',
    'gemini-2.5-pro'
  ];
  for (const model of toArgon) {
    assert.equal(migrateLegacyGeminiModel(model), 'gemini-4-argon', `expected ${model} -> gemini-4-argon`);
  }

  assert.equal(migrateLegacyGeminiModel('gemini-2.5-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(migrateLegacyGeminiModel('gemini-4-neon'), 'gemini-4-neon');
  assert.equal(migrateLegacyGeminiModel(''), 'gemini-4-hydrogen');
  assert.equal(migrateLegacyGeminiModel(null), 'gemini-4-hydrogen');
});

test('migrateFromV1 upgrades legacy models, colab provider, history and goals safely', () => {
  const legacyState = {
    user_name: 'Marko',
    active_problem: { id: 'p1', title: 'Bug', description: 'Detalji' },
    history: [{ role: 'user', content: 'Ćao', timestamp: '2026-01-01T00:00:00Z' }],
    goals: [{ id: 'GOAL-001', goal: 'Popravi', verification_criteria: 'Test', status: 'pending' }]
  };
  const legacySettings = { provider: 'colab', geminiModel: 'gemini-3.5-pro', geminiApiKey: 'k1' };
  const { store, settings } = migrateFromV1(legacyState, legacySettings);
  const ws = store.workspaces[store.activeWorkspaceId];
  assert.equal(store.userProfile.name, 'Marko');
  assert.equal(ws.activeProblem.title, 'Bug');
  assert.equal(ws.goals.length, 1);
  assert.equal(ws.sessions[0].messages.length, 1);
  assert.equal(settings.provider, 'openai_compatible');
  assert.equal(settings.geminiModel, 'gemini-4-argon');
  assert.equal(settings.geminiApiKey, 'k1');
});

test('migrateFromV1 handles missing, partial, or malformed inputs without throwing', () => {
  const empty = migrateFromV1(null, undefined);
  assert.equal(empty.store.schemaVersion, 2);
  assert.equal(empty.settings.geminiModel, 'gemini-4-hydrogen');

  const malformed = migrateFromV1(
    {
      user_name: 123,
      active_problem: 'bad',
      history: [null, 42, { role: 'invalid', content: 99 }],
      goals: [null, { goal: 'Bez ID-a' }]
    },
    'not-an-object'
  );
  const ws = getActiveWorkspace(malformed.store);
  assert.equal(malformed.store.userProfile.name, null);
  assert.equal(ws.activeProblem.title, 'bad');
  assert.equal(ws.sessions[0].messages.length, 1);
  assert.equal(ws.sessions[0].messages[0].role, 'user');
  assert.equal(ws.goals.length, 1);
  assert.equal(ws.goals[0].id, 'GOAL-001');
});

test('workspace and session deletion preserve at least one entry and IDs stay unique', () => {
  const store = createDefaultStore();
  const ws1 = store.activeWorkspaceId;
  assert.equal(deleteWorkspace(store, ws1), false);
  const ws2 = addWorkspace(store, 'Drugi');
  assert.equal(store.activeWorkspaceId, ws2.id);
  assert.equal(deleteWorkspace(store, ws2.id), true);
  assert.equal(store.activeWorkspaceId, ws1);

  const ws = getActiveWorkspace(store);
  const s1 = ws.activeSessionId;
  assert.equal(deleteSession(ws, s1), false);
  const s2 = addSession(ws, 'Nova');
  assert.equal(getActiveSession(ws).id, s2.id);
  assert.equal(deleteSession(ws, s2.id), true);
  assert.equal(ws.activeSessionId, s1);

  assert.equal(nextGoalId([]), 'GOAL-001');
  assert.equal(nextGoalId([{ id: 'GOAL-001' }, { id: 'GOAL-004' }]), 'GOAL-005');
  assert.equal(nextMemoryId([]), 'MEM-001');
  assert.equal(nextMemoryId([{ id: 'MEM-002' }, { id: 'MEM-009' }]), 'MEM-010');
});

test('upsertPageSnapshot truncates to 6000 chars, hashes deterministically, caps at 10 URLs, and saveStore strips screenshot dataUrl', async () => {
  const mem = createMemoryStorage();
  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  for (let i = 0; i < 12; i++) {
    upsertPageSnapshot(ws, {
      url: `https://ex.com/${i}`,
      title: `P${i}`,
      text: `T${i}`,
      capturedAt: new Date(1000 + i).toISOString()
    });
  }
  assert.equal(Object.keys(ws.pageSnapshots).length, 10);
  assert.equal(ws.pageSnapshots['https://ex.com/0'], undefined);
  assert.equal(ws.pageSnapshots['https://ex.com/1'], undefined);

  const longText = 'a'.repeat(7500);
  upsertPageSnapshot(ws, {
    url: 'https://ex.com/11',
    title: 'Long',
    text: longText,
    capturedAt: new Date(2000).toISOString()
  });
  const snapA = ws.pageSnapshots['https://ex.com/11'];
  assert.equal(snapA.text.length, 6000);
  assert.match(snapA.hash, /^[0-9a-f]{8}$/);

  const wsOther = createWorkspace('Other');
  upsertPageSnapshot(wsOther, {
    url: 'https://ex.com/11',
    title: 'Long',
    text: longText,
    capturedAt: new Date(2000).toISOString()
  });
  assert.equal(wsOther.pageSnapshots['https://ex.com/11'].hash, snapA.hash);

  const originalMsg = {
    id: 'm1',
    role: 'user',
    content: 'Look',
    attachmentsMeta: [{ kind: 'screenshot', dataUrl: 'data:image/jpeg;base64,HUGE', title: 'Tab' }]
  };
  ws.sessions[0].messages.push(originalMsg);
  await saveStore(store, mem);
  // In-memory reference must not be mutated by saveStore
  assert.equal(originalMsg.attachmentsMeta[0].dataUrl, 'data:image/jpeg;base64,HUGE');

  const reloaded = await loadStore(mem);
  const att = reloaded.workspaces[reloaded.activeWorkspaceId].sessions[0].messages[0].attachmentsMeta[0];
  assert.equal(att.dataUrl, undefined);
  assert.equal(att.kind, 'screenshot');
});

test('loadStore migrates legacy cothinker_state and loadSettings/saveSettings persist v2 settings', async () => {
  const mem = createMemoryStorage({
    [STORAGE_KEYS.LEGACY_STATE]: {
      user_name: 'Ana',
      history: [{ role: 'user', content: 'Pozdrav', timestamp: '2026-02-01T12:00:00Z' }],
      goals: []
    },
    [STORAGE_KEYS.LEGACY_SETTINGS]: {
      provider: 'colab',
      geminiModel: 'gemini-3.8-flash',
      colabEndpoint: 'http://localhost:11434/v1'
    }
  });

  const store = await loadStore(mem);
  assert.equal(store.userProfile.name, 'Ana');
  const rawV2 = await mem.get(STORAGE_KEYS.STORE);
  assert.equal(rawV2[STORAGE_KEYS.STORE].schemaVersion, 2);

  const settings = await loadSettings(mem);
  assert.equal(settings.provider, 'openai_compatible');
  assert.equal(settings.geminiModel, 'gemini-4-hydrogen');

  await saveSettings({ ...settings, theme: 'dark' }, mem);
  const reloadedSettings = await loadSettings(mem);
  assert.equal(reloadedSettings.theme, 'dark');
});

test('createSession and createWorkspace produce unique IDs', () => {
  const s1 = createSession('A');
  const s2 = createSession('B');
  const w1 = createWorkspace('W1');
  const w2 = createWorkspace('W2');
  assert.notEqual(s1.id, s2.id);
  assert.notEqual(w1.id, w2.id);
});
