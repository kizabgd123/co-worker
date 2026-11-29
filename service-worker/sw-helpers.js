/**
 * Co-Thinker v2 — Čiste pomoćne funkcije i DOM skripta za Manifest V3 Service Worker.
 */

export const CONTEXT_MENU_ITEMS = Object.freeze([
  Object.freeze({
    id: 'cothinker_ask',
    title: '🧠 Kiza Worker: Analiziraj / Objasni označeno',
    contexts: Object.freeze(['selection'])
  }),
  Object.freeze({
    id: 'cothinker_natural_reply',
    title: '💬 Kiza Worker: Napiši prirodan odgovor (EN)',
    contexts: Object.freeze(['selection'])
  }),
  Object.freeze({
    id: 'cothinker_5whys',
    title: '🔍 Kiza Worker: 5 Whys Root Cause analiza',
    contexts: Object.freeze(['selection'])
  }),
  Object.freeze({
    id: 'cothinker_ooda',
    title: '⚡ Kiza Worker: OODA Loop - Akcioni plan',
    contexts: Object.freeze(['selection'])
  }),
  Object.freeze({
    id: 'cothinker_prompt_improve',
    title: '🎯 Kiza Worker: Pretvori u prompt / Poboljšaj prompt',
    contexts: Object.freeze(['selection'])
  }),
  Object.freeze({
    id: 'cothinker_analyze_page',
    title: '📄 Kiza Worker: Analiziraj celu stranicu',
    contexts: Object.freeze(['page'])
  })
]);

const RESTRICTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'chrome-search://',
  'chrome-untrusted://',
  'edge://',
  'brave://',
  'opera://',
  'vivaldi://',
  'about:',
  'devtools:',
  'view-source:'
];

const RESTRICTED_ERROR_PATTERNS = [
  /cannot access a chrome(?:-extension|-search|-untrusted)?:\/\//i,
  /(?:^|[\s"'(])(?:chrome|chrome-extension|chrome-search|chrome-untrusted|edge|brave|opera|vivaldi):\/\//i,
  /(?:^|[\s"'(])(?:about|devtools|view-source):/i,
  /extensions gallery/i,
  /chromewebstore/i,
  /chrome\.google\.com\/webstore/i,
  /microsoftedge\.microsoft\.com\/addons/i
];

const PERMISSION_ERROR_PATTERNS = [
  /extension manifest must request permission/i,
  /must request permission to access this host/i,
  /cannot access contents of (?:url|the page)/i,
  /permission is required/i,
  /activetab/i,
  /<all_urls>/i,
  /host permission/i,
  /access to file urls/i
];

function createRequestId(now) {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `req_${globalThis.crypto.randomUUID()}`;
  }
  return `req_${now}_${Math.random().toString(36).slice(2, 10)}`;
}

function extractUrlFromErrorMessage(errMessage) {
  if (typeof errMessage !== 'string' || !errMessage) return null;
  const quotedMatch = /url\s+"([^"]+)"/i.exec(errMessage);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].trim();
  }
  const schemeMatch = /((?:https?|file|chrome|chrome-extension|chrome-search|chrome-untrusted|edge|brave|opera|vivaldi|about|devtools|view-source):[^\s"'<>]+)/i.exec(errMessage);
  if (schemeMatch?.[1]) {
    return schemeMatch[1].replace(/[.,;)]+$/, '');
  }
  return null;
}

function toHttpOriginPattern(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) {
      return `${parsed.protocol}//${parsed.hostname}/*`;
    }
  } catch {
    return null;
  }
  return null;
}

function isFileUrl(rawUrl) {
  return typeof rawUrl === 'string' && rawUrl.trim().toLowerCase().startsWith('file://');
}

/**
 * Proverava da li URL pripada internim stranicama pregledača ili prodavnicama ekstenzija
 * gde Chrome blokira ubrizgavanje skripti i snimanje ekrana.
 */
export function isRestrictedUrl(url = '') {
  if (typeof url !== 'string' || !url.trim()) {
    return false;
  }
  const lower = url.trim().toLowerCase();
  if (RESTRICTED_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return true;
  }

  try {
    const parsed = new URL(lower);
    if (parsed.hostname === 'chromewebstore.google.com') {
      return true;
    }
    if (parsed.hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) {
      return true;
    }
    if (parsed.hostname === 'microsoftedge.microsoft.com' && parsed.pathname.startsWith('/addons')) {
      return true;
    }
  } catch {
    // Nevažeći URL bez zaštićenog prefiksa ne tretiramo kao sistemsku stranicu
  }

  return false;
}

/**
 * Klasifikuje grešku pristupa tabu kada `tab.url` može biti `undefined` (jer manifest nema `"tabs"` dozvolu).
 */
