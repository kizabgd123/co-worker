import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isRestrictedUrl,
  classifyTabAccessError,
  buildPendingInputPayload,
  CONTEXT_MENU_ITEMS,
  pageExtractionScript
} from '../service-worker/sw-helpers.js';

function createDomStub({
  title = 'Test Page',
  metaDesc = '',
  selection = '',
  elements = {},
  bodyText = ''
} = {}) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;

  const bySelector = (sel) => {
    if (sel === 'meta[name="description"]') {
      return metaDesc ? { content: metaDesc } : null;
    }
    return elements[sel] || [];
  };

  globalThis.window = {
    getSelection: () => ({ toString: () => selection }),
    getComputedStyle: (el) => el?.computedStyle || el?.style || { display: 'block', visibility: 'visible' }
  };

  globalThis.document = {
    title,
    body: { innerText: bodyText, textContent: bodyText },
    querySelector: (sel) => {
      const res = bySelector(sel);
      return Array.isArray(res) ? (res[0] || null) : res;
    },
    querySelectorAll: (sel) => {
      const res = bySelector(sel);
      return Array.isArray(res) ? res : (res ? [res] : []);
    }
  };

  return () => {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  };
}

test('isRestrictedUrl detects internal browser and store URLs', () => {
  assert.equal(isRestrictedUrl('chrome://extensions'), true);
  assert.equal(isRestrictedUrl('chrome-extension://abcdef/panel.html'), true);
  assert.equal(isRestrictedUrl('edge://settings'), true);
  assert.equal(isRestrictedUrl('about:blank'), true);
  assert.equal(isRestrictedUrl('devtools://devtools/bundled/inspector.html'), true);
  assert.equal(isRestrictedUrl('view-source:https://example.com'), true);
  assert.equal(isRestrictedUrl('https://chromewebstore.google.com/detail/xyz'), true);
  assert.equal(isRestrictedUrl('https://chrome.google.com/webstore/detail/xyz'), true);
  assert.equal(isRestrictedUrl('https://github.com/org/repo'), false);
  assert.equal(isRestrictedUrl('http://192.168.1.50/logs'), false);
  assert.equal(isRestrictedUrl('file:///tmp/index.html'), false);
  assert.equal(isRestrictedUrl(undefined), false);
  assert.equal(isRestrictedUrl(''), false);
});

