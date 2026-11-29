# Co-Thinker / Coworker Assistant v2 — Specifikacija dizajna

**Datum:** 2026-11-25  
**Status:** Nacrt za recenziju i odobrenje  
**Ciljni projekat:** `/home/antigravity/projects/co-thinker-extension` (Chrome / Chromium Manifest V3 Side Panel ekstenzija)

---

## 1. Svrha i motivacija (Intent & Why)

Korisnik koristi Co-Thinker u Google Chrome-u dok radi sa AI agentima, kodom, dokumentacijom i web alatima. U trenutnoj verziji (`v1.2.0`), ekstenzija je ograničena na jedan ravan chat razgovor gde model vidi samo poslednjih 8 poruka, cilj (`goals`) i aktivni problem (`active_problem`) se uopšte ne šalju modelu, analiza stranice gubi selekciju ili ne izvlači sadržaj preko desnog klika, a greške API-ja se tiho maskiraju determinističkim šablonom (uključujući lažno pozitivan test konekcije).

**Cilj v2 redizajna** je da Co-Thinker postane pouzdan, trajan kognitivni radni prostor u Side Panelu za tri ključna zadatka:
1. **Pomoć pri pisanju i poboljšanju promptova za agente** (`Prompt Architect`)
2. **Duboka i vizuelna analiza onoga što se trenutno dešava u browseru** (`Kontekst + Screenshot + Diff`)
3. **Trajno i izolovano pamćenje konteksta** (`Workspace-ovi + Strukturisana memorija + Sažimanje istorije`)

---

## 2. Ciljevi, Ne-ciljevi i Anti-ciljevi

### Ciljevi (Goals)
- **Ispravka svih poznatih bagova iz v1.2.0:** tačna dijagnostika u `Testiraj konekciju`, eliminacija duplih poziva palog provajdera i tihog curenja mrežnih poziva u offline modu, ispravka desnog klika *Analiziraj celu stranicu*, očuvanje kratkih selekcija (`>= 3` znaka), sprečavanje duplog slanja na brz `Enter`, uklanjanje deljenog mutabilnog `DEFAULT_STATE`, ispravna detekcija imena, popravljen `selectModel()` i `mdToHtml()`, zamena `window.confirm()` ugrađenom potvrdom.
- **Agent Prompt Architect:** namenski režim razmišljanja i alati za sastavljanje strukturisanih promptova za koderske/istraživačke/swarm agente i analizu/reviziju postojećih promptova.
- **Analiza trenutnog stanja:** bogatija ekstrakcija teksta/koda/grešaka sa taba (bez gubitka na `3000 -> 2000` skraćivanju), snimanje vidljivog dela taba na zahtev korisnika (`captureVisibleTab`) za multimodalne modele, i detekcija promena (diff) pri ponovnoj analizi istog URL-a.
- **Trajna memorija i izolovani projekti:** višestruki `Workspace`-ovi sa odvojenim sesijama, aktivnim problemom, ciljevima (koji ulaze u svaki sistemski prompt, uz izmenu i brisanje) i strukturisanom memorijom (`rule`, `decision`, `fact`, `preference`) + sažetak starije istorije razgovora.
- **Ažuran AI sloj i UX:** aktuelni Gemini 4 modeli (`gemini-4-hydrogen` podrazumevano), `x-goog-api-key` header, streaming odgovori + dugme za prekid (`AbortController`), tamna/svetla tema i eksport razgovora u Markdown.
- **Verifikacija:** automatizovani unit testovi (`node:test`, bez eksternih zavisnosti).

### Ne-ciljevi (Non-Goals)
- Pasivno praćenje svih tabova u pozadini (`webNavigation` / stalni content skripti / `chrome.alarms` polling).
- Uvođenje build alata (TypeScript, Vite, Webpack, React) ili eksternih npm zavisnosti u runtime ekstenzije.
- Eksterni backend, sinhronizacija u oblaku ili telemetrija.
- Automatsko ubacivanje (DOM injection) promptova u tuđe web aplikacije — koristi se bezbedno kopiranje u clipboard i kontekstni meni.

