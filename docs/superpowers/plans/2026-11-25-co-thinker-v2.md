# Co-Thinker / Coworker Assistant v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nadograditi Co-Thinker Chrome MV3 ekstenziju na v2 modularnu zero-build arhitekturu sa izolovanim radnim prostorima, trajnom memorijom, Prompt Architect režimom, vizuelnom i diff analizom taba, Gemini 4 streamingom, tamnom temom i `node:test` testovima.

**Architecture:** Razbijanje postojećih `panel.js` i `engine.js` u nezavisne ES module (`storage.js`, `memory.js`, `models.js`, `providers.js`, `markdown.js`, `panel.js`) i tanak modularan service worker (`sw-helpers.js` + `sw.js`), bez build alata i eksternih zavisnosti. Sva logika stanja, memorije, selekcije modela, API poziva i Markdown rendera pokrivena je jediničnim testovima pre povezivanja u UI.

**Tech Stack:** Chrome Extension Manifest V3, Vanilla ES Modules (zero-build, strict CSP), HTML5/CSS3 (Light/Dark tokens), Node.js v24.19.0 (`node:test`, `node:assert/strict`).

**Spec:** [docs/superpowers/specs/2026-11-25-co-thinker-v2-design.md](../../specs/2026-11-25-co-thinker-v2-design.md)

## Global Constraints

