import test from 'node:test';
import assert from 'node:assert/strict';
import { mdToHtml, escapeHtml, highlightCode } from '../side-panel/markdown.js';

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

test('blocks dangerous URL schemes and preserves safe URLs with underscores or asterisks', () => {
  const html = mdToHtml([
    '[Data](data:text/html,<script>alert(1)</script>)',
    '[VBS](vbscript:msgbox(1))',
    '[Mixed](  JaVaScRiPt:alert(1))',
    '[Proto](//evil.com/path)',
    '[Safe](http://localhost:11434/api/chat)',
    '[Wiki](https://example.com/some_page*test)'
  ].join(' '));

  assert.doesNotMatch(html, /href="data:/i);
  assert.doesNotMatch(html, /href="vbscript:/i);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.doesNotMatch(html, /href="\/\/evil\.com/i);
  assert.match(html, /Data/);
  assert.match(html, /VBS/);
  assert.match(html, /Mixed/);
  assert.match(html, /href="http:\/\/localhost:11434\/api\/chat"/);
  assert.match(html, /href="https:\/\/example\.com\/some_page\*test"/);
  assert.doesNotMatch(html, /href="[^"]*<em>/);
});

test('renders headings, hr, blockquotes, emphasis without breaking snake_case', () => {
  const html = mdToHtml('# Naslov 1\n## Naslov 2\n### Naslov 3\n\n---\n\n> Citat prvi red\n> Citat drugi red\n\nOvo je ***jako***, **bold**, *italic* i snake_case_ime.');
  assert.match(html, /<h1>Naslov 1<\/h1>/);
  assert.match(html, /<h2>Naslov 2<\/h2>/);
  assert.match(html, /<h3>Naslov 3<\/h3>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<blockquote>Citat prvi red<br>Citat drugi red<\/blockquote>/);
  assert.match(html, /<strong><em>jako<\/em><\/strong>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<em>italic<\/em>/);
  assert.match(html, /snake_case_ime/);
  assert.doesNotMatch(html, /snake<em>case<\/em>ime/);
});

test('highlightCode emits tok-* spans cleanly without corrupting HTML entities or nested spans', () => {
  const jsHtml = highlightCode('const s = "class <tag> & 42"; // comment "str" 99\nlet n = 3.14;', 'js');
  assert.match(jsHtml, /<span class="tok-kw">const<\/span>/);
  assert.match(jsHtml, /<span class="tok-str">&quot;class &lt;tag&gt; &amp; 42&quot;<\/span>/);
  assert.match(jsHtml, /<span class="tok-cm">\/\/ comment &quot;str&quot; 99<\/span>/);
  assert.match(jsHtml, /<span class="tok-num">3\.14<\/span>/);
  assert.doesNotMatch(jsHtml, /&amp;quot;|&amp;lt;/);
  assert.doesNotMatch(jsHtml, /<span <span/);

  const pyHtml = highlightCode('# Komentar\ndef f(x):\n    return 0x10', 'py');
  assert.match(pyHtml, /<span class="tok-cm"># Komentar<\/span>/);
  assert.match(pyHtml, /<span class="tok-kw">def<\/span>/);
  assert.match(pyHtml, /<span class="tok-num">0x10<\/span>/);

  const mdCode = highlightCode('# Naslov u promptu\nKoristi for petlju', 'markdown');
  assert.doesNotMatch(mdCode, /tok-cm|tok-kw/);
  assert.match(mdCode, /# Naslov u promptu/);
});

test('code block DOM structure, nested 4-backtick fence, null/CRLF, and sentinel injection defense', () => {
  const nested = '````markdown\n# Prompt\n```js\nconst a = 1;\n```\n````';
  const nestedHtml = mdToHtml(nested);
  assert.match(nestedHtml, /<div class="code-block-container"><div class="code-block-header"><span class="code-lang">markdown<\/span><button type="button" class="btn-copy-code">Kopiraj<\/button><\/div><pre><code>/);
  assert.match(nestedHtml, /const a = 1;/);

  const crlfHtml = mdToHtml('Red 1\r\n\r\n| K1 | K2 |\r\n| :--- | ---: |\r\n| a \\| b | `x * y` |\r\n\r\n```js\nconst z = 1;\n```\r\n\r\n\u0000CB_0\u0000');
  assert.match(crlfHtml, /<p>Red 1<\/p>/);
  assert.match(crlfHtml, /<td style="text-align:left">a \| b<\/td>/);
  assert.match(crlfHtml, /<td style="text-align:right"><code>x \* y<\/code><\/td>/);
  assert.match(crlfHtml, /<p>CB_0<\/p>/);
  assert.equal(crlfHtml.match(/code-block-container/g)?.length, 1);
  assert.doesNotMatch(crlfHtml, /\u0000/);

  assert.equal(mdToHtml(null), '');
  assert.equal(mdToHtml(undefined), '');
  assert.equal(escapeHtml(null), '');
});


test('renders lang:filepath badge safely without XSS', () => {
  const html = mdToHtml('```js:side-panel/panel.js\nconst a = 1;\n```');
  assert.match(html, /<span class="code-lang">js<\/span>/);
  assert.match(html, /<span class="code-filepath">side-panel\/panel\.js<\/span>/);
});
