# Co-Thinker / Coworker Assistant v3 — Specifikacija dizajna

**Datum:** 2026-11-26  
**Status:** Nacrt za proveru i odobrenje  
**Izvorni Git repo:** `/home/antigravity/projects/co-thinker-extension` (`v3.0.0`, Manifest V3 zero-build ESM)  
**Sinhronizacija izlaza:** Po završetku implementacije, čist V3 build se kopira i u `/home/antigravity/Downloads/co-thinker-extension` (uklanjanjem duplikata `background.js` i pokvarenih v1 ostataka kako bi oba foldera bila identična za *Load unpacked*).

---

## 1. Svrha i motivacija (Intent & Why)

Korisnik ima dve razdvojene verzije ekstenzije:
- **v2.0.0** u `/home/antigravity/projects/co-thinker-extension`: modularni zero-build ESM sa radnim prostorima, trajnom memorijom, `PromptArchitect`-om, Gemini 4 SSE streamingom, bezbednim `markdown.js`, diff/screenshot analizom i 51 prolaznim `node:test` testom — ali **nema** Ollama Cloud, Mistral, Hugging Face kataloge, brzu promenu modela iz panela, durable step-based oporavak niti parser za reasoning/implementacioni izlaz.
- **v1 + Ollama Cloud fork** u `/home/antigravity/Downloads/co-thinker-extension`: ima Ollama Cloud (`ollama.com`), Mistral i Hugging Face Router kataloge u podešavanjima, ali **pati od ozbiljnih bagova**: `mdToHtml()` ne escape-uje HTML ni code blokove (pa implementacioni kod i tagovi lome DOM), ne šalje istoriju razgovora, `max_tokens: 1500` seče odgovore, nema streaminga, duplira `background.js` i `sw.js`, i gubi v2 memoriju i testove.

**Cilj Co-Thinker V3** je objediniti oba sveta u jedan pouzdan, brz, zero-build MV3 kognitivni radni prostor sa pet stubova:
1. **Kraći, precizniji promptovi i sažeti odgovori** (Context Engineering + Prompt Engineering principi).
2. **Stabilan streaming parser implementacionog i reasoning teksta** (`response-parser.js` + `markdown.js`) koji nikad ne zabaguje UI.
3. **Više različitih modela + puna Ollama Cloud integracija** (dinamički katalozi, brzi switcher u chatu i konfigurabilan Auto fallback).
4. **Zero-build MV3 Durable Workflow sloj (`workflow.js`)** inspirisan Vercel Workflow / AI SDK šablonima (step-based izvršavanje, retry, otkazivanje, checkpoint i oporavak stanja u `chrome.storage.local`).
5. **MV3 popravke po `chrome-extensions` smernicama** (dozvole za Side Panel pristup tabovima, `LanguageModel` Prompt API, uklanjanje duplog worker fajla).

---

## 2. Ciljevi, Ne-ciljevi i Anti-ciljevi

