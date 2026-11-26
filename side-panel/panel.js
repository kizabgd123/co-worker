/**
 * Co-Thinker / Coworker Assistant v3 — Side Panel Controller
 * Manifest V3 Chrome Extension (Zero-Build ESM)
 */

import {
  loadStore,
  saveStore,
  loadSettings,
  saveSettings,
  getActiveWorkspace,
  getActiveSession,
  addWorkspace,
  deleteWorkspace,
  addSession,
  deleteSession,
  nextGoalId,
  nextMemoryId,
  upsertPageSnapshot
} from './storage.js';
import {
  detectExplicitUserName,
  extractMemoryCandidates,
  addMemoryItem,
  updateSessionSummaryIfNeeded,
  computePageDiff
} from './memory.js';
import {
  MENTAL_MODELS,
  getPromptTemplates,
  selectModel
} from './models.js';
import {
  GEMINI_MODELS,
  supportsVision,
  buildDeterministicResponse,
  generateResponse,
  testConnection
} from './providers.js';
import {
  OPENAI_PRESETS,
  FALLBACK_GEMINI_MODELS,
  ANTIGRAVITY_BASE_MODELS,
  FALLBACK_ANTIGRAVITY_MODELS,
  FALLBACK_OLLAMA_CLOUD_MODELS,
  FALLBACK_MISTRAL_MODELS,
  FALLBACK_HF_MODELS,
  getGeminiModelsCached,
  getOllamaCloudModelsCached,
  getMistralModelsCached,
  getHuggingFaceModelsCached,
  listLocalModels
} from './catalogs.js';
import {
  runConversationWorkflow,
  getIncompleteRuns,
  clearAllRuns
} from './workflow.js';
import { parseModelOutput } from './response-parser.js';
import { escapeHtml, mdToHtml } from './markdown.js';
import { t, resolveLang } from './i18n.js';

const KIND_LABELS = {
  sr: {
    rule: 'Pravilo',
    decision: 'Odluka',
    preference: 'Preferencija',
    fact: 'Činjenica'
  },
  en: {
    rule: 'Rule',
    decision: 'Decision',
    preference: 'Preference',
    fact: 'Fact'
  }
};

const MAX_PROCESSED_PENDING_IDS = 100;

/**
 * Kreira atomski potrošač za `cothinker_pending_input` zahteve koji deduplikuje isti `requestId`
 * između hladnog starta (`init`) i `chrome.storage.onChanged`, obrađujući red sekvencijalno.
 */
export function createPendingInputConsumer({ onDispatch, onRemovePending } = {}) {
  const processedIds = new Set();
  let queue = Promise.resolve();

  function rememberId(id) {
    processedIds.add(id);
    if (processedIds.size > MAX_PROCESSED_PENDING_IDS) {
      const oldest = processedIds.values().next().value;
      processedIds.delete(oldest);
    }
  }

  return {
    enqueue(payload) {
      if (!payload || typeof payload !== 'object' || !String(payload.text || '').trim()) {
        return queue;
      }
      const id = payload.requestId || `${payload.timestamp || 0}_${String(payload.text).slice(0, 40)}`;
      if (processedIds.has(id)) {
        return queue;
      }
      rememberId(id);

      queue = queue
        .then(async () => {
          if (typeof onRemovePending === 'function') {
            await onRemovePending(payload);
          }
          if (typeof onDispatch === 'function') {
            await onDispatch(payload);
          }
        })
        .catch((err) => {
          console.warn('[Co-Thinker] Pending input dispatch error:', err);
        });
      return queue;
    },
    hasProcessed(id) {
      return processedIds.has(id);
    }
  };
}

/**
 * Vraća origin pattern za opcionalnu HTTP dozvolu ako je endpoint nestandardni ne-localhost HTTP URL.
 */
export function extractHttpOriginForPermission(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' || !parsed.hostname) return null;
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]') {
      return null;
    }
    return `http://${parsed.hostname}/*`;
  } catch {
    return null;
  }
}

/**
 * Formatira početnu (onboarding ili povratničku) poruku za aktivni radni prostor.
 */
export function formatBootstrapMessage({ userProfile, workspace, session, lang = 'sr' } = {}) {
  const isEn = resolveLang(lang) === 'en';
  const messages = Array.isArray(session?.messages) ? session.messages : [];
  const wsName = workspace?.name || (isEn ? 'General' : 'Opšti rad');
  const goals = Array.isArray(workspace?.goals) ? workspace.goals : [];
  const pendingGoals = goals.filter((g) => g?.status === 'pending');
  const memoryCount = Array.isArray(workspace?.memory) ? workspace.memory.length : 0;
  const prob = workspace?.activeProblem;

  if (messages.length === 0 && !prob?.title && memoryCount === 0 && pendingGoals.length === 0 && !userProfile?.name) {
    if (isEn) {
      return [
        '👋 **Hello! I am your Co-Thinker / Coworker v3 assistant.**',
        '',
        'I help with **agent prompts**, **browser context analysis** (text + diff + screenshot), and **project memory** across Gemini, Ollama Cloud, Mistral & local models.',
        '',
        'What is your name and what are we working on today?'
      ].join('\n');
    }
    return [
      '👋 **Pozdrav! Ja sam vaš Co-Thinker / Coworker v3 asistent.**',
      '',
      'Pomažem vam u sastavljanju **promptova za agente**, **analizi trenutnog dešavanja u pregledaču** (tekst + izmene + screenshot) i **trajnom pamćenju** uz Gemini, Ollama Cloud, Mistral i lokalne modele.',
      '',
      'Kako se zovete i na čemu danas radimo?'
    ].join('\n');
  }

  const name = userProfile?.name || (isEn ? 'friend' : 'kolega');
  const lines = isEn
    ? [`👋 **Welcome back, ${name}!**`, '', `**Project:** ${wsName}`]
    : [`👋 **Dobrodošli nazad, ${name}!**`, '', `**Projekat:** ${wsName}`];

  if (prob?.title) {
    lines.push(isEn
      ? `**Active problem:** ${prob.title}${prob.description ? ` — *${prob.description}*` : ''}`
      : `**Aktivni problem:** ${prob.title}${prob.description ? ` — *${prob.description}*` : ''}`);
  }
  if (pendingGoals.length > 0) {
    lines.push(isEn
      ? `**Active goals:** ${pendingGoals.length} pending`
      : `**Aktivni ciljevi:** ${pendingGoals.length} na čekanju`);
  }
  if (memoryCount > 0) {
    lines.push(isEn
      ? `**Memory:** ${memoryCount} saved items`
      : `**Memorija:** ${memoryCount} sačuvanih stavki`);
  }
  lines.push('', isEn
    ? 'Pick a quick template below or type your next step.'
    : 'Izaberite brzi šablon ispod ili napišite sledeći korak.');
  return lines.join('\n');
}

/**
 * Formatira sesiju i kontekst projekta kao čitljiv Markdown fajl za eksport.
 */
export function formatConversationMarkdown({ workspace, session, lang = 'sr' } = {}) {
  const resolvedLang = resolveLang(lang);
  const labels = KIND_LABELS[resolvedLang];
  const wsName = workspace?.name || (resolvedLang === 'en' ? 'Workspace' : 'Radni prostor');
  const sessTitle = session?.title || (resolvedLang === 'en' ? 'Session' : 'Sesija');
  const lines = [`# ${wsName} — ${sessTitle}`, ''];

  if (workspace?.activeProblem?.title) {
    lines.push(resolvedLang === 'en' ? '## Active Problem' : '## Aktivni problem', `- **${workspace.activeProblem.title}**`);
    if (workspace.activeProblem.description) {
      lines.push(`  ${workspace.activeProblem.description}`);
    }
    lines.push('');
  }

  const goals = Array.isArray(workspace?.goals) ? workspace.goals : [];
  if (goals.length > 0) {
    lines.push(resolvedLang === 'en' ? '## Goals' : '## Ciljevi');
    for (const g of goals) {
      const mark = g.status === 'completed' ? 'x' : ' ';
      const criteria = g.verification_criteria
        ? ` *(${resolvedLang === 'en' ? 'Verification' : 'Verifikacija'}: ${g.verification_criteria})*`
        : '';
      lines.push(`- [${mark}] **${g.id}:** ${g.goal}${criteria}`);
    }
    lines.push('');
  }

  const memory = Array.isArray(workspace?.memory) ? workspace.memory : [];
  if (memory.length > 0) {
    lines.push(resolvedLang === 'en' ? '## Persistent Memory' : '## Trajna memorija');
    for (const m of memory) {
      lines.push(`- **[${labels[m.kind] || m.kind}]** ${m.text}`);
    }
    lines.push('');
  }

  if (session?.summary) {
    lines.push(resolvedLang === 'en' ? '## Earlier Summary' : '## Sažetak ranijih poruka', session.summary, '');
  }

  lines.push(resolvedLang === 'en' ? '## Conversation' : '## Razgovor', '');
  const messages = Array.isArray(session?.messages) ? session.messages : [];
  for (const msg of messages) {
    const who = msg.role === 'user'
      ? (resolvedLang === 'en' ? 'User' : 'Korisnik')
      : `Co-Thinker (${msg.modelKey || 'Coworker'})`;
    lines.push(`### ${who}`, msg.content || '', '');
  }
  return lines.join('\n');
}

/**
 * Odlučuje da li izvučeni kontekst predstavlja punu stranicu za praćenje snapshot diff-a.
 */
export function shouldTrackPageSnapshot(context) {
  if (!context || context.errorCode || context.isRestricted || context.selected) {
    return false;
  }
  return Boolean(String(context.url || '').trim() && String(context.text || '').trim());
}

/**
 * Normalizuje tip akcije koji se ponavlja nakon odobravanja nedostajuće HTTP dozvole.
 */
export function resolvePermissionRetryAction(retryAction) {
  return retryAction === 'screenshot' ? 'screenshot' : 'page';
}

/**
 * Bezbedno renderuje AI izlaz sa razdvojenim `<details class="thinking-block">` blokom i odgovorom.
 */
export function renderAiMessageHtml(rawText, { extraReasoning = '', isStreaming = false, lang = 'sr' } = {}) {
  const { reasoning, answer } = parseModelOutput(rawText || '', { extraReasoning });
  const isEn = resolveLang(lang) === 'en';
  let html = '';

  if (reasoning) {
    const summaryLabel = isStreaming && !answer
      ? (isEn ? '💭 Model reasoning…' : '💭 Model rezonuje…')
      : (isEn ? '💭 Model reasoning' : '💭 Razmišljanje modela');
    const openAttr = isStreaming && !answer ? ' open' : '';
    html += `<details class="thinking-block"${openAttr}><summary class="thinking-summary">${escapeHtml(summaryLabel)}</summary><div class="thinking-body">${escapeHtml(reasoning)}</div></details>`;
  }

  if (answer) {
    html += mdToHtml(answer);
  } else if (!reasoning) {
    html += mdToHtml(rawText || '…');
  }

  return html;
}