test('classifyTabAccessError distinguishes restricted chrome:// pages from missing http:// host permission when tab.url is undefined', () => {
  const res1 = classifyTabAccessError('Cannot access a chrome:// URL', undefined);
  assert.equal(res1.errorCode, 'restricted_page');
  assert.equal(res1.isRestricted, true);
  assert.equal(res1.originPattern, null);

  const resGallery = classifyTabAccessError('The extensions gallery cannot be scripted.', undefined);
  assert.equal(resGallery.errorCode, 'restricted_page');
  assert.equal(resGallery.isRestricted, true);

  const resEdge = classifyTabAccessError('Cannot access contents of url "edge://settings/privacy".', undefined);
  assert.equal(resEdge.errorCode, 'restricted_page');
  assert.equal(resEdge.isRestricted, true);
  assert.equal(resEdge.originPattern, null);

  for (const browserSchemeUrl of ['brave://settings', 'opera://settings', 'vivaldi://about']) {
    const resBrowser = classifyTabAccessError(`Cannot access ${browserSchemeUrl}.`, undefined);
    assert.equal(resBrowser.errorCode, 'restricted_page');
    assert.equal(resBrowser.isRestricted, true);
    assert.equal(resBrowser.originPattern, null);
    assert.match(resBrowser.error, new RegExp(browserSchemeUrl.replace('://', ':\\/\\/')));
  }

  const res2 = classifyTabAccessError(
    'Cannot access contents of url "http://192.168.1.50/logs". Extension manifest must request permission to access this host.',
    undefined
  );
  assert.equal(res2.errorCode, 'missing_host_permission');
  assert.equal(res2.originPattern, 'http://192.168.1.50/*');
  assert.equal(res2.isRestricted, false);
  assert.match(res2.error, /Nedostaje dozvola za pristup adresi \(http:\/\/192\.168\.1\.50\/\*\)/);

  const resPort = classifyTabAccessError(
    'Cannot access contents of url "http://10.0.0.5:8080/metrics". Extension manifest must request permission to access this host.',
    undefined
  );
  assert.equal(resPort.errorCode, 'missing_host_permission');
  assert.equal(resPort.originPattern, 'http://10.0.0.5/*');
  assert.equal(resPort.isRestricted, false);

  const resFallback = classifyTabAccessError(
    "Either the '<all_urls>' or 'activeTab' permission is required.",
    undefined
  );
  assert.equal(resFallback.errorCode, 'missing_host_permission');
  assert.equal(resFallback.originPattern, 'http://*/*');
  assert.equal(resFallback.isRestricted, false);
  assert.match(resFallback.error, /Nedostaje dozvola za pristup adresi \(http:\/\/\*\/\*\)/);

  const resFileNoUrl = classifyTabAccessError(
    'Cannot access contents of the page. Extension does not have access to file URLs.',
    undefined
  );
  assert.equal(resFileNoUrl.errorCode, 'missing_host_permission');
  assert.equal(resFileNoUrl.isRestricted, false);
  assert.equal(resFileNoUrl.originPattern, null);
  assert.match(resFileNoUrl.error, /Allow access to file URLs/);

  const resFileWithUrl = classifyTabAccessError(
    'Cannot access contents of the page.',
    'file:///tmp/report.html'
  );
  assert.equal(resFileWithUrl.errorCode, 'missing_host_permission');
  assert.equal(resFileWithUrl.isRestricted, false);
  assert.equal(resFileWithUrl.originPattern, null);
  assert.match(resFileWithUrl.error, /Allow access to file URLs/);

  const resFromTabUrl = classifyTabAccessError(
    'Cannot access contents of the page. Extension manifest must request permission to access this host.',
    'http://intranet.local:3000/status'
  );
  assert.equal(resFromTabUrl.errorCode, 'missing_host_permission');
  assert.equal(resFromTabUrl.originPattern, 'http://intranet.local/*');

  const resTabErr = classifyTabAccessError('No tab with id: 999', undefined);
  assert.equal(resTabErr.errorCode, 'tab_error');
  assert.equal(resTabErr.isRestricted, false);
  assert.equal(resTabErr.originPattern, null);
});

test('buildPendingInputPayload attaches pageContext for cothinker_analyze_page, sets PromptArchitect for prompt improve, and attaches pageContext on selection menus', () => {
  const menuIds = CONTEXT_MENU_ITEMS.map((i) => i.id);
  assert.deepEqual(menuIds, [
    'cothinker_ask',
    'cothinker_natural_reply',
    'cothinker_5whys',
    'cothinker_ooda',
    'cothinker_prompt_improve',
    'cothinker_analyze_page'
  ]);

  const naturalReply = buildPendingInputPayload({
    menuItemId: 'cothinker_natural_reply',
    selectionText: 'Hey, can we push the release to Tuesday?',
    tab: { title: 'Discord | #dev', url: 'https://discord.com/channels/1/2' }
  });
  assert.ok(naturalReply.requestId);
  assert.equal(naturalReply.forcedModel, 'NaturalReply');
  assert.equal(naturalReply.lightweightContext, true);
  assert.match(naturalReply.text, /Hey, can we push the release to Tuesday\?/);
  assert.equal(naturalReply.pageContext.selected, 'Hey, can we push the release to Tuesday?');
  assert.equal(naturalReply.pageContext.url, 'https://discord.com/channels/1/2');

  const payload = buildPendingInputPayload({
    menuItemId: 'cothinker_analyze_page',
    tab: { title: 'Docs', url: 'https://docs.test' },
    pageContext: { title: 'Docs', url: 'https://docs.test', text: 'Sadržaj stranice...' }
  });
  assert.ok(payload.requestId);
  assert.equal(payload.pageContext.text, 'Sadržaj stranice...');
  assert.equal(payload.forcedModel, 'Coworker');

  const promptImprove = buildPendingInputPayload({
    menuItemId: 'cothinker_prompt_improve',
    selectionText: 'Napravi mi endpoint',
    tab: { title: 'Jira', url: 'https://jira.test' }
  });
  assert.ok(promptImprove.requestId);
  assert.notEqual(promptImprove.requestId, payload.requestId);
  assert.equal(promptImprove.forcedModel, 'PromptArchitect');
  assert.match(promptImprove.text, /Napravi mi endpoint/);
  assert.deepEqual(promptImprove.pageContext, {
    title: 'Jira',
    url: 'https://jira.test',
    selected: 'Napravi mi endpoint',
    text: 'Napravi mi endpoint'
  });

  const fiveWhys = buildPendingInputPayload({
    menuItemId: 'cothinker_5whys',
    selectionText: '502 Bad Gateway',
    tab: { title: 'Grafana', url: 'https://grafana.test' }
  });
  assert.equal(fiveWhys.forcedModel, 'FiveWhys');
  assert.equal(fiveWhys.pageContext.selected, '502 Bad Gateway');
  assert.equal(fiveWhys.pageContext.url, 'https://grafana.test');

  const ooda = buildPendingInputPayload({
    menuItemId: 'cothinker_ooda',
    selectionText: 'Server CPU 99%',
    tab: { title: 'Metrics', url: 'https://metrics.test' }
  });
  assert.equal(ooda.forcedModel, 'OODALoop');
  assert.equal(ooda.pageContext.title, 'Metrics');

  const ask = buildPendingInputPayload({
    menuItemId: 'cothinker_ask',
    selectionText: 'explain closure',
    tab: { title: 'MDN', url: 'https://mdn.test' }
  });
  assert.equal(ask.forcedModel, 'Coworker');
  assert.equal(ask.text, 'explain closure');
  assert.equal(ask.pageContext.text, 'explain closure');
});

