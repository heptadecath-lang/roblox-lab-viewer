// Лексер Luau. Поддерживает: комментарии (--, --[[ ]], --[==[ ]==]), длинные строки,
// escape-последовательности, числа (0x, 0b, 1_000, 1e5), интерполяцию `...{expr}...`,
// составное присваивание (+= -= *= /= //= %= ^= ..=), стрелки типов (->), '::', '?', '&', '|', '@'.

export class LuauSyntaxError extends Error {
  constructor(message, line, col) {
    super(message);
    this.name = 'LuauSyntaxError';
    this.line = line;
    this.col = col;
  }
}

export const KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'if', 'in',
  'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while',
]);

const OPS3 = ['...', '..=', '//='];
const OPS2 = ['..', '::', '->', '==', '~=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '^=', '//'];
const OPS1 = '+-*/%^#<>=(){}[];:,.&|?@';

const isDigit = (c) => c >= '0' && c <= '9';
const isHex = (c) => isDigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
const isAlpha = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
const isAlnum = (c) => isAlpha(c) || isDigit(c);

/**
 * @param {string} src
 * @param {{line?:number,col?:number}} [origin] — позиция начала src (для вложенных выражений в интерполяции)
 * @returns {Array<{t:string,v:any,line:number,col:number}>}
 */
export function tokenize(src, origin = {}) {
  const tokens = [];
  let i = 0;
  let line = origin.line || 1;
  let col = origin.col || 1;
  const n = src.length;

  const err = (msg, l = line, c = col) => {
    throw new LuauSyntaxError(msg, l, c);
  };
  const adv = (k = 1) => {
    for (let j = 0; j < k; j++) {
      const ch = src[i++];
      if (ch === '\n') { line++; col = 1; } else if (ch === '\r') {
        if (src[i] === '\n') { i++; }
        line++; col = 1;
      } else col++;
    }
  };
  const push = (t, v, l, c, extra) => tokens.push({ t, v, line: l, col: c, ...(extra || {}) });

  // Длинная скобка: возвращает уровень '=' или -1, если здесь не длинная скобка.
  const longBracketLevel = (at) => {
    if (src[at] !== '[') return -1;
    let k = at + 1, lvl = 0;
    while (src[k] === '=') { lvl++; k++; }
    return src[k] === '[' ? lvl : -1;
  };
  const readLong = (lvl, what, sl, sc) => {
    adv(lvl + 2);
    // первая новая строка сразу после [[ пропускается
    if (src[i] === '\r') adv(); else if (src[i] === '\n') adv();
    const close = ']' + '='.repeat(lvl) + ']';
    const end = src.indexOf(close, i);
    if (end < 0) err(`Не закрыт ${what} (начало: строка ${sl})`, sl, sc);
    const text = src.slice(i, end);
    adv(end - i + close.length);
    return text;
  };

  const readEscape = (quote, sl, sc, out, allowBrace) => {
    // src[i] === '\\'
    const el = line, ec = col;
    adv();
    const c = src[i];
    if (c === undefined) err('Незавершённая escape-последовательность', el, ec);
    const simple = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', '"': '"', "'": "'", '`': '`' };
    if (c in simple) { out.push(simple[c]); adv(); return; }
    if (allowBrace && (c === '{' || c === '}')) { out.push(c); adv(); return; }
    if (c === '\n' || c === '\r') { out.push('\n'); adv(); return; }
    if (c === 'x') {
      const h = src.slice(i + 1, i + 3);
      if (h.length < 2 || !isHex(h[0]) || !isHex(h[1])) err("Неверная escape-последовательность '\\x': нужны 2 hex-цифры", el, ec);
      out.push(String.fromCharCode(parseInt(h, 16))); adv(3); return;
    }
    if (c === 'u') {
      const m = /^u\{([0-9a-fA-F]+)\}/.exec(src.slice(i, i + 12));
      if (!m) err("Неверная escape-последовательность '\\u{...}'", el, ec);
      const cp = parseInt(m[1], 16);
      if (cp > 0x10ffff) err("Кодпоинт в '\\u{...}' больше 10FFFF", el, ec);
      out.push(String.fromCodePoint(cp)); adv(m[0].length); return;
    }
    if (c === 'z') { adv(); while (i < n && /\s/.test(src[i])) adv(); return; }
    if (isDigit(c)) {
      let k = 0, s = '';
      while (k < 3 && isDigit(src[i + k])) { s += src[i + k]; k++; }
      const v = parseInt(s, 10);
      if (v > 255) err("Неверная escape-последовательность '\\ddd': значение больше 255", el, ec);
      out.push(String.fromCharCode(v)); adv(k); return;
    }
    err(`Неверная escape-последовательность '\\${c}'`, el, ec);
  };

  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v') { adv(); continue; }

    const sl = line, sc = col;

    // --- комментарии
    if (c === '-' && src[i + 1] === '-') {
      const lvl = longBracketLevel(i + 2);
      if (lvl >= 0) { adv(2); readLong(lvl, 'длинный комментарий', sl, sc); } else {
        while (i < n && src[i] !== '\n' && src[i] !== '\r') adv();
      }
      continue;
    }

    // --- имена / ключевые слова
    if (isAlpha(c)) {
      let k = i;
      while (k < n && isAlnum(src[k])) k++;
      const word = src.slice(i, k);
      adv(k - i);
      push(KEYWORDS.has(word) ? 'kw' : 'name', word, sl, sc);
      continue;
    }

    // --- числа
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] || ''))) {
      let k = i, val;
      if (c === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
        k += 2;
        const s = k;
        while (k < n && (isHex(src[k]) || src[k] === '_')) k++;
        const digits = src.slice(s, k).replace(/_/g, '');
        if (!digits) err("Неверное число: после '0x' нет цифр", sl, sc);
        val = parseInt(digits, 16);
      } else if (c === '0' && (src[i + 1] === 'b' || src[i + 1] === 'B')) {
        k += 2;
        const s = k;
        while (k < n && (src[k] === '0' || src[k] === '1' || src[k] === '_')) k++;
        const digits = src.slice(s, k).replace(/_/g, '');
        if (!digits) err("Неверное число: после '0b' нет цифр", sl, sc);
        val = parseInt(digits, 2);
      } else {
        while (k < n && (isDigit(src[k]) || src[k] === '_')) k++;
        if (src[k] === '.') { k++; while (k < n && (isDigit(src[k]) || src[k] === '_')) k++; }
        if (src[k] === 'e' || src[k] === 'E') {
          let q = k + 1;
          if (src[q] === '+' || src[q] === '-') q++;
          if (isDigit(src[q] || '')) { k = q; while (k < n && isDigit(src[k])) k++; }
        }
        val = parseFloat(src.slice(i, k).replace(/_/g, ''));
      }
      if (k < n && (isAlpha(src[k]))) err(`Неверное число: лишние символы '${src.slice(i, k + 1)}'`, sl, sc);
      adv(k - i);
      push('num', val, sl, sc);
      continue;
    }

    // --- строки '...' и "..."
    if (c === '"' || c === "'") {
      adv();
      const out = [];
      for (;;) {
        if (i >= n || src[i] === '\n' || src[i] === '\r') err('Незавершённая строка: пропущена закрывающая кавычка', sl, sc);
        const ch = src[i];
        if (ch === c) { adv(); break; }
        if (ch === '\\') readEscape(c, sl, sc, out, false);
        else { out.push(ch); adv(); }
      }
      push('str', out.join(''), sl, sc);
      continue;
    }

    // --- длинные строки [[ ... ]]
    if (c === '[') {
      const lvl = longBracketLevel(i);
      if (lvl >= 0) { push('str', readLong(lvl, 'длинная строка', sl, sc), sl, sc); continue; }
    }

    // --- интерполированные строки `...{expr}...`
    if (c === '`') {
      adv();
      const parts = [];
      let buf = [];
      for (;;) {
        if (i >= n) err('Незавершённая интерполированная строка: пропущена закрывающая `', sl, sc);
        const ch = src[i];
        if (ch === '`') { adv(); break; }
        if (ch === '\\') { readEscape('`', sl, sc, buf, true); continue; }
        if (ch === '{') {
          if (buf.length) { parts.push(buf.join('')); buf = []; }
          adv();
          const el = line, ec = col, startI = i;
          let depth = 1;
          while (i < n && depth > 0) {
            const d = src[i];
            if (d === '{') { depth++; adv(); } else if (d === '}') { depth--; if (depth === 0) break; adv(); } else if (d === '"' || d === "'") {
              const q = d; adv();
              while (i < n && src[i] !== q && src[i] !== '\n') { if (src[i] === '\\') adv(); adv(); }
              if (src[i] === q) adv();
            } else adv();
          }
          if (i >= n) err("Незакрытая '{' в интерполированной строке", el, ec);
          const exprSrc = src.slice(startI, i);
          if (!exprSrc.trim()) err("Пустое выражение в '{}' интерполированной строки", el, ec);
          adv(); // '}'
          parts.push({ src: exprSrc, line: el, col: ec });
          continue;
        }
        if (ch === '}') err("Одиночная '}' в интерполированной строке (используйте \\})", line, col);
        buf.push(ch); adv();
      }
      if (buf.length) parts.push(buf.join(''));
      push('interp', parts, sl, sc);
      continue;
    }

    // --- операторы
    const three = src.substr(i, 3), two = src.substr(i, 2);
    if (OPS3.includes(three)) { adv(3); push('op', three, sl, sc); continue; }
    if (OPS2.includes(two)) { adv(2); push('op', two, sl, sc); continue; }
    if (OPS1.includes(c)) { adv(); push('op', c, sl, sc); continue; }

    if (c === '!') err("Неожиданный символ '!': в Luau неравенство записывается как '~='", sl, sc);
    if (c === '~') err("Неожиданный символ '~' (возможно, имелось в виду '~=')", sl, sc);
    err(`Неожиданный символ '${c}'`, sl, sc);
  }

  tokens.push({ t: 'eof', v: '<eof>', line, col });
  return tokens;
}