// ── UI Stanje (samo u memoriji panela) ──────────────────────────────────────

let appStore = null;
let appSettings = null;
let activePageContext = null;
let activePageDiff = null;
let activeScreenshot = null;
let pendingPermissionOrigin = null;
let pendingPermissionRetryAction = 'page';
let activeAbortController = null;
let isSending = false;
let memoryFilterKind = 'all';
let lastFailedRequest = null;
let lastAutoAddedMemoryIds = [];
let pendingRecoveryRun = null;

// ── Jezik (i18n) i UI pomoćnici ─────────────────────────────────────────────

function getLang() {
  return resolveLang(appSettings?.lang);
}

function applyLanguage(lang) {
  const resolved = resolveLang(lang);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('lang', resolved);
  }

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(resolved, key);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(resolved, key));
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (key) el.setAttribute('title', t(resolved, key));
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (key) el.setAttribute('aria-label', t(resolved, key));
  });

  updateResponseStyleUi(appSettings?.responseStyle || 'concise');
  renderQuickTemplates();
}

function applyTheme(theme) {
  const value = theme === 'light' || theme === 'dark' ? theme : 'auto';
  document.documentElement.setAttribute('data-theme', value);
}

function updateResponseStyleUi(style) {
  const isConcise = style !== 'detailed';
  const toggleBtn = document.getElementById('toggle-concise');
  const selectStyle = document.getElementById('setting-response-style');
  const isEn = getLang() === 'en';
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-active', isConcise);
    toggleBtn.setAttribute('aria-pressed', String(isConcise));
    toggleBtn.textContent = isConcise
      ? (isEn ? '✂️ Concise' : '✂️ Sažet')
      : (isEn ? '📖 Detailed' : '📖 Detaljan');
  }
  if (selectStyle) {
    selectStyle.value = isConcise ? 'concise' : 'detailed';
  }
}

function showBadge(model) {
  const badge = document.getElementById('model-badge');
  if (!badge || !model) return;
  badge.textContent = `${model.emoji} ${model.name}`;
  badge.style.background = `${model.color}18`;
  badge.style.color = model.color;
  badge.style.borderColor = `${model.color}44`;
  badge.classList.remove('hidden');
}

function updateTabCounts() {
  const ws = getActiveWorkspace(appStore);
  const memCount = document.getElementById('memory-tab-count');
  const goalsCount = document.getElementById('goals-tab-count');
  if (memCount) memCount.textContent = String(ws.memory?.length || 0);
  if (goalsCount) {
    const pending = (ws.goals || []).filter((g) => g.status === 'pending').length;
    goalsCount.textContent = String(pending);
  }
}

function switchTab(selectedId) {
  const tabs = document.querySelectorAll('.tab');
  const panels = document.querySelectorAll('.panel');
  tabs.forEach((tab) => {
    const selected = tab.id === selectedId;
    tab.setAttribute('aria-selected', String(selected));
  });
  panels.forEach((panel) => {
    const targetTabId = `tab-${panel.id.replace('panel-', '')}`;
    if (targetTabId === selectedId) {
      panel.removeAttribute('hidden');
      panel.setAttribute('tabindex', '0');
    } else {
      panel.setAttribute('hidden', '');
      panel.removeAttribute('tabindex');
    }
  });
}

function setupAccessibleTabs() {
  const tabList = document.querySelector('.tab-list');
  if (!tabList) return;
  const tabs = Array.from(tabList.querySelectorAll('.tab'));
  tabList.addEventListener('keydown', (e) => {
    const idx = tabs.indexOf(document.activeElement);
    if (idx === -1) return;
    let next = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next !== null) {
      e.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    }
  });
}

function showTabError(message, originPattern = null, retryAction = 'page') {
  const banner = document.getElementById('tab-error-banner');
  const textEl = document.getElementById('tab-error-text');
  const grantBtn = document.getElementById('btn-grant-tab-permission');
  if (!banner || !textEl || !grantBtn) return;

  pendingPermissionOrigin = originPattern || null;
  pendingPermissionRetryAction = resolvePermissionRetryAction(retryAction);
  textEl.textContent = message;
  grantBtn.classList.toggle('hidden', !originPattern);
  banner.classList.remove('hidden');
}

function hideTabError() {
  pendingPermissionOrigin = null;
  pendingPermissionRetryAction = 'page';
  document.getElementById('tab-error-banner')?.classList.add('hidden');
}

function showApiError(message) {
  const banner = document.getElementById('api-error-banner');
  const textEl = document.getElementById('api-error-text');
  if (!banner || !textEl) return;
  textEl.textContent = message;
  banner.classList.remove('hidden');
}

function hideApiError() {
  lastFailedRequest = null;
  document.getElementById('api-error-banner')?.classList.add('hidden');
}

function showAutoMemoryToast(addedIds) {
  lastAutoAddedMemoryIds = addedIds;
  const toast = document.getElementById('auto-memory-toast');
  const textEl = document.getElementById('auto-memory-toast-text');
  if (!toast || !textEl) return;
  const isEn = getLang() === 'en';
  textEl.textContent = isEn
    ? `📌 Saved to project memory (${addedIds.length}).`
    : `📌 Zapamćeno u memoriju projekta (${addedIds.length}).`;
  toast.classList.remove('hidden');
}

function hideAutoMemoryToast() {
  lastAutoAddedMemoryIds = [];
  document.getElementById('auto-memory-toast')?.classList.add('hidden');
}

async function checkPendingRecoveryBanner() {
  const banner = document.getElementById('recovery-banner');
  const textEl = document.getElementById('recovery-banner-text');
  if (!banner || !textEl) return;

  try {
    const runs = await getIncompleteRuns();
    if (!runs || runs.length === 0) {
      pendingRecoveryRun = null;
      banner.classList.add('hidden');
      return;
    }
    runs.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    pendingRecoveryRun = runs[0];
    const excerpt = String(pendingRecoveryRun.userMessage || '').trim().slice(0, 60);
    const isEn = getLang() === 'en';
    textEl.textContent = isEn
      ? `Interrupted request found ("${excerpt || 'query'}"). Resume?`
      : `Pronađen je nedovršeni zahtev („${excerpt || 'upit'}“). Obnoviti?`;
    banner.classList.remove('hidden');
  } catch {
    banner.classList.add('hidden');
  }
}

// ── Dinamički katalozi i brzi switcher modela ────────────────────────────────

function getCatalogForProvider(provider) {
  const catalogs = appSettings?.modelCatalogs || {};
  if (provider === 'gemini') {
    const cached = catalogs.gemini?.models;
    if (Array.isArray(cached) && cached.length > 0) return cached;
    return [...FALLBACK_GEMINI_MODELS];
  }
  if (provider === 'antigravity') {
    return [...FALLBACK_ANTIGRAVITY_MODELS];
  }
  if (provider === 'ollama_cloud') {
    const cached = catalogs.ollama_cloud?.models;
    if (Array.isArray(cached) && cached.length > 0) return cached;
    return [...FALLBACK_OLLAMA_CLOUD_MODELS];
  }
  if (provider === 'mistral') {
    const cached = catalogs.mistral?.models;
    if (Array.isArray(cached) && cached.length > 0) return cached;
    return [...FALLBACK_MISTRAL_MODELS];
  }
  if (provider === 'huggingface') {
    const cached = catalogs.huggingface?.models;
    if (Array.isArray(cached) && cached.length > 0) return cached;
    return [...FALLBACK_HF_MODELS];
  }
  if (provider === 'openai_compatible') {
    const cached = catalogs.ollama_local?.models;
    if (Array.isArray(cached) && cached.length > 0) return cached;
    const defModel = appSettings?.colabModel || 'gemma2:latest';
    return [{ id: defModel, name: defModel }];
  }
  return [];
}

function populateSelectWithModels(selectEl, models, currentId, { includeCustom = false } = {}) {
  if (!selectEl) return;
  selectEl.innerHTML = '';
  const ids = new Set();
  for (const m of models) {
    if (!m?.id || ids.has(m.id)) continue;
    ids.add(m.id);
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.name || m.id;
    selectEl.appendChild(opt);
  }
  if (currentId && currentId !== 'custom' && !ids.has(currentId)) {
    const opt = document.createElement('option');
    opt.value = currentId;
    opt.textContent = currentId;
    selectEl.appendChild(opt);
  }
  if (includeCustom) {
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = t(getLang(), 'optionGeminiCustom');
    selectEl.appendChild(customOpt);
  }
  if (currentId) {
    selectEl.value = currentId;
  } else if (selectEl.options.length > 0) {
    selectEl.selectedIndex = 0;
  }
}

function getActiveModelIdForProvider(provider) {
  if (provider === 'gemini') {
    return appSettings.geminiModel === 'custom'
      ? (appSettings.geminiCustomModel || 'gemini-4-hydrogen')
      : (appSettings.geminiModel || 'gemini-4-hydrogen');
  }
  if (provider === 'antigravity') return appSettings.antigravityModel || 'antigravity-preview-09-2026';
  if (provider === 'ollama_cloud') return appSettings.ollamaCloudModel || 'qwen3:32b';
  if (provider === 'mistral') return appSettings.mistralModel || 'mistral-small-latest';
  if (provider === 'huggingface') return appSettings.hfModel || 'google/gemma-2-2b-it';
  if (provider === 'openai_compatible') return appSettings.colabModel || 'gemma2:latest';
  return '';
}

function syncQuickSwitcherFromSettings() {
  const provSel = document.getElementById('select-provider');
  const modelSel = document.getElementById('select-quick-model');
  if (!provSel || !modelSel || !appSettings) return;

  const prov = appSettings.provider || 'gemini';
  provSel.value = prov;

  if (prov === 'auto' || prov === 'window_ai' || prov === 'deterministic') {
    modelSel.innerHTML = '';
    const opt = document.createElement('option');
    opt.value = prov;
    opt.textContent = prov === 'auto' ? 'Auto Chain' : (prov === 'window_ai' ? 'Chrome Built-in' : 'Offline');
    modelSel.appendChild(opt);
    modelSel.disabled = true;
    return;
  }

  modelSel.disabled = false;
  const models = getCatalogForProvider(prov);
  const currentId = getActiveModelIdForProvider(prov);
  populateSelectWithModels(modelSel, models, currentId);
}