test('pageExtractionScript handles >=3 char selection, main >= 100 char threshold, visible code/alerts, and 12000 char cap', () => {
  // 1. Short selection (>= 3 chars) accepted with page title/meta
  let restore = createDomStub({
    title: 'Bug Tracker',
    metaDesc: 'Issue details',
    selection: 'foo',
    bodyText: 'Glavni sadržaj stranice za kontekst.'
  });
  try {
    const res = pageExtractionScript();
    assert.equal(res.title, 'Bug Tracker');
    assert.equal(res.metaDesc, 'Issue details');
    assert.equal(res.selected, 'foo');
    assert.match(res.contentSample, /foo/);
  } finally {
    restore();
  }

  // 2. Selection < 3 chars ignored; main < 100 chars falls back to document.body; visible alerts & code extracted
  const nestedCode = {
    tagName: 'CODE',
    innerText: 'const insidePre = true;',
    closest: (s) => (s === 'pre' ? {} : null)
  };
  const preBlock = { tagName: 'PRE', innerText: 'const insidePre = true;\nconsole.log(insidePre);' };
  const standaloneCode = { tagName: 'CODE', innerText: 'npm run test', closest: () => null };
  const hiddenCode = { tagName: 'PRE', innerText: 'SECRET_HIDDEN', style: { display: 'none' } };
  const visibleAlert = { tagName: 'DIV', innerText: 'Error: ECONNREFUSED 127.0.0.1:5432' };
  const hiddenAlert = {
    tagName: 'DIV',
    innerText: 'Hidden alert',
    getAttribute: (attr) => (attr === 'aria-hidden' ? 'true' : null)
  };

  restore = createDomStub({
    title: 'Logs',
    selection: 'ab',
    bodyText: 'Puni tekst tela dokumenta sa svim detaljima servisa.',
    elements: {
      'main, article, [role="main"]': [{ innerText: 'Kratak meni' }],
      '#content, .content': [{ innerText: 'Kratak blok' }],
      '[role="alert"], .error, .stack-trace': [visibleAlert, hiddenAlert],
      'pre, code': [preBlock, nestedCode, standaloneCode, hiddenCode]
    }
  });
  try {
    const res = pageExtractionScript();
    assert.equal(res.selected, null);
    assert.match(res.contentSample, /Puni tekst tela dokumenta/);
    assert.doesNotMatch(res.contentSample, /^Kratak meni$/m);
    assert.doesNotMatch(res.contentSample, /Kratak meni/);
    assert.doesNotMatch(res.contentSample, /Kratak blok/);
    assert.deepEqual(res.errors, ['Error: ECONNREFUSED 127.0.0.1:5432']);
    assert.equal(res.codeSnippets.length, 2);
    assert.deepEqual(res.codeSnippets, [
      'const insidePre = true;\nconsole.log(insidePre);',
      'npm run test'
    ]);
    assert.equal(res.codeSnippets.includes('const insidePre = true;'), false);
    assert.match(res.contentSample, /ECONNREFUSED/);
    assert.match(res.contentSample, /npm run test/);
    assert.doesNotMatch(res.contentSample, /SECRET_HIDDEN/);
    assert.doesNotMatch(res.contentSample, /Hidden alert/);
  } finally {
    restore();
  }

  // 3. Long main >= 100 chars is preferred over body and output is capped at 12000 chars
  const longMain = 'M'.repeat(15000);
  restore = createDomStub({
    title: 'Docs',
    bodyText: 'BODY_NAV_NOISE ' + 'B'.repeat(200),
    elements: {
      'main, article, [role="main"]': [{ innerText: longMain }],
      '[role="alert"], .error, .stack-trace': [{ innerText: 'Error: Critical timeout' }],
      'pre, code': [{ tagName: 'PRE', innerText: 'fetch("/api")' }]
    }
  });
  try {
    const res = pageExtractionScript();
    assert.ok(res.contentSample.length <= 12000);
    assert.doesNotMatch(res.contentSample, /BODY_NAV_NOISE/);
    assert.match(res.contentSample, /Critical timeout/);
    assert.match(res.contentSample, /fetch\("\/api"\)/);
  } finally {
    restore();
  }

  // 4. Primary semantic landmarks (main/article/[role="main"]) beat #content/.content even if .content is populated; #content/.content beats body
  restore = createDomStub({
    title: 'Landmarks',
    bodyText: 'BODY_NOISE ' + 'B'.repeat(150),
    elements: {
      '#content, .content': [{ innerText: 'EARLY_CONTENT_NOISE ' + 'C'.repeat(120) }],
      'main, article, [role="main"]': [{ innerText: 'PRIMARY_MAIN_CONTENT ' + 'M'.repeat(120) }]
    }
  });
  try {
    const res = pageExtractionScript();
    assert.match(res.contentSample, /PRIMARY_MAIN_CONTENT/);
    assert.doesNotMatch(res.contentSample, /EARLY_CONTENT_NOISE/);
    assert.doesNotMatch(res.contentSample, /BODY_NOISE/);
  } finally {
    restore();
  }

  restore = createDomStub({
    title: 'Content Fallback',
    bodyText: 'BODY_FALLBACK ' + 'B'.repeat(150),
    elements: {
      'main, article, [role="main"]': [{ innerText: 'Short nav' }],
      '#content, .content': [{ innerText: 'CONTENT_FALLBACK ' + 'C'.repeat(120) }]
    }
  });
  try {
    const res = pageExtractionScript();
    assert.match(res.contentSample, /CONTENT_FALLBACK/);
    assert.doesNotMatch(res.contentSample, /BODY_FALLBACK/);
  } finally {
    restore();
  }
});

