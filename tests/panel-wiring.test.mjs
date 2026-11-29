import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('panel.html declares all 4 accessible tabs, PromptArchitect mode, and updated Gemini 4 models without engine.js', () => {
  const html = fs.readFileSync(path.resolve('side-panel/panel.html'), 'utf8');
  for (const id of [
    'tab-chat', 'tab-memory', 'tab-goals', 'tab-settings',
    'panel-chat', 'panel-memory', 'panel-goals', 'panel-settings',
    'select-workspace', 'select-session', 'btn-capture-screenshot', 'btn-attach-tab'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in panel.html`);
  }
  assert.match(html, /Kiza Worker/);
  assert.match(html, /PromptArchitect/);
  assert.match(html, /NaturalReply/);
  assert.match(html, /ollama_cloud/);
  assert.match(html, /quick-provider/);
  assert.match(html, /toggle-token-saver/);
  assert.match(html, /setting-auto-model-routing/);
  assert.match(html, /btn-retry-api-error/);
  assert.match(html, /gemini-4-hydrogen/);
  assert.match(html, /value="custom"/);
  assert.doesNotMatch(html, /gemini-3\.8-flash/);
  assert.doesNotMatch(html, /\bon\w+\s*=/i, 'No inline event handlers allowed under MV3 CSP');
  assert.equal(fs.existsSync(path.resolve('side-panel/engine.js')), false, 'Legacy engine.js must be deleted');
});

test('panel.css defines light/dark theme tokens, syntax tok-* classes, and non-fixed thinking indicator', () => {
  const css = fs.readFileSync(path.resolve('side-panel/panel.css'), 'utf8');
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /@media\s*\(prefers-color-scheme:\s*dark\)/);
  for (const cls of ['.tok-cm', '.tok-str', '.tok-kw', '.tok-num']) {
    assert.ok(css.includes(cls), `Missing syntax class ${cls}`);
  }
  const thinkingBlock = /\.thinking-overlay\s*\{[^}]*\}/.exec(css)?.[0] || '';
  assert.ok(thinkingBlock.length > 0, 'Missing .thinking-overlay rule');
  assert.doesNotMatch(thinkingBlock, /position:\s*fixed/);
});

test('all DOM IDs queried by panel.js exist in panel.html and no window.confirm/alert is used', () => {
  const html = fs.readFileSync(path.resolve('side-panel/panel.html'), 'utf8');
  const js = fs.readFileSync(path.resolve('side-panel/panel.js'), 'utf8');
  const matches = [...js.matchAll(/getElementById\(['"]([a-zA-Z0-9_-]+)['"]\)/g)].map(m => m[1]);
  assert.ok(matches.length > 20, `Expected >20 ID references, got ${matches.length}`);
  for (const id of new Set(matches)) {
    assert.ok(html.includes(`id="${id}"`), `panel.js queries missing #${id}`);
  }
  assert.doesNotMatch(js, /\b(?:window\.)?(?:confirm|alert)\s*\(/, 'Do not use blocking confirm/alert in Side Panel');
  assert.doesNotMatch(js, /engine\.js/, 'panel.js must not reference deleted engine.js');
});

test('createPendingInputConsumer deduplicates same requestId across init and storage.onChanged while preserving sequential queue', async () => {
  const { createPendingInputConsumer } = await import('../side-panel/panel.js');
  const handled = [];
  const removed = [];
  const consumer = createPendingInputConsumer({
    onDispatch: async (payload) => {
      handled.push(payload.requestId);
      await new Promise(r => setTimeout(r, 10));
    },
    onRemovePending: async () => {
      removed.push(true);
    }
  });

  const p1 = { requestId: 'req_1', text: 'Analiziraj stranicu', forcedModel: 'Coworker' };
  const p2 = { requestId: 'req_2', text: 'Poboljšaj prompt', forcedModel: 'PromptArchitect' };

  await Promise.all([consumer.enqueue(p1), consumer.enqueue(p1), consumer.enqueue(p2)]);
  assert.deepEqual(handled, ['req_1', 'req_2']);
  assert.equal(removed.length, 2);

  await consumer.enqueue(null);
  await consumer.enqueue({ requestId: 'req_1', text: '' });
  assert.deepEqual(handled, ['req_1', 'req_2']);
});

test('formatConversationMarkdown, formatBootstrapMessage, and extractHttpOriginForPermission work cleanly', async () => {
  const {
    formatConversationMarkdown,
    formatBootstrapMessage,
    extractHttpOriginForPermission
  } = await import('../side-panel/panel.js');

  const md = formatConversationMarkdown({
    workspace: {
      name: 'Agent Ops',
      activeProblem: { title: '429 greška', description: 'Previše zahteva' },
      goals: [{ id: 'GOAL-001', goal: 'Uvedi retry', verification_criteria: 'Test prolazi', status: 'pending' }],
      memory: [{ id: 'MEM-001', kind: 'rule', text: 'Ne koristi eval()' }]
    },
    session: {
      title: 'Debagovanje',
      summary: 'Korisnik testira endpoint.',
      messages: [
        { role: 'user', content: 'Šta da proverim?', timestamp: '2026-11-25T00:00:00Z' },
        { role: 'assistant', content: 'Proveri zaglavlje.', modelKey: 'FiveWhys', timestamp: '2026-11-25T00:00:05Z' }
      ]
    }
  });
  assert.match(md, /# Agent Ops — Debagovanje/);
  assert.match(md, /429 greška/);
  assert.match(md, /GOAL-001/);
  assert.match(md, /Ne koristi eval\(\)/);
  assert.match(md, /Proveri zaglavlje\./);

  const boot = formatBootstrapMessage({
    userProfile: { name: 'Ana' },
    workspace: {
      name: 'Agent Ops',
      activeProblem: { title: '429 greška', description: '' },
      goals: [{ status: 'pending' }],
      memory: [{ id: 'MEM-001' }, { id: 'MEM-002' }]
    },
    session: { messages: [] }
  });
  assert.match(boot, /Ana/);
  assert.match(boot, /Agent Ops/);
  assert.match(boot, /429 greška/);
  assert.match(boot, /Memorija:\*\* 2/);

  assert.equal(extractHttpOriginForPermission('http://192.168.1.50:8000/v1'), 'http://192.168.1.50/*');
  assert.equal(extractHttpOriginForPermission('http://localhost:11434/v1'), null);
  assert.equal(extractHttpOriginForPermission('http://127.0.0.1:8000/v1'), null);
  assert.equal(extractHttpOriginForPermission('https://api.openai.com/v1'), null);
});

test('shouldTrackPageSnapshot skips selections, computeSnapshotDiff avoids false diffs past 6000 chars, and resolvePermissionRetryAction routes retries', async () => {
  const {
    shouldTrackPageSnapshot,
    resolvePermissionRetryAction,
    computeSnapshotDiff,
    hasPendingPageError
  } = await import('../side-panel/panel.js');

  assert.equal(shouldTrackPageSnapshot({ url: 'https://a.test', text: 'Full page', selected: null }), true);
  assert.equal(shouldTrackPageSnapshot({ url: 'https://a.test', text: 'short sel', selected: 'short sel' }), false);
  assert.equal(shouldTrackPageSnapshot({ url: 'https://a.test', text: '', selected: null }), false);
  assert.equal(shouldTrackPageSnapshot({ url: '', text: 'abc', selected: null }), false);
  assert.equal(shouldTrackPageSnapshot({ url: 'https://a.test', text: 'err', errorCode: 'restricted_page' }), false);

  const base6k = Array.from({ length: 1000 }, (_, i) => `Line ${i}`).join('\n');
  assert.ok(base6k.length > 6000);
  assert.equal(computeSnapshotDiff({ text: base6k.slice(0, 6000) }, base6k), null);

  assert.equal(hasPendingPageError({ errorCode: 'restricted_page', isRestricted: true }), true);
  assert.equal(hasPendingPageError({ title: 'OK', text: 'Content' }), false);

  assert.equal(resolvePermissionRetryAction('screenshot'), 'screenshot');
  assert.equal(resolvePermissionRetryAction('page'), 'page');
  assert.equal(resolvePermissionRetryAction('other'), 'page');

  const js = fs.readFileSync(path.resolve('side-panel/panel.js'), 'utf8');
  assert.match(js, /kiza-worker-/);
  assert.match(js, /pendingPermissionRetryAction/);
  assert.match(js, /shouldTrackPageSnapshot/);
});

