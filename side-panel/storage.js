/**
 * Co-Thinker v3 — Trajno skladište, migracija v1 / Downloads sync / v2 -> v3 i izolacija radnih prostora.
 */

export const STORAGE_KEYS = Object.freeze({
  STORE: 'cothinker_v3',
  SETTINGS: 'cothinker_settings_v3',
  RUNS: 'cothinker_v3_runs',
  V2_STORE: 'cothinker_v2',
  V2_SETTINGS: 'cothinker_settings_v2',
  LEGACY_STATE: 'cothinker_state',
  LEGACY_SETTINGS: 'cothinker_settings'
});

const MAX_SNAPSHOTS_PER_WORKSPACE = 10;
const MAX_SNAPSHOT_TEXT_CHARS = 6000;

const ALLOWED_PROVIDERS = new Set([
  'auto',
  'gemini',
  'antigravity',
  'ollama_cloud',
  'mistral',
  'huggingface',
  'openai_compatible',
  'window_ai',
  'deterministic'
]);

const DEFAULT_FALLBACK_ORDER = Object.freeze([
  'gemini',
  'ollama_cloud',
  'mistral',
  'huggingface',
  'openai_compatible',
  'window_ai',
  'deterministic'
]);

const LEGACY_PRO_MODELS = new Set([
  'gemini-3.5-pro',
  'gemini-3.1-pro-preview',
  'gemini-3-pro-preview',
  'gemini-2.5-pro'
]);