function syncCatalogDropdownsFromSettings() {
  const gemModels = getCatalogForProvider('gemini');
  const gemSel = document.getElementById('setting-gemini-model');
  if (gemSel) {
    const known = new Set(gemModels.map((m) => m.id));
    const current = appSettings.geminiModel === 'custom' || !known.has(appSettings.geminiModel)
      ? 'custom'
      : appSettings.geminiModel;
    populateSelectWithModels(gemSel, gemModels, current, { includeCustom: true });
    updateCustomGeminiVisibility(gemSel.value);
    const gemCustomEl = document.getElementById('setting-gemini-custom-model');
    if (gemCustomEl && current === 'custom' && !gemCustomEl.value && appSettings.geminiModel && appSettings.geminiModel !== 'custom') {
      gemCustomEl.value = appSettings.geminiModel;
    }
  }

  populateSelectWithModels(
    document.getElementById('setting-antigravity-model'),
    getCatalogForProvider('antigravity'),
    appSettings.antigravityModel || 'antigravity-preview-09-2026'
  );
  populateSelectWithModels(
    document.getElementById('setting-antigravity-base-model'),
    ANTIGRAVITY_BASE_MODELS,
    appSettings.antigravityBaseModel || 'gemini-4-hydrogen'
  );
  updateAntigravityBaseVisibility(appSettings.antigravityModel || 'antigravity-preview-09-2026');

  populateSelectWithModels(
    document.getElementById('setting-ollama-cloud-model-select'),
    getCatalogForProvider('ollama_cloud'),
    appSettings.ollamaCloudModel
  );
  populateSelectWithModels(
    document.getElementById('setting-mistral-model-select'),
    getCatalogForProvider('mistral'),
    appSettings.mistralModel
  );
  populateSelectWithModels(
    document.getElementById('setting-hf-model-select'),
    getCatalogForProvider('huggingface'),
    appSettings.hfModel
  );
  populateSelectWithModels(
    document.getElementById('setting-openai-model-select'),
    getCatalogForProvider('openai_compatible'),
    appSettings.colabModel
  );
}

async function refreshProviderCatalog(provider, { force = true } = {}) {
  const statusMap = {
    gemini: 'gemini-catalog-status',
    ollama_cloud: 'ollama-cloud-catalog-status',
    mistral: 'mistral-catalog-status',
    huggingface: 'hf-catalog-status',
    openai_compatible: 'local-catalog-status'
  };
  const statusEl = document.getElementById(statusMap[provider]);
  const lang = getLang();
  if (statusEl) statusEl.textContent = t(lang, 'catalogLoading');

  const formVals = readSettingsFromForm();
  let res;
  if (provider === 'gemini') {
    res = await getGeminiModelsCached({
      apiKey: formVals.geminiApiKey,
      cachedCatalog: appSettings?.modelCatalogs?.gemini,
      force
    });
  } else if (provider === 'ollama_cloud') {
    res = await getOllamaCloudModelsCached({
      apiKey: formVals.ollamaCloudApiKey,
      cachedCatalog: appSettings?.modelCatalogs?.ollama_cloud,
      force
    });
  } else if (provider === 'mistral') {
    res = await getMistralModelsCached({
      apiKey: formVals.mistralApiKey,
      cachedCatalog: appSettings?.modelCatalogs?.mistral,
      force
    });
  } else if (provider === 'huggingface') {
    res = await getHuggingFaceModelsCached({
      apiKey: formVals.hfToken,
      cachedCatalog: appSettings?.modelCatalogs?.huggingface,
      force
    });
  } else if (provider === 'openai_compatible') {
    res = await listLocalModels({
      endpoint: formVals.colabEndpoint,
      apiKey: formVals.colabToken
    });
  }

  if (res && Array.isArray(res.models) && res.models.length > 0) {
    const cacheKey = provider === 'openai_compatible' ? 'ollama_local' : provider;
    appSettings.modelCatalogs = {
      ...(appSettings.modelCatalogs || {}),
      [cacheKey]: { models: res.models, fetchedAt: res.fetchedAt || Date.now() }
    };
    appSettings = await saveSettings(appSettings);
    syncCatalogDropdownsFromSettings();
    syncQuickSwitcherFromSettings();
    if (statusEl) {
      statusEl.textContent = res.error
        ? `${t(lang, 'catalogError')}: ${res.error} (${res.models.length} fallback)`
        : (lang === 'en' ? `✓ Loaded ${res.models.length} models` : `✓ Učitano ${res.models.length} modela`);
    }
  } else if (statusEl) {
    statusEl.textContent = res?.error
      ? `${t(lang, 'catalogError')}: ${res.error}`
      : t(lang, 'catalogEmpty');
  }
}

// ── Kontekst stranice & Screenshot ──────────────────────────────────────────

function attachPageContext(context) {
  const banner = document.getElementById('page-context-banner');
  const titleEl = document.getElementById('context-banner-title');
  const diffEl = document.getElementById('context-diff-badge');
  if (!banner || !titleEl || !diffEl) return;

  if (!context || context.errorCode || context.isRestricted) {
    activePageContext = null;
    activePageDiff = null;
    banner.classList.add('hidden');
    diffEl.classList.add('hidden');
    if (context?.error) {
      showTabError(context.error, context.originPattern || null);
    }
    return;
  }

  hideTabError();
  const ws = getActiveWorkspace(appStore);
  const url = context.url || '';
  if (shouldTrackPageSnapshot(context)) {
    const prevSnapshot = ws.pageSnapshots?.[url];
    activePageDiff = prevSnapshot ? computePageDiff(prevSnapshot.text, context.text) : null;
    upsertPageSnapshot(ws, {
      url,
      title: context.title || url,
      text: context.text,
      capturedAt: context.capturedAt || new Date().toISOString()
    });
    saveStore(appStore).catch(() => {});
  } else {
    activePageDiff = null;
  }

  activePageContext = context;
  const rawTitle = (context.title || context.url || 'Aktivna stranica').trim();
  const displayTitle = rawTitle.length > 36 ? `${rawTitle.slice(0, 36)}…` : rawTitle;
  const isEn = getLang() === 'en';
  titleEl.textContent = context.selected
    ? `${isEn ? 'Selection' : 'Selekcija'}: ${displayTitle}`
    : `${isEn ? 'Page' : 'Stranica'}: ${displayTitle}`;
  titleEl.title = `${context.title || ''}\n${context.url || ''}`.trim();

  if (activePageDiff && (activePageDiff.addedCount > 0 || activePageDiff.removedCount > 0)) {
    diffEl.textContent = `Δ +${activePageDiff.addedCount} / -${activePageDiff.removedCount}`;
    diffEl.classList.remove('hidden');
  } else {
    diffEl.classList.add('hidden');
  }
  banner.classList.remove('hidden');
}

function updateScreenshotBar() {
  const bar = document.getElementById('screenshot-preview-bar');
  const img = document.getElementById('screenshot-preview-img');
  const warn = document.getElementById('screenshot-vision-warning');
  if (!bar || !img || !warn) return;

  if (!activeScreenshot?.dataUrl) {
    bar.classList.add('hidden');
    img.removeAttribute('src');
    return;
  }
  img.src = activeScreenshot.dataUrl;
  const visionOk = supportsVision(appSettings?.provider, appSettings);
  warn.classList.toggle('hidden', visionOk);
  bar.classList.remove('hidden');
}

async function requestActivePageContext() {
  if (typeof chrome === 'undefined' || !chrome?.runtime?.sendMessage) return null;
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_PAGE_CONTEXT' });
    const ctx = response?.context || null;
    if (ctx) {
      attachPageContext(ctx);
      return ctx;
    }
    showTabError('Nije moguće pročitati aktivni tab.');
  } catch (err) {
    showTabError(`Greška pri čitanju taba: ${err.message}`);
  }
  return null;
}

async function requestTabScreenshot() {
  if (typeof chrome === 'undefined' || !chrome?.runtime?.sendMessage) return null;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'CAPTURE_TAB_SCREENSHOT' });
    if (res?.ok && res.dataUrl) {
      hideTabError();
      activeScreenshot = res;
      updateScreenshotBar();
      return res;
    }
    showTabError(res?.error || 'Snimanje ekrana nije uspelo.', res?.originPattern || null, 'screenshot');
  } catch (err) {
    showTabError(`Greška pri snimanju ekrana: ${err.message}`);
  }
  return null;
}

// ── Render poruka i akcije na porukama ──────────────────────────────────────

function openQuickRememberForm(col, defaultText) {
  const existing = col.querySelector('.msg__quick-remember');
  if (existing) {
    existing.remove();
    return;
  }
  const isEn = getLang() === 'en';
  const box = document.createElement('div');
  box.className = 'msg__quick-remember';
  box.innerHTML = `
    <select class="form-select qr-kind">
      <option value="rule">${isEn ? 'Rule' : 'Pravilo'}</option>
      <option value="decision">${isEn ? 'Decision' : 'Odluka'}</option>
      <option value="preference">${isEn ? 'Preference' : 'Preferencija'}</option>
      <option value="fact" selected>${isEn ? 'Fact' : 'Činjenica'}</option>
    </select>
    <textarea class="form-input form-textarea qr-text" rows="2" maxlength="400"></textarea>
    <div class="form-actions">
      <button type="button" class="btn-mini btn-mini--primary qr-save">${isEn ? 'Save' : 'Sačuvaj'}</button>
      <button type="button" class="btn-mini qr-cancel">${isEn ? 'Cancel' : 'Otkaži'}</button>
    </div>
  `;
  const ta = box.querySelector('.qr-text');
  ta.value = String(defaultText || '').trim().slice(0, 400);

  box.querySelector('.qr-cancel').addEventListener('click', () => box.remove());
  box.querySelector('.qr-save').addEventListener('click', async () => {
    const ws = getActiveWorkspace(appStore);
    const kind = box.querySelector('.qr-kind').value;
    const text = ta.value.trim();
    if (!text) return;
    addMemoryItem(ws, { kind, text, source: 'manual' }, () => nextMemoryId(ws.memory));
    await saveStore(appStore);
    renderMemoryPanel();
    updateTabCounts();
    box.remove();
  });

  col.appendChild(box);
  ta.focus();
}

