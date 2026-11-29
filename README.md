# 🧠 Kiza Worker v4

> **Kognitivni radni prostor za Google Chrome i Chromium pregledače (Manifest V3).**  
> *Sažeta i prirodna komunikacija na engleskom (Discord, email, chat), koncizni promptovi za AI agente na engleskom, duboka i vizuelna analiza aktivnog taba (tekst + izmene + screenshot) i trajno, izolovano pamćenje konteksta po projektima.*

---

## 📑 Sadržaj

1. [Šta je novo u v4.0.0](#1-šta-je-novo-u-v400)
2. [Režimi rada, Natural Reply i Prompt Architect](#2-režimi-rada-natural-reply-i-prompt-architect)
3. [Trajno pamćenje i radni prostori (Workspaces)](#3-trajno-pamćenje-i-radni-prostori-workspaces)
4. [Analiza aktivnog taba, diff i vizuelni snimak ekrana](#4-analiza-aktivnog-taba-diff-i-vizuelni-snimak-ekrana)
5. [Podržani AI modeli i konfiguracija](#5-podržani-ai-modeli-i-konfiguracija)
6. [Instalacija i korišćenje](#6-instalacija-i-korišćenje)
7. [Struktura projekta, bezbednost i testovi](#7-struktura-projekta-bezbednost-i-testovi)

---

## 1. Šta je novo u v4.0.0

- **Izolovani radni prostori (Workspaces) i sesije:** Odvojeni projekti sa sopstvenim sesijama, aktivnim problemom, ciljevima i trajnom memorijom (nema mešanja konteksta između projekata).
- **Trajna memorija projekta (`🧠 Memorija`):** Pravila (`rule`), odluke (`decision`), preferencije (`preference`) i činjenice (`fact`) se sortiraju po prioritetu i automatski ubacuju u svaki prompt, uz ručno uređivanje i brzu detekciju direktiva (*„Zapamti: …“*, *„Odluka: …“*) sa `Poništi` opcijom.
- **Sažimanje dugih razgovora:** Kada sesija pređe 12 poruka, stariji tok van poslednjih 10 poruka dobija automatski nulto-troškovni ekstraktivni sažetak (uz dugme `✨ Sažmi` za ručno AI sažimanje kada ste online).
- **Aktivni ciljevi u promptu (`🎯 Ciljevi`):** Ciljevi i kriterijumi verifikacije mogu se dodavati, menjati, završavati i brisati, a aktivni ciljevi se automatski šalju modelu.
- **Prompt Architect (`🎯`):** Namenski režim za generisanje i reviziju konciznih, token-štedljivih copy-ready promptova za AI agente (na engleskom, čak i kada misli napišete na srpskom).
- **Natural Reply (`💬`):** Režim i opcija desnog klika (`💬 Coworker: Napiši prirodan odgovor (EN)`) za sažete, prirodne odgovore na engleskom (Discord, email, Slack, komentari) bez AI floskula i marketinga, utemeljene u trajnoj memoriji projekta.
- **Štedljivi mod, Auto-Model i brojač tokena (`⚡ Štednja`):** Automatsko skraćivanje istorije i kontekst budžeta radi uštede tokena, opcija `Auto-Model` (koristi brži model za *Natural Reply*, a puni izabrani model za *Prompt Architect* i slike), uz prikaz potrošenih tokena ispod AI odgovora.
- **Ollama Cloud + Gemini Free Tier + Fallback:** Pored Gemini 4 modela (`x-goog-api-key` + SSE streaming), podržan je direktni **Ollama Cloud** (`https://ollama.com/v1` — bez zauzimanja lokalnog SSD-a/RAM-a), osvežavanje liste modela (`/api/tags`), brza promena provajdera iz chat trake i opcioni vidljivi fallback na `429` limit.
- **Vizuelna i diff analiza taba (`📄` i `📸`):** Ekstrakcija do 12.000 karaktera (čuva selekcije od `>= 3` znaka, kod, meta opis i greške), tačno poređenje promena (`Δ`) i snimanje ekrana aktivnog taba na zahtev (`captureVisibleTab`).
- **Tamna tema, bogatiji Markdown i eksport:** Svetla/tamna/automatska tema, CSS bojenje koda, tabele, bezbedni `http(s)` linkovi i eksport razgovora u `.md` fajl.

---

## 2. Režimi rada i Prompt Architect

Pored glavnog režima **Coworker (🤝)** i 8 proverenih mentalnih modela (**Cynefin**, **5 Whys**, **Inversion**, **First Principles**, **Second-Order Thinking**, **Pareto 80/20**, **Ladder of Inference**, **OODA Loop**), ekstenzija uvodi:

- **🎯 Prompt Architect:** Pretvara grubu ideju, memoriju projekta, aktivne ciljeve i kontekst stranice u kompletan copy-ready `markdown` prompt sa sekcijama:
  - *Uloga i cilj*
  - *Kontekst i činjenice*
  - *Ograničenja i pravila*
  - *Koraci / Zadatak*
  - *Kriterijumi verifikacije (Definition of Done)*
- **Revizija postojećih promptova:** Kada pošaljete nacrt prompta (ili označite tekst i kliknete desni klik → *🎯 Coworker: Poboljšaj prompt za agenta*), dobijate konkretne zamerke i popravljenu verziju.
- **Pametna auto-detekcija (`selectModel`):** Normalizuje srpske dijakritike (`č/ć/ž/š/đ`) i boduje granice reči/fraza, izbegavajući lažne pogotke poput brojeva ili podstringova.

---

## 3. Trajno pamćenje i radni prostori (Workspaces)

- **Projekti:** Svaki radni prostor u `chrome.storage.local` (`cothinker_v2`) čuva sopstvene sesije, aktivni problem, listu ciljeva, trajnu memoriju i poslednjih 10 snapshotova stranica.
- **Automatska migracija `v1 -> v2`:** Postojeća istorija (`cothinker_state`), ciljevi i podešavanja (`cothinker_settings`) automatski se prenose pri prvom pokretanju, uz nadogradnju zastarelih Gemini model ID-eva.
- **Privatnost skladišta:** Slike ekrana (`screenshot`) drže se isključivo u radnoj memoriji panela i šalju se samo za sledeću poruku (nikada se ne upisuju sirovi base64 podaci u `chrome.storage.local`).

---

## 4. Analiza aktivnog taba, diff i vizuelni snimak ekrana

- **Tastaturna prečica:** `Ctrl + Shift + K` (`Command + Shift + K` na macOS-u).
- **Kontekstni meni (Desni klik):**
  1. `🧠 Kiza Worker: Analiziraj / Objasni označeno`
  2. `💬 Kiza Worker: Napiši prirodan odgovor (EN)`
  3. `🔍 Kiza Worker: 5 Whys Root Cause analiza`
  4. `⚡ Kiza Worker: OODA Loop - Akcioni plan`
  5. `🎯 Kiza Worker: Pretvori u prompt / Poboljšaj prompt`
  6. `📄 Kiza Worker: Analiziraj celu stranicu` *(izvlači pun sadržaj kliknute stranice i prilaže ga direktno upitu)*
- **Diff analiza (`Δ`):** Ponovni klik na `📄` nad istim URL-om računa dodate/uklonjene linije u odnosu na prethodni snimak i prosleđuje nove promene modelu.
- **Snimak ekrana (`📸`):** Hvatanje vidljivog dela aktivnog taba isključivo na vaš klik; ako izabrani provajder ne podržava slike (`Hugging Face`, `Built-in AI`, `Offline mod`), panel jasno upozorava pre i tokom slanja.

---

## 5. Podržani AI modeli i konfiguracija

Podešavanjima pristupate u tabu **⚙️ Podešavanja**:

- **Google Gemini API** *(Preporučen + Vision)*:
  - Podrazumevani model: `gemini-4-hydrogen`
  - Dostupni modeli: `gemini-4-argon`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite` ili slobodan unos (`custom`).
  - API ključ sa [Google AI Studio](https://aistudio.google.com/) šalje se isključivo preko `x-goog-api-key` zaglavlja.
- **OpenAI / Ollama / Local Server** *(Vision podržan na kompatibilnim modelima)*:
  - Podrazumevano za Ollama: `http://localhost:11434/v1` i `gemma2:latest` (LM Studio `1234`, vLLM `8000`, OpenAI `https://api.openai.com/v1`).
  - Za Ollama iz ekstenzije podesite CORS promenljivu okruženja: `OLLAMA_ORIGINS="chrome-extension://*"` (ili `*`).
  - Za ne-localhost `http://` servere ekstenzija traži runtime dozvolu putem `chrome.permissions.request` direktno pri kliku na čuvanje/test.
- **Hugging Face Inference API:** `https://router.huggingface.co/hf-inference/v1/chat/completions` (tekstualni režim).
- **Chrome Built-in AI:** Podrška za globalni `LanguageModel` API i stariji `window.ai.languageModel`.
- **Deterministički Offline mod:** Radi **100% lokalno bez ikakvih mrežnih poziva** — nikada ne šalje upite eksternim servisima kada je izabran.

---

## 6. Instalacija i korišćenje

1. Otvorite `chrome://extensions/` (ili `brave://extensions/`, `edge://extensions/`).
2. Uključite **Developer mode**.
3. Kliknite **Load unpacked** i izaberite folder:
   ```text
   /home/kizamladjanijebac/Downloads/new coworer/co-worker-main
   ```
4. Pritisnite `Ctrl + Shift + K` (ili kliknite ikonicu na toolbaru) da otvorite Side Panel.

---

## 7. Struktura projekta, bezbednost i testovi

```text
kiza-worker/
├── manifest.json                 # Manifest V3 (v4.0.0), dozvole i prečica
├── package.json                  # Zero-dependency ESM konfiguracija za node:test
├── icons/                        # PNG ikonice (16, 32, 48, 128px)
├── service-worker/
│   ├── sw.js                     # Lifecycle, context menu, poruke ka tabu
│   └── sw-helpers.js             # Klasifikacija tab grešaka, ekstrakcija, payload gradnja
├── side-panel/
│   ├── panel.html                # Pristupačan 4-tab interfejs
│   ├── panel.css                 # Svetla/tamna tema i tok-* syntax highlighting
│   ├── panel.js                  # Kontroler panela, streaming, workspace/sesije
│   ├── storage.js                # Šema v2, migracija v1->v2, CRUD i snapshot kvote
│   ├── memory.js                 # Memorija projekta, detekcija imena, sažimanje, diff
│   ├── models.js                 # 8 mentalnih modela + Coworker + PromptArchitect
│   ├── providers.js              # Gemini 4, OpenAI/Ollama, HF, Built-in AI, Offline
│   └── markdown.js               # XSS-bezbedan Markdown parser i CSS tokenizer
├── tests/                        # Automatizovani unit i wiring testovi (node:test)
├── docs/superpowers/             # Specifikacija dizajna i plan implementacije
└── README.md
```

### Bezbednost, CSP i dozvole

- **Zero-build i strogi CSP:** Nema eksternih CDN skripti, nema `eval()` / `new Function()`, nema inline `on*` atributa; sav Markdown i kod prolaze kroz `escapeHtml` sanitizaciju i strogu `http:`/`https:` proveru linkova.
- **Dozvole u `manifest.json`:**
  - Zadržane su `storage`, `sidePanel`, `activeTab`, `scripting`, `contextMenus`; uklonjena je neiskorišćena dozvola `alarms`.
  - **`tabs` dozvola namerno nije dodata** kako ekstenzija ne bi imala pasivan uvid u URL-ove tabova koje ne analizirate; greške pristupa internim stranicama ili neodobrenim `http://` domenima klasifikuju se tek prilikom eksplicitne akcije (`📄` / `📸`).
  - `host_permissions` (`https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`) omogućava rad sa zakačenim tabovima nakon promene aktivnog taba u Side Panelu i rad sa lokalnim AI serverima, dok se za ostale `http://*/*` adrese koristi `optional_host_permissions` uz eksplicitnu potvrdu korisnika.

### Pokretanje testova

Zahteva Node.js (>= 22, verifikovano na v24.19.0) bez instalacije ikakvih paketa:

```bash
npm test
# ili direktno:
node --test tests/*.test.mjs
```
