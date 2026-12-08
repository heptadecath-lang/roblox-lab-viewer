// Рекурсивный парсер Luau → AST. Типовые аннотации разбираются и отбрасываются.
// Валидно (и НЕ считается ошибкой): local, +=, -=, *=, /=, //=, %=, ^=, ..=, continue,
// if-выражения, `x :: T`, `type T = ...`, `export type`, дженерики, `a // b`, `1_000`, `0b101`,
// интерполяция `...{x}...`, атрибуты @native.

import { tokenize, LuauSyntaxError } from './lexer.js';

export { LuauSyntaxError };

const COMPOUND = new Set(['+=', '-=', '*=', '/=', '//=', '%=', '^=', '..=']);
const BIN_PRI = {
  '+': [6, 6], '-': [6, 6], '*': [7, 7], '/': [7, 7], '//': [7, 7], '%': [7, 7],
  '^': [10, 9], '..': [5, 4],
  '==': [3, 3], '~=': [3, 3], '<': [3, 3], '<=': [3, 3], '>': [3, 3], '>=': [3, 3],
  and: [2, 2], or: [1, 1],
};
const UNARY_PRI = 8;
const BLOCK_END = new Set(['end', 'else', 'elseif', 'until']);

class Parser {
  constructor(tokens) {
    this.toks = tokens;
    this.p = 0;
  }

  // ---------------------------------------------------------------- утилиты
  peek(k = 0) { return this.toks[Math.min(this.p + k, this.toks.length - 1)]; }
  next() { const t = this.toks[this.p]; if (this.p < this.toks.length - 1) this.p++; return t; }
  isOp(v, k = 0) { const t = this.peek(k); return t.t === 'op' && t.v === v; }
  isKw(v, k = 0) { const t = this.peek(k); return t.t === 'kw' && t.v === v; }
  isName(v, k = 0) { const t = this.peek(k); return t.t === 'name' && (v === undefined || t.v === v); }
  acceptOp(v) { if (this.isOp(v)) { this.next(); return true; } return false; }
  acceptKw(v) { if (this.isKw(v)) { this.next(); return true; } return false; }

  describe(t) {
    if (t.t === 'eof') return 'конец файла';
    if (t.t === 'str') return 'строка';
    if (t.t === 'interp') return 'интерполированная строка';
    if (t.t === 'num') return `число ${t.v}`;
    return `'${t.v}'`;
  }
  fail(msg, t = this.peek()) { throw new LuauSyntaxError(msg, t.line, t.col); }
  unexpected(ctx, t = this.peek()) { this.fail(`Неожиданный токен ${this.describe(t)}${ctx ? ' ' + ctx : ''}`, t); }

  expectOp(v, ctx) {
    if (this.isOp(v)) return this.next();
    this.fail(`Ожидалось '${v}'${ctx ? ' ' + ctx : ''}, найдено ${this.describe(this.peek())}`);
  }
  expectKw(v, ctx) {
    if (this.isKw(v)) return this.next();
    this.fail(`Ожидалось '${v}'${ctx ? ' ' + ctx : ''}, найдено ${this.describe(this.peek())}`);
  }
  expectName(ctx) {
    const t = this.peek();
    if (t.t === 'name') return this.next();
    this.fail(`Ожидалось имя${ctx ? ' ' + ctx : ''}, найдено ${this.describe(t)}`);
  }
  // Закрывающий 'end' с указанием, какой блок закрываем
  expectEnd(openWhat, openTok) {
    if (this.isKw('end')) return this.next();
    const same = this.peek().line === openTok.line;
    this.fail(`Ожидалось 'end'${same ? '' : ` (чтобы закрыть '${openWhat}' со строки ${openTok.line})`} для '${openWhat}', найдено ${this.describe(this.peek())}`);
  }