- Manifest V3 & strogi CSP: isključivo lokalni ES moduli (`<script type="module">`), bez spoljnih CDN skripti, bez `eval()`/`new Function()`, obavezno HTML escape-ovanje pre svakog rendera.
- Zero-build: projekat ostaje direktno upotrebljiv kroz Chrome *Load unpacked* bez kompajliranja i bez eksternih npm runtime zavisnosti (`node:test` samo za verifikaciju).
- Dozvole u `manifest.json`: ukloniti `"alarms"`, **ne** dodavati `"tabs"`, zadržati `"storage"`, `"sidePanel"`, `"activeTab"`, `"scripting"`, `"contextMenus"`, `host_permissions` (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`) i dodati `optional_host_permissions: ["http://*/*"]`.
- `skills/system/run-workflow/SKILL.md` ostaje netaknut (nema `.git` istorije).
- Gemini 4 (`gemini-4-*` i `gemini-3.5-flash-lite`): ključ ide u `x-goog-api-key` header (ne u URL), izostaviti `temperature`/`topP`/`topK`, `maxOutputTokens` postaviti na `32768`.
- Nijedna UI akcija ne sme koristiti `window.confirm()` ili `window.alert()`.
- Projekat trenutno nije Git repozitorijum — zadaci se završavaju prolaskom testova i `node --check` proverom umesto `git commit` koraka.

## Review Focus

- **Istovremeni dolazak `cothinker_pending_input` tokom otvaranja Side Panela:** `init()` i `storage.onChanged` moraju deliti deduplikaciju po `requestId` (`processedPendingIds`) da se akcija iz desnog klika nikada ne pošalje dvaput niti izgubi pri hladnom startu panela. (Pokriveno u Task 6 i Task 7)
- **Neispravno ili zastarelo `v1` skladište i kvota za slike:** `migrateFromV1()` mora bezbedno migrirati `cothinker_state` / `cothinker_settings` čak i uz nedostajuća/oštećena polja, zameniti ugašene Gemini ID-eve, ograničiti `pageSnapshots` na 10 unosa i nikada ne sačuvati sirov base64 `dataUrl` u `chrome.storage.local`. (Pokriveno u Task 1)
- **Prebacivanje taba na `chrome://` ili neodobren `http://` dok je panel otvoren (`tab.url === undefined`):** `classifyTabAccessError()` u `sw-helpers.js` mora tačno razdvojiti `restricted_page` od `missing_host_permission`, a `panel.js` mora tražiti `chrome.permissions.request()` isključivo direktno iz korisničkog klika. (Pokriveno u Task 6 i Task 7)
- **Cepanje SSE stream chunkova i nezatvoren code blok u letu:** `parseSseChunks()` mora držati nepotpun bafer između mrežnih chunkova, `mdToHtml()` mora bezbedno zatvoriti nezatvoren ```` ``` ```` blok tokom streaminga, a `AbortController` mora čisto prekinuti stream bez ostavljanja zaglavljenog `isSending` stanja. (Pokriveno u Task 4, Task 5 i Task 7)
- **Curenje mreže u Offline modu i slanje screenshota ne-vizuelnim provajderima:** `provider === 'deterministic'` ne sme pozvati `fetch`, a slanje slike ka `huggingface` / `window_ai` / `deterministic` mora vratiti eksplicitno upozorenje bez tihog odbacivanja. (Pokriveno u Task 4)

---

### Task 1: Skladište v2, migracija `v1 -> v2` i izolacija radnih prostora (`storage.js`)

**Files:**
- Create: `side-panel/storage.js`
- Create: `tests/storage.test.mjs`

**Interfaces:**
- Consumes: `chrome.storage.local` (ili injektirani mock adapter u testovima)
- Produces:
  - `STORAGE_KEYS = { STORE: 'cothinker_v2', SETTINGS: 'cothinker_settings_v2', LEGACY_STATE: 'cothinker_state', LEGACY_SETTINGS: 'cothinker_settings' }`
  - `createDefaultSettings(): Settings`
  - `createSession(title?: string): Session`
  - `createWorkspace(name?: string): Workspace`
  - `createDefaultStore(): Store`
  - `migrateLegacyGeminiModel(modelId: string): string`
  - `migrateFromV1(legacyState?: object | null, legacySettings?: object | null): { store: Store, settings: Settings }`
  - `loadStore(storageArea?): Promise<Store>`, `saveStore(store: Store, storageArea?): Promise<Store>`
  - `loadSettings(storageArea?): Promise<Settings>`, `saveSettings(settings: Settings, storageArea?): Promise<Settings>`
  - `getActiveWorkspace(store: Store): Workspace`, `getActiveSession(workspace: Workspace): Session`
  - `addWorkspace(store: Store, name: string): Workspace`, `deleteWorkspace(store: Store, id: string): boolean`
  - `addSession(workspace: Workspace, title?: string): Session`, `deleteSession(workspace: Workspace, sessionId: string): boolean`
  - `nextGoalId(goals: Goal[]): string`, `nextMemoryId(memory: MemoryItem[]): string`
  - `upsertPageSnapshot(workspace: Workspace, snapshot: { url: string, title: string, text: string, capturedAt: string }): void`

- [ ] **Step 1: Write the failing tests in `tests/storage.test.mjs`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultStore,
  createDefaultSettings,
  migrateFromV1,
  addWorkspace,
  deleteWorkspace,
  addSession,
  deleteSession,
  nextGoalId,
  upsertPageSnapshot,
  loadStore,
  saveStore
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
});

test('workspace and session deletion preserve at least one entry and goal IDs stay unique', () => {
  const store = createDefaultStore();
  const ws1 = store.activeWorkspaceId;
  assert.equal(deleteWorkspace(store, ws1), false);
  const ws2 = addWorkspace(store, 'Drugi');
  assert.equal(deleteWorkspace(store, ws2.id), true);

  const ws = store.workspaces[store.activeWorkspaceId];
  assert.equal(deleteSession(ws, ws.activeSessionId), false);
  const s2 = addSession(ws, 'Nova');
  assert.equal(deleteSession(ws, s2.id), true);

  assert.equal(nextGoalId([{ id: 'GOAL-001' }, { id: 'GOAL-004' }]), 'GOAL-005');
});

test('upsertPageSnapshot caps snapshots at 10 URLs and saveStore strips screenshot dataUrl', async () => {
  const mem = createMemoryStorage();
  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  for (let i = 0; i < 12; i++) {
    upsertPageSnapshot(ws, { url: `https://ex.com/${i}`, title: `P${i}`, text: `T${i}`, capturedAt: new Date(1000 + i).toISOString() });
  }
  assert.equal(Object.keys(ws.pageSnapshots).length, 10);
  assert.equal(ws.pageSnapshots['https://ex.com/0'], undefined);

  ws.sessions[0].messages.push({
    id: 'm1', role: 'user', content: 'Look',
    attachmentsMeta: [{ kind: 'screenshot', dataUrl: 'data:image/jpeg;base64,HUGE', title: 'Tab' }]
  });
  await saveStore(store, mem);
  const reloaded = await loadStore(mem);
  const att = reloaded.workspaces[reloaded.activeWorkspaceId].sessions[0].messages[0].attachmentsMeta[0];
  assert.equal(att.dataUrl, undefined);
  assert.equal(att.kind, 'screenshot');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/storage.test.mjs`
Expected: FAIL (`Cannot find module '../side-panel/storage.js'`)

- [ ] **Step 3: Implement `side-panel/storage.js`**

Implementirati sve navedene funkcije:
- Fabrike vraćaju sveže objekte sa `crypto.randomUUID?.()` ili fallback ID generatorom i novim ISO timestampovima.
- `migrateLegacyGeminiModel()`: mapira `gemini-3.5-pro`, `gemini-3.1-pro-preview`, `gemini-3-pro-preview`, `gemini-2.5-pro` -> `'gemini-4-argon'`; `gemini-3.8-flash`, `gemini-3.7-flash`, `gemini-3.5-flash`, `gemini-3.0-flash`, `gemini-2.5-flash`, `gemini-2.0-*`, `gemini-1.5-*` -> `'gemini-4-hydrogen'`; `gemini-2.5-flash-lite` -> `'gemini-3.5-flash-lite'`.
- `loadStore()` automatski čita `cothinker_v2`, a ako ne postoji, čita `cothinker_state` i `cothinker_settings`, vrši migraciju i čuva u `cothinker_v2`.
- `saveStore()` dubinski čisti `dataUrl` iz `attachmentsMeta` pre upisa u storage.
- `upsertPageSnapshot()` čuva najviše 6000 znakova po snapshotu, računa deterministički FNV-1a hash i drži maksimalno 10 najnovijih URL-ova po `capturedAt`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/storage.test.mjs`
Expected: PASS (4/4 tests passing)

