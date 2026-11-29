/**
 * Co-Thinker / Coworker Assistant v2 — Side Panel Controller
 * Manifest V3 Chrome Extension (Zero-Build ESM)
 */

import {
  MAX_SNAPSHOT_TEXT_CHARS,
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
  PROMPT_TEMPLATES,
  selectModel
} from './models.js';
import {
  GEMINI_MODELS,
  OLLAMA_CLOUD_MODELS,
  supportsVision,
  buildDeterministicResponse,
  generateResponse,
  testConnection,
  fetchOllamaModels
} from './providers.js';
import { escapeHtml, mdToHtml } from './markdown.js';

const KIND_LABELS = {
  rule: 'Pravilo',
  decision: 'Odluka',
  preference: 'Preferencija',
  fact: 'Činjenica'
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
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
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
export function formatBootstrapMessage({ userProfile, workspace, session } = {}) {
  const messages = Array.isArray(session?.messages) ? session.messages : [];
  const wsName = workspace?.name || 'Opšti rad';
  const goals = Array.isArray(workspace?.goals) ? workspace.goals : [];
  const pendingGoals = goals.filter((g) => g?.status === 'pending');
  const memoryCount = Array.isArray(workspace?.memory) ? workspace.memory.length : 0;
  const prob = workspace?.activeProblem;

  if (messages.length === 0 && !prob?.title && memoryCount === 0 && pendingGoals.length === 0 && !userProfile?.name) {
    return [
      '👋 **Pozdrav! Ja sam vaš Kiza Worker v4 asistent.**',
      '',
      'Pomažem vam u sastavljanju **promptova za agente**, **analizi trenutnog dešavanja u pregledaču** (tekst + izmene + screenshot) i **trajnom pamćenju** po projektima.',
      '',
      'Kako se zovete i na čemu danas radimo?'
    ].join('\n');
  }

  const name = userProfile?.name || 'kolega';
  const lines = [`👋 **Dobrodošli nazad, ${name}!**`, '', `**Projekat:** ${wsName}`];
  if (prob?.title) {
    lines.push(`**Aktivni problem:** ${prob.title}${prob.description ? ` — *${prob.description}*` : ''}`);
  }
  if (pendingGoals.length > 0) {
    lines.push(`**Aktivni ciljevi:** ${pendingGoals.length} na čekanju`);
  }
  if (memoryCount > 0) {
    lines.push(`**Memorija:** ${memoryCount} sačuvanih stavki`);
  }
  lines.push('', 'Izaberite brzi šablon ispod ili napišite sledeći korak.');
  return lines.join('\n');
}

/**
 * Formatira sesiju i kontekst projekta kao čitljiv Markdown fajl za eksport.
 */
export function formatConversationMarkdown({ workspace, session } = {}) {
  const wsName = workspace?.name || 'Radni prostor';
  const sessTitle = session?.title || 'Sesija';
  const lines = [`# ${wsName} — ${sessTitle}`, ''];

  if (workspace?.activeProblem?.title) {
    lines.push('## Aktivni problem', `- **${workspace.activeProblem.title}**`);
    if (workspace.activeProblem.description) {
      lines.push(`  ${workspace.activeProblem.description}`);
    }
    lines.push('');
  }

  const goals = Array.isArray(workspace?.goals) ? workspace.goals : [];
  if (goals.length > 0) {
    lines.push('## Ciljevi');
    for (const g of goals) {
      const mark = g.status === 'completed' ? 'x' : ' ';
      const criteria = g.verification_criteria ? ` *(Verifikacija: ${g.verification_criteria})*` : '';
      lines.push(`- [${mark}] **${g.id}:** ${g.goal}${criteria}`);
    }
    lines.push('');
  }

  const memory = Array.isArray(workspace?.memory) ? workspace.memory : [];
  if (memory.length > 0) {
    lines.push('## Trajna memorija');
    for (const m of memory) {
      lines.push(`- **[${KIND_LABELS[m.kind] || m.kind}]** ${m.text}`);
    }
    lines.push('');
  }

  if (session?.summary) {
    lines.push('## Sažetak ranijih poruka', session.summary, '');
  }

  lines.push('## Razgovor', '');
  const messages = Array.isArray(session?.messages) ? session.messages : [];
  for (const msg of messages) {
    const who = msg.role === 'user' ? 'Korisnik' : `Kiza Worker (${msg.modelKey || 'Coworker'})`;
    lines.push(`### ${who}`, msg.content || '', '');
  }
  return lines.join('\n');
}

/**
 * Odlučuje da li izvučeni kontekst predstavlja punu stranicu za praćenje snapshot diff-a
 * (kratke selekcije ne smeju pregaziti snapshot cele stranice).
 */
export function shouldTrackPageSnapshot(context) {
  if (!context || context.errorCode || context.isRestricted || context.selected) {
    return false;
  }
  return Boolean(String(context.url || '').trim() && String(context.text || '').trim());
}

/**
 * Poredi snapshot sa istim 6000-znakovnim limitom kao storage.js da izbegne lažni diff na dugim stranicama.
 */
export function computeSnapshotDiff(prevSnapshot, contextText) {
  if (!prevSnapshot || typeof prevSnapshot.text !== 'string' || typeof contextText !== 'string') {
    return null;
  }
  return computePageDiff(prevSnapshot.text, contextText.slice(0, MAX_SNAPSHOT_TEXT_CHARS));
}

/**
 * Proverava da li prosleđeni pageContext nosi grešku pristupa tabu / dozvole.
 */
export function hasPendingPageError(context) {
  return Boolean(context && (context.errorCode || context.isRestricted));
}

/**
 * Normalizuje tip akcije koji se ponavlja nakon odobravanja nedostajuće HTTP dozvole.
 */
export function resolvePermissionRetryAction(retryAction) {
  return retryAction === 'screenshot' ? 'screenshot' : 'page';
}

// ── UI Stanje (samo u memoriji panela) ──────────────────────────────────────

let appStore = null;
let appSettings = null;
let activePageContext = null;
let activePageDiff = null;
let activeScreenshot = null; // Single-turn: { dataUrl, mimeType, title, url, capturedAt }
let pendingPermissionOrigin = null;
let pendingPermissionRetryAction = 'page';
let activeAbortController = null;
let isSending = false;
let memoryFilterKind = 'all';
let lastFailedRequest = null; // { userMessage, model }
let lastAutoAddedMemoryIds = [];

// ── Pomoćne UI funkcije ─────────────────────────────────────────────────────

function applyTheme(theme) {
  const value = theme === 'light' || theme === 'dark' ? theme : 'auto';
  document.documentElement.setAttribute('data-theme', value);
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
  if (originPattern) {
    grantBtn.classList.remove('hidden');
  } else {
    grantBtn.classList.add('hidden');
  }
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
  textEl.textContent = `📌 Zapamćeno u memoriju projekta (${addedIds.length}).`;
  toast.classList.remove('hidden');
}

function hideAutoMemoryToast() {
  lastAutoAddedMemoryIds = [];
  document.getElementById('auto-memory-toast')?.classList.add('hidden');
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
    activePageDiff = prevSnapshot ? computeSnapshotDiff(prevSnapshot, context.text) : null;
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
  titleEl.textContent = context.selected ? `Selekcija: ${displayTitle}` : `Stranica: ${displayTitle}`;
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
  const visionOk = supportsVision(appSettings?.provider);
  if (visionOk) {
    warn.classList.add('hidden');
  } else {
    warn.classList.remove('hidden');
  }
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
  const box = document.createElement('div');
  box.className = 'msg__quick-remember';
  box.innerHTML = `
    <select class="form-select qr-kind">
      <option value="rule">Pravilo</option>
      <option value="decision">Odluka</option>
      <option value="preference">Preferencija</option>
      <option value="fact" selected>Činjenica</option>
    </select>
    <textarea class="form-input form-textarea qr-text" rows="2" maxlength="400"></textarea>
    <div class="form-actions">
      <button type="button" class="btn-mini btn-mini--primary qr-save">Sačuvaj</button>
      <button type="button" class="btn-mini qr-cancel">Otkaži</button>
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

function formatUsageLabel(usage) {
  if (!usage || typeof usage !== 'object') return '';
  const total = Number(usage.totalTokens);
  const inp = Number(usage.inputTokens);
  const out = Number(usage.outputTokens);
  if (!Number.isFinite(total) && !Number.isFinite(inp) && !Number.isFinite(out)) return '';
  if (Number.isFinite(inp) && Number.isFinite(out) && (inp > 0 || out > 0)) {
    return `⚡ ${total || inp + out} tok (${inp} in / ${out} out)`;
  }
  return total > 0 ? `⚡ ${total} tok` : '';
}

function createMessageElement(msg) {
  const role = msg.role === 'user' ? 'user' : 'ai';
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
        ? `📸 ${att.title || 'Snimak ekrana'}`
        : `📄 ${att.title || 'Stranica'}`;
      metaRow.appendChild(pill);
    }
    col.appendChild(metaRow);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg__bubble';
  if (role === 'ai') {
    bubble.innerHTML = mdToHtml(msg.content || '');
  } else {
    bubble.textContent = msg.content || '';
  }
  col.appendChild(bubble);

  const actions = document.createElement('div');
  actions.className = 'msg__actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn-msg-action';
  copyBtn.textContent = '📋 Kopiraj';
  copyBtn.setAttribute('aria-label', 'Kopiraj poruku');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(bubble.dataset.rawContent ?? msg.content ?? '');
      copyBtn.textContent = '✓ Kopirano';
      setTimeout(() => { copyBtn.textContent = '📋 Kopiraj'; }, 1800);
    } catch {
      // Clipboard blokiran
    }
  });
  actions.appendChild(copyBtn);

  const rememberBtn = document.createElement('button');
  rememberBtn.type = 'button';
  rememberBtn.className = 'btn-msg-action';
  rememberBtn.textContent = '📌 Zapamti';
  rememberBtn.setAttribute('aria-label', 'Sačuvaj u trajnu memoriju');
  rememberBtn.addEventListener('click', () => {
    openQuickRememberForm(col, bubble.dataset.rawContent ?? msg.content ?? '');
  });
  actions.appendChild(rememberBtn);

  const probBtn = document.createElement('button');
  probBtn.type = 'button';
  probBtn.className = 'btn-msg-action';
  probBtn.textContent = '🎯 Problem';
  probBtn.setAttribute('aria-label', 'Postavi kao aktivni problem');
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
    probBtn.textContent = '✓ Postavljeno';
    setTimeout(() => { probBtn.textContent = '🎯 Problem'; }, 1800);
  });
  actions.appendChild(probBtn);

  const usageEl = document.createElement('span');
  usageEl.className = 'msg__meta-usage';
  const usageLabel = role === 'ai' ? formatUsageLabel(msg.usage) : '';
  if (usageLabel) {
    usageEl.textContent = usageLabel;
  }
  actions.appendChild(usageEl);

  col.appendChild(actions);
  wrapper.appendChild(avatar);
  wrapper.appendChild(col);
  return { wrapper, bubble, usageEl };
}

function appendMessageToDom(msg) {
  const chatScroll = document.getElementById('chat-scroll');
  if (!chatScroll) return null;
  const { wrapper, bubble, usageEl } = createMessageElement(msg);
  bubble.dataset.rawContent = msg.content || '';
  chatScroll.appendChild(wrapper);
  chatScroll.scrollTop = chatScroll.scrollHeight;
  return { wrapper, bubble, usageEl };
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
        session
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

  for (const tpl of PROMPT_TEMPLATES) {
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
      : 'Nema starijih poruka za sažimanje (pokreće se automatski nakon 12 poruka).';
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
        <div class="goal-id"><span class="kind-pill">${escapeHtml(KIND_LABELS[item.kind] || item.kind)}</span> ${escapeHtml(item.id)}</div>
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
      <button type="button" class="goal-check" aria-label="${goal.status === 'completed' ? 'Označi kao nezavršeno' : 'Označi kao završeno'}" data-goal-id="${escapeHtml(goal.id)}">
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

// ── Glavni tok slanja poruke sa streamingom i prekidom ───────────────────────

function setSendingUi(sending) {
  isSending = sending;
  const sendBtn = document.getElementById('btn-send');
  const stopBtn = document.getElementById('btn-stop');
  const input = document.getElementById('user-input');
  const thinking = document.getElementById('thinking-overlay');

  for (const id of ['select-workspace', 'select-session', 'btn-new-session', 'btn-new-session-header', 'btn-new-workspace', 'btn-delete-workspace', 'btn-delete-session']) {
    const el = document.getElementById(id);
    if (el) el.disabled = sending;
  }

  if (sending) {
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
  }
}

async function sendMessage(customText = null, customForcedModel = null, extraPageContext = null, options = {}) {
  if (isSending) return;

  if (extraPageContext) {
    attachPageContext(extraPageContext);
    if (hasPendingPageError(extraPageContext)) {
      return;
    }
  }

  const input = document.getElementById('user-input');
  const text = (customText !== null ? customText : (input?.value || '')).trim();
  if (!text) return;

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
  const isRetry = Boolean(options?.isRetry);

  if (!isRetry) {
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
  }

  const selectModeEl = document.getElementById('select-mode');
  const selectedModeValue = customForcedModel || (selectModeEl ? selectModeEl.value : 'auto');
  const forcedKey = selectedModeValue !== 'auto' ? selectedModeValue : null;
  const model = selectModel(text, forcedKey);
  showBadge(model);

  const aiDom = appendMessageToDom({ role: 'assistant', content: '…', modelKey: model.key });
  const chatScroll = document.getElementById('chat-scroll');
  let rafScheduled = false;
  let streamEnded = false;
  let latestPartial = '';

  const isLeanMode = Boolean(appSettings?.tokenSaverMode) || Boolean(options?.lightweightContext) || model.key === 'NaturalReply';
  const historyLimit = model.key === 'NaturalReply' ? 2 : (isLeanMode ? 4 : 10);
  const maxMemoryChars = isLeanMode ? 2000 : 3500;
  const maxPageContextChars = (model.key === 'NaturalReply' && activePageContext?.selected)
    ? 3000
    : (isLeanMode ? 6000 : 12000);

  const context = {
    workspace: ws,
    userProfile: appStore.userProfile,
    pageContext: activePageContext,
    pageDiff: activePageDiff,
    screenshot: activeScreenshot,
    hasScreenshot: Boolean(activeScreenshot?.dataUrl),
    sessionSummary: session.summary,
    maxMemoryChars,
    maxPageContextChars
  };

  try {
    const historyForRequest = session.messages.slice(0, -1);
    const res = await generateResponse({
      userMessage: text,
      model,
      settings: appSettings,
      history: historyForRequest,
      historyLimit,
      context,
      signal: activeAbortController.signal,
      onToken: (partialText) => {
        latestPartial = partialText;
        if (!streamEnded && !rafScheduled && aiDom?.bubble) {
          rafScheduled = true;
          const scheduleFrame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
          scheduleFrame(() => {
            rafScheduled = false;
            if (streamEnded || !aiDom?.bubble) return;
            aiDom.bubble.dataset.rawContent = latestPartial;
            aiDom.bubble.innerHTML = mdToHtml(latestPartial);
            if (chatScroll) chatScroll.scrollTop = chatScroll.scrollHeight;
          });
        }
      }
    });
    streamEnded = true;

    if (res.ok) {
      let finalText = res.text || '';
      const notices = [];
      if (res.fallbackFrom) {
        const fbStatus = res.fallbackFrom.status || res.fallbackFrom.errorCode;
        notices.push(`> ℹ️ *${res.fallbackFrom.provider} (${fbStatus}) → odgovor preuzet sa ${res.provider} (${res.model}).*`);
      }
      if (res.visionSkippedWarning) {
        notices.push(`> ℹ️ *Napomena: Aktivni provajder (${res.provider}) ne podržava slike — odgovor je zasnovan samo na tekstualnom kontekstu.*`);
      }
      if (notices.length > 0) {
        finalText = `${notices.join('\n')}\n\n${finalText}`;
      }
      if (aiDom?.bubble) {
        aiDom.bubble.dataset.rawContent = finalText;
        aiDom.bubble.innerHTML = mdToHtml(finalText);
      }
      if (aiDom?.usageEl && res.usage) {
        aiDom.usageEl.textContent = formatUsageLabel(res.usage);
      }

      session.messages.push({
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        content: finalText,
        modelKey: model.key,
        ...(res.usage ? { usage: res.usage } : {}),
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
      const partial = latestPartial.trim();
      const abortNote = partial
        ? `${partial}\n\n*(Generisanje zaustavljeno.)*`
        : '⏹ *Generisanje je zaustavljeno.*';
      if (aiDom?.bubble) {
        aiDom.bubble.dataset.rawContent = abortNote;
        aiDom.bubble.innerHTML = mdToHtml(abortNote);
      }
      if (partial) {
        session.messages.push({
          id: `msg_${Date.now()}_a`,
          role: 'assistant',
          content: abortNote,
          modelKey: model.key,
          timestamp: new Date().toISOString()
        });
      }
      await saveStore(appStore);
    } else {
      if (aiDom?.wrapper) aiDom.wrapper.remove();
      lastFailedRequest = { userMessage: text, model, context, lightweightContext: Boolean(options?.lightweightContext) };
      showApiError(`${res.provider} (${res.status || res.errorCode}): ${res.errorMessage}`);
      await saveStore(appStore);
    }
  } catch (err) {
    streamEnded = true;
    if (aiDom?.wrapper) aiDom.wrapper.remove();
    lastFailedRequest = { userMessage: text, model, context, lightweightContext: Boolean(options?.lightweightContext) };
    showApiError(`Neočekivana greška: ${err.message}`);
  } finally {
    activeAbortController = null;
    setSendingUi(false);
    if (chatScroll) chatScroll.scrollTop = chatScroll.scrollHeight;
    input?.focus();
  }
}

// ── Podešavanja UI pomoćnici ────────────────────────────────────────────────

function updateTokenSaverUi(enabled) {
  const pill = document.getElementById('toggle-token-saver');
  const chk = document.getElementById('setting-token-saver');
  const active = enabled !== false;
  if (pill) {
    pill.classList.toggle('is-active', active);
    pill.setAttribute('aria-pressed', String(active));
  }
  if (chk) {
    chk.checked = active;
  }
}

function syncSettingsFormFromState() {
  const themeEl = document.getElementById('setting-theme');
  const autoMemEl = document.getElementById('setting-auto-memory');
  const tokenSaverEl = document.getElementById('setting-token-saver');
  const autoModelEl = document.getElementById('setting-auto-model-routing');
  const provEl = document.getElementById('setting-provider');
  const quickProvEl = document.getElementById('quick-provider');
  const gemKeyEl = document.getElementById('setting-gemini-key');
  const gemModelEl = document.getElementById('setting-gemini-model');
  const gemCustomEl = document.getElementById('setting-gemini-custom-model');
  const ocKeyEl = document.getElementById('setting-ollama-cloud-key');
  const ocModelEl = document.getElementById('setting-ollama-cloud-model');
  const openAiEpEl = document.getElementById('setting-openai-endpoint');
  const openAiModelEl = document.getElementById('setting-openai-model');
  const openAiKeyEl = document.getElementById('setting-openai-key');
  const hfModelEl = document.getElementById('setting-hf-model');
  const hfTokenEl = document.getElementById('setting-hf-token');
  const fbProvEl = document.getElementById('setting-fallback-provider');

  if (themeEl) themeEl.value = appSettings.theme || 'auto';
  if (autoMemEl) autoMemEl.checked = appSettings.autoExtractMemory !== false;
  if (tokenSaverEl) tokenSaverEl.checked = appSettings.tokenSaverMode !== false;
  if (autoModelEl) autoModelEl.checked = appSettings.autoModelRouting !== false;
  updateTokenSaverUi(appSettings.tokenSaverMode !== false);

  const prov = appSettings.provider === 'colab' ? 'openai_compatible' : (appSettings.provider || 'gemini');
  if (provEl) provEl.value = prov;
  if (quickProvEl) quickProvEl.value = prov;
  updateProviderVisibility(prov);

  if (gemKeyEl) gemKeyEl.value = appSettings.geminiApiKey || '';
  if (gemModelEl) {
    const knownIds = new Set(GEMINI_MODELS.map((m) => m.id));
    if (appSettings.geminiModel === 'custom' || !knownIds.has(appSettings.geminiModel)) {
      gemModelEl.value = 'custom';
      if (gemCustomEl) gemCustomEl.value = appSettings.geminiCustomModel || appSettings.geminiModel || '';
    } else {
      gemModelEl.value = appSettings.geminiModel;
      if (gemCustomEl) gemCustomEl.value = appSettings.geminiCustomModel || '';
    }
    updateCustomGeminiVisibility(gemModelEl.value);
  }

  if (ocKeyEl) ocKeyEl.value = appSettings.ollamaCloudKey || '';
  if (ocModelEl) ocModelEl.value = appSettings.ollamaCloudModel || OLLAMA_CLOUD_MODELS[0];
  if (openAiEpEl) openAiEpEl.value = appSettings.colabEndpoint || 'http://localhost:11434/v1';
  if (openAiModelEl) openAiModelEl.value = appSettings.colabModel || 'gemma2:latest';
  if (openAiKeyEl) openAiKeyEl.value = appSettings.colabToken || '';
  if (hfModelEl) hfModelEl.value = appSettings.hfModel || 'google/gemma-2-2b-it';
  if (hfTokenEl) hfTokenEl.value = appSettings.hfToken || '';
  if (fbProvEl) fbProvEl.value = appSettings.fallbackProvider || 'none';
}

function updateProviderVisibility(prov) {
  const gGem = document.getElementById('group-gemini');
  const gOllamaCloud = document.getElementById('group-ollama-cloud');
  const gOpenAi = document.getElementById('group-openai');
  const gHf = document.getElementById('group-hf');
  if (gGem) gGem.hidden = prov !== 'gemini';
  if (gOllamaCloud) gOllamaCloud.hidden = prov !== 'ollama_cloud';
  if (gOpenAi) gOpenAi.hidden = prov !== 'openai_compatible' && prov !== 'colab';
  if (gHf) gHf.hidden = prov !== 'huggingface';
}

function updateCustomGeminiVisibility(modelVal) {
  const customGroup = document.getElementById('group-gemini-custom');
  if (customGroup) customGroup.hidden = modelVal !== 'custom';
}

function readSettingsFromForm() {
  return {
    provider: document.getElementById('setting-provider')?.value || 'gemini',
    theme: document.getElementById('setting-theme')?.value || 'auto',
    autoExtractMemory: Boolean(document.getElementById('setting-auto-memory')?.checked),
    tokenSaverMode: Boolean(document.getElementById('setting-token-saver')?.checked),
    autoModelRouting: Boolean(document.getElementById('setting-auto-model-routing')?.checked),
    geminiApiKey: document.getElementById('setting-gemini-key')?.value?.trim() || '',
    geminiModel: document.getElementById('setting-gemini-model')?.value || 'gemini-4-hydrogen',
    geminiCustomModel: document.getElementById('setting-gemini-custom-model')?.value?.trim() || '',
    ollamaCloudKey: document.getElementById('setting-ollama-cloud-key')?.value?.trim() || '',
    ollamaCloudModel: document.getElementById('setting-ollama-cloud-model')?.value?.trim() || OLLAMA_CLOUD_MODELS[0],
    colabEndpoint: document.getElementById('setting-openai-endpoint')?.value?.trim() || 'http://localhost:11434/v1',
    colabModel: document.getElementById('setting-openai-model')?.value?.trim() || 'gemma2:latest',
    colabToken: document.getElementById('setting-openai-key')?.value?.trim() || '',
    hfModel: document.getElementById('setting-hf-model')?.value?.trim() || 'google/gemma-2-2b-it',
    hfToken: document.getElementById('setting-hf-token')?.value?.trim() || '',
    fallbackProvider: document.getElementById('setting-fallback-provider')?.value || 'none'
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

  renderQuickTemplates();
  syncSettingsFormFromState();
  renderAllViews();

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
    const md = formatConversationMarkdown({ workspace: ws, session });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug = ws.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sesija';
    const a = document.createElement('a');
    a.href = url;
    a.download = `kiza-worker-${slug}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  async function startNewSessionInActiveWorkspace() {
    const ws = getActiveWorkspace(appStore);
    addSession(ws, `Sesija ${ws.sessions.length + 1}`);
    hideApiError();
    hideAutoMemoryToast();
    await saveStore(appStore);
    renderAllViews();
    switchTab('tab-chat');
    document.getElementById('user-input')?.focus();
  }

  document.getElementById('btn-new-session-header')?.addEventListener('click', startNewSessionInActiveWorkspace);
  document.getElementById('btn-new-session')?.addEventListener('click', startNewSessionInActiveWorkspace);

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
      showApiError('AI sažimanje zahteva online AI provajdera u Podešavanjima.');
      return;
    }

    isSummarizing = true;
    const sumAbort = new AbortController();
    const sumBtn1 = document.getElementById('btn-summarize-session');
    const sumBtn2 = document.getElementById('btn-memory-summarize-ai');
    if (sumBtn1) sumBtn1.disabled = true;
    if (sumBtn2) sumBtn2.disabled = true;
    try {
      const transcript = session.messages
        .map((m) => `${m.role === 'user' ? 'Korisnik' : 'Asistent'}: ${(m.content || '').slice(0, 600)}`)
        .join('\n\n');
      const res = await generateResponse({
        userMessage: `Sažmi najvažnije činjenice, odluke, greške i zaključke ove sesije u 5-8 kratkih tačaka na jeziku razgovora:\n\n${transcript}`,
        model: MENTAL_MODELS.Coworker,
        settings: appSettings,
        signal: sumAbort.signal
      });
      if (res.ok && !res.isOfflineFallback) {
        session.summary = res.text.trim();
        session.summaryThroughCount = session.messages.length;
        await saveStore(appStore);
        renderMemoryPanel();
        switchTab('tab-memory');
      } else {
        showApiError(res.errorMessage || 'AI sažimanje nije uspelo.');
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
      if (retryAction === 'screenshot') {
        await requestTabScreenshot();
      } else {
        await requestActivePageContext();
      }
    }
  });
  document.getElementById('btn-dismiss-tab-error')?.addEventListener('click', hideTabError);

  document.getElementById('btn-dismiss-api-error')?.addEventListener('click', hideApiError);
  document.getElementById('btn-retry-api-error')?.addEventListener('click', async () => {
    if (!lastFailedRequest || isSending) return;
    const retryReq = lastFailedRequest;
    await sendMessage(retryReq.userMessage, retryReq.model?.key || null, null, {
      isRetry: true,
      lightweightContext: Boolean(retryReq.lightweightContext)
    });
  });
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
        copyCodeBtn.textContent = 'Kopirano!';
        setTimeout(() => { copyCodeBtn.textContent = 'Kopiraj'; }, 1800);
      } catch {
        // Ignoriši
      }
    }
  });

  // ── Memorija tab ──
  function flashSavedLabel(btnId, defaultLabel) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.textContent = '✓ Sačuvano';
    setTimeout(() => { btn.textContent = defaultLabel; }, 1500);
  }

  document.getElementById('btn-save-user-name')?.addEventListener('click', async () => {
    const val = document.getElementById('memory-user-name')?.value?.trim() || null;
    appStore.userProfile.name = val;
    await saveStore(appStore);
    renderActiveSessionChat();
    flashSavedLabel('btn-save-user-name', 'Sačuvaj');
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
    flashSavedLabel('btn-save-active-problem', 'Sačuvaj problem');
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

  // ── Podešavanja tab + brzi preklopnici ──
  document.getElementById('quick-provider')?.addEventListener('change', async (e) => {
    const nextProv = e.target.value;
    appSettings = await saveSettings({ ...appSettings, provider: nextProv });
    syncSettingsFormFromState();
    updateScreenshotBar();
  });

  document.getElementById('toggle-token-saver')?.addEventListener('click', async () => {
    const nextVal = !(appSettings.tokenSaverMode !== false);
    appSettings = await saveSettings({ ...appSettings, tokenSaverMode: nextVal });
    updateTokenSaverUi(nextVal);
  });

  document.getElementById('setting-provider')?.addEventListener('change', (e) => {
    updateProviderVisibility(e.target.value);
  });
  document.getElementById('setting-gemini-model')?.addEventListener('change', (e) => {
    updateCustomGeminiVisibility(e.target.value);
  });
  document.getElementById('setting-theme')?.addEventListener('change', (e) => {
    applyTheme(e.target.value);
  });

  async function refreshModelDatalist({ provider, endpointInputId, keyInputId, modelInputId, datalistId, statusId, buttonId }) {
    const statusEl = document.getElementById(statusId);
    const btn = document.getElementById(buttonId);
    const datalist = document.getElementById(datalistId);
    const modelInput = document.getElementById(modelInputId);
    const endpoint = endpointInputId ? document.getElementById(endpointInputId)?.value?.trim() || '' : '';
    const apiKey = document.getElementById(keyInputId)?.value?.trim() || '';

    if (provider === 'openai_compatible') {
      const origin = extractHttpOriginForPermission(endpoint);
      if (origin) {
        await requestHttpOriginPermissionFromClick(origin);
      }
    }

    if (btn) btn.disabled = true;
    if (statusEl) statusEl.textContent = '⏳ Učitavam modele...';
    try {
      const res = await fetchOllamaModels({ provider, endpoint, apiKey });
      if (res.ok && res.models.length > 0) {
        if (datalist) {
          datalist.innerHTML = '';
          for (const id of res.models) {
            const opt = document.createElement('option');
            opt.value = id;
            datalist.appendChild(opt);
          }
        }
        if (modelInput && !modelInput.value.trim()) {
          modelInput.value = res.models[0];
        }
        if (statusEl) statusEl.textContent = `✓ Učitano ${res.models.length} modela. Kliknite polje iznad za izbor.`;
      } else if (res.ok) {
        if (statusEl) statusEl.textContent = 'Nema pronađenih modela na serveru.';
      } else {
        if (statusEl) statusEl.textContent = `✗ ${res.errorMessage}`;
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  document.getElementById('btn-refresh-ollama-cloud-models')?.addEventListener('click', () => refreshModelDatalist({
    provider: 'ollama_cloud',
    endpointInputId: null,
    keyInputId: 'setting-ollama-cloud-key',
    modelInputId: 'setting-ollama-cloud-model',
    datalistId: 'ollama-cloud-models-list',
    statusId: 'ollama-cloud-models-status',
    buttonId: 'btn-refresh-ollama-cloud-models'
  }));

  document.getElementById('btn-refresh-openai-models')?.addEventListener('click', () => refreshModelDatalist({
    provider: 'openai_compatible',
    endpointInputId: 'setting-openai-endpoint',
    keyInputId: 'setting-openai-key',
    modelInputId: 'setting-openai-model',
    datalistId: 'openai-models-list',
    statusId: 'openai-models-status',
    buttonId: 'btn-refresh-openai-models'
  }));

  document.getElementById('btn-save-settings')?.addEventListener('click', async () => {
    const nextSettings = readSettingsFromForm();
    if (nextSettings.provider === 'openai_compatible') {
      const origin = extractHttpOriginForPermission(nextSettings.colabEndpoint);
      if (origin) {
        await requestHttpOriginPermissionFromClick(origin);
      }
    }
    appSettings = await saveSettings(nextSettings);
    syncSettingsFormFromState();
    applyTheme(appSettings.theme);
    updateScreenshotBar();

    const statusEl = document.getElementById('connection-status');
    if (statusEl) {
      statusEl.className = 'connection-status connection-status--success';
      statusEl.textContent = '✓ Podešavanja su uspešno sačuvana!';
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
          statusEl.textContent = `✗ Dozvola za ${origin} nije odobrena.`;
          statusEl.classList.remove('hidden');
          return;
        }
      }
    }

    statusEl.className = 'connection-status connection-status--testing';
    statusEl.textContent = '⏳ Provera povezivanja sa modelom...';
    statusEl.classList.remove('hidden');

    const res = await testConnection({ settings: tempSettings });
    if (res.ok && !res.isOfflineFallback) {
      statusEl.className = 'connection-status connection-status--success';
      statusEl.textContent = `✓ Konekcija uspešna! (${res.provider}: ${res.model}, ${res.latencyMs}ms)`;
    } else if (res.ok && res.isOfflineFallback) {
      statusEl.className = 'connection-status connection-status--testing';
      statusEl.textContent = `ℹ️ Aktivan je Deterministički Offline mod (${res.latencyMs}ms). Mreža se ne koristi.`;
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
      await sendMessage(payload.text, payload.forcedModel || null, payload.pageContext || null, {
        lightweightContext: Boolean(payload.lightweightContext)
      });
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