### Anti-ciljevi (Šta ne sme da se desi)
- **Mešanje konteksta (`Memory bleed`):** memorija, ciljevi ili istorija Projekta A nikada ne smeju da uđu u prompt Projekta B.
- **Lažni uspeh / tiho skrivanje kvara:** API greška ne sme da se prikaže kao uspešna konekcija niti da se neprimetno zameni offline tekstom bez jasne poruke o grešci.
- **Curenje podataka u Offline modu:** izbor `deterministic` provajdera ne sme nikada pokrenuti HTTP poziv ka eksternim servisima.
- **Prepunjavanje konteksta:** memorija i istorija ne smeju neograničeno da rastu i izazovu greške token limita ili prekoračenje `chrome.storage.local` kvote (npr. čuvanjem sirovih base64 slika u istoriji).
- **Nenajavljeno snimanje:** ekstrakcija DOM-a i screenshot taba pokreću se isključivo na izričit klik ili akciju korisnika.

---

## 3. Ograničenja (Constraints)

- **Manifest V3 & Strogi CSP:** svi skriptovi su lokalni ES moduli (`<script type="module">`), bez eksternih CDN-ova, bez `eval()`/`new Function()`, uz obavezno HTML escape-ovanje pre svakog rendera.
- **Zero-build učitavanje:** projekat mora ostati direktno upotrebljiv preko Chrome *„Load unpacked“* iz korenskog foldera.
- **Test okruženje:** Node.js v24.19.0 (`node --test`) bez spoljnih paketa.
- **Dozvole (`manifest.json`):**
  - *Odluka autora (izbor uz obrazloženje):* Uklanja se neiskorišćena dozvola `"alarms"`. Zadržavaju se `"storage"`, `"sidePanel"`, `"activeTab"`, `"scripting"`, `"contextMenus"`. **Ne dodaje se** `"tabs"` dozvola kako ekstenzija ne bi imala pasivan uvid u URL-ove tabova koje korisnik ne analizira. Zadržava se `"host_permissions": ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]` i dodaje `"optional_host_permissions": ["http://*/*"]` za nestandardne LAN/HTTP servere i običan `http://` sajt.
  - Kada korisnik u Podešavanjima čuva/testira prilagođen ne-localhost `http://` server (ili pokrene akciju `📄`/`📸` na `http://` sajtu i dobije `missing_host_permission`), `panel.js` direktno iz korisničkog klika poziva `chrome.permissions.request({ origins: [originPattern] })` (nikada iz `sw.js`).
- **Status `skills/system/run-workflow/SKILL.md`:**
  - Pošto folder projekta nije Git repozitorijum (nema istorije za povraćaj), postojeći `skills/system/run-workflow/SKILL.md` se **podrazumevano ne briše** osim ako korisnik prilikom odobrenja ovog dokumenta izričito potvrdi uklanjanje.

---

## 4. Razmotreni pristupi (Approaches)

1. **Pristup A — Modularni Zero-Build ESM u Side Panelu (Izabran):**
   - Razbijanje monolitnih `panel.js` (782 linije) i `engine.js` (487 linija) u fokusirane ES module (`storage.js`, `memory.js`, `models.js`, `providers.js`, `markdown.js`, `panel.js`) bez build koraka. `sw.js` ostaje tanak za kontekstni meni, ekstrakciju taba i `captureVisibleTab`.
   - *Prednosti:* Nulta zavisnost, trenutan *Load unpacked*, puna usaglašenost sa MV3 CSP-om, lak za unit testiranje u `node:test`.
   - *Kompromis:* Nema TypeScript provere pri kompajliranju ni reaktivnog frameworka za DOM (rešava se JSDoc ugovorima, malim render funkcijama i testovima).

2. **Pristup B — Pozadinski orkestrator u Service Worker-u sa stalnim nadzorom tabova:**
   - Prebacivanje LLM poziva, IndexedDB memorije i periodičnog pollinga stranica (`chrome.alarms`) u `sw.js`.
   - *Zašto je odbačen:* MV3 Service Worker se gasi nakon ~30s neaktivnosti (prekida streaming), zahteva šire dozvole za pasivno praćenje i duplira sinhronizaciju stanja bez stvarne potrebe jer korisnik radi direktno u Side Panelu.

3. **Pristup C — TypeScript + React + Vite rewrite:**
   - Potpuno prepisivanje u kompajlirani bundle.
   - *Zašto je odbačen:* Uvodi ceo npm/build proces i ruši postojeći zero-build tok rada opisan u `README.md`.

**Odluka:** Koristi se **Pristup A** (potvrđen kroz razgovor sa korisnikom).

---

## 5. Arhitektura modula i ugovori