---

### Task 2: Trajna memorija, sažimanje istorije, bezbedna detekcija imena i diff stranice (`memory.js`)

**Files:**
- Create: `side-panel/memory.js`
- Create: `tests/memory.test.mjs`

**Interfaces:**
- Consumes: `Workspace`, `Session`, `MemoryItem`, `Goal` shape from `storage.js`
- Produces:
  - `MEMORY_KINDS = ['rule', 'decision', 'preference', 'fact']`
  - `detectExplicitUserName(text: string, currentName: string | null, isOnboardingTurn: boolean): string | null`
  - `extractMemoryCandidates(text: string): Array<{ kind: string, text: string }>`
  - `addMemoryItem(workspace: Workspace, item: { kind: string, text: string, source?: string }, nextIdFn): MemoryItem | null`
  - `buildExtractiveSummary(messages: Message[]): string`
  - `updateSessionSummaryIfNeeded(session: Session, windowSize?: number, threshold?: number): boolean`
  - `computePageDiff(prevText: string, nextText: string): { addedCount: number, removedCount: number, addedLines: string[], summary: string } | null`
  - `buildWorkspaceContextBlock({ workspace, userProfile, pageContext, pageDiff, hasScreenshot, maxMemoryChars? }): string`

- [ ] **Step 1: Write the failing tests in `tests/memory.test.mjs`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectExplicitUserName,
  extractMemoryCandidates,
  addMemoryItem,
  updateSessionSummaryIfNeeded,
  computePageDiff,
  buildWorkspaceContextBlock
} from '../side-panel/memory.js';
import { createDefaultStore, nextMemoryId } from '../side-panel/storage.js';

test('detectExplicitUserName rejects job/action phrases and accepts explicit onboarding intro', () => {
  assert.equal(detectExplicitUserName('Ja sam programer i imam bug', null, true), null);
  assert.equal(detectExplicitUserName('I am debugging a memory leak', null, true), null);
  assert.equal(detectExplicitUserName('Zovem se Jelena, radim na ekstenziji', null, true), 'Jelena');
  assert.equal(detectExplicitUserName('Moje ime je petar', null, false), 'Petar');
  assert.equal(detectExplicitUserName('Zovem se Ana', 'Jelena', true), 'Jelena');
});

test('extractMemoryCandidates captures directives and addMemoryItem deduplicates', () => {
  const cands = extractMemoryCandidates('Zapamti: uvek piši testove u node:test.\nOdluka: koristimo Approach A.');
  assert.equal(cands.length, 2);
  assert.equal(cands[0].kind, 'rule');
  assert.equal(cands[1].kind, 'decision');

  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  const added1 = addMemoryItem(ws, cands[0], () => nextMemoryId(ws.memory));
  const dup = addMemoryItem(ws, { kind: 'rule', text: 'uvek   piši testove u node:test.' }, () => nextMemoryId(ws.memory));
  assert.ok(added1);
  assert.equal(dup, null);
});

test('updateSessionSummaryIfNeeded summarizes older turns beyond latest 10 when > 12 messages', () => {
  const store = createDefaultStore();
  const session = store.workspaces[store.activeWorkspaceId].sessions[0];
  for (let i = 1; i <= 14; i++) {
    session.messages.push({ role: i % 2 ? 'user' : 'assistant', content: `Poruka broj ${i} sa odlukom o testu` });
  }
  const changed = updateSessionSummaryIfNeeded(session);
  assert.equal(changed, true);
  assert.equal(session.summaryThroughCount, 4);
  assert.match(session.summary, /Poruka broj 1/);
  assert.doesNotMatch(session.summary, /Poruka broj 14/);
});