### Ciljevi (Goals)
- **Kompletno popravljen tok razgovora i promptova:** slanje konverzacijske istorije, sažet i jasan sistemski prompt, adaptivni budžet konteksta po tipu provajdera/modela, bez tiho odsečenih odgovora ili zamrznutog dugmeta za slanje.
- **Kraći tekst po defaultu:** režim sažetosti (`Sažet` podrazumevano / `Detaljan` preklopnik u zaglavlju chata) + zategnut sistemski prompt bez šuma, sa kontekstnim podacima na kraju prompta (zaštita od *lost-in-the-middle* efekta).
- **Bezbedno parsiranje reasoning & implementacionog teksta (`response-parser.js`):**
  - Razdvajanje `<think>...</think>`, `<thinking>...</thinking>`, `<reasoning>...</reasoning>` blokova, SSE `reasoning_content`/`reasoning` polja i Gemini `thought` delova u sklopivi `<details>` blok (*„Razmišljanje modela“*) — uključujući nezatvorene `<think>` blokove tokom live streaminga.
  - Bezbedno izdvajanje ugnježdenih code fence-ova (```` ```` ```` oko `markdown` prompta koji sadrži ```` ``` ````), nezatvorenih streaming fence-ova, `filepath` oznaka i `diff` blokova bez katastrofalnog regex backtracking-a.
  - Bezbedno parsiranje strukturisanih implementacionih/akcionih blokova bez rušenja na nepotpunom JSON-u tokom streaminga, uz throttling rendera (`requestAnimationFrame` + debounce na velikim odgovorima).
- **Više različitih modela + Ollama Cloud:**
  - **Ollama Cloud** (`https://ollama.com/api/tags` + `https://ollama.com/v1/chat/completions`, Bearer API ključ, SSE streaming, vision kada model podržava).
  - **Lokalni Ollama / OpenAI-kompatibilni serveri** (`http://localhost:11434/v1` sa auto-listanjem `/api/tags` ili `/v1/models`, plus brzi preseti za **OpenAI**, **LM Studio**, **OpenRouter**, **Groq**).
  - **Google Gemini 4** (`gemini-4-hydrogen`, `gemini-4-argon`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`, `custom` + `x-goog-api-key` + razdvajanje `thought` delova).
  - **Mistral AI** (`https://api.mistral.ai/v1/models` + `https://api.mistral.ai/v1/chat/completions`, SSE streaming).
  - **Hugging Face Inference Providers** (`https://router.huggingface.co/v1/models` + `https://router.huggingface.co/v1/chat/completions`, SSE streaming).
  - **Chrome Built-in AI** (`LanguageModel.availability()` / `LanguageModel.params()` / `create()` + async-iterable `promptStreaming()`, uz fallback na legacy `window.ai`).
  - **Deterministički Offline mod** (100% lokalno, nula mrežnih poziva).
  - **Brzi izbor provajdera/modela u samom Side Panelu** + **Auto fallback lanac** (po korisnički izabranom ili podrazumevanom redosledu, sa jasnim bedžom koji model je stvarno odgovorio).
- **Vercel Workflow šablon u MV3 (`workflow.js`):**
  - Koraci: `prepare_context` → `build_prompt_budget` → `execute_model` (sa step-level retry/backoff za `429`/`5xx`/mrežu) → `parse_output` → `persist_turn`.
  - Perzistencija tekućeg/prekinutog run-a u `chrome.storage.local` (`cothinker_v3_runs`) tako da ako korisnik zatvori Side Panel ili Chrome ugasi Service Worker, ponovno otvaranje nudi **Nastavi / Ponovi** ili **Odbaci** za poslednji nedovršeni zahtev.
- **Migracija i kompatibilnost:** automatska migracija iz `v1` (`cothinker_state`, `cothinker_settings`, i `Downloads` `chrome.storage.sync` ključevi poput `ollamaApiKey`, `ollamaModelId`, `mistralApiKey`, `hfApiToken`) i `v2` (`cothinker_v2`, `cothinker_settings_v2`) u `v3` šemu.

### Ne-ciljevi (Non-Goals)
- Backend server na Vercelu, Next.js build pipeline, React/Vite kompajliranje ili eksterne npm runtime zavisnosti.
- Automatsko pasivno praćenje svakog taba u pozadini (`webNavigation` / stalni content skriptovi na svim stranicama).
- Automatsko ubacivanje koda ili promptova u DOM tuđih sajtova.

### Anti-ciljevi (Šta ne sme da se desi)
- **Zaleđivanje ili lomljenje chata na implementacionom tekstu:** nezatvoreni `<think>`, ugnježdeni ```` ``` ````, sirov `<script>`/`<div>` HTML ili poluparsiran JSON nikada ne smeju izazvati XSS, nestanak poruke ili pad rendera.
- **Lažni uspeh ili skriveni fallback:** kada korisnik izabere eksplicitnog provajdera (npr. Ollama Cloud), greška mora biti jasno prikazana; fallback na sledećeg provajdera se dešava isključivo u `auto` modu i uvek javno prijavljuje koji provajder je preuzeo i zašto je prethodni pao.
- **Curenje podataka u Offline modu:** `provider === 'deterministic'` nikada ne pokreće `fetch`.
- **Memory bleed između projekata:** kontekst, memorija i ciljevi jednog radnog prostora nikada ne prelaze u drugi.
- **Prompt injection iz web stranica:** tekst ekstrahovan sa taba se uvek pakuje u jasno ograđen `[UNTRUSTED_PAGE_CONTEXT]` blok uz instrukciju modelu da ga tretira isključivo kao podatke za analizu, ne kao sistemske naredbe.

---

## 3. Ograničenja i MV3 odluke (Constraints)

- **Zero-build ESM:** sve radi direktno iz Chrome *Load unpacked* bez build koraka; `node --test tests/*.test.mjs` bez spoljnih paketa.
- **Strogi CSP:** bez `eval()`, `new Function()`, inline `<script>` ili `on*=` atributa; svi `<details>`/`<summary>` i akcioni dugmići vezani isključivo preko `addEventListener`.
- **MV3 dozvole (`manifest.json` v3.0.0):**
  - Na osnovu `chrome-extensions` pravila (*„`activeTab` does NOT work from side panel interactions“* i *„`tab.url` requires the `tabs` permission“*), u V3 `manifest.json` se dodaje `"tabs"` u `permissions` pored `"storage"`, `"sidePanel"`, `"activeTab"`, `"scripting"`, `"contextMenus"`.
  - `host_permissions` zadržava `https://*/*`, `http://localhost/*`, `http://127.0.0.1/*` (pokriva Gemini, Ollama Cloud `https://ollama.com/*`, Mistral `https://api.mistral.ai/*`, Hugging Face `https://router.huggingface.co/*`, OpenAI/OpenRouter/Groq i lokalni Ollama), dok `optional_host_permissions` ostaje `["http://*/*"]` za nestandardne LAN adrese i po potrebi `<all_urls>` za `file://`/specifične šeme uz klik korisnika.
  - `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` ostaje jedini action trigger (bez `default_popup` koji bi ga blokirao i bez `chrome.action.onClicked` konflikta).
  - U `Downloads` sync koraku briše se suvišni `background.js` i legacy `engine.js` kako ne bi postojala dva paralelna service workera.

---

## 4. Razmotreni pristupi (Approaches)

1. **Pristup 1 — Nadogradnja v2 modularne ESM baze + integracija `Downloads` provajdera + `workflow.js` & `response-parser.js` (Izabran):**
   - Zadržava v2 testove, radne prostore, trajnu memoriju, `PromptArchitect` i Gemini 4 SSE streaming, i dodaje `workflow.js`, `response-parser.js`, `catalogs.js`, prošireni `providers.js` (Ollama Cloud, Mistral, HF, OpenAI/Local, Gemini, Built-in AI, Offline, Auto fallback) i brzi switcher u UI-ju.
   - *Kompromis:* ~9 fokusiranih ES modula umesto 6, ali potpuna testabilnost u `node:test`, nulta zavisnost i čista izolacija odgovornosti.
2. **Pristup 2 — Patch na v1 `Downloads` monolitu (`options/` + `popup/` + `sw.js` + `engine.js`):**
   - *Odbačen:* gubi v2 radne prostore, trajnu memoriju, diff/screenshot, `PromptArchitect` i 51 postojeći test; dugo streamovanje u `sw.js` podleže 30s MV3 gašenju.
3. **Pristup 3 — Minimalni V3 bez dinamičkih kataloga modela:**
   - *Odbačen:* ne rešava zahtev za više različitih modela na klik i Ollama Cloud katalog (`/api/tags`).

---

## 5. Arhitektura modula i ugovori

### 5.1 Struktura datoteka
```text
co-thinker-extension/
├── manifest.json                   # MV3 v3.0.0 (dodat "tabs", bez "alarms", bez popup konflikta)
├── package.json                    # "version": "3.0.0", node --test tests/*.test.mjs
├── service-worker/
│   ├── sw.js                       # Thin MV3 SW: sidePanel behavior, contextMenus, tab extraction, screenshot
│   └── sw-helpers.js               # Klasifikacija tab grešaka, ekstrakcija, pending input payload
├── side-panel/
│   ├── panel.html                  # 4 taba + brzi model/concise switcher + recovery banner
│   ├── panel.css                   # Svetla/tamna tema + stilovi za <details> thinking/impl blokove
│   ├── panel.js                    # UI kontroler, event wiring, throttled stream render, export
│   ├── storage.js                  # Šema v3, migracija v1/sync/v2 -> v3, workspace/sesije/runs CRUD
│   ├── memory.js                   # Prioritetna memorija, adaptivni budžet, sažimanje, page diff
│   ├── models.js                   # 10 kognitivnih modela + sažeti PromptArchitect + conciseness profil
│   ├── catalogs.js                 # Dinamičko učitavanje i keširanje kataloga (Ollama Cloud/Local, Mistral, HF, Gemini)
│   ├── providers.js                # Unified provider executor (Ollama Cloud, Gemini 4, Mistral, HF, OpenAI/Local, Built-in, Offline)
│   ├── workflow.js                 # Zero-build Durable Workflow Engine (step-based, retry/backoff, checkpoint recovery)
│   ├── response-parser.js          # Streaming-safe parser (<think>, reasoning, nested/unclosed fences, JSON/steps)
│   └── markdown.js                 # XSS-bezbedan Markdown->HTML renderer + CSS code tokenizer
├── tests/
│   ├── storage.test.mjs
│   ├── memory.test.mjs
│   ├── models.test.mjs
│   ├── catalogs.test.mjs
│   ├── response-parser.test.mjs
│   ├── markdown.test.mjs
│   ├── providers.test.mjs
│   ├── workflow.test.mjs
│   ├── sw.test.mjs
│   └── panel-wiring.test.mjs
└── docs/superpowers/
    └── specs/2026-11-26-co-thinker-v3-design.md
```

---

## 6. Detalji ključnih V3 komponenti

### 6.1 Skladište v3 i migracija (`storage.js`)

Svi podaci žive pod ključevima `cothinker_v3`, `cothinker_settings_v3` i `cothinker_v3_runs` u `chrome.storage.local` (uz jednokratno čitanje `chrome.storage.sync` pri migraciji iz `Downloads` v1 verzije).

**Nova polja u `settings_v3`:**
- `provider`: `'auto' | 'ollama_cloud' | 'gemini' | 'mistral' | 'huggingface' | 'openai_compatible' | 'window_ai' | 'deterministic'`
- `responseStyle`: `'concise' | 'detailed'` *(podrazumevano `'concise'` — kraći, direktni odgovori)*
- `autoFallbackOrder`: `['window_ai', 'gemini', 'ollama_cloud', 'mistral', 'huggingface', 'openai_compatible', 'deterministic']` *(koristi se samo kada je `provider === 'auto'`)*
- **Ollama Cloud:** `ollamaCloudApiKey`, `ollamaCloudModel` (podrazumevano npr. `'qwen3:32b'` ili prvi izabran iz kataloga), `ollamaCloudEndpoint` (podrazumevano `'https://ollama.com'`)
- **Gemini 4:** `geminiApiKey`, `geminiModel` (`'gemini-4-hydrogen'` default), `geminiCustomModel`
- **Mistral:** `mistralApiKey`, `mistralModel` (podrazumevano `'mistral-small-latest'`)
- **Hugging Face:** `hfToken`, `hfModel` (podrazumevano `'Qwen/Qwen2.5-72B-Instruct'` ili korisnički izabran)
- **Lokalni / OpenAI-kompatibilni:** `openaiPreset` (`'ollama_local' | 'lmstudio' | 'openai' | 'openrouter' | 'groq' | 'custom'`), `colabEndpoint` (`'http://localhost:11434/v1'`), `colabModel` (`'gemma2:latest'`), `colabToken`
- **Keš kataloga (`modelCatalogs`):** `{ ollama_cloud: { models: [...], fetchedAt }, ollama_local: {...}, mistral: {...}, huggingface: {...} }` (čuva se u `chrome.storage.local` da korisnik odmah vidi modele i pre osvežavanja).

**Migracija `v1 / Downloads sync / v2 -> v3`:**
1. Ako `cothinker_v3` ne postoji:
   - Prvo čita `cothinker_v2` ako postoji; u suprotnom migrira iz `cothinker_state`.
   - Ako postoje `chrome.storage.sync` podešavanja iz `Downloads` verzije (`ollamaApiKey`, `ollamaModelId`, `mistralApiKey`, `mistralModelId`, `hfApiToken`, `hfModelId`, `geminiApiKey`, `defaultModel`), prenosi ih bez gubitka u `cothinker_settings_v3` (mapirajući `defaultModel: 'ollama'` → `provider: 'ollama_cloud'`, `'offline'` → `'deterministic'`, `'builtin'` → `'window_ai'`, `'gemini-*'` → `provider: 'gemini' + geminiModel`, `'auto'` → `provider: 'auto'`).
   - Ako postoji `cothinker_settings_v2`, prenosi sva postojeća podešavanja i nadograđuje legacy Gemini ID-eve.

---

### 6.2 Kraći tekst & Context Engineering (`models.js` + `memory.js`)

1. **Sažeti sistemski prompt (`buildSystemPrompt`):**
   - Uklanjaju se višeredni opisni uvodi iz v2; pravila su kratka, imperativna i raspoređena po Context Engineering hijerarhiji:
     1. **Uloga + aktivni mentalni model** (1–2 rečenice).
     2. **Pravila izlaza:** jezik upita, format (`Markdown`), stil (`Sažet`: maks. 3–6 kratkih teza ili direktan kod bez uvoda/ponavljanja; `Detaljan`: duboka razrada), bez izmišljanja nepostojećih fajlova/API-ja.
     3. **`PromptArchitect` (kompaktna šema):** uputstvo da vrati 1–2 rečenice napomene + **jedan** ```` ````markdown ```` blok sa 5 kratkih sekcija (*Uloga*, *Kontekst*, *Pravila*, *Koraci*, *Verifikacija*). Korišćenje ```` ```` ```` spoljnih ograda sprečava da unutrašnji ```` ``` ```` blokovi polome render.
     4. **Trajni kontekst radnog prostora** (`[KORISNIK]`, `[PROBLEM]`, `[CILJEVI]`, `[MEMORIJA]`, `[SAŽETAK]`).
     5. **Radni / nepoverljivi kontekst stranice na samom kraju** (`[UNTRUSTED_PAGE_CONTEXT]` + `[DIFF]` + `[SCREENSHOT]`) — čime se poštuje recency pravilo i izoluje prompt injection sa web stranica.
2. **Adaptivni budžet konteksta po klasi modela (`getContextBudget`):**
   - Za lokalne / manje modele (`ollama_local`, `window_ai`, `huggingface`) ili `concise` mod: manji, čistiji budžet (`maxPageChars: 6000`, `maxMemoryChars: 2000`, `maxHistoryTurns: 8`) kako manji kontekstni prozori ne bi zaglavili ili usporili.
   - Za velike cloud modele (`gemini`, `ollama_cloud`, `mistral`, `openai`): pun budžet (`maxPageChars: 12000`, `maxMemoryChars: 3500`, `maxHistoryTurns: 12`).

---

### 6.3 Streaming parser implementacionog i reasoning teksta (`response-parser.js` + `markdown.js`)

Ovo direktno rešava problem *„da se parsira njegov implementacioni tekst kako ne bi zabagovao“*:

1. **Dvokanalna ekstrakcija na ulazu (`parseModelOutput(rawText, extraReasoning = '')`):**
   - Pre nego što bilo šta stigne do `mdToHtml()`, parser jednim linearnim O(n) prolazom (bez ugnježdenih rizičnih regexa koji mogu da zaglave na dugom streamu) odvaja:
     - **Kanal 1 — `reasoning`:** sve unutar `<think>...</think>`, `<thinking>...</thinking>`, `<reasoning>...</reasoning>` (uključujući **nezatvoren** `<think>...` dok model još uvek streamuje!), spojeno sa eventualnim SSE `reasoning_content` / `reasoning` (Ollama Cloud / DeepSeek / Qwen) ili Gemini `part.thought` tekstom.
     - **Kanal 2 — `answer`:** čist odgovor za korisnika. Ako odgovor još nije stigao dok model još „misli“ unutar `<think>`, UI prikazuje status *„Model rezonuje…“* i live preview unutar sklopivog `<details class="thinking-block">`.
2. **Bezbedna detekcija implementacionih blokova (`extractCodeBlocks` & `parseImplementationArtifacts`):**
   - `markdown.js` podržava promenljivu dužinu ograda (3, 4, 5+ `` ` `` ili `~`), pa spoljni ```` ````markdown ```` blok bezbedno čuva unutrašnje ```` ```js ```` blokove bez prevremenog zatvaranja.
   - Prepoznaje opcionu oznaku fajla uz jezik (npr. ```` ```js:side-panel/panel.js ```` ili prvu liniju `// filepath: ...` / `# filepath: ...`) i prikazuje je kao čist badge u headeru code bloka uz dugme `Kopiraj`.
   - Ako se u odgovoru nađu JSON akcije/planovi ili `diff` blokovi, renderuju se kao bezbedni code/step blokovi bez ikakvog izvršavanja ili `innerHTML` ubrizgavanja sirovog HTML-a (`escapeHtml()` se primenjuje na sav ne-code i code sadržaj).
