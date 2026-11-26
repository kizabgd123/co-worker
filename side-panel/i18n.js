/**
 * Co-Thinker v3 — Internacionalizacija (i18n)
 * Podržani jezici: 'sr' (srpski, podrazumevano), 'en' (engleski)
 */

export const SUPPORTED_LANGS = ['sr', 'en'];
export const DEFAULT_LANG = 'sr';

export const STRINGS = {
  sr: {
    // Zaglavlje
    headerSubtitle: 'Coworker AI v3',
    btnInspectPage: 'Analiziraj aktivnu stranicu',
    btnThemeToggle: 'Tema (Auto / Svetla / Tamna)',
    btnExportMd: 'Izvezi razgovor (.md)',
    btnNewSessionHeader: 'Nova sesija u aktivnom projektu',

    // Traka radnih prostora
    selectWorkspaceLabel: 'Aktivni radni prostor',
    selectWorkspaceTitle: 'Izaberite projekat / radni prostor',
    btnNewWorkspace: 'Novi radni prostor',
    btnRenameWorkspace: 'Preimenuj radni prostor',
    btnDeleteWorkspace: 'Obriši radni prostor',
    workspaceNamePlaceholder: 'Naziv projekta...',
    btnSaveWorkspace: 'Sačuvaj',
    btnCancelWorkspace: 'Otkaži',
    deleteWorkspaceConfirm: 'Obrisati projekat i svu njegovu memoriju?',
    btnConfirmDeleteWorkspace: 'Sigurno',
    btnCancelDeleteWorkspace: 'Otkaži',

    // Traka sesija
    selectSessionLabel: 'Aktivna sesija',
    selectSessionTitle: 'Izaberite sesiju razgovora',
    btnNewSession: '+ Sesija',
    btnSummarizeSession: '✨ Sažmi',
    btnDeleteSession: 'Obriši sesiju',
    deleteSessionConfirm: 'Obrisati ovu sesiju razgovora?',
    btnConfirmDeleteSession: 'Sigurno',
    btnCancelDeleteSession: 'Otkaži',

    // Tabovi
    tabChat: '💬 Razgovor',
    tabMemory: '🧠 Memorija',
    tabGoals: '🎯 Ciljevi',
    tabSettings: '⚙️ Podešavanja',

    // Chat panel
    selectModeLabel: 'Režim / Mentalni model',
    selectModeTitle: 'Izaberite režim razmišljanja',
    modeAuto: '⚡ Auto (Pametno prepoznavanje)',
    modeCoworker: '🤝 Coworker (Glavni saradnik)',
    modePromptArchitect: '🎯 Prompt Architect (Prompt za agente)',
    modeFiveWhys: '🔍 5 Whys (Root Cause analiza)',
    modeFirstPrinciples: '⚗️ First Principles (Prvi principi)',
    modeInversion: '🔄 Inversion (Sprečavanje grešaka)',
    modePareto: '📊 Pareto (80/20 Poluga)',
    modeOODALoop: '⚡ OODA Loop (Brza akcija)',
    modeCynefin: '🗺️ Cynefin (Kompleksnost)',
    modeSecondOrder: '🌊 Second-Order (Posledice)',
    modeLadderOfInference: '🪜 Ladder of Inference (Činjenice)',
    toggleConciseTitle: 'Sažet / Detaljan stil odgovora',
    quickSelectProviderTitle: 'Brzi izbor AI provajdera',
    quickSelectModelTitle: 'Brzi izbor modela',
    quickProviderLocal: '🖥️ Lokalni / OpenAI',
    contextBannerTitle: 'Kontekst stranice zakačen',
    btnRemoveContext: 'Ukloni kontekst stranice',
    btnGrantTabPermission: 'Dozvoli pristup',
    btnDismissTabError: 'Zatvori obaveštenje',
    btnUndoAutoMemory: 'Poništi',
    btnDismissAutoMemory: 'Zatvori obaveštenje',
    btnShowOfflineFallback: 'Prikaži offline smernice',
    btnDismissApiError: 'Zatvori grešku',
    thinkingText: 'Coworker razmišlja',
    screenshotLabel: '📸 Snimak za sledeću poruku',
    screenshotVisionWarning: 'Izabrani provajder ne podržava slike — biće poslat samo tekst.',
    btnRemoveScreenshot: 'Ukloni snimak',
    inputPlaceholder: 'Postavite pitanje, opišite zadatak za agenta ili zakačite stranicu/ekran…',
    btnSendLabel: 'Pošalji poruku',
    btnStopLabel: 'Zaustavi generisanje',
    btnAttachTab: 'Uvezi kontekst aktivnog taba',
    btnCaptureScreenshot: 'Snimi vidljivi ekran taba',

    // Recovery banner
    recoveryBannerText: 'Pronađen je nedovršeni zahtev. Da li ga obnoviti?',
    btnRecoveryResume: 'Obnovi',
    btnRecoveryDiscard: 'Odbaci',

    // Memory panel
    sectionProfile: 'Profil i aktivni problem',
    labelUserName: 'Vaše ime',
    placeholderUserName: 'Kako da vam se obraćam?',
    btnSaveUserName: 'Sačuvaj',
    labelActiveProblem: 'Aktivni problem projekta',
    placeholderProblemTitle: 'Kratak naslov problema ili zadatka',
    placeholderProblemDesc: 'Detalji, ograničenja ili kontekst koji važi za sve sesije u ovom projektu...',
    btnSaveActiveProblem: 'Sačuvaj problem',
    btnClearActiveProblem: 'Očisti',
    sectionSummary: 'Sažetak starijih poruka sesije',
    btnMemorySummarizeAi: '✨ Sažmi AI-jem',
    noSummaryText: 'Nema starijih poruka za sažimanje (pokreće se automatski nakon 12 poruka).',
    sectionMemory: 'Trajna memorija projekta',
    btnAddMemory: '+ Dodaj stavku',
    filterAll: 'Sve',
    filterRules: 'Pravila',
    filterDecisions: 'Odluke',
    filterPreferences: 'Preferencije',
    filterFacts: 'Činjenice',
    labelMemoryKind: 'Kategorija',
    optionRule: 'Pravilo (Rule)',
    optionDecision: 'Odluka (Decision)',
    optionPreference: 'Preferencija (Preference)',
    optionFact: 'Činjenica (Fact)',
    labelMemoryText: 'Sadržaj stavke',
    placeholderMemoryText: 'Npr. Uvek piši testove u node:test bez spoljnih biblioteka...',
    btnSaveMemory: 'Sačuvaj stavku',
    btnCancelMemory: 'Otkaži',
    memoryEmpty: 'Memorija ovog projekta je trenutno prazna. Dodajte pravila, odluke ili činjenice koje model uvek treba da poštuje.',

    // Goals panel
    goalsTitle: 'Aktivni ciljevi i zadaci',
    goalsHint: 'Aktivni ciljevi se automatski šalju modelu u svakom upitu.',
    btnAddGoal: '+ Novi cilj',
    labelGoalText: 'Cilj / Zadatak',
    placeholderGoalText: 'Šta želite da postignete?',
    labelGoalCriteria: 'Kriterijum uspeha (Verification criteria)',
    placeholderGoalCriteria: 'Kako ćete znati da je zadatak uspešno završen?',
    btnSaveGoal: 'Sačuvaj cilj',
    btnCancelGoal: 'Otkaži',
    goalsEmpty: 'Trenutno nema unetih ciljeva. Dodajte cilj kako biste pratili napredak.',

    // Settings panel
    settingsTitle: 'Konfiguracija i performanse AI modela',
    settingsSubtitle: 'Izaberite provajdera, temu i pravila memorije',
    labelTheme: 'Tema prikaza',
    optionThemeAuto: 'Automatska (prati sistem)',
    optionThemeLight: 'Svetla tema',
    optionThemeDark: 'Tamna tema',
    labelLanguage: 'Jezik interfejsa',
    optionLangSr: 'Srpski',
    optionLangEn: 'English',
    labelResponseStyle: 'Stil odgovora',
    optionStyleConcise: '✂️ Sažet (Kratko i jasno)',
    optionStyleDetailed: '📖 Detaljan (Duboka analiza)',
    labelAutoMemory: 'Automatski izdvajaj eksplicitne direktive („Zapamti: …", „Odluka: …") u memoriju projekta',
    labelProvider: 'AI Provajder',
    optionProviderAuto: '⚡ Auto Fallback (Gemini → Ollama Cloud → Mistral → Offline)',
    optionProviderGemini: 'Google Gemini API (Preporučen + Vision)',
    optionProviderAntigravity: '🤖 Antigravity Agent (Google AI Preview)',
    optionProviderOllama: 'Ollama Cloud (ollama.com)',
    optionProviderOpenai: 'OpenAI / Lokalni Server (Ollama lokalno, LM Studio, Colab)',
    optionProviderMistral: 'Mistral AI',
    optionProviderHuggingface: 'Hugging Face Inference API',
    optionProviderWindowAi: 'Chrome Built-in AI (Prompt API)',
    optionProviderDeterministic: 'Deterministički Offline mod',
    hintAutoFallback: 'U Auto modu Co-Thinker pokušava konfigurisane provajdere redom (Gemini → Ollama Cloud → Mistral → Hugging Face → OpenAI/Lokalni → Chrome AI → Offline).',

    // Gemini group
    labelGeminiKey: 'Gemini API Ključ',
    hintGeminiKey: 'Ključ se šalje isključivo preko x-goog-api-key zaglavlja.',
    labelGeminiModel: 'Gemini Model',
    btnRefreshModels: '↻ Osveži listu',
    optionGeminiCustom: 'Prilagođeni model (Custom ID)…',
    labelGeminiCustomModel: 'Prilagođeni Gemini Model ID',
    placeholderGeminiCustomModel: 'npr. gemini-4-hydrogen',

    // Antigravity group
    labelAntigravityKey: 'Gemini API Ključ (za Antigravity — opciono ako je već unet iznad)',
    hintAntigravityKey: 'Možete ostaviti prazno ako ste već uneli Gemini API ključ. Agenti koriste Interactions API.',
    labelAntigravityModel: 'Antigravity / Deep Research Agent',
    labelAntigravityBaseModel: 'Osnovni Gemini model za Antigravity',
    hintAntigravityAgent: 'Antigravity koristi izolovani sandbox i alatke (Interactions API); Deep Research autonomno istražuje.',

    // Ollama Cloud group
    labelOllamaCloudKey: 'Ollama Cloud API Ključ',
    placeholderOllamaCloudKey: 'ollama_...',
    hintOllamaCloud: 'Registrujte se na ollama.com za API pristup.',
    labelOllamaCloudModel: 'Ollama Cloud Model',
    btnRefreshOllamaModels: '↻ Osveži listu',

    // OpenAI/Ollama local group
    labelOpenaiEndpoint: 'Server Endpoint URL',
    placeholderOpenaiEndpoint: 'http://localhost:11434/v1 ili https://api.openai.com/v1',
    hintOllamaLocal: 'Za lokalni Ollama server uključite CORS: OLLAMA_ORIGINS="chrome-extension://*".',
    labelOpenaiModel: 'Naziv modela',
    placeholderOpenaiModel: 'gemma2:latest, llama3, gpt-4o-mini...',
    labelOpenaiKey: 'API Ključ / Token (opciono za lokalni server)',
    placeholderOpenaiKey: 'sk-... ili ostavite prazno za Ollama',

    // Mistral group
    labelMistralKey: 'Mistral API Ključ',
    placeholderMistralKey: 'mst-...',
    labelMistralModel: 'Mistral Model',
    btnRefreshMistralModels: '↻ Osveži listu',

    // HuggingFace group
    labelHfModel: 'Hugging Face Model ID',
    placeholderHfModel: 'google/gemma-2-2b-it',
    labelHfToken: 'Hugging Face User Access Token',
    placeholderHfToken: 'hf_...',

    // Settings actions
    btnSaveSettings: 'Sačuvaj podešavanja',
    btnTestConnection: 'Testiraj konekciju',

    // Catalog status
    catalogLoading: 'Učitavam modele...',
    catalogError: 'Greška pri učitavanju modela',
    catalogEmpty: 'Nema dostupnih modela',

    // Toast/status messages
    settingsSaved: 'Podešavanja sačuvana.',
    connectionOk: (model) => `✓ Konekcija uspešna — model: ${model}`,
    connectionFail: (msg) => `✗ Greška konekcije: ${msg}`,

    // System prompt language instruction
    systemPromptLangInstruction: 'Uvek odgovaraj na srpskom ili na jeziku korisnika.',
  },

  en: {
    // Header
    headerSubtitle: 'Coworker AI v3',
    btnInspectPage: 'Analyze active tab',
    btnThemeToggle: 'Theme (Auto / Light / Dark)',
    btnExportMd: 'Export conversation (.md)',
    btnNewSessionHeader: 'New session in active project',

    // Workspace bar
    selectWorkspaceLabel: 'Active workspace',
    selectWorkspaceTitle: 'Select project / workspace',
    btnNewWorkspace: 'New workspace',
    btnRenameWorkspace: 'Rename workspace',
    btnDeleteWorkspace: 'Delete workspace',
    workspaceNamePlaceholder: 'Project name...',
    btnSaveWorkspace: 'Save',
    btnCancelWorkspace: 'Cancel',
    deleteWorkspaceConfirm: 'Delete project and all its memory?',
    btnConfirmDeleteWorkspace: 'Confirm',
    btnCancelDeleteWorkspace: 'Cancel',

    // Session bar
    selectSessionLabel: 'Active session',
    selectSessionTitle: 'Select conversation session',
    btnNewSession: '+ Session',
    btnSummarizeSession: '✨ Summarize',
    btnDeleteSession: 'Delete session',
    deleteSessionConfirm: 'Delete this conversation session?',
    btnConfirmDeleteSession: 'Confirm',
    btnCancelDeleteSession: 'Cancel',

    // Tabs
    tabChat: '💬 Chat',
    tabMemory: '🧠 Memory',
    tabGoals: '🎯 Goals',
    tabSettings: '⚙️ Settings',

    // Chat panel
    selectModeLabel: 'Mode / Mental model',
    selectModeTitle: 'Select thinking mode',
    modeAuto: '⚡ Auto (Smart detection)',
    modeCoworker: '🤝 Coworker (Main assistant)',
    modePromptArchitect: '🎯 Prompt Architect (Agent prompts)',
    modeFiveWhys: '🔍 5 Whys (Root cause)',
    modeFirstPrinciples: '⚗️ First Principles',
    modeInversion: '🔄 Inversion (Failure prevention)',
    modePareto: '📊 Pareto (80/20 Leverage)',
    modeOODALoop: '⚡ OODA Loop (Rapid action)',
    modeCynefin: '🗺️ Cynefin (Complexity)',
    modeSecondOrder: '🌊 Second-Order (Consequences)',
    modeLadderOfInference: '🪜 Ladder of Inference (Facts)',
    toggleConciseTitle: 'Concise / Detailed response style',
    quickSelectProviderTitle: 'Quick AI provider switcher',
    quickSelectModelTitle: 'Quick model switcher',
    quickProviderLocal: '🖥️ Local / OpenAI',
    contextBannerTitle: 'Page context attached',
    btnRemoveContext: 'Remove page context',
    btnGrantTabPermission: 'Grant access',
    btnDismissTabError: 'Dismiss',
    btnUndoAutoMemory: 'Undo',
    btnDismissAutoMemory: 'Dismiss',
    btnShowOfflineFallback: 'Show offline guidance',
    btnDismissApiError: 'Dismiss',
    thinkingText: 'Coworker is thinking',
    screenshotLabel: '📸 Screenshot for next message',
    screenshotVisionWarning: 'Selected provider does not support images — only text will be sent.',
    btnRemoveScreenshot: 'Remove screenshot',
    inputPlaceholder: 'Ask a question, describe a task, or attach a page/screenshot…',
    btnSendLabel: 'Send message',
    btnStopLabel: 'Stop generation',
    btnAttachTab: 'Attach active tab context',
    btnCaptureScreenshot: 'Capture visible screen',

    // Recovery banner
    recoveryBannerText: 'An interrupted request was found. Resume it?',
    btnRecoveryResume: 'Resume',
    btnRecoveryDiscard: 'Discard',

    // Memory panel
    sectionProfile: 'Profile & active problem',
    labelUserName: 'Your name',
    placeholderUserName: 'What should I call you?',
    btnSaveUserName: 'Save',
    labelActiveProblem: 'Active project problem',
    placeholderProblemTitle: 'Short problem or task title',
    placeholderProblemDesc: 'Details, constraints or context that applies to all sessions in this project...',
    btnSaveActiveProblem: 'Save problem',
    btnClearActiveProblem: 'Clear',
    sectionSummary: 'Older message summary',
    btnMemorySummarizeAi: '✨ Summarize with AI',
    noSummaryText: 'No older messages to summarize (auto-runs after 12 messages).',
    sectionMemory: 'Project persistent memory',
    btnAddMemory: '+ Add item',
    filterAll: 'All',
    filterRules: 'Rules',
    filterDecisions: 'Decisions',
    filterPreferences: 'Preferences',
    filterFacts: 'Facts',
    labelMemoryKind: 'Category',
    optionRule: 'Rule',
    optionDecision: 'Decision',
    optionPreference: 'Preference',
    optionFact: 'Fact',
    labelMemoryText: 'Item content',
    placeholderMemoryText: 'E.g. Always write tests with node:test without external libraries...',
    btnSaveMemory: 'Save item',
    btnCancelMemory: 'Cancel',
    memoryEmpty: 'Project memory is empty. Add rules, decisions, or facts the model should always follow.',

    // Goals panel
    goalsTitle: 'Active goals & tasks',
    goalsHint: 'Active goals are automatically sent to the model with every query.',
    btnAddGoal: '+ New goal',
    labelGoalText: 'Goal / Task',
    placeholderGoalText: 'What do you want to achieve?',
    labelGoalCriteria: 'Success criterion (Verification criteria)',
    placeholderGoalCriteria: 'How will you know the task is complete?',
    btnSaveGoal: 'Save goal',
    btnCancelGoal: 'Cancel',
    goalsEmpty: 'No goals yet. Add a goal to track your progress.',

    // Settings panel
    settingsTitle: 'AI Model Configuration & Performance',
    settingsSubtitle: 'Choose provider, theme, and memory rules',
    labelTheme: 'Display theme',
    optionThemeAuto: 'Automatic (follows system)',
    optionThemeLight: 'Light theme',
    optionThemeDark: 'Dark theme',
    labelLanguage: 'Interface language',
    optionLangSr: 'Srpski',
    optionLangEn: 'English',
    labelResponseStyle: 'Response style',
    optionStyleConcise: '✂️ Concise (Short & direct)',
    optionStyleDetailed: '📖 Detailed (Deep analysis)',
    labelAutoMemory: 'Auto-extract explicit directives ("Remember: …", "Decision: …") to project memory',
    labelProvider: 'AI Provider',
    optionProviderAuto: '⚡ Auto Fallback (Gemini → Ollama Cloud → Mistral → Offline)',
    optionProviderGemini: 'Google Gemini API (Recommended + Vision)',
    optionProviderAntigravity: '🤖 Antigravity Agent (Google AI Preview)',
    optionProviderOllama: 'Ollama Cloud (ollama.com)',
    optionProviderOpenai: 'OpenAI / Local Server (Ollama local, LM Studio, Colab)',
    optionProviderMistral: 'Mistral AI',
    optionProviderHuggingface: 'Hugging Face Inference API',
    optionProviderWindowAi: 'Chrome Built-in AI (Prompt API)',
    optionProviderDeterministic: 'Deterministic Offline mode',
    hintAutoFallback: 'In Auto mode, Co-Thinker tries configured providers in order (Gemini → Ollama Cloud → Mistral → Hugging Face → OpenAI/Local → Chrome AI → Offline).',

    // Gemini group
    labelGeminiKey: 'Gemini API Key',
    hintGeminiKey: 'Key is sent exclusively via the x-goog-api-key header.',
    labelGeminiModel: 'Gemini Model',
    btnRefreshModels: '↻ Refresh list',
    optionGeminiCustom: 'Custom model ID…',
    labelGeminiCustomModel: 'Custom Gemini Model ID',
    placeholderGeminiCustomModel: 'e.g. gemini-4-hydrogen',

    // Antigravity group
    labelAntigravityKey: 'Gemini API Key (for Antigravity — optional if already set above)',
    hintAntigravityKey: 'You can leave blank if your Gemini API key is set. Managed agents use the Interactions API.',
    labelAntigravityModel: 'Antigravity / Deep Research Agent',
    labelAntigravityBaseModel: 'Underlying Gemini model for Antigravity',
    hintAntigravityAgent: 'Antigravity runs in a hosted sandbox with tools (Interactions API); Deep Research runs multi-step web research.',

    // Ollama Cloud group
    labelOllamaCloudKey: 'Ollama Cloud API Key',
    placeholderOllamaCloudKey: 'ollama_...',
    hintOllamaCloud: 'Sign up at ollama.com for API access.',
    labelOllamaCloudModel: 'Ollama Cloud Model',
    btnRefreshOllamaModels: '↻ Refresh list',

    // OpenAI/Ollama local group
    labelOpenaiEndpoint: 'Server Endpoint URL',
    placeholderOpenaiEndpoint: 'http://localhost:11434/v1 or https://api.openai.com/v1',
    hintOllamaLocal: 'For local Ollama server enable CORS: OLLAMA_ORIGINS="chrome-extension://*".',
    labelOpenaiModel: 'Model name',
    placeholderOpenaiModel: 'gemma2:latest, llama3, gpt-4o-mini...',
    labelOpenaiKey: 'API Key / Token (optional for local server)',
    placeholderOpenaiKey: 'sk-... or leave blank for Ollama',

    // Mistral group
    labelMistralKey: 'Mistral API Key',
    placeholderMistralKey: 'mst-...',
    labelMistralModel: 'Mistral Model',
    btnRefreshMistralModels: '↻ Refresh list',

    // HuggingFace group
    labelHfModel: 'Hugging Face Model ID',
    placeholderHfModel: 'google/gemma-2-2b-it',
    labelHfToken: 'Hugging Face User Access Token',
    placeholderHfToken: 'hf_...',

    // Settings actions
    btnSaveSettings: 'Save settings',
    btnTestConnection: 'Test connection',

    // Catalog status
    catalogLoading: 'Loading models...',
    catalogError: 'Error loading models',
    catalogEmpty: 'No available models',

    // Toast/status messages
    settingsSaved: 'Settings saved.',
    connectionOk: (model) => `✓ Connection successful — model: ${model}`,
    connectionFail: (msg) => `✗ Connection error: ${msg}`,

    // System prompt language instruction
    systemPromptLangInstruction: 'Always respond in English.',
  }
};

/**
 * Vraća string za dati ključ i jezik. Ako funkcija, poziva je sa args.
 * @param {string} lang - 'sr' | 'en'
 * @param {string} key - ključ stringa
 * @param {...any} args - opcioni argumenti za funkcije
 */
export function t(lang, key, ...args) {
  const resolvedLang = SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_LANG;
  const val = STRINGS[resolvedLang]?.[key] ?? STRINGS[DEFAULT_LANG]?.[key] ?? key;
  return typeof val === 'function' ? val(...args) : val;
}

/**
 * Vraća validiran jezik — 'sr' ili 'en', nikad null.
 * @param {any} raw
 * @returns {'sr'|'en'}
 */
export function resolveLang(raw) {
  return SUPPORTED_LANGS.includes(raw) ? raw : DEFAULT_LANG;
}