test('manifest.json conforms to MV3 v4 Kiza Worker constraints and permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('manifest.json'), 'utf8'));
  assert.equal(manifest.name, 'Kiza Worker');
  assert.equal(manifest.version, '4.0.0');
  assert.deepEqual(manifest.background, {
    service_worker: 'service-worker/sw.js',
    type: 'module'
  });
  assert.equal(manifest.permissions.includes('alarms'), false);
  assert.equal(manifest.permissions.includes('tabs'), false);
  for (const perm of ['storage', 'sidePanel', 'activeTab', 'scripting', 'contextMenus']) {
    assert.ok(manifest.permissions.includes(perm), `Missing permission ${perm}`);
  }
  assert.deepEqual(manifest.optional_host_permissions, ['http://*/*']);
});

test('service-worker/sw.js preserves user gesture on contextMenus.onClicked, removes action.onClicked, and supports CAPTURE_TAB_SCREENSHOT', async () => {
  const prevChrome = globalThis.chrome;
  const callOrder = [];
  const storageData = new Map();
  let onInstalledCb = null;
  let onStartupCb = null;
  let onMenuClickedCb = null;
  let onMessageCb = null;
  let actionOnClickedRegistered = false;
  const createdMenus = [];
  let setPanelBehaviorArgs = null;

  let activeTabMock = { id: 42, windowId: 7, title: 'App Logs', url: undefined };
  let executeScriptImpl = async () => [{
    result: {
      title: 'App Logs',
      selected: null,
      metaDesc: 'Logs',
      errors: ['Error: 500'],
      codeSnippets: [],
      contentSample: 'Error: 500 on /api'
    }
  }];
  let captureVisibleTabImpl = async () => 'data:image/jpeg;base64,FAKEIMG';

  globalThis.chrome = {
    action: {
      onClicked: {
        addListener: () => { actionOnClickedRegistered = true; }
      }
    },
    sidePanel: {
      setPanelBehavior: async (opts) => { setPanelBehaviorArgs = opts; },
      open: async (opts) => { callOrder.push(['sidePanel.open', opts]); }
    },
    runtime: {
      lastError: null,
      onInstalled: { addListener: (cb) => { onInstalledCb = cb; } },
      onStartup: { addListener: (cb) => { onStartupCb = cb; } },
      onMessage: { addListener: (cb) => { onMessageCb = cb; } }
    },
    contextMenus: {
      removeAll: (cb) => { createdMenus.length = 0; cb?.(); },
      create: (item, cb) => { createdMenus.push({ item, hasCallback: typeof cb === 'function' }); cb?.(); },
      onClicked: { addListener: (cb) => { onMenuClickedCb = cb; } }
    },
    storage: {
      local: {
        get: async (keys) => {
          if (keys == null) {
            return Object.fromEntries(storageData.entries());
          }
          if (typeof keys === 'string') {
            return storageData.has(keys) ? { [keys]: storageData.get(keys) } : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) {
              if (storageData.has(k)) out[k] = storageData.get(k);
            }
            return out;
          }
          const out = { ...keys };
          for (const k of Object.keys(keys)) {
            if (storageData.has(k)) out[k] = storageData.get(k);
          }
          return out;
        },
        set: async (obj) => {
          for (const [k, v] of Object.entries(obj)) storageData.set(k, v);
          callOrder.push(['storage.set', Object.keys(obj)]);
        }
      }
    },
    tabs: {
      query: async (queryInfo) => {
        callOrder.push(['tabs.query', queryInfo]);
        return activeTabMock ? [activeTabMock] : [];
      },
      captureVisibleTab: async (windowId, opts) => {
        callOrder.push(['tabs.captureVisibleTab', windowId, opts]);
        return captureVisibleTabImpl(windowId, opts);
      }
    },
    scripting: {
      executeScript: async (opts) => {
        callOrder.push(['scripting.executeScript', opts.target]);
        return executeScriptImpl(opts);
      }
    }
  };

  try {
    await import(`../service-worker/sw.js?t=${Date.now()}`);

    assert.equal(actionOnClickedRegistered, false);
    assert.ok(onInstalledCb);
    assert.ok(onStartupCb);
    assert.ok(onMenuClickedCb);
    assert.ok(onMessageCb);

    await onInstalledCb();
    assert.deepEqual(setPanelBehaviorArgs, { openPanelOnActionClick: true });
    assert.equal(createdMenus.length, 6);
    assert.equal(createdMenus.every((entry) => entry.hasCallback), true);
    assert.ok(storageData.has('cothinker_state'));

    // With cothinker_v2 already initialized, onStartup must not overwrite/recreate cothinker_state
    storageData.delete('cothinker_state');
    storageData.set('cothinker_v2', { version: 2 });
    setPanelBehaviorArgs = null;
    await onStartupCb();
    assert.deepEqual(setPanelBehaviorArgs, { openPanelOnActionClick: true });
    assert.equal(storageData.has('cothinker_state'), false);

    // Test contextMenus.onClicked for cothinker_analyze_page: sidePanel.open MUST run before executeScript
    callOrder.length = 0;
    await onMenuClickedCb(
      { menuItemId: 'cothinker_analyze_page' },
      { id: 42, windowId: 7, title: 'App Logs', url: 'https://app.test/logs' }
    );
    assert.equal(callOrder[0][0], 'sidePanel.open');
    assert.equal(callOrder[1][0], 'scripting.executeScript');
    assert.equal(callOrder[2][0], 'storage.set');
    const pending = storageData.get('cothinker_pending_input');
    assert.ok(pending.requestId);
    assert.equal(pending.forcedModel, 'Coworker');
    assert.equal(pending.pageContext.text, 'Error: 500 on /api');

    // Test selection menu clicks (cothinker_5whys, cothinker_ooda)
    callOrder.length = 0;
    await onMenuClickedCb(
      { menuItemId: 'cothinker_5whys', selectionText: '502 Bad Gateway' },
      { id: 42, windowId: 7, title: 'Grafana', url: 'https://grafana.test' }
    );
    assert.equal(callOrder[0][0], 'sidePanel.open');
    assert.equal(callOrder.some((c) => c[0] === 'scripting.executeScript'), false);
    const pending5Whys = storageData.get('cothinker_pending_input');
    assert.ok(pending5Whys.requestId);
    assert.equal(pending5Whys.menuItemId, 'cothinker_5whys');
    assert.equal(pending5Whys.forcedModel, 'FiveWhys');
    assert.match(pending5Whys.text, /502 Bad Gateway/);
    assert.equal(pending5Whys.pageContext.selected, '502 Bad Gateway');

    callOrder.length = 0;
    await onMenuClickedCb(
      { menuItemId: 'cothinker_ooda', selectionText: 'CPU 99%' },
      { id: 42, windowId: 7, title: 'Metrics', url: 'https://metrics.test' }
    );
    assert.equal(callOrder[0][0], 'sidePanel.open');
    assert.equal(callOrder.some((c) => c[0] === 'scripting.executeScript'), false);
    const pendingOoda = storageData.get('cothinker_pending_input');
    assert.ok(pendingOoda.requestId);
    assert.equal(pendingOoda.menuItemId, 'cothinker_ooda');
    assert.equal(pendingOoda.forcedModel, 'OODALoop');
    assert.match(pendingOoda.text, /CPU 99%/);
    assert.equal(pendingOoda.pageContext.url, 'https://metrics.test');

    // TAB_ID_NONE (-1) on menu tab triggers fallback to chrome.tabs.query instead of executeScript({ tabId: -1 })
    callOrder.length = 0;
    await onMenuClickedCb(
      { menuItemId: 'cothinker_analyze_page' },
      { id: -1, windowId: 7, title: 'Fallback', url: 'https://fallback.test' }
    );
    assert.equal(callOrder[0][0], 'sidePanel.open');
    assert.deepEqual(callOrder[1], ['tabs.query', { active: true, lastFocusedWindow: true }]);
    assert.deepEqual(callOrder[2], ['scripting.executeScript', { tabId: 42 }]);

    const sendSwMessage = (msg) => new Promise((resolve) => {
      const keptOpen = onMessageCb(msg, {}, resolve);
      assert.equal(keptOpen, true);
    });

    // Test GET_ACTIVE_PAGE_CONTEXT success path
    activeTabMock = { id: 42, windowId: 7, title: 'Docs', url: 'https://docs.test/guide' };
    executeScriptImpl = async () => [{
      result: {
        title: 'Docs DOM',
        selected: 'abc',
        metaDesc: 'Guide',
        errors: ['Warn'],
        codeSnippets: ['npm test'],
        contentSample: 'Guide body'
      }
    }];
    const ctxOk = await sendSwMessage({ type: 'GET_ACTIVE_PAGE_CONTEXT' });
    assert.equal(ctxOk.context.title, 'Docs');
    assert.equal(ctxOk.context.url, 'https://docs.test/guide');
    assert.equal(ctxOk.context.selected, 'abc');
    assert.deepEqual(ctxOk.context.errors, ['Warn']);
    assert.deepEqual(ctxOk.context.codeSnippets, ['npm test']);
    assert.equal(ctxOk.context.text, 'Guide body');
    assert.equal(ctxOk.context.isRestricted, false);
    assert.equal(ctxOk.context.errorCode, null);

    // Test GET_ACTIVE_PAGE_CONTEXT with isRestrictedUrl
    callOrder.length = 0;
    activeTabMock = { id: 42, windowId: 7, title: 'Extensions', url: 'chrome://extensions' };
    const ctxRestricted = await sendSwMessage({ type: 'GET_ACTIVE_PAGE_CONTEXT' });
    assert.equal(callOrder.some((c) => c[0] === 'scripting.executeScript'), false);
    assert.equal(ctxRestricted.context.isRestricted, true);
    assert.equal(ctxRestricted.context.isSystem, true);
    assert.equal(ctxRestricted.context.errorCode, 'restricted_page');
    assert.equal(ctxRestricted.context.originPattern, null);

    // Test GET_ACTIVE_PAGE_CONTEXT with no active tab and TAB_ID_NONE (-1)
    callOrder.length = 0;
    activeTabMock = null;
    const ctxNoTab = await sendSwMessage({ type: 'GET_ACTIVE_PAGE_CONTEXT' });
    assert.equal(callOrder.some((c) => c[0] === 'scripting.executeScript'), false);
    assert.equal(ctxNoTab.context.errorCode, 'tab_error');
    assert.equal(ctxNoTab.context.isRestricted, false);
    assert.equal(ctxNoTab.context.originPattern, null);
    assert.equal(ctxNoTab.context.error, 'Nema aktivnog taba');

    activeTabMock = { id: -1, windowId: 7, title: 'None', url: undefined };
    const ctxNoneId = await sendSwMessage({ type: 'GET_ACTIVE_PAGE_CONTEXT' });
    assert.equal(callOrder.some((c) => c[0] === 'scripting.executeScript'), false);
    assert.equal(ctxNoneId.context.errorCode, 'tab_error');

    // Test GET_ACTIVE_PAGE_CONTEXT with missing http host permission when tab.url is undefined
    activeTabMock = { id: 42, windowId: 7, title: 'App Logs', url: undefined };
    executeScriptImpl = async () => {
      throw new Error('Cannot access contents of url "http://192.168.1.50/logs". Extension manifest must request permission to access this host.');
    };
    const ctxResp = await sendSwMessage({ type: 'GET_ACTIVE_PAGE_CONTEXT' });
    assert.equal(ctxResp.context.errorCode, 'missing_host_permission');
    assert.equal(ctxResp.context.originPattern, 'http://192.168.1.50/*');

    // Test CAPTURE_TAB_SCREENSHOT success
    callOrder.length = 0;
    const shotResp = await sendSwMessage({ type: 'CAPTURE_TAB_SCREENSHOT' });
    assert.deepEqual(callOrder[0], ['tabs.query', { active: true, lastFocusedWindow: true }]);
    assert.deepEqual(callOrder[1], ['tabs.captureVisibleTab', 7, { format: 'jpeg', quality: 82 }]);
    assert.equal(shotResp.ok, true);
    assert.equal(shotResp.dataUrl, 'data:image/jpeg;base64,FAKEIMG');
    assert.equal(shotResp.mimeType, 'image/jpeg');

    // Test CAPTURE_TAB_SCREENSHOT restricted error classification
    captureVisibleTabImpl = async () => {
      throw new Error('Cannot access a chrome:// URL');
    };
    const shotErr = await sendSwMessage({ type: 'CAPTURE_TAB_SCREENSHOT' });
    assert.equal(shotErr.ok, false);
    assert.equal(shotErr.errorCode, 'restricted_page');
    assert.equal(shotErr.isRestricted, true);

    // Test CAPTURE_TAB_SCREENSHOT missing_host_permission
    captureVisibleTabImpl = async () => {
      throw new Error('Cannot access contents of url "http://192.168.1.50/logs". Extension manifest must request permission to access this host.');
    };
    const shotPermErr = await sendSwMessage({ type: 'CAPTURE_TAB_SCREENSHOT' });
    assert.equal(shotPermErr.ok, false);
    assert.equal(shotPermErr.errorCode, 'missing_host_permission');
    assert.equal(shotPermErr.isRestricted, false);
    assert.equal(shotPermErr.originPattern, 'http://192.168.1.50/*');

    // Test CAPTURE_TAB_SCREENSHOT empty dataUrl
    captureVisibleTabImpl = async () => '';
    const shotEmpty = await sendSwMessage({ type: 'CAPTURE_TAB_SCREENSHOT' });
    assert.equal(shotEmpty.ok, false);
    assert.equal(shotEmpty.errorCode, 'tab_error');
    assert.equal(shotEmpty.originPattern, null);
    assert.equal(shotEmpty.error, 'Pregledač nije vratio snimak ekrana.');

    // Test CAPTURE_TAB_SCREENSHOT no-tab path
    callOrder.length = 0;
    activeTabMock = null;
    const shotNoTab = await sendSwMessage({ type: 'CAPTURE_TAB_SCREENSHOT' });
    assert.equal(callOrder.some((c) => c[0] === 'tabs.captureVisibleTab'), false);
    assert.equal(shotNoTab.ok, false);
    assert.equal(shotNoTab.errorCode, 'tab_error');
    assert.equal(shotNoTab.originPattern, null);
    assert.equal(shotNoTab.error, 'Nema aktivnog taba za snimanje ekrana.');
  } finally {
    if (prevChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = prevChrome;
  }
});
