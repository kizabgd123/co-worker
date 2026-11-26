/**
 * Co-Thinker v3 — Mentalni modeli, Prompt Architect (````markdown), konciznost, jezici (sr/en) i precizan selektor.
 */

import { buildWorkspaceContextBlock, getContextBudget } from './memory.js';
import { resolveLang } from './i18n.js';

export const MENTAL_MODELS = {
  Coworker: {
    key: 'Coworker',
    name: 'Coworker (Glavni saradnik)',
    emoji: '🤝',
    color: '#2563eb',
    purpose: 'Direktna operativna podrška, rešavanje zadataka, planiranje, pisanje koda i strukturiranje rešenja.',
    questions: [
      'Koji je neposredni cilj i šta želimo da postignemo u ovom koraku?',
      'Koji je najbrži i najpouzdaniji plan realizacije?'
    ],
    keywords: [
      'coworker', 'saradnik', 'pomozi', 'pomoc', 'napisi', 'kod', 'code', 'resenje',
      'posao', 'rad', 'task', 'zadatak', 'pomogni', 'kako da', 'objasni', 'napravi',
      'fix', 'refactor'
    ]
  },
  Cynefin: {
    key: 'Cynefin',
    name: 'Cynefin Framework',
    emoji: '🗺️',
    color: '#7c3aed',
    purpose: 'Kategorizacija konteksta problema — Simple, Complicated, Complex ili Chaotic.',
    questions: [
      'Da li je uzrok i posledica predvidiva (Complicated), emergentna (Complex) ili u haosu (Chaotic)?',
      'Treba li primeniti sense-analyze-respond (ekspertski pristup) ili probe-sense-respond (eksperiment)?'
    ],
    keywords: [
      'complex', 'kompleksno', 'chaos', 'haos', 'uncertain', 'neizvesno',
      'emergent', 'nepredvidivo', 'cynefin'
    ]
  },
  FiveWhys: {
    key: 'FiveWhys',
    name: '5 Whys Root Cause',
    emoji: '🔍',
    color: '#dc2626',
    purpose: 'Rekurzivno ispitivanje simptoma radi otkrivanja sistemskog osnovnog uzroka problema.',
    questions: [
      'Zašto se ova konkretna prepreka/greška dogodila upravo sada?',
      'Koji sistemski mehanizam je dozvolio da problem nastane neopaženo?'
    ],
    keywords: [
      'why', 'zasto', 'uzrok', 'kvar', 'fail', 'broken', 'error', 'greska',
      'problem', 'bag', 'bug', 'otkaz', '5whys', '5 whys', 'root cause'
    ]
  },
  Inversion: {
    key: 'Inversion',
    name: 'Inversion (Jacobi metod)',
    emoji: '🔄',
    color: '#b45309',
    purpose: 'Inverzija cilja: kako garantovati neuspeh — a zatim eliminisati te tačke otkaza.',
    questions: [
      'Koje akcije bi garantovale potpuni neuspeh u ovoj situaciji?',
      'Da li nas neki trenutni proces nesvesno vodi upravo ka tim rizicima?'
    ],
    keywords: [
      'risk', 'rizik', 'katastrofa', 'izbegni', 'greske', 'opasnost',
      'prevent', 'failure', 'neuspeh', 'inversion', 'inverzija'
    ]
  },
  FirstPrinciples: {
    key: 'FirstPrinciples',
    name: 'First Principles (Prvi principi)',
    emoji: '⚗️',
    color: '#0369a1',
    purpose: 'Rastavljanje problema na fundamentalne istine, bez pretpostavki i analogija.',
    questions: [
      'Koje su neoborive, fundamentalne činjenice ove situacije?',
      'Koji delovi našeg pristupa su samo nasleđene navike umesto stvarnih ograničenja?'
    ],
    keywords: [
      'pretpostavka', 'fundamentalno', 'osnova', 'fizika', 'matematika', 'core',
      'principle', 'istina', 'first principles', 'prvi principi'
    ]
  },
  SecondOrder: {
    key: 'SecondOrder',
    name: 'Second-Order Thinking',
    emoji: '🌊',
    color: '#0f766e',
    purpose: 'Analiza sekundarnih efekata i dugoročnih lančanih posledica.',
    questions: [
      'I šta se dešava nakon toga? Kako će sistem reagovati za 3–6 meseci?',
      'Koje neočigledne troškove ili zavisnosti stvara ovo rešenje?'
    ],
    keywords: [
      'buducnost', 'uticaj', 'posledice', 'lanac', 'efekat', 'ripple',
      'dugorocno', 'second-order', 'second order'
    ]
  },
  Pareto: {
    key: 'Pareto',
    name: 'Pareto Princip (80/20 Leverage)',
    emoji: '📊',
    color: '#15803d',
    purpose: 'Identifikacija 20% uzroka koji donose 80% rezultata ili uskih grla.',
    questions: [
      'Koji 1–2 faktora stvaraju najveći deo problema ili vrednosti?',
      'Koje usko grlo treba optimizovati za nesrazmerno veliki napredak?'
    ],
    keywords: [
      'bottleneck', 'usko grlo', 'prioritet', 'fokus', '80/20',
      'leverage', 'poluga', 'pareto', 'optimizuj'
    ]
  },
  LadderOfInference: {
    key: 'LadderOfInference',
    name: 'Ladder of Inference',
    emoji: '🪜',
    color: '#7c3aed',
    purpose: 'Razdvajanje sirovih činjenica od ličnih interpretacija, pretpostavki i uverenja.',
    questions: [
      'Koji su stvarni, proverljivi podaci, a šta je naša interpretacija ili projekcija?',
      'Gde su naše pristrasnosti preskočile korake u zaključivanju?'
    ],
    keywords: [
      'bias', 'pristrasnost', 'interpretacija', 'uverenje', 'dokaz',
      'podaci', 'cinjenice', 'inference', 'lestvica'
    ]
  },
  OODALoop: {
    key: 'OODALoop',
    name: 'OODA Loop',
    emoji: '⚡',
    color: '#1d4ed8',
    purpose: 'Brzi ciklusi: Posmatraj–Orijentiši se–Odluči–Deluj (Observe–Orient–Decide–Act).',
    questions: [
      'Koji je najbrži povratni signal koji možemo da pratimo?',
      'Koji je najmanji odlučan korak koji možemo preduzeti odmah za testiranje?'
    ],
    keywords: [
      'brzo', 'iteracija', 'test', 'eksperiment', 'akcija',
      'odluka', 'loop', 'ooda', 'deluj'
    ]
  },
  PromptArchitect: {
    key: 'PromptArchitect',
    name: 'Prompt Architect',
    emoji: '🎯',
    color: '#0891b2',
    purpose: 'Konstruisanje, strukturisanje i revizija preciznih, copy-ready promptova za AI agente i kompleksne zadatke.',
    questions: [
      'Koja je tačna uloga agenta, kontekst projekta i ograničenja koja ne sme prekršiti?',
      'Koji su konkretni koraci izvršenja i merljivi kriterijumi verifikacije (Definition of Done)?'
    ],
    keywords: [
      'prompt architect', 'prompt za agenta', 'napisi prompt', 'sastavi prompt',
      'napravi prompt', 'poboljsaj prompt', 'poboljsaj ovaj prompt', 'pretvori u prompt',
      'revidiraj prompt', 'revizija prompta', 'system prompt', 'sistemski prompt',
      'swarm zadatak', 'instrukcija za agenta', 'instrukcije za agenta', 'spec za agenta',
      'prompt engineering', 'write a prompt', 'improve prompt', 'improve this prompt',
      'agent prompt', 'prompt for agent', 'prompt', 'prompta', 'promptu'
    ]
  }
};