### 5.1 Struktura datoteka
```text
co-thinker-extension/
├── manifest.json
├── service-worker/
│   └── sw.js                   # Context menu, ekstrakcija taba, screenshot, pending handshake
├── side-panel/
│   ├── panel.html              # 4 taba: Razgovor, Memorija, Ciljevi, Podešavanja
│   ├── panel.css               # Dizajn tokeni + Light/Dark tema + syntax highlight klase
│   ├── panel.js                # UI kontroler, streaming prikaz, događaji, workspace/sesije
│   ├── storage.js              # v2 šema, migracija v1->v2, CRUD za workspace/sesije/podešavanja
│   ├── memory.js               # Pravila memorije, sažimanje istorije, sastavljanje kontekst budžeta
│   ├── models.js               # 8 mentalnih modela + Coworker + PromptArchitect + selektor
│   ├── providers.js            # Gemini 4, OpenAI/Ollama, HF, Built-in AI, Offline, greške & streaming
│   └── markdown.js             # Bezbedan Markdown->HTML parser + CSS tokenizer za kod
├── tests/
│   ├── storage.test.mjs
│   ├── memory.test.mjs
│   ├── models.test.mjs
│   ├── providers.test.mjs
│   └── markdown.test.mjs
└── README.md
```

### 5.2 Model podataka i migracija (`storage.js`)

Svi korisnički podaci čuvaju se pod ključem `cothinker_v2` (i podešavanja pod `cothinker_settings_v2` ili unutar `cothinker_v2`), sa fabričkim funkcijama (`createDefaultStore()`, `createWorkspace()`, `createSession()`) kako nikada ne bi postojala deljena mutabilna referenca.

```js
// Šema v2
{
  schemaVersion: 2,
  userProfile: { name: null },
  activeWorkspaceId: "ws_default",
  workspaces: {
    ws_default: {
      id: "ws_default",
      name: "Opšti rad",
      createdAt: ISOString,
      updatedAt: ISOString,
      activeProblem: { id, title, description, updatedAt } | null,
      goals: [
        { id: "GOAL-001", goal: "...", verification_criteria: "...", status: "pending" | "completed", createdAt, updatedAt }
      ],
      memory: [
        { id: "MEM-001", kind: "fact" | "decision" | "rule" | "preference", text: "...", source: "manual" | "auto", createdAt, updatedAt }
      ],
      activeSessionId: "sess_1",
      sessions: [
        {
          id: "sess_1",
          title: "Sesija 1",
          summary: "",           // Sažetak starijih poruka van aktivnog prozora
          summaryThroughCount: 0,// Koliko najstarijih poruka je pokriveno sažetkom
          messages: [
            { id: "msg_...", role: "user" | "assistant", content: "...", modelKey: "Coworker", attachmentsMeta: [...], timestamp }
          ],
          createdAt,
          updatedAt
        }
      ],
      pageSnapshots: {
        // Maksimalno 10 poslednjih URL-ova (LRU izbacivanje) za poređenje promena (diff)
        "https://...": { title: "...", text: "...", hash: "...", capturedAt: ISOString }
      }
    }
  }
}
```

**Migracija `v1 -> v2`:**
- Ako postoji stari ključ `cothinker_state` a `cothinker_v2` ne postoji:
  - Kreira se podrazumevani workspace `ws_default` sa prenetim `user_name -> userProfile.name`, `active_problem`, `goals`, i jednom sesijom sa postojećim `history` porukama i `mental_models_applied` metapodacima.
- Ako postoje stara `cothinker_settings` podešavanja:
  - Legacy Gemini model ID-evi (`gemini-3.8-flash`, `gemini-3.5-pro`, `gemini-3.0-flash`, `gemini-2.5-*`, `gemini-2.0-*`, `gemini-1.5-*`) se automatski mapiraju na `gemini-4-hydrogen` (ili `gemini-4-argon` za `*-pro`) kako korisniku nakon update-a konekcija ne bi pala zbog ugašenog modela; stari ključ `provider: 'colab'` mapira se na `'openai_compatible'`.
  - Dodaju se podrazumevane vrednosti za nova polja: `theme: 'auto'`, `autoExtractMemory: true`, `geminiCustomModel: ''`.