  // ---------------------------------------------------------------- блоки и операторы
  parseChunk() {
    const body = this.parseBlock();
    if (this.peek().t !== 'eof') {
      const t = this.peek();
      if (t.t === 'kw' && BLOCK_END.has(t.v)) this.fail(`Лишний '${t.v}': нет соответствующего открывающего оператора`, t);
      this.unexpected('', t);
    }
    return { type: 'Chunk', body, line: 1, col: 1 };
  }

  atBlockEnd() {
    const t = this.peek();
    return t.t === 'eof' || (t.t === 'kw' && BLOCK_END.has(t.v));
  }

  parseBlock() {
    const body = [];
    while (!this.atBlockEnd()) {
      const stat = this.parseStatement();
      this.acceptOp(';');
      body.push(stat);
      if (stat.type === 'Return') {
        if (!this.atBlockEnd()) this.fail("'return' должен быть последним оператором в блоке", this.peek());
        break;
      }
    }
    return body;
  }

  parseStatement() {
    const t = this.peek();
    const at = { line: t.line, col: t.col };

    if (t.t === 'kw') {
      switch (t.v) {
        case 'if': return this.parseIf();
        case 'while': {
          this.next();
          const cond = this.parseExpr();
          this.expectKw('do', "после условия 'while'");
          const body = this.parseBlock();
          this.expectEnd('while', t);
          return { type: 'While', cond, body, ...at };
        }
        case 'do': {
          this.next();
          const body = this.parseBlock();
          this.expectEnd('do', t);
          return { type: 'Do', body, ...at };
        }
        case 'for': return this.parseFor();
        case 'repeat': {
          this.next();
          const body = this.parseBlock();
          if (!this.isKw('until')) {
            this.fail(`Ожидалось 'until' (чтобы закрыть 'repeat' со строки ${t.line}), найдено ${this.describe(this.peek())}`);
          }
          this.next();
          const cond = this.parseExpr();
          return { type: 'Repeat', body, cond, ...at };
        }
        case 'function': return this.parseFunctionStat([]);
        case 'local': return this.parseLocal();
        case 'return': {
          this.next();
          let values = [];
          if (!this.atBlockEnd() && !this.isOp(';')) values = this.parseExprList();
          return { type: 'Return', values, ...at };
        }
        case 'break': this.next(); return { type: 'Break', ...at };
        default:
          this.unexpected(this.contextHint(t));
      }
    }

    if (t.t === 'op' && t.v === '@') {
      const attrs = this.parseAttributes();
      if (this.isKw('function')) return this.parseFunctionStat(attrs);
      if (this.isKw('local') && this.isKw('function', 1)) { this.next(); return this.parseLocalFunction(t); }
      this.fail("После атрибута '@' ожидалась функция");
    }

    if (t.t === 'name') {
      const n1 = this.peek(1);
      if (t.v === 'type' && n1.t === 'name' && (this.isOp('=', 2) || this.isOp('<', 2))) return this.parseTypeDecl(false);
      if (t.v === 'type' && this.isKw('function', 1)) { this.next(); return this.parseFunctionStat([]); }
      if (t.v === 'export' && n1.t === 'name' && n1.v === 'type') { this.next(); return this.parseTypeDecl(true); }
      if (t.v === 'continue') {
        const stopsExpr = n1.t === 'eof' || (n1.t === 'kw' && (BLOCK_END.has(n1.v) || ['if', 'local', 'return', 'break', 'for', 'while', 'repeat', 'do', 'function'].includes(n1.v))) ||
          (n1.t === 'name') || (n1.t === 'op' && n1.v === ';') ||
          (n1.line > t.line && !(n1.t === 'op' && ['(', '[', '.', ':'].includes(n1.v)));
        if (stopsExpr) { this.next(); return { type: 'Continue', ...at }; }
      }
    }
    return this.parseExprStat();
  }

  contextHint(t) {
    if (t.v === 'end') return "(лишний 'end' или пропущено начало блока)";
    if (t.v === 'then' || t.v === 'do') return `(лишнее '${t.v}')`;
    return '';
  }