export const PROMPT_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'agent-prompt',
    label: '🎯 Napravi prompt za agenta',
    modelKey: 'PromptArchitect',
    promptPrefix: 'Sastavi strukturisan, copy-ready prompt za AI agenta za sledeći zadatak:\n'
  }),
  Object.freeze({
    id: 'analyze-context',
    label: '🔍 Analiziraj šta se dešava',
    modelKey: 'Coworker',
    promptPrefix: 'Analiziraj šta se trenutno dešava na osnovu priloženog konteksta i predloži konkretne sledeće korake:\n'
  }),
  Object.freeze({
    id: 'improve-prompt',
    label: '🔧 Poboljšaj ovaj prompt',
    modelKey: 'PromptArchitect',
    promptPrefix: 'Analiziraj sledeći nacrt prompta, navedi konkretne zamerke i napiši poboljšanu copy-ready verziju:\n'
  })
]);

const PROMPT_TEMPLATES_EN = Object.freeze([
  Object.freeze({
    id: 'agent-prompt',
    label: '🎯 Build agent prompt',
    modelKey: 'PromptArchitect',
    promptPrefix: 'Write a structured, copy-ready AI agent prompt for the following task:\n'
  }),
  Object.freeze({
    id: 'analyze-context',
    label: '🔍 Analyze current page',
    modelKey: 'Coworker',
    promptPrefix: 'Analyze what is happening based on the attached context and propose concrete next steps:\n'
  }),
  Object.freeze({
    id: 'improve-prompt',
    label: '🔧 Improve this prompt',
    modelKey: 'PromptArchitect',
    promptPrefix: 'Review the draft prompt below, list concrete weaknesses, and write an improved copy-ready version:\n'
  })
]);