**Upravljanje kvotom skladišta:**
- Sirove slike (`screenshot.dataUrl`) žive **isključivo u memoriji panela** dok su zakačene ili tokom slanja tekuće poruke; u `session.messages` čuva se samo lagani `attachmentsMeta: [{ kind: 'screenshot', title, capturedAt }]`.
- `pageSnapshots` je ograničen na najviše 10 URL-ova i najviše 6.000 karaktera po snapshotu za poređenje promena.

---

## 6. Funkcionalni detalji

### 6.1 Trajno pamćenje i kontekstni budžet (`memory.js`)

1. **Sastavljanje sistemskog konteksta (prioritetni budžet):**
   `buildPromptContext({ workspace, userProfile, pageContext, hasScreenshot, mode })` generiše strukturisane sekcije za `system_instruction`:
   - Identitet asistenta i pravila izabranog modela (uključujući jezik odgovora).
   - **Korisnik:** ime iz `userProfile.name` ako postoji.
   - **Radni prostor i aktivni problem:** naziv workspace-a i `activeProblem`.
   - **Aktivni ciljevi (`goals` sa `status === 'pending'`):** ID, tekst cilja i `verification_criteria`, sa uputstvom da model proverava usklađenost rešenja sa tim kriterijumima.
   - **Trajna memorija (`memory`):** sortirana po prioritetu (`rule` → `decision` → `preference` → `fact`), sa ukupnim limitom od ~3.500 karaktera (ili 40 stavki) kako ne bi zagušila prompt.
   - **Sažetak starijeg razgovora (`session.summary`):** *[Odluka autora]* Kada broj poruka u sesiji pređe 12, najstarije poruke izvan poslednjih 10 automatski i trenutno dobijaju **deterministički ekstraktivni sažetak** (ključna pitanja, odluke, kod/greške, nula dodatne latencije i nula skrivenih token troškova). Pored toga, u zaglavlju sesije postoji eksplicitno dugme `✨ Sažmi AI-jem` koje korisnik može ručno pritisnuti kada je online da generiše bogatiji AI sažetak bez skrivenih pozadinskih poziva. Poslednjih 10 poruka šalju se direktno kao konverzacijski potezi.
   - **Kontekst aktivne stranice (`pageContext`):** URL, naslov, meta opis, izdvojeni tekst (do 12.000 karaktera) i eventualni **Diff rezime** (šta se promenilo od prethodnog hvatanja istog URL-a, npr. nove linije grešaka ili promenjene sekcije). Ako je priložen screenshot, napomena modelu da analizira i priloženu sliku taba.

2. **Dodavanje i održavanje memorije i aktivnog problema:**
   - **Aktivni problem (`activeProblem`):** *[Odluka autora]* Uklanja se v1 tiho automatsko postavljanje `active_problem` na prvoj poruci dužoj od 25 znakova (jer bi u v2 zaključavalo neobavezan upit u sistemski prompt svih budućih sesija). `activeProblem` se postavlja eksplicitno u tabu `🧠 Memorija`, pri kreiranju novog radnog prostora ili klikom na akciju `📌 Postavi kao aktivni problem` na poruci.
   - **Ručno:**
     - Dugme `📌 Zapamti` na svakoj poruci u chatu (otvara inline mini-izbor kategorije `Pravilo / Odluka / Činjenica / Preferencija` i skraćenog teksta koji se može doraditi pre čuvanja).
     - Tab `🧠 Memorija`: dodavanje, izmena, filtriranje po tipu i brisanje stavki, kao i uređivanje `Aktivnog problema` i `Imena korisnika`.
   - **Polu-automatsko / Automatsko prepoznavanje (`autoExtractMemory`):**
     - Ako korisnik u poruci eksplicitno naloži pamćenje (npr. početak/fraze: `zapamti:`, `zapamti da`, `uvek koristi`, `nemoj nikad`, `odluka:`, `remember:`, `always use`, `never`) ili kada je uključeno automatsko izdvajanje:
       - Sistem deterministički izdvaja jasne eksplicitne direktive u `rule` / `preference` memoriju bez duplikata (normalizovano poređenje teksta) i prikazuje diskretnu oznaku *„Zapamćeno u memoriju projekta“* sa dugmetom `Poništi` (Undo).
   - **Sigurna detekcija imena:** Uklanja se naivno parsiranje fraze `ja sam` / `i am` na proizvoljnim porukama. Ime se postavlja isključivo kada korisnik odgovori eksplicitnim uvodom na prvoj onboarding poruci (`^(?:zovem se|moje ime je|my name is)\s+([A-Za-zČĆŽŠĐčćžšđ]{2,24})(?:[.!,\s]|$)`) ili kada ga sam upiše u tabu `Memorija`.