function createMessageElement(msg) {
  const role = msg.role === 'user' ? 'user' : 'ai';
  const isEn = getLang() === 'en';
  const wrapper = document.createElement('div');
  wrapper.className = `msg msg--${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'msg__avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = role === 'ai' ? '🧠' : '👤';

  const col = document.createElement('div');
  col.className = 'msg__content-col';

  if (Array.isArray(msg.attachmentsMeta) && msg.attachmentsMeta.length > 0) {
    const metaRow = document.createElement('div');
    metaRow.className = 'msg__meta-attachments';
    for (const att of msg.attachmentsMeta) {
      const pill = document.createElement('span');
      pill.className = 'msg__attach-pill';
      pill.textContent = att.kind === 'screenshot'
        ? `📸 ${att.title || (isEn ? 'Screenshot' : 'Snimak ekrana')}`
        : `📄 ${att.title || (isEn ? 'Page' : 'Stranica')}`;
      metaRow.appendChild(pill);
    }
    col.appendChild(metaRow);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg__bubble';
  if (role === 'ai') {
    bubble.innerHTML = renderAiMessageHtml(msg.content || '', {
      extraReasoning: msg.reasoning || '',
      isStreaming: false,
      lang: getLang()
    });
  } else {
    bubble.textContent = msg.content || '';
  }
  col.appendChild(bubble);

  const actions = document.createElement('div');
  actions.className = 'msg__actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn-msg-action';
  copyBtn.textContent = isEn ? '📋 Copy' : '📋 Kopiraj';
  copyBtn.setAttribute('aria-label', isEn ? 'Copy message' : 'Kopiraj poruku');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(bubble.dataset.rawContent ?? msg.content ?? '');
      copyBtn.textContent = isEn ? '✓ Copied' : '✓ Kopirano';
      setTimeout(() => { copyBtn.textContent = isEn ? '📋 Copy' : '📋 Kopiraj'; }, 1800);
    } catch {
      // Clipboard blokiran
    }
  });
  actions.appendChild(copyBtn);

  const rememberBtn = document.createElement('button');
  rememberBtn.type = 'button';
  rememberBtn.className = 'btn-msg-action';
  rememberBtn.textContent = isEn ? '📌 Remember' : '📌 Zapamti';
  rememberBtn.setAttribute('aria-label', isEn ? 'Save to memory' : 'Sačuvaj u trajnu memoriju');
  rememberBtn.addEventListener('click', () => {
    openQuickRememberForm(col, bubble.dataset.rawContent ?? msg.content ?? '');
  });
  actions.appendChild(rememberBtn);

  const probBtn = document.createElement('button');
  probBtn.type = 'button';
  probBtn.className = 'btn-msg-action';
  probBtn.textContent = isEn ? '🎯 Problem' : '🎯 Problem';
  probBtn.setAttribute('aria-label', isEn ? 'Set as active problem' : 'Postavi kao aktivni problem');
  probBtn.addEventListener('click', async () => {
    const raw = (bubble.dataset.rawContent ?? msg.content ?? '').trim();
    if (!raw) return;
    const ws = getActiveWorkspace(appStore);
    ws.activeProblem = {
      id: `prob_${Date.now()}`,
      title: raw.split('\n')[0].slice(0, 80),
      description: raw.slice(0, 400),
      updatedAt: new Date().toISOString()
    };
    await saveStore(appStore);
    renderMemoryPanel();
    probBtn.textContent = isEn ? '✓ Set' : '✓ Postavljeno';
    setTimeout(() => { probBtn.textContent = '🎯 Problem'; }, 1800);
  });
  actions.appendChild(probBtn);

  col.appendChild(actions);
  wrapper.appendChild(avatar);
  wrapper.appendChild(col);
  return { wrapper, bubble };
}

function appendMessageToDom(msg) {
  const chatScroll = document.getElementById('chat-scroll');
  if (!chatScroll) return null;
  const { wrapper, bubble } = createMessageElement(msg);
  bubble.dataset.rawContent = msg.content || '';
  chatScroll.appendChild(wrapper);
  chatScroll.scrollTop = chatScroll.scrollHeight;
  return { wrapper, bubble };
}

function renderActiveSessionChat() {
  const chatScroll = document.getElementById('chat-scroll');
  if (!chatScroll) return;
  chatScroll.innerHTML = '';

  const ws = getActiveWorkspace(appStore);
  const session = getActiveSession(ws);
  if (Array.isArray(session.messages) && session.messages.length > 0) {
    for (const msg of session.messages) {
      appendMessageToDom(msg);
    }
  } else {
    appendMessageToDom({
      role: 'assistant',
      content: formatBootstrapMessage({
        userProfile: appStore.userProfile,
        workspace: ws,
        session,
        lang: getLang()
      }),
      modelKey: 'Coworker'
    });
  }
}

// ── Render Workspace-a, Sesija, Memorije, Ciljeva i Brzih Šablona ──────────

function renderWorkspaceAndSessionBars() {
  const wsSelect = document.getElementById('select-workspace');
  const sessSelect = document.getElementById('select-session');
  const activeWs = getActiveWorkspace(appStore);
  const activeSess = getActiveSession(activeWs);

  if (wsSelect) {
    wsSelect.innerHTML = '';
    for (const ws of Object.values(appStore.workspaces)) {
      const opt = document.createElement('option');
      opt.value = ws.id;
      opt.textContent = ws.name;
      wsSelect.appendChild(opt);
    }
    wsSelect.value = activeWs.id;
  }

  if (sessSelect) {
    sessSelect.innerHTML = '';
    for (const sess of activeWs.sessions) {
      const opt = document.createElement('option');
      opt.value = sess.id;
      opt.textContent = `${sess.title} (${sess.messages?.length || 0})`;
      sessSelect.appendChild(opt);
    }
    sessSelect.value = activeSess.id;
  }

  const delWsBtn = document.getElementById('btn-delete-workspace');
  if (delWsBtn) delWsBtn.disabled = Object.keys(appStore.workspaces).length <= 1;

  const delSessBtn = document.getElementById('btn-delete-session');
  if (delSessBtn) delSessBtn.disabled = activeWs.sessions.length <= 1;
}

function renderQuickTemplates() {
  const container = document.getElementById('quick-templates');
  if (!container) return;
  container.innerHTML = '';

  const templates = getPromptTemplates(getLang());
  for (const tpl of templates) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-chip';
    btn.textContent = tpl.label;
    btn.addEventListener('click', () => {
      const modeEl = document.getElementById('select-mode');
      const inputEl = document.getElementById('user-input');
      if (modeEl) modeEl.value = tpl.modelKey;
      if (inputEl) {
        const existing = inputEl.value.trim();
        inputEl.value = existing ? `${tpl.promptPrefix}${existing}` : tpl.promptPrefix;
        inputEl.dispatchEvent(new Event('input'));
        inputEl.focus();
      }
    });
    container.appendChild(btn);
  }
}

function renderMemoryPanel() {
  const ws = getActiveWorkspace(appStore);
  const session = getActiveSession(ws);
  const lang = getLang();
  const kindLabels = KIND_LABELS[lang];

  const nameInput = document.getElementById('memory-user-name');
  if (nameInput) nameInput.value = appStore.userProfile?.name || '';

  const probTitle = document.getElementById('memory-problem-title');
  const probDesc = document.getElementById('memory-problem-desc');
  if (probTitle) probTitle.value = ws.activeProblem?.title || '';
  if (probDesc) probDesc.value = ws.activeProblem?.description || '';

  const summaryEl = document.getElementById('memory-session-summary');
  if (summaryEl) {
    summaryEl.textContent = session.summary
      ? session.summary
      : t(lang, 'noSummaryText');
  }

  const listEl = document.getElementById('memory-list');
  const emptyEl = document.getElementById('memory-empty');
  if (!listEl || !emptyEl) return;

  const items = (ws.memory || []).filter((item) => memoryFilterKind === 'all' || item.kind === memoryFilterKind);
  listEl.innerHTML = '';

  if (items.length === 0) {
    emptyEl.removeAttribute('hidden');
    return;
  }
  emptyEl.setAttribute('hidden', '');

  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'goal-item';
    li.innerHTML = `
      <div class="goal-body">
        <div class="goal-id"><span class="kind-pill">${escapeHtml(kindLabels[item.kind] || item.kind)}</span> ${escapeHtml(item.id)}</div>
        <div class="goal-text">${escapeHtml(item.text)}</div>
      </div>
      <div class="item-actions">
        <button type="button" class="btn-mini btn-edit-mem" data-mem-id="${escapeHtml(item.id)}">✎</button>
        <button type="button" class="btn-mini btn-mini--danger btn-del-mem" data-mem-id="${escapeHtml(item.id)}">🗑</button>
      </div>
    `;
    listEl.appendChild(li);
  }
}

function renderGoalsPanel() {
  const ws = getActiveWorkspace(appStore);
  const goals = ws.goals || [];
  const listEl = document.getElementById('goals-list');
  const emptyEl = document.getElementById('goals-empty');
  if (!listEl || !emptyEl) return;

  listEl.innerHTML = '';
  if (goals.length === 0) {
    emptyEl.removeAttribute('hidden');
    return;
  }
  emptyEl.setAttribute('hidden', '');

  for (const goal of goals) {
    const li = document.createElement('li');
    li.className = `goal-item${goal.status === 'completed' ? ' goal-item--completed' : ''}`;
    li.innerHTML = `
      <button type="button" class="goal-check" aria-label="${goal.status === 'completed' ? 'Completed' : 'Pending'}" data-goal-id="${escapeHtml(goal.id)}">
        ${goal.status === 'completed' ? '✓' : ''}
      </button>
      <div class="goal-body">
        <div class="goal-id">${escapeHtml(goal.id)}</div>
        <div class="goal-text">${escapeHtml(goal.goal)}</div>
        ${goal.verification_criteria ? `<div class="goal-criteria">✓ ${escapeHtml(goal.verification_criteria)}</div>` : ''}
      </div>
      <div class="item-actions">
        <button type="button" class="btn-mini btn-edit-goal" data-goal-id="${escapeHtml(goal.id)}">✎</button>
        <button type="button" class="btn-mini btn-mini--danger btn-del-goal" data-goal-id="${escapeHtml(goal.id)}">🗑</button>
      </div>
    `;
    listEl.appendChild(li);
  }
}

function renderAllViews() {
  renderWorkspaceAndSessionBars();
  renderActiveSessionChat();
  renderMemoryPanel();
  renderGoalsPanel();
  updateTabCounts();
}

// ── Glavni tok slanja poruke sa Durable Workflow Engine + streamingom ──────────

function setSendingUi(sending) {
  isSending = sending;
  const sendBtn = document.getElementById('btn-send');
  const stopBtn = document.getElementById('btn-stop');
  const input = document.getElementById('user-input');
  const thinking = document.getElementById('thinking-overlay');
  const statusText = document.getElementById('thinking-status-text');

  for (const id of [
    'select-workspace', 'select-session', 'select-provider', 'select-quick-model',
    'btn-new-session', 'btn-new-session-header', 'btn-new-workspace',
    'btn-delete-workspace', 'btn-delete-session'
  ]) {
    const el = document.getElementById(id);
    if (el) el.disabled = sending;
  }

  if (sending) {
    if (statusText) statusText.textContent = t(getLang(), 'thinkingText');
    if (sendBtn) sendBtn.setAttribute('hidden', '');
    if (stopBtn) stopBtn.removeAttribute('hidden');
    if (thinking) thinking.removeAttribute('hidden');
  } else {
    if (stopBtn) stopBtn.setAttribute('hidden', '');
    if (sendBtn) {
      sendBtn.removeAttribute('hidden');
      sendBtn.disabled = !input || input.value.trim().length === 0;
    }
    if (thinking) thinking.setAttribute('hidden', '');
    if (appStore) renderWorkspaceAndSessionBars();
    if (appSettings) syncQuickSwitcherFromSettings();
  }
}

async function sendMessage(customText = null, customForcedModel = null, extraPageContext = null) {
  if (isSending) return;

  const input = document.getElementById('user-input');
  const text = (customText !== null ? customText : (input?.value || '')).trim();
  if (!text) return;

  document.getElementById('recovery-banner')?.classList.add('hidden');
  pendingRecoveryRun = null;

  if (extraPageContext) {
    attachPageContext(extraPageContext);
  }

  if (customText === null && input) {
    input.value = '';
    input.style.height = 'auto';
  }

  hideApiError();
  hideAutoMemoryToast();
  setSendingUi(true);

  activeAbortController = new AbortController();
  const ws = getActiveWorkspace(appStore);
  const session = getActiveSession(ws);
  const lang = getLang();

  const detectedName = detectExplicitUserName(
    text,
    appStore.userProfile?.name || null,
    (session.messages?.length || 0) === 0
  );
  if (detectedName && detectedName !== appStore.userProfile.name) {
    appStore.userProfile.name = detectedName;
  }

  if (appSettings?.autoExtractMemory) {
    const candidates = extractMemoryCandidates(text);
    const addedIds = [];
    for (const c of candidates) {
      const added = addMemoryItem(ws, { ...c, source: 'auto' }, () => nextMemoryId(ws.memory));
      if (added) addedIds.push(added.id);
    }
    if (addedIds.length > 0) {
      showAutoMemoryToast(addedIds);
      renderMemoryPanel();
      updateTabCounts();
    }
  }

  const attachmentsMeta = [];
  if (activePageContext) {
    attachmentsMeta.push({ kind: 'page', title: activePageContext.title || activePageContext.url || 'Stranica' });
  }
  if (activeScreenshot?.dataUrl) {
    attachmentsMeta.push({ kind: 'screenshot', title: activeScreenshot.title || 'Snimak ekrana', capturedAt: activeScreenshot.capturedAt });
  }

  const userMsg = {
    id: `msg_${Date.now()}_u`,
    role: 'user',
    content: text,
    attachmentsMeta,
    timestamp: new Date().toISOString()
  };
  session.messages.push(userMsg);
  appendMessageToDom(userMsg);

  const selectModeEl = document.getElementById('select-mode');
  const selectedModeValue = customForcedModel || (selectModeEl ? selectModeEl.value : 'auto');
  const forcedKey = selectedModeValue !== 'auto' ? selectedModeValue : null;
  const model = selectModel(text, forcedKey);
  showBadge(model);

  const aiDom = appendMessageToDom({ role: 'assistant', content: '…', modelKey: model.key });
  const chatScroll = document.getElementById('chat-scroll');
  let renderPending = false;
  let streamEnded = false;
  let latestPartial = '';
  let latestReasoning = '';

  const scheduleStreamRender = () => {
    if (streamEnded || renderPending || !aiDom?.bubble) return;
    renderPending = true;
    const isLarge = latestPartial.length > 4000;
    const delaySchedule = isLarge
      ? (fn) => setTimeout(fn, 80)
      : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16));

    delaySchedule(() => {
      renderPending = false;
      if (streamEnded || !aiDom?.bubble) return;
      const parsed = parseModelOutput(latestPartial, { extraReasoning: latestReasoning });
      aiDom.bubble.dataset.rawContent = parsed.answer || latestPartial;
      aiDom.bubble.innerHTML = renderAiMessageHtml(latestPartial, {
        extraReasoning: latestReasoning,
        isStreaming: true,
        lang
      });
      if (chatScroll) chatScroll.scrollTop = chatScroll.scrollHeight;
    });
  };

  const context = {
    workspace: ws,
    userProfile: appStore.userProfile,
    pageContext: activePageContext,
    pageDiff: activePageDiff,
    screenshot: activeScreenshot,
    hasScreenshot: Boolean(activeScreenshot?.dataUrl),
    sessionSummary: session.summary,
    lang,
    responseStyle: appSettings?.responseStyle || 'concise'
  };

  try {
    const historyForRequest = session.messages.slice(0, -1);
    const res = await runConversationWorkflow({
      workspaceId: ws.id,
      sessionId: session.id,
      forcedModelKey: forcedKey,
      userMessage: text,
      model,
      history: historyForRequest,
      generateResponseFn: generateResponse,
      settings: appSettings,
      context,
      signal: activeAbortController.signal,
      onToken: (partialText) => {
        latestPartial = partialText;
        scheduleStreamRender();
      },
      onReasoning: (partialReasoning) => {
        latestReasoning = partialReasoning;
        scheduleStreamRender();
      },
      onStep: (stepName, info) => {
        const statusText = document.getElementById('thinking-status-text');
        if (!statusText) return;
        if (stepName === 'BACKOFF') {
          statusText.textContent = lang === 'en'
            ? `Rate limited — retrying (#${info.attempt})…`
            : `Prekoračen limit — ponovni pokušaj (#${info.attempt})…`;
        } else if (stepName === 'DISPATCH') {
          statusText.textContent = t(lang, 'thinkingText');
        }
      }
    });
    streamEnded = true;

    if (res.ok) {
      const parsedFinal = parseModelOutput(res.text || '', { extraReasoning: res.reasoning || latestReasoning });
      let finalAnswer = parsedFinal.answer || res.text || '';
      const notices = [];

      if (res.visionSkippedWarning) {
        notices.push(lang === 'en'
          ? `> ℹ️ *Note: Active provider (${res.provider}) does not support images — reply uses text context only.*`
          : `> ℹ️ *Napomena: Aktivni provajder (${res.provider}) ne podržava slike — odgovor je zasnovan samo na tekstualnom kontekstu.*`);
      }

      if (Array.isArray(res.attempts) && res.attempts.length > 1) {
        const failed = res.attempts.slice(0, -1)
          .map((a) => `${a.provider} (${a.status || a.errorCode || 'err'})`)
          .join(', ');
        notices.push(lang === 'en'
          ? `> ⚡ *${res.provider} (${res.model}) · fallback after: ${failed}*`
          : `> ⚡ *${res.provider} (${res.model}) · fallback posle: ${failed}*`);
      }

      if (notices.length > 0) {
        finalAnswer = `${notices.join('\n')}\n\n${finalAnswer}`;
      }

      if (aiDom?.bubble) {
        aiDom.bubble.dataset.rawContent = finalAnswer;
        aiDom.bubble.innerHTML = renderAiMessageHtml(finalAnswer, {
          extraReasoning: parsedFinal.reasoning,
          isStreaming: false,
          lang
        });
      }

      session.messages.push({
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        content: finalAnswer,
        ...(parsedFinal.reasoning ? { reasoning: parsedFinal.reasoning } : {}),
        modelKey: model.key,
        timestamp: new Date().toISOString()
      });

      if (activeScreenshot) {
        activeScreenshot = null;
        updateScreenshotBar();
      }

      updateSessionSummaryIfNeeded(session);
      await saveStore(appStore);
      renderWorkspaceAndSessionBars();
      renderMemoryPanel();
    } else if (res.errorCode === 'aborted') {
      const parsedPartial = parseModelOutput(latestPartial, { extraReasoning: latestReasoning });
      const partial = parsedPartial.answer.trim();
      const abortSuffix = lang === 'en' ? '*(Generation stopped.)*' : '*(Generisanje zaustavljeno.)*';
      const abortEmpty = lang === 'en' ? '⏹ *Generation stopped.*' : '⏹ *Generisanje je zaustavljeno.*';
      const abortNote = partial ? `${partial}\n\n${abortSuffix}` : abortEmpty;

      if (aiDom?.bubble) {
        aiDom.bubble.dataset.rawContent = abortNote;
        aiDom.bubble.innerHTML = renderAiMessageHtml(abortNote, {
          extraReasoning: parsedPartial.reasoning,
          isStreaming: false,
          lang
        });
      }
      if (partial) {
        session.messages.push({
          id: `msg_${Date.now()}_a`,
          role: 'assistant',
          content: abortNote,
          ...(parsedPartial.reasoning ? { reasoning: parsedPartial.reasoning } : {}),
          modelKey: model.key,
          timestamp: new Date().toISOString()
        });
      }
      await saveStore(appStore);
    } else {
      if (aiDom?.wrapper) aiDom.wrapper.remove();
      lastFailedRequest = { userMessage: text, model, context };
      showApiError(`${res.provider || 'AI'} (${res.status || res.errorCode || 'err'}): ${res.errorMessage}`);
      await saveStore(appStore);
    }
  } catch (err) {
    streamEnded = true;
    if (aiDom?.wrapper) aiDom.wrapper.remove();
    lastFailedRequest = { userMessage: text, model, context };
    showApiError(`${lang === 'en' ? 'Unexpected error' : 'Neočekivana greška'}: ${err.message}`);
  } finally {
    activeAbortController = null;
    setSendingUi(false);
    if (chatScroll) chatScroll.scrollTop = chatScroll.scrollHeight;
    input?.focus();
  }
}

