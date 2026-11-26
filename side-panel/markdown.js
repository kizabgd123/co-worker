/**
 * Co-Thinker v2 — Bezbedan Markdown-u-HTML renderer, tabele, sigurni linkovi i CSS tokenizer za kod.
 */

const PLAIN_CODE_LANGS = new Set([
  'text',
  'txt',
  'plain',
  'plaintext',
  'markdown',
  'md',
  'csv',
  'log'
]);

const HASH_COMMENT_LANGS = new Set([
  'py',
  'python',
  'sh',
  'bash',
  'zsh',
  'shell',
  'yaml',
  'yml',
  'toml',
  'rb',
  'ruby',
  'pl',
  'perl',
  'r',
  'dockerfile',
  'makefile',
  'ini',
  'conf',
  'env',
  'ps1',
  'powershell'
]);

const SQL_COMMENT_LANGS = new Set(['sql', 'lua', 'hs', 'haskell']);
const HTML_COMMENT_LANGS = new Set(['html', 'xml', 'svg']);
const JSON_LANGS = new Set(['json']);
const PYTHON_LANGS = new Set(['py', 'python']);

const GENERAL_KEYWORDS = [
  'abstract', 'and', 'as', 'assert', 'async', 'await', 'break', 'case', 'catch',
  'class', 'const', 'continue', 'debugger', 'def', 'default', 'del', 'delete',
  'do', 'elif', 'else', 'enum', 'except', 'export', 'extends', 'false', 'False',
  'finally', 'fn', 'for', 'from', 'func', 'function', 'global', 'go', 'if',
  'implements', 'import', 'in', 'instanceof', 'interface', 'is', 'lambda', 'let',
  'match', 'mut', 'namespace', 'new', 'nil', 'None', 'nonlocal', 'not', 'null',
  'of', 'or', 'package', 'pass', 'private', 'protected', 'pub', 'public', 'raise',
  'readonly', 'return', 'self', 'static', 'struct', 'super', 'switch', 'this',
  'throw', 'throws', 'true', 'True', 'try', 'type', 'typeof', 'undefined', 'use',
  'using', 'var', 'void', 'while', 'with', 'yield'
].join('|');

const SQL_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL',
  'CROSS', 'ON', 'AS', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'TABLE', 'DROP', 'ALTER', 'INDEX', 'GROUP', 'BY', 'ORDER', 'HAVING',
  'LIMIT', 'OFFSET', 'UNION', 'ALL', 'DISTINCT', 'AND', 'OR', 'NOT', 'NULL',
  'IS', 'IN', 'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'ASC', 'DESC',
  'select', 'from', 'where', 'join', 'left', 'right', 'inner', 'outer', 'full',
  'cross', 'on', 'as', 'insert', 'into', 'values', 'update', 'set', 'delete',
  'create', 'table', 'drop', 'alter', 'index', 'group', 'by', 'order', 'having',
  'limit', 'offset', 'union', 'all', 'distinct', 'and', 'or', 'not', 'null',
  'is', 'in', 'exists', 'case', 'when', 'then', 'else', 'end', 'asc', 'desc'
].join('|');

const DIALECT_REGEX_CACHE = new Map();

function getCodeDialect(lang) {
  const normalized = String(lang ?? '').trim().toLowerCase();
  if (PLAIN_CODE_LANGS.has(normalized)) return 'plain';
  if (PYTHON_LANGS.has(normalized)) return 'python';
  if (HASH_COMMENT_LANGS.has(normalized)) return 'hash';
  if (normalized === 'sql') return 'sql';
  if (SQL_COMMENT_LANGS.has(normalized)) return 'dash';
  if (HTML_COMMENT_LANGS.has(normalized)) return 'html';
  if (JSON_LANGS.has(normalized)) return 'json';
  return 'default';
}

const BLOCK_COMMENT_PATTERN = '\\/\\*(?:[^*]|\\*(?!\\/))*(?:\\*\\/)?';