test('computePageDiff identifies new lines and buildWorkspaceContextBlock enforces priority budget', () => {
  const diff = computePageDiff('Status: OK\nPort: 3000', 'Status: FAIL\nPort: 3000\nError: ECONNREFUSED');
  assert.equal(diff.addedCount, 2);
  assert.equal(diff.removedCount, 1);
  assert.ok(diff.addedLines.includes('Error: ECONNREFUSED'));

  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  ws.activeProblem = { id: 'p1', title: 'Timeout API', description: '429 na Gemini' };
  ws.goals.push({ id: 'GOAL-001', goal: 'Dodati streaming', verification_criteria: 'SSE radi', status: 'pending' });
  ws.memory.push({ id: 'MEM-001', kind: 'fact', text: 'Fakt', source: 'manual' });
  ws.memory.push({ id: 'MEM-002', kind: 'rule', text: 'Pravilo: bez eval()', source: 'manual' });

  const block = buildWorkspaceContextBlock({
    workspace: ws,
    userProfile: { name: 'Nikola' },
    pageContext: { title: 'Logs', url: 'https://app.test', text: 'Error: ECONNREFUSED' },
    pageDiff: diff,
    hasScreenshot: true
  });
  assert.match(block, /Nikola/);
  assert.match(block, /Timeout API/);
  assert.match(block, /GOAL-001.*SSE radi/);
  assert.ok(block.indexOf('Pravilo: bez eval()') < block.indexOf('Fakt'));
  assert.match(block, /PROMENE OD PRETHODNE ANALIZE/);
  assert.match(block, /screenshot/i);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/memory.test.mjs`
Expected: FAIL (`Cannot find module '../side-panel/memory.js'`)

- [ ] **Step 3: Implement `side-panel/memory.js`**

Implementirati sve funkcije u skladu sa potpisima:
- `detectExplicitUserName`: blokira uobičajene imenice/glagole (`programer`, `developer`, `debugging`, `ovde`, `student`, `admin`, `korisnik`, i reči sa sufiksom `-ing`), za `ja sam` ne prihvata uopšte; prihvata samo eksplicitno `zovem se` / `moje ime je` / `my name is` kada `currentName === null`.
- `extractMemoryCandidates`: prepoznaje linije koje počinju sa `zapamti:`, `zapamti da`, `pravilo:`, `uvek`, `nikad nemoj`, `nemoj nikad`, `odluka:`, `remember:`, `always`, `never`, `decision:`.
- `addMemoryItem`: normalizuje razmake i mala slova pri proveri duplikata; ograničava pojedinačnu stavku na 400 znakova.
- `buildWorkspaceContextBlock`: poštuje `maxMemoryChars = 3500` i redosled prioriteta `rule -> decision -> preference -> fact`, uključuje samo `pending` ciljeve + njihove verifikacione kriterijume, `activeProblem`, `sessionSummary` (ako postoji) i `pageContext` do 12.000 karaktera.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/memory.test.mjs`
Expected: PASS (4/4 tests passing)

---

### Task 3: Mentalni modeli, `PromptArchitect` i precizan `selectModel` (`models.js`)

**Files:**
- Create: `side-panel/models.js`
- Create: `tests/models.test.mjs`

**Interfaces:**
- Consumes: `buildWorkspaceContextBlock` iz `memory.js`
- Produces:
  - `MENTAL_MODELS` (svih 8 postojećih + `Coworker` + `PromptArchitect`)
  - `PROMPT_TEMPLATES: Array<{ id, label, modelKey, promptPrefix }>`
  - `normalizeForMatch(text: string): string`
  - `selectModel(text: string, forcedKey?: string | null): MentalModel`
  - `buildSystemPrompt(model: MentalModel, context?: object): string`

- [ ] **Step 1: Write the failing tests in `tests/models.test.mjs`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { MENTAL_MODELS, normalizeForMatch, selectModel, buildSystemPrompt } from '../side-panel/models.js';
import { createDefaultStore } from '../side-panel/storage.js';

test('normalizeForMatch strips Serbian diacritics cleanly', () => {
  assert.equal(normalizeForMatch('Zašto greška u rešenju đak?'), 'zasto greska u resenju djak?');
});

test('selectModel avoids substring false positives and detects PromptArchitect + Serbian keywords', () => {
  assert.equal(selectModel('Analiziraj log za 2026 na http://localhost:8000').key, 'Coworker');
  assert.equal(selectModel('Koliki je score ovog modela?').key, 'Coworker');
  assert.equal(selectModel('Zašto pada ovaj servis i šta je uzrok greške?').key, 'FiveWhys');
  assert.equal(selectModel('Napiši mi prompt za agenta da refaktoriše API').key, 'PromptArchitect');
  assert.equal(selectModel('Bilo šta', 'Inversion').key, 'Inversion');
  assert.ok(MENTAL_MODELS.PromptArchitect);
});

test('buildSystemPrompt injects PromptArchitect template and workspace goals/memory', () => {
  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  ws.goals.push({ id: 'GOAL-001', goal: 'Optimizuj query', verification_criteria: '< 50ms', status: 'pending' });
  const prompt = buildSystemPrompt(MENTAL_MODELS.PromptArchitect, {
    workspace: ws,
    userProfile: { name: 'Milan' }
  });
  assert.match(prompt, /Prompt Architect/);
  assert.match(prompt, /Definition of Done|Verifikacij/i);
  assert.match(prompt, /GOAL-001/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/models.test.mjs`
Expected: FAIL (`Cannot find module '../side-panel/models.js'`)

- [ ] **Step 3: Implement `side-panel/models.js`**

- Preneti sve postojeće modele (`Coworker`, `Cynefin`, `FiveWhys`, `Inversion`, `FirstPrinciples`, `SecondOrder`, `Pareto`, `LadderOfInference`, `OODALoop`) i dodati `PromptArchitect`.
- Ukloniti rizične podstringove kao `'20'`, `'80'` zameniti sa `'80/20'` i uvesti bodovanje sa `\b` granicama reči (regex za reči i fraze nad `normalizeForMatch(text)`).
- `buildSystemPrompt` koristi `buildWorkspaceContextBlock()` kada je prosleđen `context.workspace`, a za `PromptArchitect` daje tačnu strukturu copy-ready prompta (Uloga i cilj, Kontekst i činjenice, Ograničenja i pravila, Koraci, Kriterijumi verifikacije) i podršku za reviziju postojećeg prompta.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/models.test.mjs`
Expected: PASS (3/3 tests passing)

---

### Task 4: AI provajderi, Gemini 4 REST + SSE streaming, Vision i dijagnostika (`providers.js`)

**Files:**
- Create: `side-panel/providers.js`
- Create: `tests/providers.test.mjs`

**Interfaces:**
- Consumes: `buildSystemPrompt`, `buildDeterministicResponse` (ili u `providers.js`/`models.js`)
- Produces:
  - `GEMINI_MODELS: Array<{ id, label, tier, isLegacy? }>` (`gemini-4-hydrogen`, `gemini-4-argon`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`)
  - `supportsVision(provider: string): boolean`
  - `buildDeterministicResponse(userMessage: string, model: MentalModel, context?: object): string`
  - `parseSseLines(buffer: string, onEvent: (dataStr: string) => void): string`
  - `generateResponse({ userMessage, model, settings, history, context, signal, onToken, fetchImpl? }): Promise<ProviderResult>`
  - `testConnection({ settings, fetchImpl? }): Promise<ProviderResult>`

- [ ] **Step 1: Write the failing tests in `tests/providers.test.mjs`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_MODELS,
  generateResponse,
  testConnection,
  parseSseLines,
  supportsVision
} from '../side-panel/providers.js';
import { MENTAL_MODELS } from '../side-panel/models.js';

test('deterministic mode never calls fetch and marks isOfflineFallback', async () => {
  let called = 0;
  const mockFetch = async () => { called++; throw new Error('Should not run'); };
  const res = await generateResponse({
    userMessage: 'Test',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'deterministic', geminiApiKey: 'secret-key' },
    fetchImpl: mockFetch
  });
  assert.equal(called, 0);
  assert.equal(res.ok, true);
  assert.equal(res.isOfflineFallback, true);
  assert.equal(res.provider, 'deterministic');
});

test('failed provider is NOT called twice and testConnection fails honestly on 401', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 });
  };
  const ping = await testConnection({
    settings: { provider: 'gemini', geminiApiKey: 'bad', geminiModel: 'gemini-4-hydrogen' },
    fetchImpl: mockFetch
  });
  assert.equal(calls, 1);
  assert.equal(ping.ok, false);
  assert.equal(ping.status, 400);
  assert.match(ping.errorMessage, /API key not valid|400/);
});

test('Gemini 4 omits temperature, sends x-goog-api-key header, attaches inline_data image, and streams SSE', async () => {
  let capturedUrl = '';
  let capturedInit = null;
  const encoder = new TextEncoder();
  const sseChunks = [
    'data: {"candidates":[{"content":{"parts":[{"text":"Zdravo "}]}}]}\n\n',
    'data: {"candidates":[{"content":{"parts":[{"text":"svete!"}]}}]}\n\n'
  ];
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(sseChunks[0].slice(0, 20)));
      controller.enqueue(encoder.encode(sseChunks[0].slice(20) + sseChunks[1]));
      controller.close();
    }
  });
  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };

  const tokens = [];
  const res = await generateResponse({
    userMessage: 'Šta je na slici?',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'gemini', geminiApiKey: 'AIzaTest', geminiModel: 'gemini-4-hydrogen' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg' } },
    onToken: (full) => tokens.push(full),
    fetchImpl: mockFetch
  });

  assert.equal(res.ok, true);
  assert.equal(res.text, 'Zdravo svete!');
  assert.deepEqual(tokens, ['Zdravo ', 'Zdravo svete!']);
  assert.doesNotMatch(capturedUrl, /AIzaTest/);
  assert.equal(capturedInit.headers['x-goog-api-key'], 'AIzaTest');
  const body = JSON.parse(capturedInit.body);
  assert.equal(body.generationConfig.temperature, undefined);
  assert.equal(body.generationConfig.maxOutputTokens, 32768);
  const lastParts = body.contents.at(-1).parts;
  assert.equal(lastParts[1].inline_data.data, 'AAAA');
});

test('non-vision provider rejects or warns explicitly when screenshot attached and parseSseLines buffers remainder', async () => {
  assert.equal(supportsVision('gemini'), true);
  assert.equal(supportsVision('huggingface'), false);
  const seen = [];
  const rem = parseSseLines('data: {"a":1}\n\ndata: {"b":', (d) => seen.push(d));
  assert.deepEqual(seen, ['{"a":1}']);
  assert.equal(rem, 'data: {"b":');

  const res = await generateResponse({
    userMessage: 'Vidi sliku',
    model: MENTAL_MODELS.Coworker,
    settings: { provider: 'huggingface', hfToken: 'hf_123' },
    context: { screenshot: { dataUrl: 'data:image/jpeg;base64,AAAA', mimeType: 'image/jpeg' } },
    fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Samo tekst' } }] }), { status: 200 })
  });
  assert.equal(res.visionSkippedWarning, true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/providers.test.mjs`
Expected: FAIL (`Cannot find module '../side-panel/providers.js'`)

- [ ] **Step 3: Implement `side-panel/providers.js`**

- Svaki provajder koristi `fetchImpl = globalThis.fetch` radi čistog testiranja.
- `generateResponse` ne radi dvostruke pozive istog provajdera; ako izabrani provajder padne, vraća `{ ok: false, errorCode, errorMessage, status, provider, model, latencyMs }`.
- `testConnection` poziva direktno odabranog provajdera (`deterministic` odmah vraća `{ ok: true, isOfflineFallback: true }` pa UI prikazuje info status umesto lažnog uspeha API-ja!).
- Gemini: `x-goog-api-key` header, `:streamGenerateContent?alt=sse` kad je prosleđen `onToken` (inače `:generateContent`), `generationConfig` izostavlja `temperature` za `gemini-4-*` i `gemini-3.5-flash-lite` i postavlja `maxOutputTokens: 32768`.
- OpenAI/Ollama: podrazumevani `http://localhost:11434/v1` i `gemma2:latest`, `max_tokens: 4096`, SSE streaming sa automatskim fallbackom na non-stream ako endpoint vrati grešku za `stream: true`.
- Built-in AI (`window_ai`): podržava globalni `LanguageModel` (`availability()`, `create()`, `promptStreaming()`) i stariji `window.ai?.languageModel` / `self.ai?.languageModel`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/providers.test.mjs`
Expected: PASS (4/4 tests passing)

---

### Task 5: Bezbedan Markdown renderer, tabele, linkovi i CSS tokenizer (`markdown.js`)

**Files:**
- Create: `side-panel/markdown.js`
- Create: `tests/markdown.test.mjs`

**Interfaces:**
- Produces:
  - `escapeHtml(str: string): string`
  - `highlightCode(code: string, lang: string): string`
  - `mdToHtml(rawText: string): string`

- [ ] **Step 1: Write the failing tests in `tests/markdown.test.mjs`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mdToHtml, escapeHtml } from '../side-panel/markdown.js';

test('mdToHtml escapes HTML XSS and blocks javascript: URLs', () => {
  const html = mdToHtml('<script>alert(1)</script> [Klik](javascript:alert(2)) [Docs](https://example.com)');
  assert.doesNotMatch(html, /<script>/i);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.match(html, /href="https:\/\/example\.com"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test('inline code preserves asterisks and ordered lists render as <ol>', () => {
  const html = mdToHtml('Koristi `a * b * c` izraz.\n\n1. Prvi\n2. Drugi\n\n- Stavka');
  assert.match(html, /<code>a \* b \* c<\/code>/);
  assert.doesNotMatch(html, /<code>.*<em>/);
  assert.match(html, /<ol><li>Prvi<\/li><li>Drugi<\/li><\/ol>/);
  assert.match(html, /<ul><li>Stavka<\/li><\/ul>/);
});

test('handles paragraph directly before fenced code, unclosed streaming fence, and tables', () => {
  const html = mdToHtml('Kod:\n```js\nconst x = 42;\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```py\nprint("hi")');
  assert.match(html, /<p>Kod:<\/p>/);
  assert.match(html, /class="tok-kw"/);
  assert.match(html, /<table>/);
  assert.match(html, /print/);
  assert.equal(escapeHtml('"test"'), '&quot;test&quot;');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/markdown.test.mjs`
Expected: FAIL (`Cannot find module '../side-panel/markdown.js'`)

- [ ] **Step 3: Implement `side-panel/markdown.js`**

- Zatvara nezatvoren trailing ```` ```lang\n... ```` blok privremeno pri kraju ulaza (za uredan live streaming).
- Prvo ekstrahuje code blokove i inline code `` `...` `` u sigurne sentinel tokene (`\u0000CB_0\u0000`, `\u0000IC_0\u0000`), zatim radi `escapeHtml`, zatim blokove (naslovi, `---`, tabele, `blockquote`, `<ol>`, `<ul>`, paragrafi — odvajajući code tokene iz tekstualnih linija da tekst iznad code bloka dobije `<p>`), pa inline (`***`, `**`, `*`, sigurne `[tekst](https://...)` linkove), i tek na kraju vraća tokenizovane `<code>` i `<div class="code-block-container">`.
- `highlightCode` obeležava komentare, stringove, ključne reči i brojeve koristeći `tok-cm`, `tok-str`, `tok-kw`, `tok-num` klase nad već escape-ovanim tekstom bez dodirivanja postojećih HTML entiteta.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/markdown.test.mjs`
Expected: PASS (3/3 tests passing)

---

### Task 6: Service Worker i Manifest V3 (`manifest.json`, `service-worker/sw-helpers.js`, `service-worker/sw.js`)

**Files:**
- Modify: `manifest.json`
- Create: `service-worker/sw-helpers.js`
- Modify: `service-worker/sw.js`
- Create: `tests/sw.test.mjs`

**Interfaces:**
- Consumes: Chrome MV3 APIs (`chrome.sidePanel`, `chrome.contextMenus`, `chrome.scripting`, `chrome.tabs`, `chrome.storage.local`)
- Produces (`sw-helpers.js`):
  - `CONTEXT_MENU_ITEMS` (`cothinker_ask`, `cothinker_5whys`, `cothinker_ooda`, `cothinker_prompt_improve`, `cothinker_analyze_page`)
  - `isRestrictedUrl(url?: string): boolean`
  - `classifyTabAccessError(errMessage?: string, url?: string): { errorCode: 'restricted_page' | 'missing_host_permission' | 'tab_error', isRestricted: boolean, originPattern: string | null, error: string }`
  - `buildPendingInputPayload({ menuItemId, selectionText, tab, pageContext, now?, requestId? }): PendingInput`
  - `pageExtractionScript(): PageExtractRaw` (izvršava se unutar `chrome.scripting.executeScript` i može se testirati u JSDOM-like mocku ili direktno nad lažnim `document`/`window` u testu!)

- [ ] **Step 1: Write the failing tests in `tests/sw.test.mjs`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isRestrictedUrl,
  classifyTabAccessError,
  buildPendingInputPayload,
  CONTEXT_MENU_ITEMS
} from '../service-worker/sw-helpers.js';

test('isRestrictedUrl detects internal browser and store URLs', () => {
  assert.equal(isRestrictedUrl('chrome://extensions'), true);
  assert.equal(isRestrictedUrl('https://chromewebstore.google.com/detail/xyz'), true);
  assert.equal(isRestrictedUrl('https://github.com/org/repo'), false);
});

test('classifyTabAccessError distinguishes restricted chrome:// pages from missing http:// host permission when tab.url is undefined', () => {
  const res1 = classifyTabAccessError('Cannot access a chrome:// URL', undefined);
  assert.equal(res1.errorCode, 'restricted_page');
  assert.equal(res1.isRestricted, true);

  const res2 = classifyTabAccessError('Cannot access contents of url "http://192.168.1.50/logs". Extension manifest must request permission to access this host.', undefined);
  assert.equal(res2.errorCode, 'missing_host_permission');
  assert.equal(res2.originPattern, 'http://192.168.1.50/*');
  assert.equal(res2.isRestricted, false);
});

test('buildPendingInputPayload attaches pageContext for cothinker_analyze_page and sets PromptArchitect for prompt improve', () => {
  assert.ok(CONTEXT_MENU_ITEMS.some(i => i.id === 'cothinker_prompt_improve'));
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
  assert.equal(promptImprove.forcedModel, 'PromptArchitect');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/sw.test.mjs`
Expected: FAIL (`Cannot find module '../service-worker/sw-helpers.js'`)

- [ ] **Step 3: Implement `manifest.json`, `service-worker/sw-helpers.js`, and `service-worker/sw.js`**

- **`manifest.json`:**
  - `version`: `"2.0.0"`
  - `"background": { "service_worker": "service-worker/sw.js", "type": "module" }`
  - Ukloniti `"alarms"`, zadržati `["storage", "sidePanel", "activeTab", "scripting", "contextMenus"]` (bez `"tabs"`!).
  - Dodati `"optional_host_permissions": ["http://*/*"]`.
- **`service-worker/sw-helpers.js`:** čiste funkcije + `pageExtractionScript()` (selekcija `>= 3` znaka, provera `innerText.trim().length >= 100` pre izbora `main/article`, izdvajanje `<pre>/<code>` i vidljivih error elemenata, limit 12.000 karaktera).
- **`service-worker/sw.js`:**
  - Ukloniti redundantan `chrome.action.onClicked`; pozivati `setPanelBehavior({ openPanelOnActionClick: true })` u `onInstalled` i `onStartup`.
  - U `chrome.contextMenus.onClicked`: odmah pozvati `chrome.sidePanel.open({ windowId: tab.windowId })`, zatim za `cothinker_analyze_page` pozvati `extractActiveTabContext(tab)` i proslediti pun `pageContext` kroz `buildPendingInputPayload()`.
  - U `extractActiveTabContext(targetTab)`: koristi `lastFocusedWindow: true`, detektuje `isRestrictedUrl(tab.url)` ili hvata grešku sa `classifyTabAccessError(err.message, tab.url)`.
  - Dodati `CAPTURE_TAB_SCREENSHOT`: `chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 82 })`, uz `classifyTabAccessError()` pri grešci.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/sw.test.mjs`
Expected: PASS (3/3 tests passing)

---

### Task 7: Side Panel UI & Kontroler (`panel.html`, `panel.css`, `panel.js`, uklanjanje `engine.js`)

**Files:**
- Modify: `side-panel/panel.html`
- Modify: `side-panel/panel.css`
- Rewrite: `side-panel/panel.js`
- Delete: `side-panel/engine.js`
- Create: `tests/panel-wiring.test.mjs`

**Interfaces:**
- Consumes: `storage.js`, `memory.js`, `models.js`, `providers.js`, `markdown.js`
- Key UI/controller invariants:
  - 4 WAI-ARIA taba: `💬 Razgovor`, `🧠 Memorija`, `🎯 Ciljevi`, `⚙️ Podešavanja`.
  - Workspace bar (`select-workspace`, `+ Novi`, preimenovanje, brisanje sa inline potvrdom) + Session bar (`select-session`, `+ Sesija`, `✨ Sažmi AI-jem`, `⬇ Izvezi`).
  - Composer traka: `📄 Stranica` (sa diff bedžom i dugmetom za `chrome.permissions.request()` na `missing_host_permission`!), `📸 Ekran` (sa thumbnail pregledom, single-turn auto-clear na uspehu), quick action čipovi za `Prompt Architect` / `Analiziraj`, textarea sa `isSending` guardom na `Enter`, dugme Pošalji / `■ Stop` (`AbortController`).
  - Poruke: streaming ažuriranje u letu, akcije `📋 Kopiraj` i `📌 Zapamti` / `📌 Aktivni problem` (pristupačne na tastaturi `:focus-visible`), diskretna traka auto-zapamćenih stavki sa `Poništi` (Undo), i jasna traka dijagnostike ako online API vrati grešku (bez tihog skrivanja).
  - Podešavanja: svi Gemini 4 modeli + custom model input, usklađeni Ollama defaulti + CORS hint, tema `Auto / Svetla / Tamna`, checkbox `autoExtractMemory`, `chrome.permissions.request()` pri čuvanju/testiranju custom `http://` servera, i tačan `testConnection` prikaz.
  - Atomic `cothinker_pending_input` handshake: `processedPendingIds` Set sprečava duplu obradu između `init()` i `storage.onChanged`.

- [ ] **Step 1: Write failing wiring & handshake tests in `tests/panel-wiring.test.mjs`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('panel.html declares all 4 accessible tabs and updated Gemini 4 models without engine.js', () => {
  const html = fs.readFileSync(path.resolve('side-panel/panel.html'), 'utf8');
  for (const id of ['tab-chat', 'tab-memory', 'tab-goals', 'tab-settings', 'panel-chat', 'panel-memory', 'panel-goals', 'panel-settings']) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id}`);
  }
  assert.match(html, /gemini-4-hydrogen/);
  assert.doesNotMatch(html, /gemini-3\.8-flash/);
  assert.equal(fs.existsSync(path.resolve('side-panel/engine.js')), false);
});

test('all DOM IDs referenced by panel.js exist in panel.html', () => {
  const html = fs.readFileSync(path.resolve('side-panel/panel.html'), 'utf8');
  const js = fs.readFileSync(path.resolve('side-panel/panel.js'), 'utf8');
  const matches = [...js.matchAll(/getElementById\(['"]([a-zA-Z0-9_-]+)['"]\)/g)].map(m => m[1]);
  assert.ok(matches.length > 15);
  for (const id of new Set(matches)) {
    assert.ok(html.includes(`id="${id}"`), `panel.js queries missing #${id}`);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/panel-wiring.test.mjs`
Expected: FAIL (`Missing #tab-memory`, `engine.js` still exists, etc.)

- [ ] **Step 3: Update `panel.html`, `panel.css`, rewrite `panel.js`, and remove `side-panel/engine.js`**

- Očistiti stare stilove u `panel.css`, dodati `:root[data-theme="dark"]` i `@media (prefers-color-scheme: dark)` za `data-theme="auto"`, stilove za workspace/session kontrole, screenshot chip, inline potvrde, Memorija tab, Prompt Architect čipove i `tok-*` CSS klase za code highlighting.
- Premestiti `#thinking-overlay` unutar toka chata iznad `.input-area`.
- U `panel.js` implementirati čistu koordinaciju modula iz Task 1–6 bez `window.confirm()`, sa `isSending` bravom, `AbortController`-om, i `requestPendingOriginIfNeeded(originPattern)` direktno u click handlerima.
- Obrisati zastareli `side-panel/engine.js`.

- [ ] **Step 4: Run tests and syntax check**

Run: `node --test tests/*.test.mjs && node --check side-panel/panel.js`
Expected: PASS (all tests passing, exit 0)

---

### Task 8: Ažuriranje dokumentacije (`README.md`) i završna verifikacija celog paketa

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update `README.md` to accurately describe v2 architecture, Gemini 4 models, Workspace Memory, Prompt Architect, Visual/Diff analysis, permissions rationale, and `node --test` command**

- [ ] **Step 2: Run complete verification suite across the entire extension**

Run:
```bash
node -e "const m=JSON.parse(require('fs').readFileSync('manifest.json','utf8')); const fs=require('fs'); console.assert(fs.existsSync(m.side_panel.default_path)); console.assert(fs.existsSync(m.background.service_worker)); console.log('Manifest OK', m.version);" \
  && node --check service-worker/sw-helpers.js \
  && node --check service-worker/sw.js \
  && node --check side-panel/storage.js \
  && node --check side-panel/memory.js \
  && node --check side-panel/models.js \
  && node --check side-panel/providers.js \
  && node --check side-panel/markdown.js \
  && node --check side-panel/panel.js \
  && node --test tests/*.test.mjs \
  && test -f skills/system/run-workflow/SKILL.md
```
Expected: `Manifest OK 2.0.0`, 0 grešaka sintakse, svi testovi prolaze, `skills/system/run-workflow/SKILL.md` netaknut.