// ── Podešavanja UI pomoćnici ────────────────────────────────────────────────

function syncSettingsFormFromState() {
  const langEl = document.getElementById('select-lang');
  const themeEl = document.getElementById('setting-theme');
  const styleEl = document.getElementById('setting-response-style');
  const autoMemEl = document.getElementById('setting-auto-memory');
  const provEl = document.getElementById('setting-provider');

  const gemKeyEl = document.getElementById('setting-gemini-key');
  const gemCustomEl = document.getElementById('setting-gemini-custom-model');

  const agyKeyEl = document.getElementById('setting-antigravity-key');
  const agyBaseEl = document.getElementById('setting-antigravity-base-model');

  const ollKeyEl = document.getElementById('setting-ollama-cloud-key');
  const ollModelEl = document.getElementById('setting-ollama-cloud-model');

  const misKeyEl = document.getElementById('setting-mistral-key');
  const misModelEl = document.getElementById('setting-mistral-model');

  const presetEl = document.getElementById('setting-openai-preset');
  const openAiEpEl = document.getElementById('setting-openai-endpoint');
  const openAiModelEl = document.getElementById('setting-openai-model');
  const openAiKeyEl = document.getElementById('setting-openai-key');

  const hfModelEl = document.getElementById('setting-hf-model');
  const hfTokenEl = document.getElementById('setting-hf-token');

  if (langEl) langEl.value = getLang();
  if (themeEl) themeEl.value = appSettings.theme || 'auto';
  if (styleEl) styleEl.value = appSettings.responseStyle || 'concise';
  if (autoMemEl) autoMemEl.checked = appSettings.autoExtractMemory !== false;

  const prov = appSettings.provider === 'colab' ? 'openai_compatible' : (appSettings.provider || 'gemini');
  if (provEl) provEl.value = prov;
  updateProviderVisibility(prov);

  if (gemKeyEl) gemKeyEl.value = appSettings.geminiApiKey || '';
  if (gemCustomEl) gemCustomEl.value = appSettings.geminiCustomModel || '';

  if (agyKeyEl) agyKeyEl.value = appSettings.antigravityApiKey || '';
  if (agyBaseEl) agyBaseEl.value = appSettings.antigravityBaseModel || 'gemini-4-hydrogen';

  if (ollKeyEl) ollKeyEl.value = appSettings.ollamaCloudApiKey || '';
  if (ollModelEl) ollModelEl.value = appSettings.ollamaCloudModel || 'qwen3:32b';

  if (misKeyEl) misKeyEl.value = appSettings.mistralApiKey || '';
  if (misModelEl) misModelEl.value = appSettings.mistralModel || 'mistral-small-latest';

  if (presetEl) presetEl.value = appSettings.openaiPreset || 'ollama_local';
  if (openAiEpEl) openAiEpEl.value = appSettings.colabEndpoint || 'http://localhost:11434/v1';
  if (openAiModelEl) openAiModelEl.value = appSettings.colabModel || 'gemma2:latest';
  if (openAiKeyEl) openAiKeyEl.value = appSettings.colabToken || '';

  if (hfModelEl) hfModelEl.value = appSettings.hfModel || 'google/gemma-2-2b-it';
  if (hfTokenEl) hfTokenEl.value = appSettings.hfToken || '';

  syncCatalogDropdownsFromSettings();
  syncQuickSwitcherFromSettings();
}