  parseAttributes() {
    const attrs = [];
    while (this.isOp('@')) {
      this.next();
      if (this.isOp('[')) {
        this.next();
        while (!this.isOp(']') && this.peek().t !== 'eof') this.next();
        this.expectOp(']', 'в атрибуте');
      } else attrs.push(this.expectName('атрибута после @').v);
    }
    return attrs;
  }

  parseIf() {
    const t0 = this.next(); // if
    const clauses = [];
    let cond = this.parseExpr();
    this.expectKw('then', "после условия 'if'");
    clauses.push({ cond, body: this.parseBlock() });
    let elseBody = null;
    for (;;) {
      if (this.isKw('elseif')) {
        this.next();
        cond = this.parseExpr();
        this.expectKw('then', "после условия 'elseif'");
        clauses.push({ cond, body: this.parseBlock() });
      } else if (this.isKw('else')) {
        this.next();
        elseBody = this.parseBlock();
        break;
      } else break;
    }
    this.expectEnd('if', t0);
    return { type: 'If', clauses, else: elseBody, line: t0.line, col: t0.col };
  }

  parseFor() {
    const t0 = this.next(); // for
    const first = this.expectName("после 'for'");
    if (this.isOp('=')) {
      this.next();
      const start = this.parseExpr();
      this.expectOp(',', "в числовом 'for'");
      const limit = this.parseExpr();
      let step = null;
      if (this.acceptOp(',')) step = this.parseExpr();
      this.expectKw('do', "в 'for'");
      const body = this.parseBlock();
      this.expectEnd('for', t0);
      return { type: 'NumFor', var: first.v, start, limit, step, body, line: t0.line, col: t0.col };
    }
    const names = [first.v];
    if (this.acceptOp(':')) this.parseType();
    while (this.acceptOp(',')) {
      names.push(this.expectName("в списке переменных 'for'").v);
      if (this.acceptOp(':')) this.parseType();
    }
    this.expectKw('in', "в 'for ... in'");
    const exprs = this.parseExprList();
    this.expectKw('do', "в 'for ... in'");
    const body = this.parseBlock();
    this.expectEnd('for', t0);
    return { type: 'GenFor', names, exprs, body, line: t0.line, col: t0.col };
  }

  parseLocal() {
    const t0 = this.next(); // local
    if (this.isKw('function')) return this.parseLocalFunction(t0);
    const names = [];
    do {
      const nm = this.expectName("после 'local'");
      names.push({ name: nm.v, line: nm.line, col: nm.col });
      if (this.acceptOp(':')) this.parseType();
    } while (this.acceptOp(','));
    let values = [];
    if (this.acceptOp('=')) values = this.parseExprList();
    return { type: 'Local', names, values, line: t0.line, col: t0.col };
  }

  parseLocalFunction(t0) {
    this.expectKw('function');
    const nm = this.expectName("после 'local function'");
    const func = this.parseFuncBody(nm, false);
    return { type: 'LocalFunction', name: nm.v, func, line: t0.line, col: t0.col };
  }

  parseFunctionStat(attrs) {
    const t0 = this.next(); // function
    const nm = this.expectName("после 'function'");
    let target = { type: 'Name', name: nm.v, line: nm.line, col: nm.col };
    let isMethod = false;
    while (this.isOp('.')) {
      this.next();
      const f = this.expectName("после '.' в имени функции");
      target = { type: 'Member', object: target, name: f.v, line: f.line, col: f.col };
    }
    if (this.isOp(':')) {
      this.next();
      const f = this.expectName("после ':' в имени функции");
      target = { type: 'Member', object: target, name: f.v, line: f.line, col: f.col };
      isMethod = true;
    }
    const func = this.parseFuncBody(t0, isMethod);
    return { type: 'Function', target, isMethod, func, attrs, line: t0.line, col: t0.col };
  }

