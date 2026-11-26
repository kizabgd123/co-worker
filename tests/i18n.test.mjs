import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STRINGS,
  SUPPORTED_LANGS,
  DEFAULT_LANG,
  t,
  resolveLang
} from '../side-panel/i18n.js';

test('i18n exports sr and en for all required keys', () => {
  const requiredKeys = [
    'headerSubtitle', 'btnSaveSettings', 'btnTestConnection',
    'labelLanguage', 'optionLangSr', 'optionLangEn',
    'labelProvider', 'optionProviderGemini', 'optionProviderOllama',
    'optionProviderMistral', 'optionProviderHuggingface',
    'labelGeminiModel', 'btnRefreshModels', 'settingsSaved',
    'thinkingText', 'inputPlaceholder', 'recoveryBannerText',
    'systemPromptLangInstruction'
  ];

  for (const key of requiredKeys) {
    assert.ok(key in STRINGS.sr, `Missing sr key: ${key}`);
    assert.ok(key in STRINGS.en, `Missing en key: ${key}`);
    const srVal = STRINGS.sr[key];
    const enVal = STRINGS.en[key];
    assert.ok(
      typeof srVal === 'string' || typeof srVal === 'function',
      `sr.${key} must be string or function`
    );
    assert.ok(
      typeof enVal === 'string' || typeof enVal === 'function',
      `en.${key} must be string or function`
    );
  }
});

test('SUPPORTED_LANGS contains sr and en, DEFAULT_LANG is sr', () => {
  assert.ok(Array.isArray(SUPPORTED_LANGS));
  assert.ok(SUPPORTED_LANGS.includes('sr'));
  assert.ok(SUPPORTED_LANGS.includes('en'));
  assert.equal(DEFAULT_LANG, 'sr');
});

test('t() returns correct string for each language', () => {
  const srTitle = t('sr', 'settingsTitle');
  const enTitle = t('en', 'settingsTitle');
  assert.ok(typeof srTitle === 'string' && srTitle.length > 0);
  assert.ok(typeof enTitle === 'string' && enTitle.length > 0);
  // The strings should differ between languages
  assert.notEqual(srTitle, enTitle);
});

test('t() calls function values with args (connectionOk)', () => {
  const srMsg = t('sr', 'connectionOk', 'gemini-4-hydrogen');
  const enMsg = t('en', 'connectionOk', 'gemini-4-hydrogen');
  assert.match(srMsg, /gemini-4-hydrogen/);
  assert.match(enMsg, /gemini-4-hydrogen/);
  assert.match(enMsg, /Connection successful/i);
});

test('t() falls back to sr for unknown lang', () => {
  const val = t('xx', 'settingsSaved');
  assert.ok(typeof val === 'string' && val.length > 0);
  assert.equal(val, STRINGS.sr.settingsSaved);
});

test('t() falls back to key for completely unknown key', () => {
  const val = t('sr', '__nonexistent_key__');
  assert.equal(val, '__nonexistent_key__');
});

test('resolveLang returns sr for unknown inputs', () => {
  assert.equal(resolveLang('sr'), 'sr');
  assert.equal(resolveLang('en'), 'en');
  assert.equal(resolveLang(null), 'sr');
  assert.equal(resolveLang('de'), 'sr');
  assert.equal(resolveLang(undefined), 'sr');
  assert.equal(resolveLang(42), 'sr');
});

test('sr strings are non-empty for all keys defined in en', () => {
  for (const key of Object.keys(STRINGS.en)) {
    const srVal = STRINGS.sr[key];
    assert.ok(
      srVal !== undefined,
      `sr is missing key defined in en: ${key}`
    );
    if (typeof srVal === 'string') {
      assert.ok(srVal.length > 0, `sr.${key} is empty string`);
    }
  }
});

test('en strings are non-empty for all keys defined in sr', () => {
  for (const key of Object.keys(STRINGS.sr)) {
    const enVal = STRINGS.en[key];
    assert.ok(
      enVal !== undefined,
      `en is missing key defined in sr: ${key}`
    );
    if (typeof enVal === 'string') {
      assert.ok(enVal.length > 0, `en.${key} is empty string`);
    }
  }
});