/**
 * Vraća brze šablone za izabrani jezik ('sr' | 'en').
 */
export function getPromptTemplates(lang = 'sr') {
  return resolveLang(lang) === 'en' ? PROMPT_TEMPLATES_EN : PROMPT_TEMPLATES;
}

/**
 * Normalizuje tekst za podudaranje: mala slova, uklanjanje srpskih dijakritika (č, ć, ž, š, đ -> dj)
 * i sažimanje belina uz očuvanje interpunkcije.
 */
export function normalizeForMatch(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/đ/g, 'dj')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HIGH_SIGNAL_PROMPT_KEYWORDS = new Set(['prompt', 'prompta', 'promptu']);

function buildKeywordMatcher(keyword, modelKey) {
  const norm = normalizeForMatch(keyword);
  if (!norm) return null;

  const escaped = escapeRegex(norm).replace(/ /g, '\\s+');
  const startBoundary = /^\w/.test(norm) ? '\\b' : '(?:^|(?<=\\s))';
  const endBoundary = /\w$/.test(norm) ? '\\b' : '(?=$|\\s)';
  const baseWeight = norm.split(' ').length;
  const weight = modelKey === 'PromptArchitect' && HIGH_SIGNAL_PROMPT_KEYWORDS.has(norm)
    ? Math.max(2, baseWeight)
    : baseWeight;

  return {
    regex: new RegExp(`${startBoundary}${escaped}${endBoundary}`),
    weight
  };
}

const SPECIFIC_MODEL_MATCHERS = Object.entries(MENTAL_MODELS)
  .filter(([key]) => key !== 'Coworker')
  .map(([key, model]) => ({
    key,
    matchers: model.keywords.map((kw) => buildKeywordMatcher(kw, key)).filter(Boolean)
  }));

/**
 * Bira najprikladniji mentalni model na osnovu eksplicitnog izbora ili bodovanja granica reči i fraza.
 */