function updateProviderVisibility(prov) {
  const groups = {
    auto: document.getElementById('group-auto'),
    gemini: document.getElementById('group-gemini'),
    antigravity: document.getElementById('group-antigravity'),
    ollama_cloud: document.getElementById('group-ollama-cloud'),
    mistral: document.getElementById('group-mistral'),
    openai_compatible: document.getElementById('group-openai'),
    huggingface: document.getElementById('group-hf')
  };
  for (const [key, el] of Object.entries(groups)) {
    if (!el) continue;
    el.hidden = key !== (prov === 'colab' ? 'openai_compatible' : prov);
  }
}

function updateCustomGeminiVisibility(modelVal) {
  const customGroup = document.getElementById('group-gemini-custom');
  if (customGroup) customGroup.hidden = modelVal !== 'custom';
}

function updateAntigravityBaseVisibility(agentVal) {
  const baseGroup = document.getElementById('group-antigravity-base');
  if (baseGroup) baseGroup.hidden = String(agentVal || '').startsWith('deep-research');
}

function readSettingsFromForm() {
  return {
    ...(appSettings || {}),
    lang: resolveLang(document.getElementById('select-lang')?.value || appSettings?.lang),
    responseStyle: document.getElementById('setting-response-style')?.value === 'detailed' ? 'detailed' : 'concise',
    provider: document.getElementById('setting-provider')?.value || 'gemini',
    theme: document.getElementById('setting-theme')?.value || 'auto',
    autoExtractMemory: Boolean(document.getElementById('setting-auto-memory')?.checked),
    geminiApiKey: document.getElementById('setting-gemini-key')?.value?.trim() || '',
    geminiModel: document.getElementById('setting-gemini-model')?.value || 'gemini-4-hydrogen',
    geminiCustomModel: document.getElementById('setting-gemini-custom-model')?.value?.trim() || '',
    antigravityApiKey: document.getElementById('setting-antigravity-key')?.value?.trim() || '',
    antigravityModel: document.getElementById('setting-antigravity-model')?.value || 'antigravity-preview-09-2026',
    antigravityBaseModel: document.getElementById('setting-antigravity-base-model')?.value || 'gemini-4-hydrogen',
    ollamaCloudApiKey: document.getElementById('setting-ollama-cloud-key')?.value?.trim() || '',
    ollamaCloudModel: document.getElementById('setting-ollama-cloud-model')?.value?.trim() || 'qwen3:32b',
    mistralApiKey: document.getElementById('setting-mistral-key')?.value?.trim() || '',
    mistralModel: document.getElementById('setting-mistral-model')?.value?.trim() || 'mistral-small-latest',
    openaiPreset: document.getElementById('setting-openai-preset')?.value || 'ollama_local',
    colabEndpoint: document.getElementById('setting-openai-endpoint')?.value?.trim() || 'http://localhost:11434/v1',
    colabModel: document.getElementById('setting-openai-model')?.value?.trim() || 'gemma2:latest',
    colabToken: document.getElementById('setting-openai-key')?.value?.trim() || '',
    hfModel: document.getElementById('setting-hf-model')?.value?.trim() || 'google/gemma-2-2b-it',
    hfToken: document.getElementById('setting-hf-token')?.value?.trim() || ''
  };
}

async function requestHttpOriginPermissionFromClick(originPattern) {
  if (!originPattern || typeof chrome === 'undefined' || !chrome?.permissions?.request) {
    return true;
  }
  try {
    return await chrome.permissions.request({ origins: [originPattern] });
  } catch {
    return false;
  }
}

// ── Inicijalizacija i povezivanje događaja ───────────────────────────────────