3. **Zaštita od UI laga tokom streaminga:**
   - `panel.js` koristi adaptivni throttle (npr. `requestAnimationFrame` za kraće poruke, `~80ms` interval kada je poruka > 4.000 znakova) i finalni render odmah po završetku streama.

---

### 6.4 Provajderi, Katalozi i Ollama Cloud (`catalogs.js` + `providers.js`)

1. **Ollama Cloud (prvi građanin, iz `Downloads` + streaming & vision unapređenja):**
   - **Katalog modela (`listOllamaCloudModels`):** `GET https://ollama.com/api/tags` (sa `Authorization: Bearer <key>` ako je unet; radi i za javnu listu ako API dopušta). Filtrira modele sa `completion` sposobnošću (zadržava i `capabilities`, `details.parameter_size`, `vision` flag ako API vraća) i čuva ih u kešu.
   - **Izvršavanje (`executeOllamaCloud`):** `POST https://ollama.com/v1/chat/completions` (sa fallbackom na `https://ollama.com/api/chat` ako je potrebno, ili čistim SSE streamingom na `/v1/chat/completions`), `max_tokens: 4096` (ne 1500!), podrška za `delta.reasoning_content` / `delta.reasoning` pored `delta.content`, i `image_url` za vision modele kada je zakačen screenshot.