const LEGACY_FLASH_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.5-flash',
  'gemini-3.0-flash',
  'gemini-2.5-flash'
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function generateId(prefix) {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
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

function resolveSyncArea(syncArea, customLocalPassed) {
  if (syncArea && typeof syncArea.get === 'function') {
    return syncArea;
  }
  if (!customLocalPassed && typeof chrome !== 'undefined' && chrome?.storage?.sync?.get) {
    return chrome.storage.sync;
  }
  return null;
}

function cloneValue(value) {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function fnv1aHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function nextSequentialId(items, prefix) {
  const list = Array.isArray(items) ? items : [];
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  let maxNum = 0;
  for (const item of list) {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    const match = pattern.exec(id);
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNum) {
        maxNum = num;
      }
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
}

function sanitizeAttachmentsMeta(attachmentsMeta) {
  if (!Array.isArray(attachmentsMeta)) return undefined;
  return attachmentsMeta
    .filter((att) => isPlainObject(att))
    .map((att) => {
      const { dataUrl: _stripped, ...rest } = att;
      return rest;
    });
}

function sanitizeStoreForSave(store) {
  const cloned = cloneValue(store);
  if (!isPlainObject(cloned) || !isPlainObject(cloned.workspaces)) {
    return createDefaultStore();
  }
  cloned.schemaVersion = 3;
  for (const ws of Object.values(cloned.workspaces)) {
    if (!isPlainObject(ws) || !Array.isArray(ws.sessions)) continue;
    for (const session of ws.sessions) {
      if (!isPlainObject(session) || !Array.isArray(session.messages)) continue;
      for (const msg of session.messages) {
        if (!isPlainObject(msg) || !Array.isArray(msg.attachmentsMeta)) continue;
        msg.attachmentsMeta = sanitizeAttachmentsMeta(msg.attachmentsMeta);
      }
    }
  }
  return cloned;
}

function normalizeModelCatalogs(rawCatalogs) {
  if (!isPlainObject(rawCatalogs)) return {};
  const out = {};
  for (const key of ['gemini', 'ollama_cloud', 'ollama_local', 'mistral', 'huggingface']) {
    const entry = rawCatalogs[key];
    if (!isPlainObject(entry) || !Array.isArray(entry.models)) continue;
    const models = entry.models
      .filter((m) => isPlainObject(m) && typeof m.id === 'string' && m.id.trim())
      .slice(0, 200)
      .map((m) => ({
        id: m.id.trim(),
        name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : m.id.trim(),
        ...(typeof m.vision === 'boolean' ? { vision: m.vision } : {}),
        ...(Number.isFinite(m.contextLength) ? { contextLength: m.contextLength } : {})
      }));
    out[key] = {
      models,
      fetchedAt: Number.isFinite(entry.fetchedAt) ? entry.fetchedAt : Date.now()
    };
  }
  return out;
}

function normalizeProviderChoice(rawProvider) {
  if (typeof rawProvider !== 'string' || !rawProvider.trim()) return 'gemini';
  const trimmed = rawProvider.trim();
  if (trimmed === 'colab') return 'openai_compatible';
  if (trimmed === 'ollama') return 'ollama_cloud';
  if (trimmed === 'agy') return 'antigravity';
  if (trimmed === 'builtin') return 'window_ai';
  if (trimmed === 'offline') return 'deterministic';
  return ALLOWED_PROVIDERS.has(trimmed) ? trimmed : 'gemini';
}

function normalizeSettings(rawSettings, { migrateLegacyModel = false } = {}) {
  const defaults = createDefaultSettings();
  if (!isPlainObject(rawSettings)) {
    return defaults;
  }

  const out = { ...defaults };
  const stringFields = [
    'geminiCustomModel',
    'geminiApiKey',
    'antigravityApiKey',
    'antigravityModel',
    'antigravityBaseModel',
    'ollamaCloudApiKey',
    'ollamaCloudModel',
    'ollamaCloudEndpoint',
    'mistralApiKey',
    'mistralModel',
    'hfModel',
    'hfToken',
    'openaiPreset',
    'colabEndpoint',
    'colabModel',
    'colabToken'
  ];
  for (const field of stringFields) {
    if (typeof rawSettings[field] === 'string') {
      out[field] = rawSettings[field];
    }
  }

  if (typeof rawSettings.provider === 'string' && rawSettings.provider.trim()) {
    out.provider = normalizeProviderChoice(rawSettings.provider);
  }

  const rawGemModel = typeof rawSettings.geminiModel === 'string' ? rawSettings.geminiModel.trim() : defaults.geminiModel;
  const shouldMigrateGem = migrateLegacyModel || (rawSettings.schemaVersion !== 3);
  out.geminiModel = shouldMigrateGem
    ? migrateLegacyGeminiModel(rawGemModel)
    : (rawGemModel || defaults.geminiModel);

  // Shut-down Antigravity 05-2026 automatski prelazi na 09-2026
  if (!out.antigravityModel?.trim() || out.antigravityModel.trim() === 'antigravity-preview-05-2026') {
    out.antigravityModel = defaults.antigravityModel;
  }
  if (!out.antigravityBaseModel?.trim()) {
    out.antigravityBaseModel = defaults.antigravityBaseModel;
  }

  if (rawSettings.theme === 'light' || rawSettings.theme === 'dark' || rawSettings.theme === 'auto') {
    out.theme = rawSettings.theme;
  }

  if (rawSettings.lang === 'sr' || rawSettings.lang === 'en') {
    out.lang = rawSettings.lang;
  }

  if (rawSettings.responseStyle === 'concise' || rawSettings.responseStyle === 'detailed') {
    out.responseStyle = rawSettings.responseStyle;
  }

  if (typeof rawSettings.autoExtractMemory === 'boolean') {
    out.autoExtractMemory = rawSettings.autoExtractMemory;
  }

  if (Array.isArray(rawSettings.autoFallbackOrder) && rawSettings.autoFallbackOrder.length > 0) {
    const cleaned = rawSettings.autoFallbackOrder
      .map((p) => normalizeProviderChoice(p))
      .filter((p, idx, arr) => p !== 'auto' && arr.indexOf(p) === idx);
    for (const def of DEFAULT_FALLBACK_ORDER) {
      if (!cleaned.includes(def)) cleaned.push(def);
    }
    out.autoFallbackOrder = cleaned;
  }

  out.modelCatalogs = normalizeModelCatalogs(rawSettings.modelCatalogs);
  out.schemaVersion = 3;
  return out;
}

function normalizeStore(rawStore) {
  if (!isPlainObject(rawStore) || !isPlainObject(rawStore.workspaces)) {
    return createDefaultStore();
  }

  const workspaceEntries = Object.entries(rawStore.workspaces).filter(([, ws]) => isPlainObject(ws));
  if (workspaceEntries.length === 0) {
    return createDefaultStore();
  }

  const now = new Date().toISOString();
  const workspaces = {};
  for (const [key, rawWs] of workspaceEntries) {
    const id = typeof rawWs.id === 'string' && rawWs.id.trim() ? rawWs.id.trim() : key;
    const rawSessions = Array.isArray(rawWs.sessions) ? rawWs.sessions.filter(isPlainObject) : [];
    const sessions = rawSessions.length > 0
      ? rawSessions.map((s, idx) => ({
          id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : generateId('sess'),
          title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : `Sesija ${idx + 1}`,
          summary: typeof s.summary === 'string' ? s.summary : '',
          summaryThroughCount: Number.isFinite(s.summaryThroughCount) ? s.summaryThroughCount : 0,
          messages: Array.isArray(s.messages) ? s.messages.filter(isPlainObject) : [],
          ...(Array.isArray(s.mentalModelsApplied) ? { mentalModelsApplied: [...s.mentalModelsApplied] } : {}),
          createdAt: typeof s.createdAt === 'string' ? s.createdAt : now,
          updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : now
        }))
      : [createSession('Sesija 1')];

    const activeSessionId = sessions.some((s) => s.id === rawWs.activeSessionId)
      ? rawWs.activeSessionId
      : sessions[0].id;

    workspaces[id] = {
      id,
      name: typeof rawWs.name === 'string' && rawWs.name.trim() ? rawWs.name.trim() : 'Opšti rad',
      createdAt: typeof rawWs.createdAt === 'string' ? rawWs.createdAt : now,
      updatedAt: typeof rawWs.updatedAt === 'string' ? rawWs.updatedAt : now,
      activeProblem: isPlainObject(rawWs.activeProblem) ? rawWs.activeProblem : null,
      goals: Array.isArray(rawWs.goals) ? rawWs.goals.filter(isPlainObject) : [],
      memory: Array.isArray(rawWs.memory) ? rawWs.memory.filter(isPlainObject) : [],
      activeSessionId,
      sessions,
      pageSnapshots: isPlainObject(rawWs.pageSnapshots) ? rawWs.pageSnapshots : {}
    };
  }

  const wsIds = Object.keys(workspaces);
  const activeWorkspaceId = workspaces[rawStore.activeWorkspaceId]
    ? rawStore.activeWorkspaceId
    : wsIds[0];

  const userName = isPlainObject(rawStore.userProfile) && typeof rawStore.userProfile.name === 'string' && rawStore.userProfile.name.trim()
    ? rawStore.userProfile.name.trim()
    : null;

  return {
    schemaVersion: 3,
    userProfile: { name: userName },
    activeWorkspaceId,
    workspaces
  };
}

/**
 * Vraća podrazumevana podešavanja v3.
 */
export function createDefaultSettings() {
  return {
    schemaVersion: 3,
    lang: 'sr',
    responseStyle: 'concise',
    provider: 'gemini',
    autoFallbackOrder: [...DEFAULT_FALLBACK_ORDER],
    geminiModel: 'gemini-4-hydrogen',
    geminiCustomModel: '',
    geminiApiKey: '',
    antigravityApiKey: '',
    antigravityModel: 'antigravity-preview-09-2026',
    antigravityBaseModel: 'gemini-4-hydrogen',
    ollamaCloudApiKey: '',
    ollamaCloudModel: 'qwen3:32b',
    ollamaCloudEndpoint: 'https://ollama.com',
    mistralApiKey: '',
    mistralModel: 'mistral-small-latest',
    hfModel: 'google/gemma-2-2b-it',
    hfToken: '',
    openaiPreset: 'ollama_local',
    colabEndpoint: 'http://localhost:11434/v1',
    colabModel: 'gemma2:latest',
    colabToken: '',
    theme: 'auto',
    autoExtractMemory: true,
    modelCatalogs: {}
  };
}

/**
 * Kreira novu izolovanu sesiju sa svežim ID-em i timestampovima.
 */
export function createSession(title = 'Sesija 1') {
  const now = new Date().toISOString();
  return {
    id: generateId('sess'),
    title: typeof title === 'string' && title.trim() ? title.trim() : 'Sesija 1',
    summary: '',
    summaryThroughCount: 0,
    messages: [],
    createdAt: now,
    updatedAt: now
  };
}

/**
 * Kreira novi radni prostor sa jednom inicijalnom sesijom.
 */
export function createWorkspace(name = 'Opšti rad', id = null) {
  const now = new Date().toISOString();
  const initialSession = createSession('Sesija 1');
  return {
    id: typeof id === 'string' && id.trim() ? id.trim() : generateId('ws'),
    name: typeof name === 'string' && name.trim() ? name.trim() : 'Opšti rad',
    createdAt: now,
    updatedAt: now,
    activeProblem: null,
    goals: [],
    memory: [],
    activeSessionId: initialSession.id,
    sessions: [initialSession],
    pageSnapshots: {}
  };
}

/**
 * Kreira potpuno svež v3 store bez deljenih mutabilnih referenci.
 */
export function createDefaultStore() {
  const defaultWorkspace = createWorkspace('Opšti rad', 'ws_default');
  return {
    schemaVersion: 3,
    userProfile: { name: null },
    activeWorkspaceId: defaultWorkspace.id,
    workspaces: {
      [defaultWorkspace.id]: defaultWorkspace
    }
  };
}

/**
 * Nadograđuje ugašene/stare v1/v2 Gemini model ID-eve na podržane modele prilikom migracije.
 */
export function migrateLegacyGeminiModel(modelId) {
  if (typeof modelId !== 'string' || !modelId.trim()) {
    return 'gemini-4-hydrogen';
  }
  const id = modelId.trim();
  if (LEGACY_PRO_MODELS.has(id)) {
    return 'gemini-4-argon';
  }
  if (id === 'gemini-2.5-flash-lite') {
    return 'gemini-3.5-flash-lite';
  }
  if (LEGACY_FLASH_MODELS.has(id) || id.startsWith('gemini-2.0-') || id.startsWith('gemini-1.5-')) {
    return 'gemini-4-hydrogen';
  }
  return id;
}

/**
 * Migrira podešavanja iz `Downloads` v1 `chrome.storage.sync` formata u `settings_v3`.
 */
export function migrateFromSyncSettings(syncSettings = null, baseSettings = null) {
  const base = normalizeSettings(baseSettings || createDefaultSettings());
  if (!isPlainObject(syncSettings)) {
    return base;
  }

  const out = { ...base };
  if (typeof syncSettings.geminiApiKey === 'string' && syncSettings.geminiApiKey.trim() && !out.geminiApiKey) {
    out.geminiApiKey = syncSettings.geminiApiKey.trim();
  }
  if (typeof syncSettings.ollamaApiKey === 'string' && syncSettings.ollamaApiKey.trim() && !out.ollamaCloudApiKey) {
    out.ollamaCloudApiKey = syncSettings.ollamaApiKey.trim();
  }
  if (typeof syncSettings.ollamaModelId === 'string' && syncSettings.ollamaModelId.trim()) {
    out.ollamaCloudModel = syncSettings.ollamaModelId.trim();
  }
  if (typeof syncSettings.mistralApiKey === 'string' && syncSettings.mistralApiKey.trim() && !out.mistralApiKey) {
    out.mistralApiKey = syncSettings.mistralApiKey.trim();
  }
  if (typeof syncSettings.mistralModelId === 'string' && syncSettings.mistralModelId.trim()) {
    out.mistralModel = syncSettings.mistralModelId.trim();
  }
  if (typeof syncSettings.hfApiToken === 'string' && syncSettings.hfApiToken.trim() && !out.hfToken) {
    out.hfToken = syncSettings.hfApiToken.trim();
  }
  if (typeof syncSettings.hfModelId === 'string' && syncSettings.hfModelId.trim()) {
    out.hfModel = syncSettings.hfModelId.trim();
  }

  const dm = typeof syncSettings.defaultModel === 'string' ? syncSettings.defaultModel.trim() : '';
  if (dm) {
    if (dm === 'auto') out.provider = 'auto';
    else if (dm === 'ollama' || dm === 'ollama_cloud') out.provider = 'ollama_cloud';
    else if (dm === 'mistral') out.provider = 'mistral';
    else if (dm === 'huggingface') out.provider = 'huggingface';
    else if (dm === 'builtin' || dm === 'window_ai') out.provider = 'window_ai';
    else if (dm === 'offline' || dm === 'deterministic') out.provider = 'deterministic';
    else if (dm.startsWith('gemini-')) {
      out.provider = 'gemini';
      out.geminiModel = migrateLegacyGeminiModel(dm);
    }
  }

  if (syncSettings.theme === 'light' || syncSettings.theme === 'dark' || syncSettings.theme === 'auto') {
    out.theme = syncSettings.theme;
  }
  return out;
}

/**
 * Bezbedno migrira v1 podatke (cothinker_state + cothinker_settings) u v3 šemu.
 */
export function migrateFromV1(legacyState = null, legacySettings = null) {
  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  const now = new Date().toISOString();

  if (isPlainObject(legacyState)) {
    if (typeof legacyState.user_name === 'string' && legacyState.user_name.trim()) {
      store.userProfile.name = legacyState.user_name.trim();
    }

    if (isPlainObject(legacyState.active_problem)) {
      const p = legacyState.active_problem;
      ws.activeProblem = {
        id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : generateId('prob'),
        title: typeof p.title === 'string' ? p.title : String(p.title ?? ''),
        description: typeof p.description === 'string' ? p.description : String(p.description ?? ''),
        updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : (typeof p.updated_at === 'string' ? p.updated_at : now)
      };
    } else if (typeof legacyState.active_problem === 'string' && legacyState.active_problem.trim()) {
      ws.activeProblem = {
        id: generateId('prob'),
        title: legacyState.active_problem.trim(),
        description: '',
        updatedAt: now
      };
    }

    if (Array.isArray(legacyState.goals)) {
      const migratedGoals = [];
      for (const rawGoal of legacyState.goals) {
        if (!isPlainObject(rawGoal)) continue;
        const goalText = typeof rawGoal.goal === 'string'
          ? rawGoal.goal
          : (typeof rawGoal.title === 'string' ? rawGoal.title : '');
        migratedGoals.push({
          id: typeof rawGoal.id === 'string' && rawGoal.id.trim()
            ? rawGoal.id.trim()
            : nextGoalId(migratedGoals),
          goal: goalText,
          verification_criteria: typeof rawGoal.verification_criteria === 'string'
            ? rawGoal.verification_criteria
            : '',
          status: rawGoal.status === 'completed' ? 'completed' : 'pending',
          createdAt: typeof rawGoal.createdAt === 'string'
            ? rawGoal.createdAt
            : (typeof rawGoal.created_at === 'string' ? rawGoal.created_at : now),
          updatedAt: typeof rawGoal.updatedAt === 'string'
            ? rawGoal.updatedAt
            : (typeof rawGoal.updated_at === 'string' ? rawGoal.updated_at : now)
        });
      }
      ws.goals = migratedGoals;
    }

    const session = ws.sessions[0];
    if (Array.isArray(legacyState.history)) {
      session.messages = legacyState.history
        .filter((m) => isPlainObject(m))
        .map((m) => {
          const msg = {
            id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : generateId('msg'),
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: typeof m.content === 'string' ? m.content : String(m.content ?? ''),
            timestamp: typeof m.timestamp === 'string' ? m.timestamp : now
          };
          const modelKey = typeof m.modelKey === 'string' ? m.modelKey : (typeof m.model === 'string' ? m.model : null);
          if (modelKey) msg.modelKey = modelKey;
          const sanitizedAtt = sanitizeAttachmentsMeta(m.attachmentsMeta);
          if (sanitizedAtt) msg.attachmentsMeta = sanitizedAtt;
          return msg;
        });
    }

    if (Array.isArray(legacyState.mental_models_applied)) {
      session.mentalModelsApplied = legacyState.mental_models_applied.filter((k) => typeof k === 'string');
    }

    if (typeof legacyState.created_at === 'string') {
      ws.createdAt = legacyState.created_at;
      session.createdAt = legacyState.created_at;
    }
    if (typeof legacyState.updated_at === 'string') {
      ws.updatedAt = legacyState.updated_at;
      session.updatedAt = legacyState.updated_at;
    }
  }

  const settings = normalizeSettings(legacySettings, { migrateLegacyModel: true });
  return { store, settings };
}

/**
 * Učitava v3 store iz skladišta; automatski migrira iz `cothinker_v2` ili `cothinker_state`.
 */
export async function loadStore(storageArea = null) {
  const area = resolveStorageArea(storageArea);
  if (!area) {
    return createDefaultStore();
  }

  const data = await area.get([STORAGE_KEYS.STORE]);
  if (isPlainObject(data?.[STORAGE_KEYS.STORE])) {
    return normalizeStore(data[STORAGE_KEYS.STORE]);
  }

  const older = await area.get([
    STORAGE_KEYS.V2_STORE,
    STORAGE_KEYS.LEGACY_STATE,
    STORAGE_KEYS.LEGACY_SETTINGS,
    STORAGE_KEYS.SETTINGS
  ]);

  if (isPlainObject(older?.[STORAGE_KEYS.V2_STORE])) {
    const upgraded = normalizeStore(older[STORAGE_KEYS.V2_STORE]);
    await saveStore(upgraded, area);
    return upgraded;
  }

  const hasLegacyState = isPlainObject(older?.[STORAGE_KEYS.LEGACY_STATE]);
  const hasLegacySettings = isPlainObject(older?.[STORAGE_KEYS.LEGACY_SETTINGS]);

  if (hasLegacyState || hasLegacySettings) {
    const { store, settings } = migrateFromV1(
      older[STORAGE_KEYS.LEGACY_STATE],
      older[STORAGE_KEYS.LEGACY_SETTINGS]
    );
    await saveStore(store, area);
    if (hasLegacySettings && !isPlainObject(older?.[STORAGE_KEYS.SETTINGS])) {
      await saveSettings(settings, area);
    }
    return store;
  }

  return createDefaultStore();
}

/**
 * Čuva v3 store uz obavezno kloniranje i uklanjanje sirovih base64 dataUrl slika.
 */
export async function saveStore(store, storageArea = null) {
  const sanitized = sanitizeStoreForSave(store);
  const area = resolveStorageArea(storageArea);
  if (area) {
    await area.set({ [STORAGE_KEYS.STORE]: sanitized });
  }
  return sanitized;
}

/**
 * Učitava v3 podešavanja uz automatsku migraciju iz v2, v1 i Downloads `chrome.storage.sync`.
 */
export async function loadSettings(storageArea = null, syncArea = null) {
  const area = resolveStorageArea(storageArea);
  if (!area) {
    return createDefaultSettings();
  }

  const data = await area.get([STORAGE_KEYS.SETTINGS]);
  if (isPlainObject(data?.[STORAGE_KEYS.SETTINGS])) {
    return normalizeSettings(data[STORAGE_KEYS.SETTINGS]);
  }

  const older = await area.get([STORAGE_KEYS.V2_SETTINGS, STORAGE_KEYS.LEGACY_SETTINGS]);
  let base = null;
  if (isPlainObject(older?.[STORAGE_KEYS.V2_SETTINGS])) {
    base = normalizeSettings(older[STORAGE_KEYS.V2_SETTINGS], { migrateLegacyModel: true });
  } else if (isPlainObject(older?.[STORAGE_KEYS.LEGACY_SETTINGS])) {
    base = normalizeSettings(older[STORAGE_KEYS.LEGACY_SETTINGS], { migrateLegacyModel: true });
  }

  const sync = resolveSyncArea(syncArea, Boolean(storageArea));
  let syncData = null;
  if (sync) {
    try {
      syncData = await sync.get(null);
    } catch {
      syncData = null;
    }
  }

  if (base || isPlainObject(syncData)) {
    const migrated = migrateFromSyncSettings(syncData, base || createDefaultSettings());
    await saveSettings(migrated, area);
    return migrated;
  }

  return createDefaultSettings();
}

/**
 * Čuva normalizovana v3 podešavanja u skladište.
 */
export async function saveSettings(settings, storageArea = null) {
  const normalized = normalizeSettings(settings);
  const area = resolveStorageArea(storageArea);
  if (area) {
    await area.set({ [STORAGE_KEYS.SETTINGS]: normalized });
  }
  return normalized;
}

/**
 * Vraća aktivan workspace (ili prvi dostupni ako ID nedostaje).
 */
export function getActiveWorkspace(store) {
  if (!isPlainObject(store)) {
    const fresh = createDefaultStore();
    return fresh.workspaces[fresh.activeWorkspaceId];
  }
  if (!isPlainObject(store.workspaces)) {
    store.workspaces = {};
  }
  if (store.activeWorkspaceId && store.workspaces[store.activeWorkspaceId]) {
    return store.workspaces[store.activeWorkspaceId];
  }
  const first = Object.values(store.workspaces)[0];
  if (first) {
    store.activeWorkspaceId = first.id;
    return first;
  }
  const fallback = createWorkspace('Opšti rad', 'ws_default');
  store.workspaces[fallback.id] = fallback;
  store.activeWorkspaceId = fallback.id;
  return fallback;
}

/**
 * Vraća aktivnu sesiju u okviru radnog prostora (ili prvu dostupnu).
 */
export function getActiveSession(workspace) {
  if (!isPlainObject(workspace)) {
    return createSession('Sesija 1');
  }
  if (!Array.isArray(workspace.sessions) || workspace.sessions.length === 0) {
    const session = createSession('Sesija 1');
    workspace.sessions = [session];
    workspace.activeSessionId = session.id;
    return session;
  }
  const found = workspace.sessions.find((s) => s.id === workspace.activeSessionId);
  if (found) return found;
  workspace.activeSessionId = workspace.sessions[0].id;
  return workspace.sessions[0];
}

/**
 * Dodaje novi radni prostor i postavlja ga kao aktivan.
 */
export function addWorkspace(store, name) {
  const ws = createWorkspace(name);
  if (!isPlainObject(store.workspaces)) {
    store.workspaces = {};
  }
  store.workspaces[ws.id] = ws;
  store.activeWorkspaceId = ws.id;
  return ws;
}

/**
 * Briše radni prostor ako postoji više od jednog; čuva najmanje jedan radni prostor.
 */
export function deleteWorkspace(store, id) {
  if (!isPlainObject(store) || !isPlainObject(store.workspaces)) return false;
  const keys = Object.keys(store.workspaces);
  if (keys.length <= 1 || !store.workspaces[id]) {
    return false;
  }
  delete store.workspaces[id];
  if (store.activeWorkspaceId === id) {
    store.activeWorkspaceId = Object.keys(store.workspaces)[0];
  }
  return true;
}

/**
 * Dodaje novu sesiju u radni prostor i postavlja je kao aktivnu.
 */
export function addSession(workspace, title) {
  const fallbackTitle = Array.isArray(workspace?.sessions)
    ? `Sesija ${workspace.sessions.length + 1}`
    : 'Sesija 1';
  const session = createSession(typeof title === 'string' && title.trim() ? title : fallbackTitle);
  if (!Array.isArray(workspace.sessions)) {
    workspace.sessions = [];
  }
  workspace.sessions.push(session);
  workspace.activeSessionId = session.id;
  workspace.updatedAt = session.updatedAt;
  return session;
}

/**
 * Briše sesiju iz radnog prostora ako postoji više od jedne; čuva najmanje jednu sesiju.
 */
export function deleteSession(workspace, sessionId) {
  if (!isPlainObject(workspace) || !Array.isArray(workspace.sessions) || workspace.sessions.length <= 1) {
    return false;
  }
  const index = workspace.sessions.findIndex((s) => s.id === sessionId);
  if (index === -1) return false;
  workspace.sessions.splice(index, 1);
  if (workspace.activeSessionId === sessionId) {
    workspace.activeSessionId = workspace.sessions[0].id;
  }
  workspace.updatedAt = new Date().toISOString();
  return true;
}

/**
 * Generiše sledeći jedinstveni ID cilja (`GOAL-001`, `GOAL-002`, ...).
 */
export function nextGoalId(goals = []) {
  return nextSequentialId(goals, 'GOAL');
}

/**
 * Generiše sledeći jedinstveni ID stavke memorije (`MEM-001`, `MEM-002`, ...).
 */
export function nextMemoryId(memory = []) {
  return nextSequentialId(memory, 'MEM');
}

/**
 * Upisuje ili ažurira snapshot stranice (maks. 6000 znakova, FNV-1a hash, maks. 10 URL-ova).
 */
export function upsertPageSnapshot(workspace, snapshot) {
  if (!isPlainObject(workspace) || !isPlainObject(snapshot)) return;
  const url = typeof snapshot.url === 'string' ? snapshot.url.trim() : '';
  if (!url) return;

  if (!isPlainObject(workspace.pageSnapshots)) {
    workspace.pageSnapshots = {};
  }

  const truncatedText = String(snapshot.text ?? '').slice(0, MAX_SNAPSHOT_TEXT_CHARS);
  const capturedAt = typeof snapshot.capturedAt === 'string' && snapshot.capturedAt.trim()
    ? snapshot.capturedAt
    : new Date().toISOString();

  workspace.pageSnapshots[url] = {
    title: typeof snapshot.title === 'string' ? snapshot.title : String(snapshot.title ?? ''),
    text: truncatedText,
    hash: fnv1aHash(truncatedText),
    capturedAt
  };

  const keys = Object.keys(workspace.pageSnapshots);
  if (keys.length > MAX_SNAPSHOTS_PER_WORKSPACE) {
    const sorted = keys
      .map((k) => ({
        url: k,
        ts: Date.parse(workspace.pageSnapshots[k]?.capturedAt) || 0
      }))
      .sort((a, b) => a.ts - b.ts);

    const excess = sorted.length - MAX_SNAPSHOTS_PER_WORKSPACE;
    for (let i = 0; i < excess; i++) {
      delete workspace.pageSnapshots[sorted[i].url];
    }
  }
}