export function selectModel(text, forcedKey = null) {
  if (typeof forcedKey === 'string' && Object.hasOwn(MENTAL_MODELS, forcedKey)) {
    return { key: forcedKey, ...MENTAL_MODELS[forcedKey] };
  }

  const normalized = normalizeForMatch(text);
  if (normalized) {
    let bestKey = null;
    let bestScore = 0;

    for (const entry of SPECIFIC_MODEL_MATCHERS) {
      let score = 0;
      for (const matcher of entry.matchers) {
        if (matcher.regex.test(normalized)) {
          score += matcher.weight;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestKey = entry.key;
      }
    }

    if (bestKey) {
      return { key: bestKey, ...MENTAL_MODELS[bestKey] };
    }
  }

  return { key: 'Coworker', ...MENTAL_MODELS.Coworker };
}

function buildModeRule(model, modelName, { responseStyle = 'concise', lang = 'sr' } = {}) {
  const isEn = lang === 'en';
  const isConcise = responseStyle !== 'detailed';

  if (model.key === 'Coworker' || (!model.key && modelName.includes('Coworker'))) {
    if (isEn) {
      return isConcise
        ? '2. STYLE (Concise Coworker): Give direct solutions, clear code or 3-6 crisp bullet points without intros or filler.'
        : '2. STYLE (Detailed Coworker): Provide thorough technical analysis, structured steps, edge cases, and clean code.';
    }
    return isConcise
      ? '2. STIL (Sažet Coworker): Daj direktno rešenje, jasan kod ili 3–6 sažetih teza bez uvoda i suvišnih fraza.'
      : '2. STIL (Detaljan Coworker): Konkretan, temeljan i praktičan pristup sa dubokom analizom, koracima i jasnim kodom.';
  }

  if (model.key === 'PromptArchitect') {
    if (isEn) {
      return [
        '2. PROMPT ARCHITECT — TWO MODES (PODRŠKA ZA DVA REŽIMA RADA):',
        '   a) Generate agent prompt: 1-2 line intro + ONE copy-ready ````markdown block containing: ## Role & Goal, ## Context & Facts, ## Constraints & Rules, ## Steps / Task, ## Verification Criteria (Definition of Done). Always wrap the outer prompt in four backticks (````markdown) if it contains inner ``` code fences.',
        '   b) Review / Improve prompt: list 2–4 concrete flaws/missing constraints first, then provide the improved copy-ready version in ONE ````markdown block.'
      ].join('\n');
    }
    return [
      '2. REŽIM PROMPT ARCHITECT — PODRŠKA ZA DVA REŽIMA RADA:',
      '   a) Generisanje prompta za agenta: 1–2 rečenice napomene + JEDAN copy-ready ````markdown blok (koristi 4 backtick-a spolja ako unutra ima ``` koda) sa sekcijama: ## Uloga i cilj, ## Kontekst i činjenice, ## Ograničenja i pravila (obavezno ugradi `rule` stavke iz memorije), ## Koraci / Zadatak, ## Kriterijumi verifikacije (Definition of Done).',
      '   b) Revizija / Poboljšanje prompta: prvo navedi 2–4 konkretne zamerke (nejasnoće, nedostajuća ograničenja, nedostatak kriterijuma verifikacije), pa kompletnu poboljšanu verziju u jednom ````markdown bloku.'
    ].join('\n');
  }

  const questionsHint = Array.isArray(model.questions) && model.questions.length > 0
    ? (isEn ? ` Guiding questions: ${model.questions.join(' | ')}` : ` Vodeća pitanja: ${model.questions.join(' | ')}`)
    : '';
  return isEn
    ? `2. MODEL LENS: Apply "${modelName}" to expose hidden assumptions, leverage points, or risks.${questionsHint}`
    : `2. PRIMENA MODELA: Primeni suštinu okvira "${modelName}" da rasvetliš skrivene pretpostavke, tačke poluge ili rizike.${questionsHint}`;
}

/**
 * Gradi sažet sistemski prompt (Context Engineering redosled: uloga -> pravila -> memorija/ciljevi -> nepoverljiv kontekst stranice na kraju).
 */
export function buildSystemPrompt(model, context = {}) {
  const activeModel = model && typeof model === 'object' ? model : MENTAL_MODELS.Coworker;
  const knownModel = typeof activeModel.key === 'string' && Object.hasOwn(MENTAL_MODELS, activeModel.key)
    ? MENTAL_MODELS[activeModel.key]
    : null;
  const mergedModel = knownModel ? { ...knownModel, ...activeModel } : activeModel;
  const modelName = typeof mergedModel.name === 'string' && mergedModel.name.trim()
    ? mergedModel.name.trim()
    : (typeof mergedModel.key === 'string' && mergedModel.key.trim()
      ? mergedModel.key.trim()
      : MENTAL_MODELS.Coworker.name);
  const rawPurpose = typeof mergedModel.purpose === 'string' && mergedModel.purpose.trim()
    ? mergedModel.purpose.trim()
    : MENTAL_MODELS.Coworker.purpose;
  const modelPurpose = rawPurpose.replace(/\.+$/, '');
  const safeContext = context && typeof context === 'object' ? context : {};

  const lang = resolveLang(safeContext.lang);
  const responseStyle = safeContext.responseStyle === 'detailed' ? 'detailed' : 'concise';
  const budget = getContextBudget(safeContext.provider, responseStyle, safeContext.endpoint);

  const workspaceArg = safeContext.workspace
    || (safeContext.activeProblem ? { activeProblem: safeContext.activeProblem } : null);

  const contextBlock = buildWorkspaceContextBlock({
    workspace: workspaceArg,
    userProfile: safeContext.userProfile || null,
    pageContext: safeContext.pageContext || null,
    pageDiff: safeContext.pageDiff || null,
    hasScreenshot: Boolean(safeContext.hasScreenshot || safeContext.screenshot),
    sessionSummary: safeContext.sessionSummary || null,
    maxMemoryChars: Number.isFinite(safeContext.maxMemoryChars) ? safeContext.maxMemoryChars : budget.maxMemoryChars,
    maxPageChars: Number.isFinite(safeContext.maxPageChars) ? safeContext.maxPageChars : budget.maxPageChars,
    lang
  });

  const hasActiveGoals = Array.isArray(workspaceArg?.goals) && workspaceArg.goals.some((g) => g && g.status === 'pending');

  const rules = lang === 'en'
    ? [
        '1. LANGUAGE: Always respond in natural English (unless the user explicitly writes in another language).',
        buildModeRule(mergedModel, modelName, { responseStyle, lang })
      ]
    : [
        '1. JEZIK: Odgovaraj na srpskom (ili na jeziku kojim se korisnik obratio).',
        buildModeRule(mergedModel, modelName, { responseStyle, lang })
      ];

  let nextRuleNum = 3;
  if (hasActiveGoals) {
    rules.push(lang === 'en'
      ? `${nextRuleNum++}. GOALS & VERIFICATION: Align your solution with active pending goals and their verification criteria.`
      : `${nextRuleNum++}. CILJEVI I VERIFIKACIJA: Uskladi rešenje sa aktivnim ciljevima i njihovim kriterijumima verifikacije.`);
  }
  rules.push(lang === 'en'
    ? `${nextRuleNum++}. GROUNDING & ACTION: Never invent files or APIs; end with a verifiable next step.`
    : `${nextRuleNum++}. TAČNOST I AKCIJA: Ne izmišljaj fajlove ni API-je; ponudi konkretan, proverljiv sledeći korak.`);
  rules.push(lang === 'en'
    ? `${nextRuleNum}. FORMAT: Clean Markdown (${responseStyle === 'concise' ? 'concise, high-signal' : 'structured depth'}).`
    : `${nextRuleNum}. FORMAT: Pregledan Markdown (${responseStyle === 'concise' ? 'sažeto i jasno' : 'detaljna razrada'}).`);

  const intro = lang === 'en'
    ? `You are "Co-Thinker" / "Coworker", a crisp AI engineering & thinking partner.\nActive thinking lens: ${modelName} — ${modelPurpose}.`
    : `Ti si "Coworker" / "Co-Thinker", precizan AI saradnik za analizu, kod, debagovanje i promptove.\nAktivni okvir razmišljanja: ${modelName} — ${modelPurpose}.`;

  const instructions = [
    intro,
    '',
    lang === 'en' ? 'RESPONSE RULES:' : 'PRAVILA ZA ODGOVOR:',
    ...rules
  ];

  if (contextBlock) {
    instructions.push('', contextBlock);
  }

  return instructions.join('\n');
}