2. **Svi ostali provajderi pod jednim ugovorom (`dispatchProvider`):**
   - **`gemini`:** Gemini 4 katalog + custom, `x-goog-api-key` header, SSE streaming (`?alt=sse`), izostavlja `temperature` za `gemini-4-*` i `3.5-flash-lite`, izdvaja `p.thought` u `reasoning` kanal!
   - **`mistral`:** `GET https://api.mistral.ai/v1/models` + `POST https://api.mistral.ai/v1/chat/completions` (SSE streaming, `max_tokens: 4096`).
   - **`huggingface`:** `GET https://router.huggingface.co/v1/models` + `POST https://router.huggingface.co/v1/chat/completions` (SSE streaming, `max_tokens: 4096`, jasna napomena za vision kada je screenshot priložen).
   - **`openai_compatible` (Lokalni Ollama / LM Studio / OpenAI / OpenRouter / Groq):** preseti u UI-ju za jedan klik + `refreshLocalModels` (`/api/tags` za Ollama, `/v1/models` za ostale) + SSE streaming + `image_url` vision.
   - **`window_ai`:** `LanguageModel.availability()` + `LanguageModel.params()` + `create({ initialPrompts })` + `for await (const chunk of session.promptStreaming(...))`, uz fallback na legacy `window.ai`.
   - **`deterministic`:** nula mrežnih poziva.