function getTokenRegex(dialect) {
  const cached = DIALECT_REGEX_CACHE.get(dialect);
  if (cached) return cached;

  const commentParts = [];
  if (dialect === 'python' || dialect === 'hash') {
    commentParts.push('#[^\\n]*');
  } else if (dialect === 'sql' || dialect === 'dash') {
    commentParts.push('--[^\\n]*', BLOCK_COMMENT_PATTERN);
  } else if (dialect === 'html') {
    commentParts.push('<!--(?:[^-]|-(?!->))*(?:-->)?');
  } else if (dialect !== 'json') {
    commentParts.push('\\/\\/[^\\n]*', BLOCK_COMMENT_PATTERN);
  }

  const stringParts = [];
  if (dialect === 'python') {
    stringParts.push('"""[\\s\\S]*?(?:"""|$)', "'''[\\s\\S]*?(?:'''|$)");
  }
  stringParts.push(
    '"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"',
    "'(?:\\\\[\\s\\S]|[^'\\\\\\n])*'",
    '`(?:\\\\[\\s\\S]|[^`\\\\])*`'
  );

  const keywordPattern = dialect === 'sql'
    ? `\\b(?:${SQL_KEYWORDS}|${GENERAL_KEYWORDS})\\b`
    : dialect === 'json'
      ? '\\b(?:true|false|null)\\b'
      : `\\b(?:${GENERAL_KEYWORDS})\\b`;

  const numberPattern = '(?<![A-Za-z0-9_$])\\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\\d+(?:_\\d+)*(?:\\.\\d+(?:_\\d+)*)?(?:[eE][+-]?\\d+)?)\\b';

  const parts = [];
  if (commentParts.length > 0) {
    parts.push(`(?<cm>${commentParts.join('|')})`);
  }
  parts.push(
    `(?<str>${stringParts.join('|')})`,
    `(?<kw>${keywordPattern})`,
    `(?<num>${numberPattern})`
  );

  const regex = new RegExp(parts.join('|'), 'g');
  DIALECT_REGEX_CACHE.set(dialect, regex);
  return regex;
}

/**
 * Escapuje specijalne HTML karaktere (&, <, >, ").
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeBasicEntities(str) {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

/**
 * Obeležava komentare, stringove, ključne reči i brojeve čistim CSS spanovima
 * bez duplog escapovanja i bez oštećivanja HTML entiteta.
 */
export function highlightCode(code, lang = '') {
  const source = String(code ?? '');
  if (!source) return '';

  const dialect = getCodeDialect(lang);
  if (dialect === 'plain') {
    return escapeHtml(source);
  }

  const tokenRegex = getTokenRegex(dialect);
  let result = '';
  let lastIndex = 0;

  for (const match of source.matchAll(tokenRegex)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      result += escapeHtml(source.slice(lastIndex, index));
    }

    const token = match[0];
    const groups = match.groups || {};
    let cls = '';
    if (groups.cm !== undefined) cls = 'tok-cm';
    else if (groups.str !== undefined) cls = 'tok-str';
    else if (groups.kw !== undefined) cls = 'tok-kw';
    else if (groups.num !== undefined) cls = 'tok-num';

    result += cls ? `<span class="${cls}">${escapeHtml(token)}</span>` : escapeHtml(token);
    lastIndex = index + token.length;
  }

  if (lastIndex < source.length) {
    result += escapeHtml(source.slice(lastIndex));
  }

  return result;
}