3. **Izolacija projekata i sesija:**
   - Svaki workspace ima sopstvenu listu sesija (`+ Nova sesija`, preimenovanje, brisanje, prebacivanje) i sopstveni `activeProblem`, `goals` i `memory`.
   - Dugme za resetovanje (`Nova sesija`) kreira novu sesiju unutar trenutnog workspace-a bez brisanja trajne memorije i ciljeva projekta (brisanje celog workspace-a ili istorije ima posebnu ugrađenu inline potvrdu bez `window.confirm`).

---

### 6.2 Prompt za agente (`PromptArchitect` u `models.js`)

Dodaje se deseti režim / model: **`🎯 Prompt Architect`** (`key: 'PromptArchitect'`).
- **Kada se aktivira:** Ručnim izborom iz menija, brzim šablonima iznad polja za unos, kontekstnim menijem (`🎯 Coworker: Pretvori u prompt / Poboljšaj prompt`), ili u `auto` modu kada poruka jasno traži sastavljanje/reviziju prompta za agenta (npr. `prompt za agenta`, `napisi prompt`, `poboljsaj prompt`, `swarm zadatak`, `instrukcija za agenta`, `spec za agenta`).
- **Dva načina rada u okviru režima:**
  1. **Generisanje prompta za agenta** (iz grube ideje + konteksta stranice + memorije + aktivnih ciljeva):
     Sistemski prompt nalaže modelu da vrati kratku napomenu i **jedan jasan copy-ready `markdown` blok** koji sadrži:
     - *Uloga i cilj*
     - *Kontekst i činjenice* (iz memorije projekta i aktivne stranice)
     - *Ograničenja i pravila* (iz `rule` memorije)
     - *Koraci / Zadatak*
     - *Verifikacija uspeha* (uključujući relevantne `verification_criteria` iz aktivnih ciljeva)
  2. **Revizija / Poboljšanje postojećeg prompta:**
     Kada korisnik pošalje nacrt prompta (ili ga označi na stranici opcijom iz desnog klika), model daje:
     - 2–4 konkretne zamerke (nejasnoće, nedostajuća ograničenja, nedostatak kriterijuma provere),
     - Poboljšanu verziju prompta u jednom copy-ready bloku.
- **Brzi čipovi (Quick Actions) u chatu** iznad textarea polja (kompaktna traka, sakrivena po želji):
  - `🎯 Napravi prompt za agenta`
  - `🔍 Analiziraj šta se dešava`
  - `🔧 Poboljšaj ovaj prompt`
  Klik na čip ili postavlja režim/prefiks ili odmah šalje ako postoji zakačen kontekst stranice/selekcija.

---

### 6.3 Duboka i vizuelna analiza aktivnog taba (`sw.js` + `panel.js`)