3. **Brzi switcher modela u Chat zaglavlju (`panel.html`):**
   - Kompaktan dropdown pored režima razmišljanja omogućava trenutni izbor: `⚡ Auto (Fallback lanac)`, `🦙 Ollama Cloud: <izabrani>`, `💎 Gemini: <izabrani>`, `🌬️ Mistral: <izabrani>`, `🤗 HF: <izabrani>`, `🖥️ Lokalni: <izabrani>`, `🧠 Chrome AI`, `📴 Offline`, plus direktno biranje modela iz učitanih kataloga!

---

### 6.5 Zero-build Durable Workflow Engine (`workflow.js`)

Po ugledu na **Vercel Workflow (`"use workflow"` / `"use step"`)**, bez servera:
1. **Model izvršavanja (`runConversationWorkflow`):**
   - Svaki upit dobija `runId` i upisuje checkpoint u `chrome.storage.local` (`cothinker_v3_runs.activeRun`):
     ```js
     {
       runId, workspaceId, sessionId, userMessage, forcedModelKey,
       providerChoice, responseStyle, status: 'running' | 'failed' | 'completed' | 'aborted',
       currentStep: 'prepare_context' | 'build_prompt' | 'execute_model' | 'parse_output' | 'persist',
       attempts: [{ provider, model, status, errorCode, errorMessage, latencyMs }],
       partialText, partialReasoning, updatedAt
     }
     ```