export function classifyTabAccessError(errMessage = '', url = '') {
  const msg = typeof errMessage === 'string' ? errMessage.trim() : '';
  const embeddedUrl = extractUrlFromErrorMessage(msg);

  if (
    isRestrictedUrl(url) ||
    isRestrictedUrl(embeddedUrl) ||
    RESTRICTED_ERROR_PATTERNS.some((pattern) => pattern.test(msg))
  ) {
    return {
      errorCode: 'restricted_page',
      isRestricted: true,
      originPattern: null,
      error: msg || `Sistemska ili zaštićena stranica pregledača (${url || embeddedUrl || 'internal'}) ne dozvoljava pristup.`
    };
  }

  if (PERMISSION_ERROR_PATTERNS.some((pattern) => pattern.test(msg))) {
    const targetUrl = embeddedUrl || (typeof url === 'string' ? url.trim() : '');
    const isFilePermissionError = isFileUrl(targetUrl) || /access to file urls/i.test(msg);
    const originPattern = isFilePermissionError
      ? null
      : (toHttpOriginPattern(embeddedUrl) || toHttpOriginPattern(url) || 'http://*/*');

    return {
      errorCode: 'missing_host_permission',
      isRestricted: false,
      originPattern,
      error: isFilePermissionError
        ? `Potrebno je uključiti dozvolu "Allow access to file URLs" u podešavanjima ekstenzije. (${msg})`
        : `Nedostaje dozvola za pristup adresi (${originPattern}). (${msg})`
    };
  }

  return {
    errorCode: 'tab_error',
    isRestricted: false,
    originPattern: null,
    error: msg || 'Pristup aktivnom tabu nije uspeo.'
  };
}

/**
 * Gradi `cothinker_pending_input` payload sa jedinstvenim `requestId`, ciljnim modelom i kontekstom stranice.
 */
export function buildPendingInputPayload({
  menuItemId,
  selectionText = '',
  tab = null,
  pageContext = null,
  now = Date.now(),
  requestId = null
} = {}) {
  const timestamp = Number.isFinite(now) ? now : Date.now();
  const resolvedRequestId = typeof requestId === 'string' && requestId.trim()
    ? requestId.trim()
    : createRequestId(timestamp);

  const rawSelection = typeof selectionText === 'string' ? selectionText : '';
  const selection = rawSelection.trim();

  const buildSelectionPageContext = () => {
    if (pageContext && typeof pageContext === 'object') {
      return { ...pageContext };
    }
    if (!tab && !rawSelection) {
      return null;
    }
    return {
      title: tab?.title || '',
      url: tab?.url || '',
      selected: rawSelection || '',
      text: rawSelection || ''
    };
  };

  if (menuItemId === 'cothinker_ask') {
    return {
      requestId: resolvedRequestId,
      menuItemId,
      text: selection,
      forcedModel: 'Coworker',
      pageContext: buildSelectionPageContext(),
      timestamp
    };
  }

  if (menuItemId === 'cothinker_natural_reply') {
    return {
      requestId: resolvedRequestId,
      menuItemId,
      text: selection
        ? `Napiši sažet, prirodan odgovor na engleskom (bez AI fraza i marketinga, utemeljen na memoriji projekta) za sledeću poruku:\n"${selection}"`
        : '',
      forcedModel: 'NaturalReply',
      lightweightContext: true,
      pageContext: buildSelectionPageContext(),
      timestamp
    };
  }

  if (menuItemId === 'cothinker_5whys') {
    return {
      requestId: resolvedRequestId,
      menuItemId,
      text: selection ? `Istraži uzrok sledećeg problema kroz 5 Whys analizu:\n"${selection}"` : '',
      forcedModel: 'FiveWhys',
      pageContext: buildSelectionPageContext(),
      timestamp
    };
  }

  if (menuItemId === 'cothinker_ooda') {
    return {
      requestId: resolvedRequestId,
      menuItemId,
      text: selection ? `Definiši brzi OODA Loop akcioni plan za:\n"${selection}"` : '',
      forcedModel: 'OODALoop',
      pageContext: buildSelectionPageContext(),
      timestamp
    };
  }

  if (menuItemId === 'cothinker_prompt_improve') {
    return {
      requestId: resolvedRequestId,
      menuItemId,
      text: selection
        ? `Analiziraj sledeći nacrt prompta, navedi konkretne zamerke i napiši poboljšanu copy-ready verziju:\n"${selection}"`
        : 'Analiziraj i poboljšaj priloženi prompt u copy-ready verziju.',
      forcedModel: 'PromptArchitect',
      pageContext: buildSelectionPageContext(),
      timestamp
    };
  }

  if (menuItemId === 'cothinker_analyze_page') {
    const title = pageContext?.title || tab?.title || 'Aktivna stranica';
    const url = pageContext?.url || tab?.url || '';
    const targetLabel = url ? `${title} (${url})` : title;
    const resolvedContext = pageContext && typeof pageContext === 'object'
      ? {
          ...pageContext,
          title: pageContext.title || tab?.title || '',
          url: pageContext.url || tab?.url || ''
        }
      : (tab ? { title: tab.title || '', url: tab.url || '', text: '' } : null);

    return {
      requestId: resolvedRequestId,
      menuItemId,
      text: `Analiziraj sadržaj i kontekst ove stranice: ${targetLabel}`,
      forcedModel: 'Coworker',
      pageContext: resolvedContext,
      timestamp
    };
  }

  return null;
}

