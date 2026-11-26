/**
 * Co-Thinker v3 — Bezbedan parser izlaza modela
 * Parsira <think>/<thinking>/<reasoning> blokove, Gemini `thought` part,
 * OpenAI reasoning_content, SSE streaming, i ugnježdene code fence.
 * O(n) state-machine, XSS-safe (ne modifikuje DOM direktno).
 */

/**
 * Parsira kompletan tekst (ili streaming chunk) i vraća { reasoning, answer }.
 * Bezbedan i za nepotpune tagove na kraju strima.
 *
 * @param {string} rawText - Surovi tekst od modela
 * @param {object} [opts]
 * @param {string} [opts.extraReasoning] - Dodatno razmišljanje iz reasoning_content/thought SSE polja
 * @returns {{ reasoning: string, answer: string }}
 */
export function parseModelOutput(rawText, { extraReasoning = '' } = {}) {
  if (typeof rawText !== 'string') {
    rawText = String(rawText ?? '');
  }

  let reasoning = typeof extraReasoning === 'string' ? extraReasoning.trim() : '';
  let answer = '';

  // Regex that matches OPEN or CLOSE think tags anywhere in the string
  // Open: <think>, <thinking>, <reasoning> (with optional attributes)
  // Close: </think>, </thinking>, </reasoning>
  const tokenRe = /<(\/?)(?:think|thinking|reasoning)\b[^>]*>/gi;

  let lastIndex = 0;
  let inThink = false;
  let match;

  while ((match = tokenRe.exec(rawText)) !== null) {
    const isClose = match[1] === '/';
    const segment = rawText.slice(lastIndex, match.index);

    if (!inThink) {
      if (!isClose) {
        // Opening tag found — text before tag goes to answer
        answer += segment;
        inThink = true;
        lastIndex = match.index + match[0].length;
      } else {
        // Stray close tag outside think block — treat as literal text
        answer += segment + match[0];
        lastIndex = match.index + match[0].length;
      }
    } else {
      if (isClose) {
        // Closing tag — text since last tag goes to reasoning
        const piece = segment.trim();
        if (piece) reasoning += (reasoning ? '\n' : '') + piece;
        inThink = false;
        lastIndex = match.index + match[0].length;
      } else {
        // Nested open tag inside think — ignore, continue collecting reasoning
        // Don't update lastIndex; let it accumulate
      }
    }
  }

  // Handle remaining text after the last token
  const tail = rawText.slice(lastIndex);
  if (inThink) {
    // Unclosed think block (streaming) — tail goes to reasoning
    const piece = tail.trim();
    if (piece) reasoning += (reasoning ? '\n' : '') + piece;
  } else {
    answer += tail;
  }

  return {
    reasoning: reasoning.trim(),
    answer: answer.trim()
  };
}

/**
 * Bezbedan SSE event parser — parsira "data: ..." linije i poziva onEvent za svaki kompletan event.
 * @param {string} buffer - SSE buffer (može biti delimičan)
 * @param {Function} onEvent - poziva se sa (dataString) za svaki kompletan event
 * @returns {string} nepotpuni ostatak bafera
 */
export function parseSseBuffer(buffer, onEvent) {
  if (typeof buffer !== 'string' || !buffer) return '';

  const sep = /\r?\n\r?\n/g;
  let lastIndex = 0;
  let match;

  while ((match = sep.exec(buffer)) !== null) {
    const rawEvent = buffer.slice(lastIndex, match.index);
    lastIndex = match.index + match[0].length;
    if (!rawEvent.trim()) continue;

    const dataLines = [];
    for (const line of rawEvent.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        const val = line.slice(5);
        dataLines.push(val.startsWith(' ') ? val.slice(1) : val);
      }
    }

    if (dataLines.length > 0 && typeof onEvent === 'function') {
      onEvent(dataLines.join('\n'));
    }
  }

  return buffer.slice(lastIndex);
}

/**
 * Spaja delta reasoning iz OpenAI-stila SSE chunk-a.
 * @param {object} chunk - parsed JSON chunk
 * @returns {{ text: string, reasoning: string }}
 */
export function extractOpenAiStreamChunk(chunk) {
  const delta = chunk?.choices?.[0]?.delta;
  const text = typeof delta?.content === 'string' ? delta.content : '';
  const reasoning = typeof delta?.reasoning_content === 'string'
    ? delta.reasoning_content
    : (typeof delta?.reasoning === 'string' ? delta.reasoning : '');
  return { text, reasoning };
}

/**
 * Spaja Gemini SSE chunk — eksplicitno izvlači thought parts.
 * @param {object} chunk - parsed JSON chunk
 * @returns {{ text: string, reasoning: string }}
 */
export function extractGeminiStreamChunk(chunk) {
  const parts = chunk?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return { text: '', reasoning: '' };

  let text = '';
  let reasoning = '';

  for (const part of parts) {
    if (typeof part?.text === 'string') {
      if (part.thought === true) {
        reasoning += part.text;
      } else {
        text += part.text;
      }
    }
  }

  return { text, reasoning };
}

/**
 * Izvlači code blokove iz Markdown teksta (podržava i 4-backtick fences).
 * @param {string} text
 * @returns {Array<{lang: string, filepath: string, code: string, fenceLen: number}>}
 */
export function extractCodeBlocks(text) {
  if (typeof text !== 'string' || !text) return [];

  const blocks = [];
  // Podržava 3+ backtick fence (4 backtick za PromptArchitect output)
  const fenceRe = /^(`{3,})([\w./-]*)(?::([^\n]*))?\n([\s\S]*?)^\1\s*$/gm;
  let match;

  while ((match = fenceRe.exec(text)) !== null) {
    const fenceLen = match[1].length;
    const lang = match[2] || '';
    const filepath = match[3] || '';
    const code = match[4] || '';
    blocks.push({ lang, filepath: filepath.trim(), code, fenceLen });
  }

  return blocks;
}

/**
 * Verifikuje XSS bezbednost — vraća true ako tekst ne sadrži opasne <script>/<iframe> konstrukcije.
 * @param {string} text
 * @returns {boolean}
 */
export function isXssSafe(text) {
  if (typeof text !== 'string') return true;
  return !/<\s*script\b/i.test(text) && !/<\s*iframe\b/i.test(text);
}