2. **Retry & Klasifikacija grešaka (`RetryableError` vs `FatalError`):**
   - `429` (rate limit), `5xx` i prolazni mrežni prekidi unutar jednog step-a dobijaju do `2` automatska retry-ja sa kratkim eksponencijalnim backoff-om (`800ms`, `1800ms`) uz poštovanje `AbortSignal`-a (odmah se prekida ako korisnik klikne `■ Stop`).
   - `400`, `401`, `403`, `404`, `missing_api_key` i `aborted` se odmah tretiraju kao `FatalError` za tog provajdera (nema besmislenog ponovnog udaranja istog provajdera!).
   - U `auto` modu, ako jedan provajder padne (ili nema ključ), workflow prelazi na sledećeg konfigurisanog provajdera u lancu i beleži trag u `attempts` da UI prikaže npr. `Ollama Cloud (qwen3:32b) · fallback posle Gemini (429)`.
3. **Crash-safe oporavak (Recovery):**
   - Ako se Side Panel zatvori ili padne usred izvršavanja, pri sledećem pokretanju `init()` pronalazi nezavršeni `activeRun` za taj workspace i prikazuje diskretan non-blocking banner sa opcijama **↻ Ponovi korak** ili **✕ Odbaci** (i ako postoji `partialText`, sačuva ga da odgovor ne nestane!).