  parseTypeDecl(exported) {
    const t0 = this.next(); // 'type'
    const nm = this.expectName("после 'type'");
    if (this.isOp('<')) this.parseGenericParams();
    this.expectOp('=', `в объявлении типа '${nm.v}'`);
    this.parseType();
    return { type: 'TypeDecl', name: nm.v, exported, line: t0.line, col: t0.col };
  }

  parseExprStat() {
    const t0 = this.peek();
    const expr = this.parseSuffixedExp();
    const at = { line: t0.line, col: t0.col };
    const nt = this.peek();

    if (nt.t === 'op' && (nt.v === '=' || nt.v === ',')) {
      const targets = [expr];
      while (this.acceptOp(',')) targets.push(this.parseSuffixedExp());
      for (const tg of targets) {
        if (!['Name', 'Member', 'Index'].includes(tg.type)) this.fail('Эту часть выражения нельзя присваивать', t0);
      }
      this.expectOp('=', 'в присваивании');
      const values = this.parseExprList();
      return { type: 'Assign', targets, values, ...at };
    }
    if (nt.t === 'op' && COMPOUND.has(nt.v)) {
      if (!['Name', 'Member', 'Index'].includes(expr.type)) this.fail('Эту часть выражения нельзя присваивать', t0);
      this.next();
      const value = this.parseExpr();
      return { type: 'CompoundAssign', op: nt.v.slice(0, -1), target: expr, value, ...at };
    }
    if (expr.type === 'Call' || expr.type === 'MethodCall') return { type: 'CallStat', call: expr, ...at };
    this.fail('Неполный оператор: ожидалось присваивание или вызов функции', t0);
  }

  // ---------------------------------------------------------------- функции
  parseFuncBody(openTok, isMethod) {
    if (this.isOp('<')) this.parseGenericParams();
    this.expectOp('(', 'после имени функции');
    const params = [];
    let isVararg = false;
    if (!this.isOp(')')) {
      for (;;) {
        if (this.isOp('...')) {
          this.next();
          isVararg = true;
          if (this.acceptOp(':')) this.parseType();
          break;
        }
        const nm = this.expectName('в списке параметров');
        params.push(nm.v);
        if (this.acceptOp(':')) this.parseType();
        if (!this.acceptOp(',')) break;
      }
    }
    this.expectOp(')', 'после параметров функции');
    if (this.acceptOp(':')) this.parseReturnType();
    const body = this.parseBlock();
    const hostTok = openTok;
    this.expectEnd('function', hostTok);
    return { type: 'FunctionExpr', params, isVararg, isMethod, body, line: hostTok.line, col: hostTok.col };
  }

  // ---------------------------------------------------------------- выражения
  parseExprList() {
    const list = [this.parseExpr()];
    while (this.acceptOp(',')) list.push(this.parseExpr());
    return list;
  }

  binOpAt() {
    const t = this.peek();
    if (t.t === 'op' && BIN_PRI[t.v]) return t.v;
    if (t.t === 'kw' && (t.v === 'and' || t.v === 'or')) return t.v;
    return null;
  }

  parseExpr(limit = 0) {
    const t0 = this.peek();
    let left;
    if ((t0.t === 'kw' && t0.v === 'not') || (t0.t === 'op' && (t0.v === '-' || t0.v === '#'))) {
      this.next();
      const operand = this.parseExpr(UNARY_PRI);
      left = { type: 'Unary', op: t0.v, operand, line: t0.line, col: t0.col };
    } else {
      left = this.parseAssertExpr();
    }
    for (;;) {
      const op = this.binOpAt();
      if (!op || BIN_PRI[op][0] <= limit) break;
      const opTok = this.next();
      const right = this.parseExpr(BIN_PRI[op][1]);
      left = { type: 'Binary', op, left, right, line: opTok.line, col: opTok.col };
    }
    return left;
  }