function extractFencedCodeBlocks(text) {
  const lines = text.split('\n');
  const outLines = [];
  const codeBlocks = [];

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let fenceLang = '';
  let fenceFilepath = '';
  let fenceLines = [];

  for (const line of lines) {
    if (!inFence) {
      const openMatch = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line);
      if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
        inFence = true;
        fenceChar = openMatch[1][0];
        fenceLen = openMatch[1].length;
        const info = openMatch[2].trim().split(/\s+/)[0] || '';
        const colonIdx = info.indexOf(':');
        fenceLang = colonIdx !== -1 ? info.slice(0, colonIdx) : info;
        fenceFilepath = colonIdx !== -1 ? info.slice(colonIdx + 1).trim() : '';
        fenceLines = [];
        continue;
      }
      outLines.push(line);
      continue;
    }

    const closeRe = fenceChar === '`'
      ? /^[ \t]{0,3}(`{3,})[ \t]*$/
      : /^[ \t]{0,3}(~{3,})[ \t]*$/;
    const closeMatch = closeRe.exec(line);
    if (closeMatch && closeMatch[1].length >= fenceLen) {
      const idx = codeBlocks.length;
      const bodyCode = fenceLines.join('\n').replace(/^\n+|\n+$/g, '');
      codeBlocks.push({
        lang: fenceLang,
        filepath: fenceFilepath,
        code: bodyCode
      });
      outLines.push(`\u0000CB_${idx}\u0000`);
      inFence = false;
      fenceChar = '';
      fenceLen = 0;
      fenceLang = '';
      fenceFilepath = '';
      fenceLines = [];
      continue;
    }

    fenceLines.push(line);
  }

  // Privremeno zatvara nezatvoren trailing fence blok tokom live streaminga
  if (inFence) {
    const idx = codeBlocks.length;
    codeBlocks.push({
      lang: fenceLang,
      filepath: fenceFilepath,
      code: fenceLines.join('\n').replace(/^\n+|\n+$/g, '')
    });
    outLines.push(`\u0000CB_${idx}\u0000`);
  }

  return { text: outLines.join('\n'), codeBlocks };
}

function extractInlineCode(text) {
  const inlineCodes = [];
  const storeInline = (_, code) => {
    const idx = inlineCodes.length;
    inlineCodes.push(code);
    return `\u0000IC_${idx}\u0000`;
  };

  let out = text.replace(/``([^\n]+?)``/g, storeInline);
  out = out.replace(/`([^`\n]+)`/g, storeInline);
  return { text: out, inlineCodes };
}

function sanitizeHttpUrl(escapedUrl) {
  let raw = decodeBasicEntities(escapedUrl).trim();
  raw = raw.replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, '').trim();
  if (!raw || /[\u0000-\u0020\u007F]/.test(raw)) {
    return null;
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return /["'<>]/.test(raw) ? parsed.href : raw;
  } catch {
    return null;
  }
}

function formatEmphasis(escapedText) {
  return escapedText
    .replace(/\*\*\*([^\s*](?:[^\n]*?[^\s*])?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^\s*](?:[^\n]*?[^\s*])?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^\s*](?:[^\n*]*?[^\s*])?)\*/g, '<em>$1</em>')
    .replace(/(?<![A-Za-z0-9_])__([^\s_](?:[^\n]*?[^\s_])?)__(?![A-Za-z0-9_])/g, '<strong>$1</strong>')
    .replace(/(?<![A-Za-z0-9_])_([^\s_](?:[^\n_]*?[^\s_])?)_(?![A-Za-z0-9_])/g, '<em>$1</em>')
    .replace(/(?<!~)~~([^\s~](?:[^\n]*?[^\s~])?)~~(?!~)/g, '<del>$1</del>');
}

function formatInline(escapedText) {
  const linkPlaceholders = [];

  // Prvo izdvoji [tekst](url) pre obrade * i _ da URL-ovi ne bi bili oštećeni
  const withLinkTokens = escapedText.replace(
    /!?\[([^\]\n]+)\]\(((?:[^()\n]|\([^()\n]*\))+)\)/g,
    (_, rawLabel, rawEscapedUrl) => {
      const safeUrl = sanitizeHttpUrl(rawEscapedUrl);
      if (!safeUrl) {
        return rawLabel;
      }
      const idx = linkPlaceholders.length;
      linkPlaceholders.push({ label: rawLabel, url: safeUrl });
      return `\u0000LN_${idx}\u0000`;
    }
  );

  const formatted = formatEmphasis(withLinkTokens);

  return formatted.replace(/\u0000LN_(\d+)\u0000/g, (_, idx) => {
    const entry = linkPlaceholders[Number(idx)];
    if (!entry) return '';
    return `<a href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer">${formatEmphasis(entry.label)}</a>`;
  });
}

function parseTableRow(line) {
  const trimmed = line.trim();
  const cells = trimmed.split(/(?<!\\)\|/);
  if (trimmed.startsWith('|')) cells.shift();
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) cells.pop();
  return cells.map((cell) => cell.replace(/\\\|/g, '|').trim());
}

function parseTableAlignments(separatorLine, expectedCols) {
  if (!separatorLine.includes('|')) return null;
  const cells = parseTableRow(separatorLine);
  if (cells.length === 0 || cells.length !== expectedCols) return null;

  const alignments = [];
  for (const cell of cells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) alignments.push('center');
    else if (right) alignments.push('right');
    else if (left) alignments.push('left');
    else alignments.push('');
  }
  return alignments;
}

function isBlockStopper(line) {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^\u0000CB_\d+\u0000$/.test(trimmed)) return true;
  if (/^\s*#{1,6}\s+/.test(line)) return true;
  if (/^\s*(?:-\s*){3,}$|^\s*(?:\*\s*){3,}$|^\s*(?:_\s*){3,}$/.test(line)) return true;
  if (/^&gt;\s?/.test(line)) return true;
  if (/^[ \t]*\d+[.)]\s+/.test(line)) return true;
  if (/^[ \t]*[-*+•]\s+/.test(line)) return true;
  return false;
}