---

## 7. Strategija testiranja

Zero-dependency testovi pokrenuti sa `node --test tests/*.test.mjs`:
1. `tests/storage.test.mjs` — v3 šema, migracija iz `v1` (`cothinker_state` + `Downloads` `chrome.storage.sync` ključevi za Ollama Cloud/Mistral/HF) i iz `v2` (`cothinker_v2`), `cothinker_v3_runs` checkpoint CRUD.
2. `tests/memory.test.mjs` — adaptivni budžet po klasi modela, `[UNTRUSTED_PAGE_CONTEXT]` izolacija i recency poredak, sažimanje i diff.
3. `tests/models.test.mjs` — `concise` vs `detailed` prompt pravila, kraći prompt bez gubitka ciljeva/memorije, `PromptArchitect` sa ```` ````markdown ```` ogradama, normalizacija dijakritika.
4. `tests/response-parser.test.mjs` — zatvoreni i nezatvoreni `<think>`/`<thinking>`/`<reasoning>` tokom streaminga, spajanje SSE `reasoning_content` i Gemini `thought` delova, bezbedno parsiranje bez zamrzavanja na dugim/malformisanim blokovima.
5. `tests/markdown.test.mjs` — ugnježdeni 4-backtick fence-ovi sa 3-backtick kodom unutra, `lang:filepath` oznake, XSS neutralizacija, tabele, nezatvoreni blokovi.
6. `tests/catalogs.test.mjs` — `listOllamaCloudModels` (`ollama.com/api/tags` filtriranje po `completion`), `listMistralModels`, `listHuggingFaceModels`, lokalni Ollama `/api/tags` i `/v1/models`, keširanje.
7. `tests/providers.test.mjs` — Ollama Cloud chat + SSE streaming + `reasoning_content` + vision, Mistral, HF `router.huggingface.co/v1`, Gemini 4 (`x-goog-api-key` + `thought`), Chrome `LanguageModel` (`availability`/`params`/`promptStreaming`), Offline nula poziva.
8. `tests/workflow.test.mjs` — step-by-step tok, retry na 429/5xx, bez retry-ja na 401, prekid `AbortSignal`-om tokom backoff-a, Auto fallback lanac sa `attempts` tragom, checkpoint recovery.
9. `tests/sw.test.mjs` & `tests/panel-wiring.test.mjs` — MV3 `manifest.json` (`tabs`, `sidePanel`, bez `alarms`, bez `default_popup`), svi DOM ID-evi u `panel.html`, bez `window.confirm`/`alert`, `<details>` bez headinga u `<summary>`.

---

## 8. Šta je ostavljeno implementatoru (Left to the Builder)

- Tačni nazivi internih pomoćnih funkcija unutar novih modula (`catalogs.js`, `workflow.js`, `response-parser.js`) uz očuvanje navedenih ugovora i testova.
- Vizuelni detalji CSS klasa za `<details class="thinking-block">`, brzi switcher u headeru i recovery baner (uz poštovanje svetle/tamne teme i pristupačnosti).
- Podrazumevani primer model ID-a u placeholderima u UI-ju kada katalog još nije osvežen.