  parseAssertExpr() {
    let e = this.parseSimpleExp();
    while (this.isOp('::')) {
      const t = this.next();
      this.parseType();
      e = { type: 'Cast', expr: e, line: t.line, col: t.col };
    }
    return e;
  }

  parseSimpleExp() {
    const t = this.peek();
    const at = { line: t.line, col: t.col };
    switch (t.t) {
      case 'num': this.next(); return { type: 'Number', value: t.v, ...at };
      case 'str': this.next(); return { type: 'String', value: t.v, ...at };
      case 'interp': this.next(); return this.buildInterp(t);
      case 'kw':
        if (t.v === 'nil') { this.next(); return { type: 'Nil', ...at }; }
        if (t.v === 'true') { this.next(); return { type: 'True', ...at }; }
        if (t.v === 'false') { this.next(); return { type: 'False', ...at }; }
        if (t.v === 'function') { this.next(); return this.parseFuncBody(t, false); }
        if (t.v === 'if') return this.parseIfExpr();
        break;
      case 'op':
        if (t.v === '...') { this.next(); return { type: 'Vararg', ...at }; }
        if (t.v === '{') return this.parseTable();
        if (t.v === '@') { this.parseAttributes(); if (this.isKw('function')) { const f = this.next(); return this.parseFuncBody(f, false); } }
        break;
      default:
    }
    return this.parseSuffixedExp();
  }

  buildInterp(t) {
    const parts = t.v.map((p) => {
      if (typeof p === 'string') return p;
      const sub = new Parser(tokenize(p.src, { line: p.line, col: p.col }));
      const expr = sub.parseExpr();
      if (sub.peek().t !== 'eof') sub.unexpected("в выражении внутри '{}'");
      return expr;
    });
    return { type: 'InterpString', parts, line: t.line, col: t.col };
  }

  parseIfExpr() {
    const t0 = this.next(); // if
    const cond = this.parseExpr();
    this.expectKw('then', "в if-выражении");
    const thenE = this.parseExpr();
    let elseE;
    if (this.isKw('elseif')) {
      // elseif → вложенное if-выражение
      this.toks[this.p] = { ...this.peek(), t: 'kw', v: 'if' };
      elseE = this.parseIfExpr();
    } else {
      this.expectKw('else', "в if-выражении (ветка else обязательна)");
      elseE = this.parseExpr();
    }
    return { type: 'IfExpr', cond, then: thenE, else: elseE, line: t0.line, col: t0.col };
  }

  parsePrimary() {
    const t = this.peek();
    if (t.t === 'name') { this.next(); return { type: 'Name', name: t.v, line: t.line, col: t.col }; }
    if (t.t === 'op' && t.v === '(') {
      this.next();
      const e = this.parseExpr();
      if (!this.isOp(')')) {
        this.fail(`Ожидалось ')' (чтобы закрыть '(' со строки ${t.line}), найдено ${this.describe(this.peek())}`);
      }
      this.next();
      return { type: 'Paren', expr: e, line: t.line, col: t.col };
    }
    if (t.t === 'eof') this.fail('Неожиданный конец файла: ожидалось выражение', t);
    this.unexpected('(ожидалось выражение)', t);
  }