1. **Popravljena i proširena ekstrakcija teksta (`GET_ACTIVE_PAGE_CONTEXT`):**
   - **Zaštićene stranice i `tab.url === undefined`:** Pošto manifest ne traži `"tabs"` dozvolu, pri prebacivanju na `chrome://`, `edge://`, `about:`, `file://` ili neodobren `http://` tab dok je Side Panel već otvoren, `chrome.tabs.query` vraća `tab.url === undefined`. Zato se `sw.js` ne oslanja samo na proveru prefiksa `tab.url`, već kombinuje proveru URL-a (kada postoji) i klasifikaciju greške iz `executeScript` / `captureVisibleTab`:
     - Zaštićena stranica (`chrome://`, `edge://`, Chrome Web Store, `Cannot access a chrome:// URL` / `extensions gallery`): vraća `{ isRestricted: true, errorCode: 'restricted_page', error: '...' }`.
     - Nedostajuća dozvola za običan `http://` ili `file://` URL (`Cannot access contents of the page` / `Must request permission`): vraća `{ errorCode: 'missing_host_permission', originPattern, error: '...' }`, pa `panel.js` nudi dugme jednim klikom za `chrome.permissions.request()` direktno iz korisničkog klika.
   - **Selekcija:** svaka selekcija `>= 3` znaka poštuje se kao primarni fokus (`selected`), uz prateći sažetak okruženja stranice.
   - **Pametno izdvajanje sadržaja:**
     - Preferira `main, article, [role="main"], #content, .content` **samo** ako taj element ima `>= 100` znakova teksta; u suprotnom koristi `document.body`.
     - Izdvaja i strukturisano označava eventualne blokove koda (`pre, code`) i elemente koji liče na logove/greške (`[role="alert"], .error, .stack-trace` ako su vidljivi), do ukupnog limita od `12.000` karaktera.
     - Uklanja veštačko odbacivanje stranice u `setPageContext()` kada je `context.title` prazan (koristi `context.url` ili `'Aktivna stranica'` bez slepog dodavanja `'...'`).
   - **Trajanje konteksta stranice:** `pageContext` ostaje zakačen (sticky) za naredne poruke u sesiji sve dok korisnik ne klikne `×` na baneru (u skladu sa postojećim ponašanjem u `README.md`).
   - **Poređenje promena (`Diff`) pri ponovnoj analizi:**
     - Kada korisnik ponovo klikne `📄` na istom URL-u za koji već postoji zapis u `workspace.pageSnapshots[url]`, porede se normalizovane linije teksta i računa se kratak diff (broj dodatih/uklonjenih linija + do 25 najvažnijih novih linija, npr. nove greške u logu ili novi status na ekranu). Baner prikazuje bedž npr. `Δ +14 novih linija`, a diff se prosleđuje modelu kao `[PROMENE OD PRETHODNE ANALIZE]`.
   - **Ispravka desnog klika *Analiziraj celu stranicu* (`cothinker_analyze_page`):**
     - `sw.js` poziva `extractActiveTabContext(tab)` za kliknuti tab i upisuje `pageContext` direktno u `cothinker_pending_input`, tako da `panel.js` zakači baner konteksta i pošalje pun sadržaj stranice modelu!
   - **Atomic handshake za `cothinker_pending_input`:**
     - Svaki `cothinker_pending_input` ima jedinstveni `requestId`. `panel.js` koristi `processedPendingIds` Set i sekvencijalni red obrade tako da istovremeni `init()` + `storage.onChanged` nikada ne pošalju duplu poruku niti izgube poruku dok se panel podiže.

2. **Vizuelna analiza ekrana (`CAPTURE_TAB_SCREENSHOT`):**
   - Dugme `📸` u composer traci (pored `📄`) šalje poruku `CAPTURE_TAB_SCREENSHOT` ka `sw.js`.
   - `sw.js` pronalazi aktivni tab u tekućem normalnom prozoru (`lastFocusedWindow: true`) i poziva `chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 82 })`.
   - Vraća `{ dataUrl, mimeType: 'image/jpeg', title, url, capturedAt }`.
   - U Side Panelu iznad unosa prikazuje se kompaktan pregled (thumbnail + oznaka `Snimak za sledeću poruku` + `×` za uklanjanje).
   - **Životni vek slike (`[Odluka autora]`):** Screenshot važi za **jedan uspešan upit** i automatski se čisti nakon uspešno poslate poruke (kako se base64 slika ne bi ponovo slala na svaku narednu poruku u razgovoru). Ako slanje padne zbog greške API-ja, slika ostaje zakačena radi ponovnog pokušaja.
   - Kada se pošalje poruka sa zakačenim screenshotom:
     - **Gemini** i **OpenAI-kompatibilni** vision provajderi dobijaju sliku u payload-u (`inline_data` za Gemini, `image_url` za OpenAI format).
     - Ako je aktivan provajder koji ne podržava slike u ovoj implementaciji (`huggingface` tekst ruter, `window_ai` ili `deterministic`), korisnik dobija jasno upozorenje pre slanja ili uz odgovor da trenutni provajder obrađuje samo tekstualni kontekst (bez tihog ignorisanja!).

---

### 6.4 Poboljšani selektor modela (`selectModel` u `models.js`)

- Normalizacija srpskih dijakritika pre pretrage (`č/ć -> c`, `ž -> z`, `š -> s`, `đ -> dj`).
- Tokenizacija / regex sa granicama reči (izbegava podstringove poput `'20'` u `'2026'` ili `'core'` u `'score'`).
- Bodovanje po svim specifičnim modelima (uključujući `PromptArchitect`): umesto prvog slučajnog pogotka po redosledu ključeva, bira se model sa najviše podudaranja ključnih fraza; ako nijedan specifičan model nema pogodak, vraća se `Coworker`.

