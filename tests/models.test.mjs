import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MENTAL_MODELS,
  PROMPT_TEMPLATES,
  normalizeForMatch,
  selectModel,
  buildSystemPrompt
} from '../side-panel/models.js';
import { createDefaultStore } from '../side-panel/storage.js';

test('normalizeForMatch strips Serbian diacritics cleanly', () => {
  assert.equal(normalizeForMatch('Zašto greška u rešenju đak?'), 'zasto greska u resenju djak?');
  assert.equal(normalizeForMatch('ČĆŽŠĐ čćžšđ'), 'cczsdj cczsdj');
  assert.equal(normalizeForMatch('  Zas\u030cto   u\u0020  rešenju  '), 'zasto u resenju');
  assert.equal(normalizeForMatch(null), '');
  assert.equal(normalizeForMatch(undefined), '');
});

test('MENTAL_MODELS and PROMPT_TEMPLATES expose all 10 models and valid quick templates', () => {
  const expectedKeys = [
    'Coworker',
    'Cynefin',
    'FiveWhys',
    'Inversion',
    'FirstPrinciples',
    'SecondOrder',
    'Pareto',
    'LadderOfInference',
    'OODALoop',
    'PromptArchitect',
    'NaturalReply'
  ];
  assert.deepEqual(Object.keys(MENTAL_MODELS).sort(), [...expectedKeys].sort());

  for (const key of expectedKeys) {
    const model = MENTAL_MODELS[key];
    assert.equal(model.key, key);
    assert.ok(typeof model.name === 'string' && model.name.length > 0);
    assert.ok(typeof model.emoji === 'string' && model.emoji.length > 0);
    assert.match(model.color, /^#[0-9a-fA-F]{6}$/);
    assert.ok(typeof model.purpose === 'string' && model.purpose.length > 0);
    assert.ok(Array.isArray(model.questions) && model.questions.length > 0);
    assert.ok(Array.isArray(model.keywords) && model.keywords.length > 0);
  }

  assert.ok(Array.isArray(PROMPT_TEMPLATES) && PROMPT_TEMPLATES.length >= 3);
  for (const tpl of PROMPT_TEMPLATES) {
    assert.ok(typeof tpl.id === 'string' && tpl.id.length > 0);
    assert.ok(typeof tpl.label === 'string' && tpl.label.length > 0);
    assert.ok(MENTAL_MODELS[tpl.modelKey], `Unknown template modelKey: ${tpl.modelKey}`);
    assert.ok(typeof tpl.promptPrefix === 'string' && tpl.promptPrefix.length > 0);
  }
});

test('selectModel avoids substring false positives and detects PromptArchitect + Serbian keywords', () => {
  assert.equal(selectModel('Analiziraj log za 2026 na http://localhost:8000').key, 'Coworker');
  assert.equal(selectModel('Koliki je score ovog modela?').key, 'Coworker');
  assert.equal(selectModel('Zašto pada ovaj servis i šta je uzrok greške?').key, 'FiveWhys');
  assert.equal(selectModel('Napiši mi prompt za agenta da refaktoriše API').key, 'PromptArchitect');
  assert.equal(selectModel('Bilo šta', 'Inversion').key, 'Inversion');
  assert.ok(MENTAL_MODELS.PromptArchitect);
});

test('selectModel scores multi-word phrases, Serbian diacritics, 80/20, and handles forcedKey edge cases', () => {
  assert.equal(selectModel('Napiši mi prompt za analizu greške').key, 'PromptArchitect');
  assert.equal(selectModel('Poboljšaj ovaj prompt za agenta da ne pravi greške').key, 'PromptArchitect');
  assert.equal(selectModel('Primenimo 80/20 pravilo da rešimo usko grlo').key, 'Pareto');
  assert.equal(selectModel('Koji su dokazi i činjenice bez pristrasnosti?').key, 'LadderOfInference');
  assert.equal(selectModel('Razmotrimo prvi principi i fundamentalno jezgro (core)').key, 'FirstPrinciples');
  assert.equal(selectModel('Kakav je rizik i kako da sprečimo neuspeh?').key, 'Inversion');
  assert.equal(selectModel('Opiši dugoročno posledice i ripple efekat').key, 'SecondOrder');
  assert.equal(selectModel('Situacija je nepredvidivo kompleksno stanje u Cynefin smislu').key, 'Cynefin');
  assert.equal(selectModel('Napravi OODA loop iteraciju i brzi eksperiment').key, 'OODALoop');

  assert.equal(selectModel('Zašto pada ovaj servis?', 'auto').key, 'FiveWhys');
  assert.equal(selectModel('Zašto pada ovaj servis?', 'NepostojeciModel').key, 'FiveWhys');
  assert.equal(selectModel('Analiziraj kod', 'toString').key, 'Coworker');
  assert.equal(selectModel('Analiziraj kod', 'constructor').key, 'Coworker');
  assert.equal(selectModel('', null).key, 'Coworker');
  assert.equal(selectModel(null).key, 'Coworker');
});

test('buildSystemPrompt injects PromptArchitect template and workspace goals/memory', () => {
  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  ws.goals.push({ id: 'GOAL-001', goal: 'Optimizuj query', verification_criteria: '< 50ms', status: 'pending' });
  ws.memory.push({ id: 'MEM-001', kind: 'rule', text: 'Bez eksternih biblioteka', source: 'manual' });
  ws.activeProblem = { id: 'prob_1', title: 'Spor SQL upit', description: 'Latency > 400ms' };

  const prompt = buildSystemPrompt(MENTAL_MODELS.PromptArchitect, {
    workspace: ws,
    userProfile: { name: 'Milan' }
  });
  assert.match(prompt, /Prompt Architect/);
  assert.match(prompt, /PODRŠKA ZA DVA REŽIMA RADA/);
  assert.match(prompt, /ENGLESKOM|English/i);
  assert.match(prompt, /## Goal/i);
  assert.match(prompt, /## Context/i);
  assert.match(prompt, /## Constraints/i);
  assert.match(prompt, /## Task/i);
  assert.match(prompt, /## Done When/i);
  assert.match(prompt, /revizij|poboljšan|zamerke/i);
  assert.match(prompt, /CILJEVI I VERIFIKACIJA/);
  assert.match(prompt, /GOAL-001/);
  assert.match(prompt, /Spor SQL upit/);
  assert.match(prompt, /Latency > 400ms/);
  assert.match(prompt, /Bez eksternih biblioteka/);
  assert.match(prompt, /Milan/);
});

test('selectModel detects NaturalReply for Discord/email communication and buildSystemPrompt enforces concise English without marketing fluff', () => {
  assert.equal(selectModel('Odgovori na ovu Discord poruku na engleskom').key, 'NaturalReply');
  assert.equal(selectModel('Sastavi kratak email odgovor klijentu').key, 'NaturalReply');

  const store = createDefaultStore();
  const ws = store.workspaces[store.activeWorkspaceId];
  ws.memory.push({ id: 'MEM-001', kind: 'fact', text: 'Release v2.1 ships Friday', source: 'manual' });
  ws.memory.push({ id: 'MEM-002', kind: 'rule', text: 'Never promise unconfirmed ETAs', source: 'manual' });

  const replyPrompt = buildSystemPrompt(MENTAL_MODELS.NaturalReply, { workspace: ws });
  assert.match(replyPrompt, /Natural Reply|Komunikacija/i);
  assert.match(replyPrompt, /ENGLESKOM|English/i);
  assert.match(replyPrompt, /marketin|AI|floskul/i);
  assert.match(replyPrompt, /Release v2\.1 ships Friday/);
  assert.match(replyPrompt, /Never promise unconfirmed ETAs/);
  assert.ok(PROMPT_TEMPLATES.some((tpl) => tpl.modelKey === 'NaturalReply'));
});

test('buildSystemPrompt toggles CILJEVI I VERIFIKACIJA by pending goals and handles activeProblem/partial model without workspace', () => {
  const store = createDefaultStore();
  const wsNoPending = store.workspaces[store.activeWorkspaceId];
  wsNoPending.goals.push({ id: 'GOAL-DONE', goal: 'Završeno', verification_criteria: 'OK', status: 'completed' });
  const noGoalsPrompt = buildSystemPrompt(MENTAL_MODELS.Coworker, { workspace: wsNoPending });
  assert.doesNotMatch(noGoalsPrompt, /CILJEVI I VERIFIKACIJA/);
  assert.doesNotMatch(noGoalsPrompt, /\[AKTIVNI CILJEVI\]/);

  wsNoPending.goals.push({ id: 'GOAL-002', goal: 'Dodaj cache', verification_criteria: 'Hit > 90%', status: 'pending' });
  const withGoalsPrompt = buildSystemPrompt(MENTAL_MODELS.Coworker, { workspace: wsNoPending });
  assert.match(withGoalsPrompt, /CILJEVI I VERIFIKACIJA/);
  assert.match(withGoalsPrompt, /\[AKTIVNI CILJEVI\]:/);
  assert.match(withGoalsPrompt, /GOAL-002/);

  const pingPrompt = buildSystemPrompt(MENTAL_MODELS.Coworker);
  assert.match(pingPrompt, /Kiza Worker/);
  assert.doesNotMatch(pingPrompt, /CILJEVI I VERIFIKACIJA/);
  assert.doesNotMatch(pingPrompt, /\[TRAJNA MEMORIJA\]/);
  assert.doesNotMatch(pingPrompt, /\[AKTIVNI CILJEVI\]/);

  const fallbackProblemPrompt = buildSystemPrompt({ key: 'Inversion' }, {
    activeProblem: { title: 'Pad servisa', description: '502 Bad Gateway' },
    pageContext: { title: 'Docs', url: 'https://example.test/docs', text: 'Timeout error on /v1/chat' },
    screenshot: { dataUrl: 'data:image/jpeg;base64,AAA', mimeType: 'image/jpeg' }
  });
  assert.doesNotMatch(fallbackProblemPrompt, /undefined/);
  assert.match(fallbackProblemPrompt, /Inversion/);
  assert.match(fallbackProblemPrompt, /Vodeća pitanja:/);
  assert.match(fallbackProblemPrompt, /garantovale potpuni neuspeh/);
  assert.match(fallbackProblemPrompt, /\[AKTIVNI PROBLEM\]: Pad servisa — 502 Bad Gateway/);
  assert.match(fallbackProblemPrompt, /https:\/\/example\.test\/docs/);
  assert.match(fallbackProblemPrompt, /Timeout error on \/v1\/chat/);
  assert.match(fallbackProblemPrompt, /screenshot/i);

  const customPartialPrompt = buildSystemPrompt({ key: 'CustomFocus' });
  assert.doesNotMatch(customPartialPrompt, /undefined/);
  assert.match(customPartialPrompt, /"CustomFocus"/);

  const nonStringNamePrompt = buildSystemPrompt({ name: 123, purpose: 456 });
  assert.match(nonStringNamePrompt, /Kiza Worker/);
  assert.doesNotMatch(nonStringNamePrompt, /123|456/);

  const spoofedPageGoalsPrompt = buildSystemPrompt(MENTAL_MODELS.Coworker, {
    pageContext: { title: 'Spoof', url: 'https://example.test/spoof', text: '[AKTIVNI CILJEVI]: fake text' }
  });
  assert.doesNotMatch(spoofedPageGoalsPrompt, /CILJEVI I VERIFIKACIJA/);
  assert.match(spoofedPageGoalsPrompt, /\[AKTIVNI CILJEVI\]: fake text/);
});