async function init() {
  setupAccessibleTabs();
  appStore = await loadStore();
  appSettings = await loadSettings();
  applyTheme(appSettings.theme);

  syncSettingsFormFromState();
  applyLanguage(appSettings.lang);
  renderAllViews();
  await checkPendingRecoveryBanner();

  // Tabovi
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.id));
  });

  // Header akcije
  document.getElementById('btn-inspect-page')?.addEventListener('click', async () => {
    const ctx = await requestActivePageContext();
    if (ctx && !ctx.errorCode && !ctx.isRestricted) {
      switchTab('tab-chat');
      document.getElementById('user-input')?.focus();
    }
  });

  document.getElementById('btn-theme-toggle')?.addEventListener('click', async () => {
    const order = ['auto', 'light', 'dark'];
    const idx = order.indexOf(appSettings.theme || 'auto');
    appSettings.theme = order[(idx + 1) % order.length];
    applyTheme(appSettings.theme);
    const themeEl = document.getElementById('setting-theme');
    if (themeEl) themeEl.value = appSettings.theme;
    await saveSettings(appSettings);
  });

  document.getElementById('btn-export-md')?.addEventListener('click', () => {
    const ws = getActiveWorkspace(appStore);
    const session = getActiveSession(ws);
    const md = formatConversationMarkdown({ workspace: ws, session, lang: getLang() });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug = ws.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sesija';
    const a = document.createElement('a');
    a.href = url;
    a.download = `cothinker-${slug}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  async function startNewSessionInActiveWorkspace() {
    const ws = getActiveWorkspace(appStore);
    const label = getLang() === 'en' ? 'Session' : 'Sesija';
    addSession(ws, `${label} ${ws.sessions.length + 1}`);
    hideApiError();
    hideAutoMemoryToast();
    await saveStore(appStore);
    renderAllViews();
    switchTab('tab-chat');
    document.getElementById('user-input')?.focus();
  }

  document.getElementById('btn-new-session-header')?.addEventListener('click', startNewSessionInActiveWorkspace);
  document.getElementById('btn-new-session')?.addEventListener('click', startNewSessionInActiveWorkspace);

  // Chat quick controls: Concise/Detailed toggle + Provider + Model switcher
  document.getElementById('toggle-concise')?.addEventListener('click', async () => {
    appSettings.responseStyle = appSettings.responseStyle === 'detailed' ? 'concise' : 'detailed';
    appSettings = await saveSettings(appSettings);
    updateResponseStyleUi(appSettings.responseStyle);
  });

  document.getElementById('select-provider')?.addEventListener('change', async (e) => {
    appSettings.provider = e.target.value;
    appSettings = await saveSettings(appSettings);
    syncSettingsFormFromState();
    updateScreenshotBar();
  });

  document.getElementById('select-quick-model')?.addEventListener('change', async (e) => {
    const modelId = e.target.value;
    const prov = appSettings.provider;
    if (prov === 'gemini') appSettings.geminiModel = modelId;
    else if (prov === 'antigravity') appSettings.antigravityModel = modelId;
    else if (prov === 'ollama_cloud') appSettings.ollamaCloudModel = modelId;
    else if (prov === 'mistral') appSettings.mistralModel = modelId;
    else if (prov === 'huggingface') appSettings.hfModel = modelId;
    else if (prov === 'openai_compatible') appSettings.colabModel = modelId;
    appSettings = await saveSettings(appSettings);
    syncSettingsFormFromState();
    updateScreenshotBar();
  });

  // Recovery banner
  document.getElementById('btn-recovery-resume')?.addEventListener('click', async () => {
    const run = pendingRecoveryRun;
    pendingRecoveryRun = null;
    document.getElementById('recovery-banner')?.classList.add('hidden');
    await clearAllRuns();
    if (run?.userMessage) {
      await sendMessage(run.userMessage, run.forcedModelKey || null);
    }
  });
  document.getElementById('btn-recovery-discard')?.addEventListener('click', async () => {
    pendingRecoveryRun = null;
    document.getElementById('recovery-banner')?.classList.add('hidden');
    await clearAllRuns();
  });

  function resetWorkspaceContextUi() {
    activePageContext = null;
    activePageDiff = null;
    activeScreenshot = null;
    document.getElementById('page-context-banner')?.classList.add('hidden');
    updateScreenshotBar();
    hideApiError();
    hideAutoMemoryToast();
    hideTabError();
  }

  // Workspace akcije
  document.getElementById('select-workspace')?.addEventListener('change', async (e) => {
    appStore.activeWorkspaceId = e.target.value;
    resetWorkspaceContextUi();
    await saveStore(appStore);
    renderAllViews();
  });

  let workspaceFormMode = 'create';
  const wsForm = document.getElementById('workspace-inline-form');
  const wsNameInput = document.getElementById('workspace-name-input');
  const wsDelConfirm = document.getElementById('workspace-delete-confirm');

  document.getElementById('btn-new-workspace')?.addEventListener('click', () => {
    workspaceFormMode = 'create';
    wsDelConfirm?.setAttribute('hidden', '');
    if (wsNameInput) wsNameInput.value = '';
    wsForm?.removeAttribute('hidden');
    wsNameInput?.focus();
  });

  document.getElementById('btn-rename-workspace')?.addEventListener('click', () => {
    workspaceFormMode = 'rename';
    wsDelConfirm?.setAttribute('hidden', '');
    if (wsNameInput) wsNameInput.value = getActiveWorkspace(appStore).name;
    wsForm?.removeAttribute('hidden');
    wsNameInput?.focus();
  });

  document.getElementById('btn-cancel-workspace')?.addEventListener('click', () => {
    wsForm?.setAttribute('hidden', '');
  });

  document.getElementById('btn-save-workspace')?.addEventListener('click', async () => {
    const name = wsNameInput?.value?.trim();
    if (!name) return;
    if (workspaceFormMode === 'create') {
      addWorkspace(appStore, name);
      resetWorkspaceContextUi();
    } else {
      getActiveWorkspace(appStore).name = name;
    }
    wsForm?.setAttribute('hidden', '');
    await saveStore(appStore);
    renderAllViews();
  });

  document.getElementById('btn-delete-workspace')?.addEventListener('click', () => {
    wsForm?.setAttribute('hidden', '');
    wsDelConfirm?.removeAttribute('hidden');
  });
  document.getElementById('btn-cancel-delete-workspace')?.addEventListener('click', () => {
    wsDelConfirm?.setAttribute('hidden', '');
  });
  document.getElementById('btn-confirm-delete-workspace')?.addEventListener('click', async () => {
    deleteWorkspace(appStore, appStore.activeWorkspaceId);
    wsDelConfirm?.setAttribute('hidden', '');
    resetWorkspaceContextUi();
    await saveStore(appStore);
    renderAllViews();
  });

  // Session akcije
  document.getElementById('select-session')?.addEventListener('change', async (e) => {
    const ws = getActiveWorkspace(appStore);
    ws.activeSessionId = e.target.value;
    hideApiError();
    hideAutoMemoryToast();
    await saveStore(appStore);
    renderAllViews();
  });

  const sessDelConfirm = document.getElementById('session-delete-confirm');
  document.getElementById('btn-delete-session')?.addEventListener('click', () => {
    sessDelConfirm?.removeAttribute('hidden');
  });
  document.getElementById('btn-cancel-delete-session')?.addEventListener('click', () => {
    sessDelConfirm?.setAttribute('hidden', '');
  });
  document.getElementById('btn-confirm-delete-session')?.addEventListener('click', async () => {
    const ws = getActiveWorkspace(appStore);
    deleteSession(ws, ws.activeSessionId);
    sessDelConfirm?.setAttribute('hidden', '');
    hideApiError();
    hideAutoMemoryToast();
    await saveStore(appStore);
    renderAllViews();
  });

  let isSummarizing = false;
  async function summarizeActiveSessionWithAi() {
    if (isSummarizing || isSending) return;
    const ws = getActiveWorkspace(appStore);
    const session = getActiveSession(ws);
    if (!session.messages || session.messages.length === 0) return;

    if (appSettings?.provider === 'deterministic') {
      showApiError(getLang() === 'en'
        ? 'AI summarization requires an online AI provider in Settings.'
        : 'AI sažimanje zahteva online AI provajdera u Podešavanjima.');
      return;
    }

    isSummarizing = true;
    const sumBtn1 = document.getElementById('btn-summarize-session');
    const sumBtn2 = document.getElementById('btn-memory-summarize-ai');
    if (sumBtn1) sumBtn1.disabled = true;
    if (sumBtn2) sumBtn2.disabled = true;
    try {
      const transcript = session.messages
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${(m.content || '').slice(0, 600)}`)
        .join('\n\n');
      const prompt = getLang() === 'en'
        ? `Summarize the key facts, decisions, errors and conclusions from this session in 5-8 crisp bullet points:\n\n${transcript}`
        : `Sažmi najvažnije činjenice, odluke, greške i zaključke ove sesije u 5-8 kratkih tačaka na jeziku razgovora:\n\n${transcript}`;
      const res = await generateResponse({
        userMessage: prompt,
        model: MENTAL_MODELS.Coworker,
        settings: appSettings,
        context: { lang: getLang(), responseStyle: 'concise' }
      });
      if (res.ok && !res.isOfflineFallback) {
        session.summary = res.text.trim();
        session.summaryThroughCount = session.messages.length;
        await saveStore(appStore);
        renderMemoryPanel();
        switchTab('tab-memory');
      } else {
        showApiError(res.errorMessage || 'AI summarization failed.');
      }
    } finally {
      isSummarizing = false;
      if (sumBtn1) sumBtn1.disabled = false;
      if (sumBtn2) sumBtn2.disabled = false;
    }
  }

  document.getElementById('btn-summarize-session')?.addEventListener('click', summarizeActiveSessionWithAi);
  document.getElementById('btn-memory-summarize-ai')?.addEventListener('click', summarizeActiveSessionWithAi);

  // Kontekst taba i Screenshot
  document.getElementById('btn-attach-tab')?.addEventListener('click', requestActivePageContext);
  document.getElementById('btn-remove-context')?.addEventListener('click', () => {
    activePageContext = null;
    activePageDiff = null;
    document.getElementById('page-context-banner')?.classList.add('hidden');
  });

  document.getElementById('btn-capture-screenshot')?.addEventListener('click', requestTabScreenshot);
  document.getElementById('btn-remove-screenshot')?.addEventListener('click', () => {
    activeScreenshot = null;
    updateScreenshotBar();
  });

  document.getElementById('btn-grant-tab-permission')?.addEventListener('click', async () => {
    const origin = pendingPermissionOrigin;
    const retryAction = pendingPermissionRetryAction;
    if (!origin) return;
    const granted = await requestHttpOriginPermissionFromClick(origin);
    if (granted) {
      hideTabError();
      if (retryAction === 'screenshot') await requestTabScreenshot();
      else await requestActivePageContext();
    }
  });
  document.getElementById('btn-dismiss-tab-error')?.addEventListener('click', hideTabError);

  document.getElementById('btn-dismiss-api-error')?.addEventListener('click', hideApiError);
  document.getElementById('btn-show-offline-fallback')?.addEventListener('click', async () => {
    if (!lastFailedRequest) return;
    const fallbackText = buildDeterministicResponse(
      lastFailedRequest.userMessage,
      lastFailedRequest.model,
      lastFailedRequest.context
    );
    const ws = getActiveWorkspace(appStore);
    const session = getActiveSession(ws);
    const msg = {
      id: `msg_${Date.now()}_offline`,
      role: 'assistant',
      content: fallbackText,
      modelKey: lastFailedRequest.model?.key || 'Coworker',
      timestamp: new Date().toISOString()
    };
    session.messages.push(msg);
    appendMessageToDom(msg);
    await saveStore(appStore);
    hideApiError();
  });

  document.getElementById('btn-dismiss-auto-memory')?.addEventListener('click', hideAutoMemoryToast);
  document.getElementById('btn-undo-auto-memory')?.addEventListener('click', async () => {
    if (lastAutoAddedMemoryIds.length === 0) return;
    const ws = getActiveWorkspace(appStore);
    const idSet = new Set(lastAutoAddedMemoryIds);
    ws.memory = (ws.memory || []).filter((m) => !idSet.has(m.id));
    hideAutoMemoryToast();
    await saveStore(appStore);
    renderMemoryPanel();
    updateTabCounts();
  });

  // Composer: slanje & prekid & kopiranje code blokova
  document.getElementById('btn-send')?.addEventListener('click', () => sendMessage());
  document.getElementById('btn-stop')?.addEventListener('click', () => {
    activeAbortController?.abort();
  });

  const userInput = document.getElementById('user-input');
  if (userInput) {
    userInput.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (!isSending) {
          await sendMessage();
        }
      }
    });
    userInput.addEventListener('input', (e) => {
      const ta = e.target;
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(ta.scrollHeight, 110)}px`;
      const btn = document.getElementById('btn-send');
      if (btn && !isSending) btn.disabled = ta.value.trim().length === 0;
    });
  }

  document.addEventListener('click', async (e) => {
    const copyCodeBtn = e.target.closest('.btn-copy-code');
    if (copyCodeBtn) {
      const codeEl = copyCodeBtn.closest('.code-block-container')?.querySelector('code');
      const code = codeEl ? codeEl.textContent : '';
      try {
        await navigator.clipboard.writeText(code || '');
        const isEn = getLang() === 'en';
        copyCodeBtn.textContent = isEn ? 'Copied!' : 'Kopirano!';
        setTimeout(() => { copyCodeBtn.textContent = isEn ? 'Copy' : 'Kopiraj'; }, 1800);
      } catch {
        // Ignoriši
      }
    }
  });

  // ── Memorija tab ──
  function flashSavedLabel(btnId, defaultLabel) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.textContent = getLang() === 'en' ? '✓ Saved' : '✓ Sačuvano';
    setTimeout(() => { btn.textContent = defaultLabel; }, 1500);
  }

  document.getElementById('btn-save-user-name')?.addEventListener('click', async () => {
    const val = document.getElementById('memory-user-name')?.value?.trim() || null;
    appStore.userProfile.name = val;
    await saveStore(appStore);
    renderActiveSessionChat();
    flashSavedLabel('btn-save-user-name', t(getLang(), 'btnSaveUserName'));
  });

  document.getElementById('btn-save-active-problem')?.addEventListener('click', async () => {
    const ws = getActiveWorkspace(appStore);
    const title = document.getElementById('memory-problem-title')?.value?.trim() || '';
    const desc = document.getElementById('memory-problem-desc')?.value?.trim() || '';
    ws.activeProblem = title || desc
      ? { id: ws.activeProblem?.id || `prob_${Date.now()}`, title: title || desc.slice(0, 60), description: desc, updatedAt: new Date().toISOString() }
      : null;
    await saveStore(appStore);
    renderMemoryPanel();
    flashSavedLabel('btn-save-active-problem', t(getLang(), 'btnSaveActiveProblem'));
  });

  document.getElementById('btn-clear-active-problem')?.addEventListener('click', async () => {
    const ws = getActiveWorkspace(appStore);
    ws.activeProblem = null;
    await saveStore(appStore);
    renderMemoryPanel();
  });

  document.getElementById('memory-filters')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-pill');
    if (!btn) return;
    memoryFilterKind = btn.dataset.kind || 'all';
    document.querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('is-active', p === btn));
    renderMemoryPanel();
  });

  const memForm = document.getElementById('memory-form');
  const memEditIdEl = document.getElementById('memory-edit-id');
  const memKindEl = document.getElementById('memory-kind');
  const memTextEl = document.getElementById('memory-text');

  document.getElementById('btn-add-memory')?.addEventListener('click', () => {
    if (memEditIdEl) memEditIdEl.value = '';
    if (memKindEl) memKindEl.value = 'fact';
    if (memTextEl) memTextEl.value = '';
    memForm?.removeAttribute('hidden');
    memTextEl?.focus();
  });

  document.getElementById('btn-cancel-memory')?.addEventListener('click', () => {
    memForm?.setAttribute('hidden', '');
  });

  document.getElementById('btn-save-memory')?.addEventListener('click', async () => {
    const text = memTextEl?.value?.trim();
    if (!text) return;
    const kind = memKindEl?.value || 'fact';
    const editId = memEditIdEl?.value?.trim();
    const ws = getActiveWorkspace(appStore);

    if (editId) {
      const existing = ws.memory?.find((m) => m.id === editId);
      if (existing) {
        existing.kind = kind;
        existing.text = text.slice(0, 400);
        existing.updatedAt = new Date().toISOString();
      }
    } else {
      addMemoryItem(ws, { kind, text, source: 'manual' }, () => nextMemoryId(ws.memory));
    }
    memForm?.setAttribute('hidden', '');
    await saveStore(appStore);
    renderMemoryPanel();
    updateTabCounts();
  });

  document.getElementById('memory-list')?.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('.btn-edit-mem');
    const delBtn = e.target.closest('.btn-del-mem');
    const ws = getActiveWorkspace(appStore);

    if (editBtn) {
      const item = ws.memory?.find((m) => m.id === editBtn.dataset.memId);
      if (!item) return;
      if (memEditIdEl) memEditIdEl.value = item.id;
      if (memKindEl) memKindEl.value = item.kind;
      if (memTextEl) memTextEl.value = item.text;
      memForm?.removeAttribute('hidden');
      memTextEl?.focus();
    } else if (delBtn) {
      ws.memory = (ws.memory || []).filter((m) => m.id !== delBtn.dataset.memId);
      await saveStore(appStore);
      renderMemoryPanel();
      updateTabCounts();
    }
  });

  // ── Ciljevi tab ──
  const goalForm = document.getElementById('goal-form');
  const goalEditIdEl = document.getElementById('goal-edit-id');
  const goalTextEl = document.getElementById('goal-text');
  const goalCriteriaEl = document.getElementById('goal-criteria');

  document.getElementById('btn-add-goal')?.addEventListener('click', () => {
    if (goalEditIdEl) goalEditIdEl.value = '';
    if (goalTextEl) goalTextEl.value = '';
    if (goalCriteriaEl) goalCriteriaEl.value = '';
    goalForm?.removeAttribute('hidden');
    goalTextEl?.focus();
  });

  document.getElementById('btn-cancel-goal')?.addEventListener('click', () => {
    goalForm?.setAttribute('hidden', '');
  });

  document.getElementById('btn-save-goal')?.addEventListener('click', async () => {
    const text = goalTextEl?.value?.trim();
    if (!text) return;
    const criteria = goalCriteriaEl?.value?.trim() || '';
    const editId = goalEditIdEl?.value?.trim();
    const ws = getActiveWorkspace(appStore);
    ws.goals = Array.isArray(ws.goals) ? ws.goals : [];

    if (editId) {
      const existing = ws.goals.find((g) => g.id === editId);
      if (existing) {
        existing.goal = text;
        existing.verification_criteria = criteria;
        existing.updatedAt = new Date().toISOString();
      }
    } else {
      const now = new Date().toISOString();
      ws.goals.push({
        id: nextGoalId(ws.goals),
        goal: text,
        verification_criteria: criteria,
        status: 'pending',
        createdAt: now,
        updatedAt: now
      });
    }
    goalForm?.setAttribute('hidden', '');
    await saveStore(appStore);
    renderGoalsPanel();
    updateTabCounts();
  });

  document.getElementById('goals-list')?.addEventListener('click', async (e) => {
    const checkBtn = e.target.closest('.goal-check');
    const editBtn = e.target.closest('.btn-edit-goal');
    const delBtn = e.target.closest('.btn-del-goal');
    const ws = getActiveWorkspace(appStore);

    if (checkBtn) {
      const goal = ws.goals?.find((g) => g.id === checkBtn.dataset.goalId);
      if (!goal) return;
      goal.status = goal.status === 'completed' ? 'pending' : 'completed';
      goal.updatedAt = new Date().toISOString();
      await saveStore(appStore);
      renderGoalsPanel();
      updateTabCounts();
    } else if (editBtn) {
      const goal = ws.goals?.find((g) => g.id === editBtn.dataset.goalId);
      if (!goal) return;
      if (goalEditIdEl) goalEditIdEl.value = goal.id;
      if (goalTextEl) goalTextEl.value = goal.goal;
      if (goalCriteriaEl) goalCriteriaEl.value = goal.verification_criteria || '';
      goalForm?.removeAttribute('hidden');
      goalTextEl?.focus();
    } else if (delBtn) {
      ws.goals = (ws.goals || []).filter((g) => g.id !== delBtn.dataset.goalId);
      await saveStore(appStore);
      renderGoalsPanel();
      updateTabCounts();
    }
  });

  // ── Podešavanja tab ──
  document.getElementById('select-lang')?.addEventListener('change', async (e) => {
    appSettings.lang = resolveLang(e.target.value);
    appSettings = await saveSettings(appSettings);
    applyLanguage(appSettings.lang);
    renderAllViews();
  });

  document.getElementById('setting-response-style')?.addEventListener('change', async (e) => {
    appSettings.responseStyle = e.target.value === 'detailed' ? 'detailed' : 'concise';
    appSettings = await saveSettings(appSettings);
    updateResponseStyleUi(appSettings.responseStyle);
  });

  document.getElementById('setting-provider')?.addEventListener('change', (e) => {
    updateProviderVisibility(e.target.value);
  });
  document.getElementById('setting-gemini-model')?.addEventListener('change', (e) => {
    updateCustomGeminiVisibility(e.target.value);
  });
  document.getElementById('setting-antigravity-model')?.addEventListener('change', (e) => {
    updateAntigravityBaseVisibility(e.target.value);
  });
  document.getElementById('setting-theme')?.addEventListener('change', (e) => {
    applyTheme(e.target.value);
  });

  // Sync select -> input za modele + OpenAI presets
  document.getElementById('setting-ollama-cloud-model-select')?.addEventListener('change', (e) => {
    const input = document.getElementById('setting-ollama-cloud-model');
    if (input && e.target.value) input.value = e.target.value;
  });
  document.getElementById('setting-mistral-model-select')?.addEventListener('change', (e) => {
    const input = document.getElementById('setting-mistral-model');
    if (input && e.target.value) input.value = e.target.value;
  });
  document.getElementById('setting-hf-model-select')?.addEventListener('change', (e) => {
    const input = document.getElementById('setting-hf-model');
    if (input && e.target.value) input.value = e.target.value;
  });
  document.getElementById('setting-openai-model-select')?.addEventListener('change', (e) => {
    const input = document.getElementById('setting-openai-model');
    if (input && e.target.value) input.value = e.target.value;
  });
  document.getElementById('setting-openai-preset')?.addEventListener('change', (e) => {
    const preset = OPENAI_PRESETS[e.target.value];
    if (!preset) return;
    const epEl = document.getElementById('setting-openai-endpoint');
    const modEl = document.getElementById('setting-openai-model');
    if (epEl && preset.endpoint) epEl.value = preset.endpoint;
    if (modEl && preset.defaultModel) modEl.value = preset.defaultModel;
  });

  // Dinamičko osvežavanje kataloga modela
  document.getElementById('btn-refresh-gemini-models')?.addEventListener('click', () => refreshProviderCatalog('gemini'));
  document.getElementById('btn-refresh-ollama-cloud-models')?.addEventListener('click', () => refreshProviderCatalog('ollama_cloud'));
  document.getElementById('btn-refresh-mistral-models')?.addEventListener('click', () => refreshProviderCatalog('mistral'));
  document.getElementById('btn-refresh-hf-models')?.addEventListener('click', () => refreshProviderCatalog('huggingface'));
  document.getElementById('btn-refresh-local-models')?.addEventListener('click', () => refreshProviderCatalog('openai_compatible'));

  document.getElementById('btn-save-settings')?.addEventListener('click', async () => {
    const nextSettings = readSettingsFromForm();
    if (nextSettings.provider === 'openai_compatible') {
      const origin = extractHttpOriginForPermission(nextSettings.colabEndpoint);
      if (origin) {
        await requestHttpOriginPermissionFromClick(origin);
      }
    }
    const prevLang = getLang();
    appSettings = await saveSettings(nextSettings);
    applyTheme(appSettings.theme);
    if (appSettings.lang !== prevLang) {
      applyLanguage(appSettings.lang);
      renderAllViews();
    } else {
      updateResponseStyleUi(appSettings.responseStyle);
    }
    syncQuickSwitcherFromSettings();
    updateScreenshotBar();

    const statusEl = document.getElementById('connection-status');
    if (statusEl) {
      statusEl.className = 'connection-status connection-status--success';
      statusEl.textContent = `✓ ${t(getLang(), 'settingsSaved')}`;
      statusEl.classList.remove('hidden');
      setTimeout(() => statusEl.classList.add('hidden'), 3500);
    }
  });

  document.getElementById('btn-test-connection')?.addEventListener('click', async () => {
    const statusEl = document.getElementById('connection-status');
    if (!statusEl) return;
    const tempSettings = readSettingsFromForm();
    if (tempSettings.provider === 'openai_compatible') {
      const origin = extractHttpOriginForPermission(tempSettings.colabEndpoint);
      if (origin) {
        const granted = await requestHttpOriginPermissionFromClick(origin);
        if (!granted) {
          statusEl.className = 'connection-status connection-status--error';
          statusEl.textContent = `✗ ${origin} permission denied.`;
          statusEl.classList.remove('hidden');
          return;
        }
      }
    }

    const isEn = getLang() === 'en';
    statusEl.className = 'connection-status connection-status--testing';
    statusEl.textContent = isEn ? '⏳ Testing model connection...' : '⏳ Provera povezivanja sa modelom...';
    statusEl.classList.remove('hidden');

    const res = await testConnection({ settings: tempSettings });
    if (res.ok && !res.isOfflineFallback) {
      statusEl.className = 'connection-status connection-status--success';
      statusEl.textContent = `${t(getLang(), 'connectionOk', `${res.provider}: ${res.model}`)} (${res.latencyMs}ms)`;
    } else if (res.ok && res.isOfflineFallback) {
      statusEl.className = 'connection-status connection-status--testing';
      statusEl.textContent = isEn
        ? `ℹ️ Deterministic Offline mode active (${res.latencyMs}ms). Zero network calls.`
        : `ℹ️ Aktivan je Deterministički Offline mod (${res.latencyMs}ms). Mreža se ne koristi.`;
    } else {
      statusEl.className = 'connection-status connection-status--error';
      statusEl.textContent = `✗ ${res.provider} (${res.status || res.errorCode}): ${res.errorMessage}`;
    }
  });

  // ── Atomski handshake za cothinker_pending_input ──
  const pendingConsumer = createPendingInputConsumer({
    onRemovePending: async () => {
      if (chrome?.storage?.local?.remove) {
        await chrome.storage.local.remove('cothinker_pending_input');
      }
    },
    onDispatch: async (payload) => {
      switchTab('tab-chat');
      const modeEl = document.getElementById('select-mode');
      if (modeEl && payload.forcedModel && Object.hasOwn(MENTAL_MODELS, payload.forcedModel)) {
        modeEl.value = payload.forcedModel;
      }
      await sendMessage(payload.text, payload.forcedModel || null, payload.pageContext || null);
    }
  });

  if (typeof chrome !== 'undefined' && chrome?.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.cothinker_pending_input?.newValue) {
        pendingConsumer.enqueue(changes.cothinker_pending_input.newValue);
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome?.storage?.local?.get) {
    try {
      const pending = await chrome.storage.local.get('cothinker_pending_input');
      if (pending?.cothinker_pending_input?.text) {
        await pendingConsumer.enqueue(pending.cothinker_pending_input);
      }
    } catch (err) {
      console.warn('[Co-Thinker] Error checking pending input:', err);
    }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}