  parseSuffixedExp() {
    let e = this.parsePrimary();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op') {
        if (t.v === '.') {
          this.next();
          const nm = this.expectName("после '.'");
          e = { type: 'Member', object: e, name: nm.v, line: nm.line, col: nm.col };
          continue;
        }
        if (t.v === '[') {
          this.next();
          const idx = this.parseExpr();
          if (!this.isOp(']')) this.fail(`Ожидалось ']' (чтобы закрыть '[' со строки ${t.line}), найдено ${this.describe(this.peek())}`);
          this.next();
          e = { type: 'Index', object: e, index: idx, line: t.line, col: t.col };
          continue;
        }
        if (t.v === ':') {
          this.next();
          const nm = this.expectName("после ':' (имя метода)");
          const args = this.parseCallArgs();
          e = { type: 'MethodCall', object: e, name: nm.v, args, line: nm.line, col: nm.col };
          continue;
        }
        if (t.v === '(' || t.v === '{') {
          const args = this.parseCallArgs();
          e = { type: 'Call', callee: e, args, line: t.line, col: t.col };
          continue;
        }
      } else if (t.t === 'str' || t.t === 'interp') {
        const args = this.parseCallArgs();
        e = { type: 'Call', callee: e, args, line: t.line, col: t.col };
        continue;
      }
      break;
    }
    return e;
  }

  parseCallArgs() {
    const t = this.peek();
    if (t.t === 'str') { this.next(); return [{ type: 'String', value: t.v, line: t.line, col: t.col }]; }
    if (t.t === 'interp') { this.next(); return [this.buildInterp(t)]; }
    if (t.t === 'op' && t.v === '{') return [this.parseTable()];
    if (t.t === 'op' && t.v === '(') {
      this.next();
      let args = [];
      if (!this.isOp(')')) args = this.parseExprList();
      if (!this.isOp(')')) {
        this.fail(`Ожидалось ')' (чтобы закрыть '(' со строки ${t.line}), найдено ${this.describe(this.peek())}`);
      }
      this.next();
      return args;
    }
    this.fail(`Ожидались аргументы вызова, найдено ${this.describe(t)}`, t);
  }

  parseTable() {
    const t0 = this.expectOp('{');
    const items = [];
    while (!this.isOp('}')) {
      const t = this.peek();
      if (t.t === 'eof') this.fail(`Ожидалось '}' (чтобы закрыть '{' со строки ${t0.line}), найден конец файла`);
      if (this.isOp('[')) {
        this.next();
        const key = this.parseExpr();
        this.expectOp(']', 'после ключа в таблице');
        this.expectOp('=', 'после ключа [..] в таблице');
        items.push({ kind: 'expr', key, value: this.parseExpr() });
      } else if (t.t === 'name' && this.isOp('=', 1)) {
        this.next(); this.next();
        items.push({ kind: 'named', key: t.v, value: this.parseExpr(), line: t.line });
      } else {
        items.push({ kind: 'pos', value: this.parseExpr() });
      }
      if (this.isOp(',') || this.isOp(';')) { this.next(); continue; }
      if (!this.isOp('}')) {
        this.fail(`Ожидалось '}' (чтобы закрыть '{' со строки ${t0.line}) или ',' между элементами, найдено ${this.describe(this.peek())}`);
      }
    }
    this.next();
    return { type: 'Table', items, line: t0.line, col: t0.col };
  }

  // ---------------------------------------------------------------- типы (разбираются и отбрасываются)
  parseGenericParams() {
    this.expectOp('<');
    if (!this.isOp('>')) {
      for (;;) {
        this.expectName('в списке generic-параметров');
        this.acceptOp('...');
        if (this.acceptOp('=')) this.parseType();
        if (!this.acceptOp(',')) break;
      }
    }
    this.expectOp('>', 'в списке generic-параметров');
  }

  parseReturnType() {
    if (this.isOp('...')) { this.next(); this.parseType(); return; }
    this.parseType();
    // пакет `A, B` в списке возвратов допускается только в скобках — разбирается parseType
  }

  parseType() {
    if (this.isOp('|') || this.isOp('&')) this.next(); // ведущий разделитель
    this.parseSimpleType();
    while (this.isOp('|') || this.isOp('&') || this.isOp('?')) {
      if (this.acceptOp('?')) continue;
      this.next();
      this.parseSimpleType();
    }
  }

  parseTypeList(close) {
    // список типов в () или <>; допускает `name: T` и `...T`
    if (this.isOp(close)) return;
    for (;;) {
      if (this.isOp('...')) { this.next(); this.parseType(); } else if (this.peek().t === 'name' && this.isOp(':', 1)) {
        this.next(); this.next(); this.parseType();
      } else {
        this.parseType();
        this.acceptOp('...'); // generic pack `T...`
      }
      if (!this.acceptOp(',')) break;
    }
  }

  parseSimpleType() {
    const t = this.peek();
    if (t.t === 'kw' && (t.v === 'nil' || t.v === 'true' || t.v === 'false')) { this.next(); return; }
    if (t.t === 'str') { this.next(); return; }
    if (t.t === 'name') {
      this.next();
      if (t.v === 'typeof' && this.isOp('(')) {
        this.next();
        this.parseExpr();
        this.expectOp(')', "после typeof(...)");
        return;
      }
      while (this.isOp('.')) { this.next(); this.expectName("в имени типа после '.'"); }
      if (this.isOp('<')) {
        this.next();
        this.parseTypeList('>');
        this.expectOp('>', 'в списке параметров типа');
      }
      return;
    }
    if (t.t === 'op') {
      if (t.v === '{') { this.parseTableType(t); return; }
      if (t.v === '<') { // generic function type: <T>(a: T) -> T
        this.parseGenericParams();
        this.parseFunctionTypeRest();
        return;
      }
      if (t.v === '(') {
        this.next();
        this.parseTypeList(')');
        if (!this.isOp(')')) this.fail(`Ожидалось ')' (чтобы закрыть '(' со строки ${t.line}) в типе, найдено ${this.describe(this.peek())}`);
        this.next();
        if (this.isOp('->')) { this.next(); this.parseReturnType(); }
        return;
      }
    }
    this.fail(`Ожидался тип, найдено ${this.describe(t)}`, t);
  }

  parseFunctionTypeRest() {
    this.expectOp('(', 'в типе функции');
    this.parseTypeList(')');
    this.expectOp(')', 'в типе функции');
    this.expectOp('->', 'в типе функции');
    this.parseReturnType();
  }

  parseTableType(open) {
    this.next(); // {
    if (!this.isOp('}')) {
      for (;;) {
        if (this.isOp('[')) {
          this.next(); this.parseType(); this.expectOp(']', 'в типе таблицы');
          this.expectOp(':', 'в типе таблицы'); this.parseType();
        } else if (this.peek().t === 'name' && (this.isOp(':', 1) || (this.peek().v === 'read' || this.peek().v === 'write') && this.peek(1).t === 'name' && this.isOp(':', 2))) {
          if (!this.isOp(':', 1)) this.next();
          this.next(); this.next(); this.parseType();
        } else {
          this.parseType(); // массив { T }
        }
        if (!(this.acceptOp(',') || this.acceptOp(';'))) break;
        if (this.isOp('}')) break;
      }
    }
    if (!this.isOp('}')) this.fail(`Ожидалось '}' (чтобы закрыть '{' со строки ${open.line}) в типе, найдено ${this.describe(this.peek())}`);
    this.next();
  }
}

/** Разбирает исходник. Бросает LuauSyntaxError{line,col,message}. */
export function parse(src) {
  const tokens = tokenize(src);
  return new Parser(tokens).parseChunk();
}

/** Не бросает: возвращает { ast, error }. */
export function tryParse(src) {
  try {
    return { ast: parse(src), error: null };
  } catch (e) {
    if (e instanceof LuauSyntaxError) return { ast: null, error: { line: e.line, col: e.col, message: e.message } };
    throw e;
  }
}

/** Обход AST: visitor(node, parent) → false чтобы не заходить в детей. */
export function walk(node, visitor, parent = null) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const c of node) walk(c, visitor, parent); return; }
  if (node.type) {
    if (visitor(node, parent) === false) return;
  }
  for (const k of Object.keys(node)) {
    if (k === 'line' || k === 'col' || k === 'type') continue;
    const v = node[k];
    if (v && typeof v === 'object') walk(v, visitor, node.type ? node : parent);
  }
}
