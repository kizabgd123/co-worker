import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseModelOutput,
  parseSseBuffer,
  extractOpenAiStreamChunk,
  extractGeminiStreamChunk,
  extractCodeBlocks,
  isXssSafe
} from '../side-panel/response-parser.js';

// --- parseModelOutput ---

test('parseModelOutput: clean text without think tags returns as answer', () => {
  const { reasoning, answer } = parseModelOutput('Hello, world!');
  assert.equal(reasoning, '');
  assert.equal(answer, 'Hello, world!');
});

test('parseModelOutput: extracts closed <think> block', () => {
  const { reasoning, answer } = parseModelOutput(
    '<think>Ovo je moje razmišljanje.</think>\nOvo je odgovor.'
  );
  assert.equal(reasoning, 'Ovo je moje razmišljanje.');
  assert.equal(answer, 'Ovo je odgovor.');
});

test('parseModelOutput: extracts closed <thinking> block', () => {
  const { reasoning, answer } = parseModelOutput(
    '<thinking>Deep thought</thinking>Final answer'
  );
  assert.equal(reasoning, 'Deep thought');
  assert.equal(answer, 'Final answer');
});

test('parseModelOutput: extracts closed <reasoning> block', () => {
  const { reasoning, answer } = parseModelOutput(
    '<reasoning>Razmisliti</reasoning>Konačno'
  );
  assert.equal(reasoning, 'Razmisliti');
  assert.equal(answer, 'Konačno');
});

test('parseModelOutput: unclosed <think> during streaming — all becomes reasoning', () => {
  const { reasoning, answer } = parseModelOutput(
    'Uvod\n<think>Nepotpuno razmišljanje...'
  );
  assert.equal(answer, 'Uvod');
  assert.match(reasoning, /Nepotpuno razmišljanje/);
});

test('parseModelOutput: extraReasoning is prepended to reasoning', () => {
  const { reasoning, answer } = parseModelOutput(
    'Odgovor',
    { extraReasoning: 'SSE reasoning_content dio' }
  );
  assert.equal(reasoning, 'SSE reasoning_content dio');
  assert.equal(answer, 'Odgovor');
});

test('parseModelOutput: merges extraReasoning with <think> block', () => {
  const { reasoning, answer } = parseModelOutput(
    '<think>Unutrašnje</think>Spoljašnje',
    { extraReasoning: 'SSE extra' }
  );
  assert.ok(reasoning.includes('SSE extra'));
  assert.ok(reasoning.includes('Unutrašnje'));
  assert.equal(answer, 'Spoljašnje');
});

test('parseModelOutput: handles multiple <think> blocks', () => {
  const text = '<think>A</think>Between<think>B</think>End';
  const { reasoning, answer } = parseModelOutput(text);
  assert.ok(reasoning.includes('A'));
  assert.ok(reasoning.includes('B'));
  assert.ok(answer.includes('Between'));
  assert.ok(answer.includes('End'));
});

test('parseModelOutput: null/undefined input returns empty strings', () => {
  const { reasoning: r1, answer: a1 } = parseModelOutput(null);
  assert.equal(r1, '');
  assert.equal(a1, '');
  const { reasoning: r2, answer: a2 } = parseModelOutput(undefined);
  assert.equal(r2, '');
  assert.equal(a2, '');
});

// --- parseSseBuffer ---

test('parseSseBuffer: parses complete SSE events', () => {
  const events = [];
  const buffer = 'data: {"text":"hello"}\n\ndata: {"text":"world"}\n\n';
  const remaining = parseSseBuffer(buffer, (e) => events.push(e));
  assert.equal(events.length, 2);
  assert.equal(events[0], '{"text":"hello"}');
  assert.equal(events[1], '{"text":"world"}');
  assert.equal(remaining, '');
});

test('parseSseBuffer: returns incomplete last chunk', () => {
  const events = [];
  const buffer = 'data: complete\n\ndata: incomplete';
  const remaining = parseSseBuffer(buffer, (e) => events.push(e));
  assert.equal(events.length, 1);
  assert.equal(remaining, 'data: incomplete');
});

test('parseSseBuffer: handles CRLF line endings', () => {
  const events = [];
  const buffer = 'data: test\r\n\r\n';
  parseSseBuffer(buffer, (e) => events.push(e));
  assert.equal(events.length, 1);
  assert.equal(events[0], 'test');
});

// --- extractOpenAiStreamChunk ---

test('extractOpenAiStreamChunk: extracts text and reasoning_content', () => {
  const chunk = { choices: [{ delta: { content: 'Hello', reasoning_content: 'Thinking' } }] };
  const { text, reasoning } = extractOpenAiStreamChunk(chunk);
  assert.equal(text, 'Hello');
  assert.equal(reasoning, 'Thinking');
});

test('extractOpenAiStreamChunk: handles missing fields', () => {
  const { text, reasoning } = extractOpenAiStreamChunk({});
  assert.equal(text, '');
  assert.equal(reasoning, '');
});

// --- extractGeminiStreamChunk ---

test('extractGeminiStreamChunk: extracts thought parts as reasoning', () => {
  const chunk = {
    candidates: [{
      content: {
        parts: [
          { text: 'Internal thought', thought: true },
          { text: 'Final answer', thought: false }
        ]
      }
    }]
  };
  const { text, reasoning } = extractGeminiStreamChunk(chunk);
  assert.equal(reasoning, 'Internal thought');
  assert.equal(text, 'Final answer');
});

test('extractGeminiStreamChunk: handles empty/invalid chunk', () => {
  const { text, reasoning } = extractGeminiStreamChunk({});
  assert.equal(text, '');
  assert.equal(reasoning, '');
});

// --- extractCodeBlocks ---

test('extractCodeBlocks: extracts triple-backtick code block', () => {
  const text = '```javascript\nconsole.log("hi");\n```';
  const blocks = extractCodeBlocks(text);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].lang, 'javascript');
  assert.ok(blocks[0].code.includes('console.log'));
});

test('extractCodeBlocks: extracts quad-backtick outer fence with inner triple-backtick', () => {
  const text = '````markdown\n```python\nprint("hi")\n```\n````';
  const blocks = extractCodeBlocks(text);
  // The outer 4-backtick fence should be found
  assert.ok(blocks.some(b => b.fenceLen === 4));
});

test('extractCodeBlocks: returns empty array for text without code blocks', () => {
  const blocks = extractCodeBlocks('No code here.');
  assert.equal(blocks.length, 0);
});

// --- isXssSafe ---

test('isXssSafe: rejects <script> tag', () => {
  assert.equal(isXssSafe('<script>alert(1)</script>'), false);
});

test('isXssSafe: rejects <iframe>', () => {
  assert.equal(isXssSafe('<iframe src="x">'), false);
});

test('isXssSafe: accepts normal markdown text', () => {
  assert.equal(isXssSafe('## Hello\n- Item 1\n- Item 2'), true);
});

test('isXssSafe: handles non-string input', () => {
  assert.equal(isXssSafe(null), true);
  assert.equal(isXssSafe(undefined), true);
});