/**
 * Samostalna skripta za ubrizgavanje putem `chrome.scripting.executeScript`.
 * Ne sme referencirati spoljne promenljive niti module.
 */
export function pageExtractionScript() {
  const MAX_CHARS = 12000;
  const MIN_SELECTION_CHARS = 3;
  const MIN_MAIN_CHARS = 100;
  const MAX_ERRORS_SECTION_CHARS = 3000;
  const MAX_CODE_SECTION_CHARS = 4000;

  const cleanText = (raw) => String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

  const getElementText = (el) => cleanText(el?.innerText ?? el?.textContent ?? '');

  const isVisible = (el) => {
    if (!el) return false;
    if (el.hidden === true) return false;
    if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        const style = window.getComputedStyle(el);
        if (style && (style.display === 'none' || style.visibility === 'hidden')) {
          return false;
        }
      } catch {
        // Ignoriši u parcijalnim stub okruženjima
      }
    } else if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) {
      return false;
    }
    return true;
  };

  const queryAll = (selector) => {
    if (typeof document === 'undefined') return [];
    if (typeof document.querySelectorAll === 'function') {
      return Array.from(document.querySelectorAll(selector) || []);
    }
    if (typeof document.querySelector === 'function') {
      const single = document.querySelector(selector);
      return single ? [single] : [];
    }
    return [];
  };

  const title = typeof document !== 'undefined' && document.title ? String(document.title) : '';
  const metaEl = typeof document !== 'undefined' && typeof document.querySelector === 'function'
    ? document.querySelector('meta[name="description"]')
    : null;
  const metaDesc = metaEl?.content ? String(metaEl.content) : '';

  const rawSelection = typeof window !== 'undefined' && typeof window.getSelection === 'function'
    ? String(window.getSelection()?.toString() || '').trim()
    : '';
  const selected = rawSelection.length >= MIN_SELECTION_CHARS
    ? rawSelection.slice(0, MAX_CHARS)
    : null;

  const errors = [];
  const seenErrors = new Set();
  for (const el of queryAll('[role="alert"], .error, .stack-trace')) {
    if (!isVisible(el)) continue;
    const txt = getElementText(el);
    if (!txt || seenErrors.has(txt)) continue;
    seenErrors.add(txt);
    errors.push(txt.slice(0, 1500));
    if (errors.length >= 10) break;
  }

  const codeSnippets = [];
  const seenCode = new Set();
  for (const el of queryAll('pre, code')) {
    if (!isVisible(el)) continue;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'CODE' && typeof el.closest === 'function' && el.closest('pre')) {
      continue;
    }
    const txt = getElementText(el);
    if (!txt || seenCode.has(txt)) continue;
    seenCode.add(txt);
    codeSnippets.push(txt.slice(0, 2000));
    if (codeSnippets.length >= 10) break;
  }

  const pickMainCandidate = (selector) => {
    for (const candidate of queryAll(selector)) {
      if (!isVisible(candidate)) continue;
      const txt = getElementText(candidate);
      if (txt.length >= MIN_MAIN_CHARS) {
        return txt;
      }
    }
    return '';
  };

  let mainText = pickMainCandidate('main, article, [role="main"]') || pickMainCandidate('#content, .content');
  if (!mainText && typeof document !== 'undefined' && document.body) {
    mainText = getElementText(document.body);
  }

  const sections = [];
  if (selected) {
    sections.push(`[SELEKCIJA]:\n${selected}`);
  }
  if (errors.length > 0) {
    const errorsBlock = errors.join('\n---\n').slice(0, MAX_ERRORS_SECTION_CHARS);
    sections.push(`[GREŠKE / UPOZORENJA]:\n${errorsBlock}`);
  }
  if (codeSnippets.length > 0) {
    const codeBlock = codeSnippets.join('\n---\n').slice(0, MAX_CODE_SECTION_CHARS);
    sections.push(`[KOD / SNIPPETI]:\n${codeBlock}`);
  }

  let contentSample = sections.join('\n\n');
  if (mainText) {
    const header = selected ? '[KONTEKST STRANICE]:\n' : (contentSample ? '[SADRŽAJ STRANICE]:\n' : '');
    const sep = contentSample ? '\n\n' : '';
    const remaining = MAX_CHARS - contentSample.length - sep.length - header.length;
    if (remaining > 40) {
      contentSample += `${sep}${header}${mainText.slice(0, remaining)}`;
    }
  }

  if (contentSample.length > MAX_CHARS) {
    contentSample = contentSample.slice(0, MAX_CHARS);
  }

  return {
    title,
    selected,
    metaDesc,
    errors,
    codeSnippets,
    contentSample
  };
}
