import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEYS,
  createDefaultStore,
  createDefaultSettings,
  createSession,
  createWorkspace,
  migrateLegacyGeminiModel,
  migrateFromV1,
  migrateFromSyncSettings,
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
      if (keys == null) {
        return Object.fromEntries(db.entries());
      }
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

test('createDefaultStore and createDefaultSettings return fresh v3 references', () => {
  const a = createDefaultStore();
  const b = createDefaultStore();
  a.workspaces[a.activeWorkspaceId].goals.push({ id: 'GOAL-001', goal: 'Test' });
  assert.equal(a.schemaVersion, 3);
  assert.equal(b.workspaces[b.activeWorkspaceId].goals.length, 0);

  const defSettings = createDefaultSettings();
  assert.equal(defSettings.schemaVersion, 3);
  assert.equal(defSettings.geminiModel, 'gemini-4-hydrogen');
  assert.equal(defSettings.antigravityApiKey, '');
  assert.equal(defSettings.antigravityModel, 'antigravity-preview-09-2026');
  assert.equal(defSettings.antigravityBaseModel, 'gemini-4-hydrogen');
  assert.equal(defSettings.theme, 'auto');
  assert.equal(defSettings.lang, 'sr');
  assert.equal(defSettings.responseStyle, 'concise');
  assert.equal(defSettings.autoExtractMemory, true);
  assert.equal(defSettings.geminiCustomModel, '');
  assert.equal(defSettings.ollamaCloudModel, 'qwen3:32b');
  assert.equal(defSettings.mistralModel, 'mistral-small-latest');
  assert.ok(Array.isArray(defSettings.autoFallbackOrder));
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
  assert.equal(store.schemaVersion, 3);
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
  assert.equal(empty.store.schemaVersion, 3);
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

test('migrateFromSyncSettings and loadSettings migrate Downloads sync keys and v2 settings into v3', async () => {
  const migratedSync = migrateFromSyncSettings({
    ollamaApiKey: 'oll_live',
    ollamaModelId: 'deepseek-r1:32b',
    mistralApiKey: 'mst_live',
    mistralModelId: 'mistral-large-latest',
    hfApiToken: 'hf_live',
    hfModelId: 'Qwen/Qwen2.5-72B-Instruct',
    geminiApiKey: 'AIzaSync',
    defaultModel: 'ollama',
    theme: 'dark'
  });

  assert.equal(migratedSync.provider, 'ollama_cloud');
  assert.equal(migratedSync.ollamaCloudApiKey, 'oll_live');
  assert.equal(migratedSync.ollamaCloudModel, 'deepseek-r1:32b');
  assert.equal(migratedSync.mistralApiKey, 'mst_live');
  assert.equal(migratedSync.mistralModel, 'mistral-large-latest');
  assert.equal(migratedSync.hfToken, 'hf_live');
  assert.equal(migratedSync.hfModel, 'Qwen/Qwen2.5-72B-Instruct');
  assert.equal(migratedSync.geminiApiKey, 'AIzaSync');
  assert.equal(migratedSync.theme, 'dark');

  const localMem = createMemoryStorage({
    [STORAGE_KEYS.V2_STORE]: {
      schemaVersion: 2,
      userProfile: { name: 'Ana' },
      activeWorkspaceId: 'ws_default',
      workspaces: {
        ws_default: {
          id: 'ws_default',
          name: 'Projekat X',
          goals: [],
          memory: [{ id: 'MEM-001', kind: 'rule', text: 'Zero build' }],
          activeSessionId: 's1',
          sessions: [{ id: 's1', title: 'S1', messages: [] }]
        }
      }
    },
    [STORAGE_KEYS.V2_SETTINGS]: {
      provider: 'gemini',
      geminiApiKey: 'AIzaV2',
      geminiModel: 'gemini-4-argon',
      theme: 'light'
    }
  });

  const syncMem = createMemoryStorage({
    ollamaApiKey: 'oll_from_sync',
    ollamaModelId: 'qwen3:32b'
  });

  const store = await loadStore(localMem);
  assert.equal(store.schemaVersion, 3);
  assert.equal(store.userProfile.name, 'Ana');
  assert.equal(getActiveWorkspace(store).memory[0].text, 'Zero build');

  const settings = await loadSettings(localMem, syncMem);
  assert.equal(settings.schemaVersion, 3);
  assert.equal(settings.geminiApiKey, 'AIzaV2');
  assert.equal(settings.ollamaCloudApiKey, 'oll_from_sync');
  assert.equal(settings.lang, 'sr');
  assert.equal(settings.responseStyle, 'concise');

  // V3 explicit selections are preserved across saveSettings -> loadSettings
  const saved = await saveSettings({
    ...settings,
    provider: 'antigravity',
    lang: 'en',
    responseStyle: 'detailed',
    geminiModel: 'gemini-3.8-flash',
    antigravityModel: 'deep-research-preview-04-2026',
    antigravityBaseModel: 'gemini-4-carbon'
  }, localMem);
  assert.equal(saved.provider, 'antigravity');
  assert.equal(saved.lang, 'en');
  assert.equal(saved.responseStyle, 'detailed');
  assert.equal(saved.geminiModel, 'gemini-3.8-flash');
  assert.equal(saved.antigravityModel, 'deep-research-preview-04-2026');
  assert.equal(saved.antigravityBaseModel, 'gemini-4-carbon');

  const reloaded = await loadSettings(localMem);
  assert.equal(reloaded.provider, 'antigravity');
  assert.equal(reloaded.lang, 'en');
  assert.equal(reloaded.geminiModel, 'gemini-3.8-flash');
  assert.equal(reloaded.antigravityModel, 'deep-research-preview-04-2026');

  // Deprecated antigravity-preview-05-2026 auto-upgrades to 09-2026
  const upgraded = await saveSettings({ ...reloaded, antigravityModel: 'antigravity-preview-05-2026' }, localMem);
  assert.equal(upgraded.antigravityModel, 'antigravity-preview-09-2026');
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
  assert.equal(originalMsg.attachmentsMeta[0].dataUrl, 'data:image/jpeg;base64,HUGE');

  const reloaded = await loadStore(mem);
  const att = reloaded.workspaces[reloaded.activeWorkspaceId].sessions[0].messages[0].attachmentsMeta[0];
  assert.equal(att.dataUrl, undefined);
  assert.equal(att.kind, 'screenshot');
});

test('loadStore migrates legacy cothinker_state and loadSettings/saveSettings persist v3 settings', async () => {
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
  const rawV3 = await mem.get(STORAGE_KEYS.STORE);
  assert.equal(rawV3[STORAGE_KEYS.STORE].schemaVersion, 3);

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