function renderBlocks(escapedText) {
  const lines = escapedText.split('\n');
  const blocks = [];

  let paraLines = [];
  let listType = '';
  let listItems = [];
  let quoteLines = [];

  const flushParagraph = () => {
    if (paraLines.length === 0) return;
    const html = formatInline(paraLines.join('\n')).replace(/\n/g, '<br>');
    blocks.push(`<p>${html}</p>`);
    paraLines = [];
  };

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    const itemsHtml = listItems.map((item) => `<li>${formatInline(item)}</li>`).join('');
    blocks.push(`<${listType}>${itemsHtml}</${listType}>`);
    listType = '';
    listItems = [];
  };

  const flushQuote = () => {
    if (quoteLines.length === 0) return;
    const inner = quoteLines.map((line) => formatInline(line)).join('<br>');
    blocks.push(`<blockquote>${inner}</blockquote>`);
    quoteLines = [];
  };

  const flushAll = () => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushAll();
      continue;
    }

    if (/^\u0000CB_\d+\u0000$/.test(trimmed)) {
      flushAll();
      blocks.push(trimmed);
      continue;
    }

    const headingMatch = /^\s*(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      flushAll();
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${formatInline(headingMatch[2])}</h${level}>`);
      continue;
    }

    if (/^\s*(?:-\s*){3,}$|^\s*(?:\*\s*){3,}$|^\s*(?:_\s*){3,}$/.test(line)) {
      flushAll();
      blocks.push('<hr>');
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length) {
      const headerCells = parseTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1], headerCells.length);
      if (alignments) {
        flushAll();
        const ths = headerCells.map((cell, colIdx) => {
          const align = alignments[colIdx];
          const alignAttr = align ? ` style="text-align:${align}"` : '';
          return `<th${alignAttr}>${formatInline(cell)}</th>`;
        }).join('');

        const bodyRows = [];
        let j = i + 2;
        while (j < lines.length && lines[j].includes('|') && !isBlockStopper(lines[j])) {
          const rowCells = parseTableRow(lines[j]);
          const tds = headerCells.map((_, colIdx) => {
            const align = alignments[colIdx];
            const alignAttr = align ? ` style="text-align:${align}"` : '';
            const val = rowCells[colIdx] ?? '';
            return `<td${alignAttr}>${formatInline(val)}</td>`;
          }).join('');
          bodyRows.push(`<tr>${tds}</tr>`);
          j++;
        }

        const tbody = bodyRows.length > 0 ? `<tbody>${bodyRows.join('')}</tbody>` : '';
        blocks.push(`<table><thead><tr>${ths}</tr></thead>${tbody}</table>`);
        i = j - 1;
        continue;
      }
    }

    const quoteMatch = /^&gt;\s?(.*)$/.exec(line);
    if (quoteMatch) {
      flushParagraph();
      flushList();
      quoteLines.push(quoteMatch[1]);
      continue;
    }

    const olMatch = /^[ \t]*\d+[.)]\s+(.+)$/.exec(line);
    if (olMatch) {
      flushParagraph();
      flushQuote();
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(olMatch[1]);
      continue;
    }

    const ulMatch = /^[ \t]*[-*+•]\s+(.+)$/.exec(line);
    if (ulMatch) {
      flushParagraph();
      flushQuote();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(ulMatch[1]);
      continue;
    }

    flushList();
    flushQuote();
    paraLines.push(line);
  }

  flushAll();
  return blocks.join('\n');
}

/**
 * Konvertuje Markdown tekst u bezbedan HTML za AI poruke (podržava streaming, tabele, liste, linkove i code highlighting).
 */
export function mdToHtml(rawText) {
  if (rawText === null || rawText === undefined) return '';
  const normalized = String(rawText)
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n');

  if (!normalized.trim()) return '';

  const { text: withoutBlocks, codeBlocks } = extractFencedCodeBlocks(normalized);
  const { text: withoutInline, inlineCodes } = extractInlineCode(withoutBlocks);

  const escaped = escapeHtml(withoutInline);
  let html = renderBlocks(escaped);

  html = html.replace(/\u0000IC_(\d+)\u0000/g, (_, idx) => {
    const code = inlineCodes[Number(idx)];
    return code === undefined ? '' : `<code>${escapeHtml(code)}</code>`;
  });

  html = html.replace(/\u0000CB_(\d+)\u0000/g, (_, idx) => {
    const item = codeBlocks[Number(idx)];
    if (!item) return '';
    const displayLang = item.lang || 'text';
    const filepathBadge = item.filepath
      ? `<span class="code-filepath">${escapeHtml(item.filepath)}</span>`
      : '';
    return `<div class="code-block-container"><div class="code-block-header"><span class="code-lang">${escapeHtml(displayLang)}</span>${filepathBadge}<button type="button" class="btn-copy-code">Kopiraj</button></div><pre><code>${highlightCode(item.code, item.lang)}</code></pre></div>`;
  });

  return html;
}