---

### 6.5 AI provajderi, Streaming i Dijagnostika grešaka (`providers.js`)

1. **Jedinstven ugovor odgovora:**
   ```js
   // Uspeh:
   { ok: true, text: string, provider: string, model: string, latencyMs: number, isOfflineFallback: false }
   // Offline mod (nameran):
   { ok: true, text: string, provider: 'deterministic', model: 'offline', latencyMs: number, isOfflineFallback: true }
   // Greška online provajdera:
   { ok: false, errorCode: string, errorMessage: string, status?: number, provider: string, model: string, latencyMs: number }
   ```
2. **Eliminacija duplog poziva i tihog fallback-a:**
   - Ako je `settings.provider === 'deterministic'`, odmah vraća deterministički odgovor bez ikakvog mrežnog poziva.
   - Ako izabrani online provajder vrati `ok: false`:
     - **Ne poziva se isti provajder ponovo.**
     - `generateResponse` ne sakriva grešku — vraća grešku UI-ju (ili opcionalni explicitni offline fallback tek kada korisnik vidi jasnu traku greške sa statusom, npr. `⚠️ Gemini API (401): Nevažeći API ključ`, i dugmetom „Prikaži offline smernice“ ili automatski uz vidljivo upozorenje o grešci iznad odgovora). *Odluka autora:* U chatu prikazati jasnu dijagnostiku greške + kompaktnu offline preporuku samo ako je primeren nastavak, dok `Testiraj konekciju` u Podešavanjima isključivo proverava `result.ok && !result.isOfflineFallback` i prikazuje tačan status/latenciju ili konkretnu grešku!
3. **Google Gemini API detalji:**
   - Lista modela u UI:
     - `gemini-4-hydrogen` *(Podrazumevani — brz i uravnotežen)*
     - `gemini-4-argon` *(Efikasno rezonovanje i kodiranje)*
     - `gemini-4-neon` *(Napredni zadaci, Paid tier)*
     - `gemini-4-carbon` *(Najdublja analiza)*
     - `gemini-3.5-flash-lite` *(Ultra-brz za lake zadatke)*
     - `gemini-3.1-flash-lite` *(Legacy brzi model)*
     - `custom` *(Slobodan unos ID-a modela)*
   - Autentifikacija putem HTTP zaglavlja `'x-goog-api-key': apiKey` (bez ključa u URL query stringu).
   - **Streaming:** `POST https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse` sa inkrementalnim čitanjem `ReadableStream`-a i emitovanjem `onToken(partialText)` ka UI-ju. Za ping test koristi se `:generateContent` sa malim limitom.
   - **Parametri generisanja:** Za `gemini-4-*` i `gemini-3.5-flash-lite` izostavljaju se `temperature`, `topP`, `topK` iz `generationConfig` (u skladu sa Gemini 4 pravilima migracije), a `maxOutputTokens` se podiže na `32768`. Za starije/kompatibilne modele zadržava se `maxOutputTokens: 8192`.
   - **Timeout i prekid:** Korisnik može kliknuti dugme `■ Stop` (`AbortController`), a podrazumevani timeout za inicijalni odgovor je `45s` (resetuje se/ne prekida aktivan stream dok stižu podaci, sa sigurnosnim gornjim limitom).
4. **OpenAI / Ollama / Local Server & Hugging Face:**
   - Podrazumevane vrednosti svuda usklađene (`http://localhost:11434/v1`, `gemma2:latest`), `max_tokens: 4096` (2048 za HF), podrška za SSE streaming (`stream: true`) uz automatski fallback na ne-streaming zahtev ako lokalni server vrati `400`/ne podrži SSE.
   - U podešavanjima za lokalne servere prikazuje se kratko uputstvo za CORS (`OLLAMA_ORIGINS="chrome-extension://*"` ili `*`).
5. **Chrome Built-in AI (`window_ai`):**
   - Proverava prvo globalni `LanguageModel` (`availability()` / `create({ initialPrompts })`), a zatim legacy `window.ai?.languageModel` / `self.ai?.languageModel` (`capabilities()` / `create()`). Prosleđuje sažetak istorije i memoriju u sistemski/inicijalni kontekst i koristi `promptStreaming()` ako postoji.

---

### 6.6 Markdown, Syntax Highlighting i UI/UX (`markdown.js`, `panel.html`, `panel.css`, `panel.js`)

