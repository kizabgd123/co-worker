// Co-Thinker / Coworker Assistant v2 — Manifest V3 Service Worker (ESM)
// Svi podaci se trajno čuvaju u chrome.storage.local.

import {
  CONTEXT_MENU_ITEMS,
  isRestrictedUrl,
  classifyTabAccessError,
  buildPendingInputPayload,
  pageExtractionScript
} from './sw-helpers.js';

function createDefaultLegacyState() {
  const now = new Date().toISOString();
  return {
    user_name: null,
    active_problem: null,
    session_count: 0,
    history: [],
    mental_models_applied: [],
    goals: [],
    created_at: now,
    updated_at: now
  };
}

async function ensureStateInitialized() {
  const existing = await chrome.storage.local.get(['cothinker_v2', 'cothinker_state']);
  if (!existing?.cothinker_v2 && !existing?.cothinker_state) {
    await chrome.storage.local.set({ cothinker_state: createDefaultLegacyState() });
  }
}

async function ensureSidePanelBehavior() {
  try {
    if (chrome.sidePanel?.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    }
  } catch (err) {
    console.warn('[Co-Thinker SW] setPanelBehavior error:', err);
  }
}

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    void chrome.runtime?.lastError;
    for (const item of CONTEXT_MENU_ITEMS) {
      chrome.contextMenus.create(
        {
          id: item.id,
          title: item.title,
          contexts: [...item.contexts]
        },
        () => {
          void chrome.runtime?.lastError;
        }
      );
    }
  });
}

function isValidTabId(tab) {
  return Number.isInteger(tab?.id) && tab.id >= 0;
}

async function resolveActiveTab(targetTab = null) {
  if (isValidTabId(targetTab)) {
    return targetTab;
  }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (isValidTabId(tab)) {
    return tab;
  }
  const [normalTab] = await chrome.tabs.query({ active: true, windowType: 'normal' });
  return normalTab || tab || null;
}

/**
 * Izvlači tekstualni kontekst, kod, greške i eventualnu selekciju sa aktivnog ili prosleđenog taba.
 */
async function extractActiveTabContext(targetTab = null) {
  const tab = await resolveActiveTab(targetTab);
  if (!isValidTabId(tab)) {
    return {
      title: 'Unknown',
      url: '',
      text: '',
      errorCode: 'tab_error',
      isRestricted: false,
      originPattern: null,
      error: 'Nema aktivnog taba'
    };
  }

  if (isRestrictedUrl(tab.url)) {
    const classified = classifyTabAccessError('', tab.url);
    return {
      title: tab.title || '',
      url: tab.url || '',
      text: `Sistemska stranica pregledača: ${tab.url}`,
      isSystem: true,
      isRestricted: true,
      errorCode: classified.errorCode,
      originPattern: null,
      error: classified.error
    };
  }

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageExtractionScript
    });

    const data = results?.[0]?.result || {};
    return {
      title: tab.title || data.title || '',
      url: tab.url || '',
      selected: data.selected || null,
      metaDesc: data.metaDesc || '',
      errors: Array.isArray(data.errors) ? data.errors : [],
      codeSnippets: Array.isArray(data.codeSnippets) ? data.codeSnippets : [],
      text: data.contentSample || '',
      isSystem: false,
      isRestricted: false,
      errorCode: null,
      originPattern: null
    };
  } catch (err) {
    const classified = classifyTabAccessError(err?.message, tab.url);
    return {
      title: tab.title || '',
      url: tab.url || '',
      text: classified.isRestricted
        ? `Sistemska ili zaštićena stranica pregledača${tab.url ? `: ${tab.url}` : ''}.`
        : `Naslov stranice: ${tab.title || tab.url || 'Aktivni tab'}. (${classified.error})`,
      isSystem: classified.isRestricted,
      isRestricted: classified.isRestricted,
      errorCode: classified.errorCode,
      originPattern: classified.originPattern,
      error: classified.error
    };
  }
}

/**
 * Snima vidljivi deo aktivnog taba kao JPEG data URL (isključivo na eksplicitan zahtev korisnika).
 */
async function captureActiveTabScreenshot() {
  const tab = await resolveActiveTab(null);
  if (!tab || !Number.isInteger(tab.windowId) || tab.windowId < 0) {
    return {
      ok: false,
      errorCode: 'tab_error',
      isRestricted: false,
      originPattern: null,
      error: 'Nema aktivnog taba za snimanje ekrana.'
    };
  }

  if (isRestrictedUrl(tab.url)) {
    const classified = classifyTabAccessError('', tab.url);
    return {
      ok: false,
      title: tab.title || '',
      url: tab.url || '',
      ...classified
    };
  }

  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: 'jpeg',
      quality: 82
    });
    if (!dataUrl || typeof dataUrl !== 'string') {
      return {
        ok: false,
        errorCode: 'tab_error',
        isRestricted: false,
        originPattern: null,
        error: 'Pregledač nije vratio snimak ekrana.'
      };
    }

    return {
      ok: true,
      dataUrl,
      mimeType: 'image/jpeg',
      title: tab.title || '',
      url: tab.url || '',
      capturedAt: new Date().toISOString()
    };
  } catch (err) {
    const classified = classifyTabAccessError(err?.message, tab.url);
    return {
      ok: false,
      title: tab.title || '',
      url: tab.url || '',
      ...classified
    };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureSidePanelBehavior();
  await ensureStateInitialized();
  setupContextMenus();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureSidePanelBehavior();
  await ensureStateInitialized();
  setupContextMenus();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.windowId) return;

  // Pozovi sidePanel.open sinhrono pre bilo kog await-a da Chrome sačuva user gesture
  const openPromise = chrome.sidePanel?.open
    ? chrome.sidePanel.open({ windowId: tab.windowId }).catch((err) => {
        console.warn('[Co-Thinker SW] Unable to open sidePanel:', err);
      })
    : Promise.resolve();

  let pageContext = null;
  if (info.menuItemId === 'cothinker_analyze_page') {
    pageContext = await extractActiveTabContext(tab);
  }

  await openPromise;

  const payload = buildPendingInputPayload({
    menuItemId: info.menuItemId,
    selectionText: info.selectionText,
    tab,
    pageContext
  });

  if (payload && payload.text) {
    await chrome.storage.local.set({
      cothinker_pending_input: payload
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      if (message?.type === 'GET_STATE') {
        const { cothinker_state } = await chrome.storage.local.get('cothinker_state');
        sendResponse({ state: cothinker_state || createDefaultLegacyState() });
      } else if (message?.type === 'SAVE_STATE') {
        const updated = {
          ...(message.state || createDefaultLegacyState()),
          updated_at: new Date().toISOString()
        };
        await chrome.storage.local.set({ cothinker_state: updated });
        sendResponse({ ok: true });
      } else if (message?.type === 'CLEAR_STATE') {
        await chrome.storage.local.set({ cothinker_state: createDefaultLegacyState() });
        sendResponse({ ok: true });
      } else if (message?.type === 'GET_ACTIVE_PAGE_CONTEXT') {
        const context = await extractActiveTabContext();
        sendResponse({ context });
      } else if (message?.type === 'CAPTURE_TAB_SCREENSHOT') {
        const screenshot = await captureActiveTabScreenshot();
        sendResponse(screenshot);
      } else {
        sendResponse({ unknown: true });
      }
    } catch (err) {
      console.error('[Co-Thinker SW] Error handling message:', err);
      sendResponse({ error: err.message });
    }
  })();
  return true; // Drži kanal otvorenim za async odgovor
});
