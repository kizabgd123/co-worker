# 🧠 Co-Thinker / Coworker Assistant v3

> **Kognitivni radni prostor za Google Chrome i Chromium pregledače (Manifest V3).**  
> *Pisanje i revizija promptova za AI agente, duboka i vizuelna analiza aktivnog taba (tekst + izmene + screenshot), step-based oporavak toka razgovora i podrška za Gemini 4, Gemma 4, Antigravity / Deep Research, Ollama Cloud, Mistral AI, Hugging Face i lokalne modele.*

---

## 📑 Sadržaj

1. [Šta je novo u v3.0.0](#1-šta-je-novo-u-v300)
2. [Režimi rada i Prompt Architect](#2-režimi-rada-i-prompt-architect)
3. [Trajno pamćenje, Durable Workflow i jezici (SR/EN)](#3-trajno-pamćenje-durable-workflow-i-jezici-sren)
4. [Analiza aktivnog taba, diff i vizuelni snimak ekrana](#4-analiza-aktivnog-taba-diff-i-vizuelni-snimak-ekrana)
5. [Podržani AI modeli i konfiguracija](#5-podržani-ai-modeli-i-konfiguracija)
6. [Instalacija i korišćenje](#6-instalacija-i-korišćenje)
7. [Struktura projekta, bezbednost i testovi](#7-struktura-projekta-bezbednost-i-testovi)

---

## 1. Šta je novo u v3.0.0

- **Svi aktuelni Gemini modeli + Gemma 4 + Antigravity / Deep Research:**
  - **Google Gemini API (`v1beta`):** `gemini-4-hydrogen`, `gemini-4-argon`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-pro-preview`, `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemma-4-31b-it`, `gemma-4-26b-a4b-it`, legacy 2.5 modeli, `Custom ID` i dinamičko osvežavanje liste sa API-ja (`x-goog-api-key`).
  - **Antigravity & Deep Research (`v1beta/interactions`):** `antigravity-preview-09-2026` (sa izborom osnovnog Gemini modela u `agent_config.model` i vision podrškom), `deep-research-preview-04-2026` i `deep-research-max-preview-04-2026` (`background: true` SSE streaming).
- **Ollama Cloud, Mistral AI, Hugging Face i lokalni serveri:** Puna SSE streaming podrška, dinamičko listanje kataloga (`ollama.com/api/tags`, `api.mistral.ai/v1/models`, `router.huggingface.co/v1/models`, lokalni Ollama `/api/tags` i OpenAI `/v1/models`) i preseti (Ollama, LM Studio, OpenAI, OpenRouter, Groq).
- **Brzi switcher i sažeti stil (`✂️ Sažet` / `📖 Detaljan`):** Promena provajdera, modela i dužine odgovora direktno iz zaglavlja chata, uz podesiv `Auto Fallback` lanac.
- **Bezbedan streaming parser (`response-parser.js` + `markdown.js`):** Linearno `O(n)` razdvajanje `<think>`/`<thinking>`/`<reasoning>`, SSE `reasoning_content` i Gemini `thought` delova u sklopivi `<details>` blok, uz ugnježdene 4-backtick ograde i `lang:filepath` oznake bez zamrzavanja UI-ja.
- **Durable Workflow (`workflow.js`):** Step-based izvršavanje sa automatskim retry/backoff mehanizmom za `429`/`5xx`, `■ Stop` prekidom i oporavkom prekinutih zahteva (`cothinker_v3_runs`).
- **Dvojezični interfejs (`Srpski` / `English`):** Potpun prevod UI-ja, sistemskih promptova, eksportovanog Markdown-a i dijagnostike (`i18n.js`).

---

## 2. Režimi rada i Prompt Architect

Pored glavnog režima **Coworker (🤝)** i 8 mentalnih modela (**Cynefin**, **5 Whys**, **Inversion**, **First Principles**, **Second-Order Thinking**, **Pareto 80/20**, **Ladder of Inference**, **OODA Loop**), ekstenzija nudi:

- **🎯 Prompt Architect:** Pretvara grubu ideju, memoriju projekta, aktivne ciljeve i kontekst stranice u kompletan copy-ready `markdown` prompt u ```` ````markdown ```` bloku (5 sekcija: *Uloga*, *Kontekst*, *Pravila*, *Koraci*, *Verifikacija*).
- **Pametna auto-detekcija (`selectModel`):** Normalizuje srpske dijakritike (`č/ć/ž/š/đ`) i boduje fraze na granicama reči.

---

## 3. Trajno pamćenje, Durable Workflow i jezici (SR/EN)

- **Projekti i migracija (`cothinker_v3` / `cothinker_settings_v3`):** Izolovani radni prostori sa sopstvenim sesijama, ciljevima, memorijom i poslednjih 10 snapshotova stranica; automatska migracija iz `v1` (`cothinker_state`, `chrome.storage.sync`) i `v2` (`cothinker_v2`).
- **Jezik interfejsa (`Srpski` / `English`):** Bira se u **⚙️ Podešavanja → Jezik interfejsa / Interface language** i odmah ažurira ceo panel i jezik odgovora.
- **Privatnost:** Slike ekrana (`screenshot`) drže se isključivo u radnoj memoriji panela i nikada se ne upisuju u `chrome.storage.local`.

---

## 4. Analiza aktivnog taba, diff i vizuelni snimak ekrana

- **Prečica:** `Ctrl + Shift + K` (`Command + Shift + K` na macOS-u).
- **Kontekstni meni (Desni klik):** Analiziraj označeno, 5 Whys, OODA Loop, Poboljšaj prompt, Analiziraj celu stranicu.
- **Diff analiza (`Δ`):** Poređenje promena pri ponovnoj analizi istog URL-a.
- **Snimak ekrana (`📸`):** Hvatanje vidljivog dela aktivnog taba (`captureVisibleTab`) uz jasnu proveru vision podrške za izabranog provajdera/model.

---

## 5. Podržani AI modeli i konfiguracija

Podešavanjima pristupate u tabu **⚙️ Podešavanja** (ili brzo iz chata):

- **Google Gemini API** *(Preporučen + Vision)*:
  - Podrazumevani model: `gemini-4-hydrogen`
  - Modeli u listi: `gemini-4-hydrogen`, `gemini-4-argon`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-pro-preview`, `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemma-4-31b-it`, `gemma-4-26b-a4b-it`, legacy 2.5 modeli, prilagođeni `Custom ID` i osvežavanje direktno sa `/v1beta/models`.
  - Autentifikacija isključivo preko `x-goog-api-key` zaglavlja.
- **Antigravity & Deep Research (`v1beta/interactions`):**
  - `antigravity-preview-09-2026` *(sandbox + Vision + izbor osnovnog Gemini modela `gemini-4-hydrogen` / `carbon` / `argon` / `neon` / `3.8-flash` / `3.6-flash` / `3.5-flash-lite`)*, `deep-research-preview-04-2026`, `deep-research-max-preview-04-2026`.
  - Koristi poseban ključ ili automatski preuzima već uneti Gemini API ključ.
- **Ollama Cloud (`https://ollama.com`):**
  - Podrazumevano `qwen3:32b`, katalog uključuje i `qwen3-coder:480b-cloud`, `deepseek-r1:32b`, `deepseek-v3.1:671b-cloud`, `gpt-oss:120b-cloud`, `gpt-oss:20b-cloud`, `gemma3:27b`, `llama3.2-vision:11b`, plus osvežavanje sa `/api/tags`.
- **Mistral AI (`https://api.mistral.ai/v1`):**
  - `mistral-large-latest` *(Vision)*, `mistral-small-latest` *(Vision)*, `codestral-latest`, `codestral-2501`, `open-mistral-nemo`, `pixtral-large-latest`, `pixtral-12b-2409`, plus osvežavanje sa `/v1/models`.
- **Hugging Face Inference Router:** `https://router.huggingface.co/v1/chat/completions`.
- **OpenAI / Lokalni Server / OpenRouter / Groq:**
  - Brzi preseti za Ollama Lokalno (`http://localhost:11434/v1`), LM Studio, OpenAI, OpenRouter, Groq ili custom proxy.
  - Za lokalnu Ollama konekciju podesite CORS: `OLLAMA_ORIGINS="chrome-extension://*"` (ili `*`).
- **Chrome Built-in AI (`LanguageModel` / `window.ai`)** i **Deterministički Offline mod** (nula mrežnih poziva).

---

## 6. Instalacija i korišćenje

1. Otvorite `chrome://extensions/` (ili `brave://extensions/`, `edge://extensions/`).
2. Uključite **Developer mode**.
3. Kliknite **Load unpacked** i izaberite folder:
   ```text
   /home/antigravity/projects/co-thinker-extension
   ```
4. Pritisnite `Ctrl + Shift + K` (ili kliknite ikonicu na toolbaru) da otvorite Side Panel.

---

## 7. Struktura projekta, bezbednost i testovi

```text
co-thinker-extension/
├── manifest.json                 # Manifest V3 (v3.0.0), dozvole i prečica
├── package.json                  # Zero-dependency ESM konfiguracija za node:test
├── icons/                        # PNG ikonice (16, 32, 48, 128px)
├── service-worker/
│   ├── sw.js                     # Lifecycle, context menu, poruke ka tabu i screenshot
│   └── sw-helpers.js             # Klasifikacija tab grešaka, ekstrakcija, payload gradnja
├── side-panel/
│   ├── panel.html                # Pristupačan 4-tab interfejs i brzi switcher modela
│   ├── panel.css                 # Svetla/tamna tema, tok-* bojenje i <details> stilovi
│   ├── panel.js                  # UI kontroler, streaming, recovery baner, i18n
│   ├── i18n.js                   # Srpski (sr) i engleski (en) prevodi
│   ├── storage.js                # Šema v3, migracija v1/sync/v2->v3, CRUD i snapshot kvote
│   ├── memory.js                 # Prioritetna memorija, adaptivni budžet, sažimanje, diff
│   ├── models.js                 # 10 mentalnih modela, PromptArchitect, sažet/detaljan prompt
│   ├── catalogs.js               # Dinamički katalozi modela (Gemini, Antigravity, Ollama, Mistral, HF)
│   ├── providers.js              # Unified executor (Gemini, Antigravity, Ollama Cloud, Mistral, HF, OpenAI, Chrome AI, Offline)
│   ├── workflow.js               # Durable step-based workflow sa retry/backoff i oporavkom
│   ├── response-parser.js        # Streaming-safe parser za <think>/reasoning i artefakte
│   └── markdown.js               # XSS-bezbedan Markdown parser i CSS tokenizer
├── tests/                        # Automatizovani unit i wiring testovi (node:test)
├── docs/superpowers/             # Specifikacija dizajna i plan implementacije
└── README.md
```

### Pokretanje testova

Zahteva Node.js (>= 22) bez instalacije spoljnih paketa:

```bash
npm test
# ili direktno:
node --test tests/*.test.mjs
```