- **Markdown (`markdown.js`):**
  1. Prvo izdvaja fenced code blokove ```` ```lang ... ``` ```` (uključujući nezatvorene blokove tokom streaminga!) i zamenjuje ih sigurnim jedinstvenim placeholderima kreiranim nakon `escapeHtml`.
  2. Zatim izdvaja inline code `` `...` `` **pre** obrade `*...*` / `**...**` i linkova.
  3. Podržava `h1`-`h3`, `blockquote`, odvojene `<ul>` i `<ol>` liste, horizontalne linije `---`, osnovne Markdown tabele (`|...|`) i bezbedne linkove `[tekst](url)` (isključivo `http://` i `https://`).
  4. Za kod blokove primenjuje čist CSS tokenizer (komentari, stringovi, ključne reči, brojevi) bez spoljnih skripti i bez `eval()`.
- **UI poboljšanja:**
  - **Concurreny guard:** flag `isSending` blokira i klik na Send i `Enter` u textarea polju dok je zahtev aktivan (umesto toga prikazuje aktivno dugme `■ Zaustavi`).
  - **Tamna tema:** `:root[data-theme="dark"]` i `@media (prefers-color-scheme: dark)` kada je `theme === 'auto'`.
  - **Pozicioniranje i pristupačnost:** `#thinking-overlay` je unutar toka chata iznad input oblasti (ne `position: fixed` preko teksta/tabova); dugmad `.btn-copy-msg` i `.btn-remember-msg` su dostupna i na `:focus-visible` i jasno postavljena u zaglavlju AI poruke; brisanje/resetovanje koristi inline potvrdu umesto `window.confirm()`.
  - **Eksport:** dugme `⬇ Izvezi` u zaglavlju/sesiji skida Markdown fajl trenutnog razgovora (sa naslovom workspace-a, aktivnim ciljevima i memorijom).

---

## 7. Strategija testiranja

Zero-dependency unit i integracioni testovi pokrenuti sa `node --test tests/*.test.mjs`:
1. `tests/storage.test.mjs` — kreiranje svežeg stanja bez deljenih referenci, migracija `v1 -> v2` (uključujući legacy Gemini modele i `colab -> openai_compatible`), brisanje/izolacija workspace-ova, bezbedno izbacivanje snapshotova i nesačuvavanje base64 slika u istoriji.
2. `tests/memory.test.mjs` — budžetiranje memorije po prioritetu (`rule > decision > preference > fact`), ubacivanje `goals` i `activeProblem` u prompt, sigurna detekcija imena (odbijanje lažnih pogodaka poput `"Ja sam programer"`), automatska ekstrakcija `zapamti:` direktiva bez duplikata, determinističko sažimanje starijih poruka (`> 12`), i line-diff stranice.
3. `tests/models.test.mjs` — normalizacija dijakritika, granice reči (`"2026"` ne pogađa `Pareto`, `"score"` ne pogađa `FirstPrinciples`), aktivacija `PromptArchitect` modela.
4. `tests/providers.test.mjs` — mock `fetch` testovi za: `deterministic` ne pravi mrežne pozive, neuspeli provajder se ne poziva dvaput i vraća tačnu grešku, `testConnection` ne daje lažni uspeh, Gemini 4 header `x-goog-api-key` + odsustvo `temperature` + `inline_data` za screenshot + SSE stream parsiranje, OpenAI/Ollama SSE fallback.
5. `tests/markdown.test.mjs` — XSS neutralizacija (`<script>`, `javascript:` linkovi), inline code sa `*zvezdicama*` ostaje netaknut, `<ol>` vs `<ul>`, tabele, nezatvoren code blok tokom streaminga.

Takođe u Chrome-u ručna provera („Load unpacked“) nad `manifest.json`, Side Panelom, desnim klikom, screenshot capture-om i prebacivanjem tema.

---

## 8. Šta je ostavljeno implementatoru (Left to the Builder)

- Tačni nazivi internih pomoćnih funkcija unutar svakog modula (sve dok su javni interfejsi i odgovornosti modula očuvani).
- Nijanse CSS paleta za tamnu temu, razmaci, ikonice i mikro-kopi na srpskom jeziku (uz očuvanje kontrasta i WAI-ARIA atributa).
- Tačan tekst prompt instrukcija za `PromptArchitect` i sintaksne klase za code tokenizer, pod uslovom da zadovoljavaju opisane strukture i testove.
