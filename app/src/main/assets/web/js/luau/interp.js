// Мини-интерпретатор Luau для вычисления конфигов-ModuleScript (как LabLayout.lua).
// Поддержано всё, что нужно данным: таблицы, локальные функции, циклы, table.*, math.*, string.*,
// Color3/Vector3 (как значения), compound-присваивание, if-выражения, интерполяция строк.
// Roblox API (Instance, game и т.п.) здесь намеренно недоступно: конфиг обязан быть чистыми данными.

import { parse } from './parser.js';

export class LuaRuntimeError extends Error {
  constructor(message, line) {
    super(message);
    this.name = 'LuaRuntimeError';
    this.line = line || 0;
  }
}

const MAX_STEPS = 3_000_000;

export class LTable {
  constructor() { this.hash = new Map(); }
  static key(k) {
    if (typeof k === 'number' && Object.is(k, -0)) return 0;
    return k;
  }
  get(k) { return this.hash.get(LTable.key(k)); }
  set(k, v) {
    k = LTable.key(k);
    if (v === undefined || v === null) this.hash.delete(k); else this.hash.set(k, v);
  }
  length() { let n = 0; while (this.hash.has(n + 1)) n++; return n; }
  /** Ключи в порядке Lua-обхода: сначала 1..n, затем остальные в порядке вставки. */
  keys() {
    const n = this.length();
    const out = [];
    for (let i = 1; i <= n; i++) out.push(i);
    for (const k of this.hash.keys()) if (!(typeof k === 'number' && Number.isInteger(k) && k >= 1 && k <= n)) out.push(k);
    return out;
  }
}

const isTable = (v) => v instanceof LTable;
const isFn = (v) => typeof v === 'function';

export function typeName(v) {
  if (v === undefined || v === null) return 'nil';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'string') return 'string';
  if (isTable(v)) return 'table';
  if (isFn(v)) return 'function';
  if (v && v.__type) return 'userdata';
  return 'userdata';
}

export function tostr(v) {
  if (v === undefined || v === null) return 'nil';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    if (v === Infinity) return 'inf';
    if (v === -Infinity) return '-inf';
    if (Number.isNaN(v)) return 'nan';
    return String(Number(v.toPrecision(14)));
  }
  if (typeof v === 'string') return v;
  if (isTable(v)) return 'table';
  if (isFn(v)) return 'function';
  if (v.__type === 'Color3') return `${v.r}, ${v.g}, ${v.b}`;
  if (v.__type === 'Vector3') return `${v.x}, ${v.y}, ${v.z}`;
  return String(v.__type || 'userdata');
}

const truthy = (v) => !(v === undefined || v === null || v === false);

class Scope {
  constructor(parent) { this.vars = new Map(); this.parent = parent; }
  find(name) {
    for (let s = this; s; s = s.parent) if (s.vars.has(name)) return s;
    return null;
  }
}

// ---------------------------------------------------------------- стандартная библиотека
function fmt(format, args, line) {
  let ai = 0;
  return format.replace(/%([-+ 0#]*)(\d+)?(?:\.(\d+))?([diuxXfgGeEsqc%])/g, (m, flags, width, prec, conv) => {
    if (conv === '%') return '%';
    if (ai >= args.length && conv !== '%') throw new LuaRuntimeError(`bad argument #${ai + 2} to 'format' (no value)`, line);
    const a = args[ai++];
    let s;
    switch (conv) {
      case 'd': case 'i': case 'u': s = String(Math.trunc(Number(a))); break;
      case 'x': s = Math.trunc(Number(a)).toString(16); break;
      case 'X': s = Math.trunc(Number(a)).toString(16).toUpperCase(); break;
      case 'f': s = Number(a).toFixed(prec === undefined ? 6 : Number(prec)); break;
      case 'e': case 'E': s = Number(a).toExponential(prec === undefined ? 6 : Number(prec)); break;
      case 'g': case 'G': s = String(Number(Number(a).toPrecision(prec === undefined ? 6 : Number(prec) || 1))); break;
      case 'c': s = String.fromCharCode(Number(a)); break;
      case 'q': s = JSON.stringify(tostr(a)); break;
      default: s = tostr(a);
        if (prec !== undefined) s = s.slice(0, Number(prec));
    }
    if (flags.includes('+') && /^[0-9]/.test(s) && 'dfieEgG'.includes(conv)) s = '+' + s;
    if (width) {
      const w = Number(width);
      if (flags.includes('-')) s = s.padEnd(w, ' ');
      else s = s.padStart(w, flags.includes('0') && conv !== 's' ? '0' : ' ');
    }
    return s;
  });
}

function makeStdlib(out) {
  const G = new Map();
  const lib = (obj) => {
    const t = new LTable();
    for (const [k, v] of Object.entries(obj)) t.set(k, typeof v === 'function' ? wrap(v) : v);
    return t;
  };
  // wrap: удобная JS-сигнатура (…args) → значение | массив значений (через Multi)
  class Multi { constructor(a) { this.a = a; } }
  function wrap(f) { return (args) => { const r = f(...args); return r instanceof Multi ? r.a : [r]; }; }
  const num = (v, fn, i = 1) => {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
    throw new LuaRuntimeError(`invalid argument #${i} to '${fn}' (number expected, got ${typeName(v)})`);
  };

  G.set('math', lib({
    pi: Math.PI, huge: Infinity,
    floor: (x) => Math.floor(num(x, 'floor')), ceil: (x) => Math.ceil(num(x, 'ceil')),
    abs: (x) => Math.abs(num(x, 'abs')), sqrt: (x) => Math.sqrt(num(x, 'sqrt')),
    sin: (x) => Math.sin(num(x, 'sin')), cos: (x) => Math.cos(num(x, 'cos')), tan: (x) => Math.tan(num(x, 'tan')),
    atan: (x) => Math.atan(num(x, 'atan')), atan2: (y, x) => Math.atan2(num(y, 'atan2'), num(x, 'atan2', 2)),
    rad: (x) => num(x, 'rad') * Math.PI / 180, deg: (x) => num(x, 'deg') * 180 / Math.PI,
    exp: (x) => Math.exp(num(x, 'exp')), log: (x, b) => (b === undefined ? Math.log(num(x, 'log')) : Math.log(num(x, 'log')) / Math.log(num(b, 'log', 2))),
    pow: (a, b) => num(a, 'pow') ** num(b, 'pow', 2),
    max: (...a) => Math.max(...a.map((v, i) => num(v, 'max', i + 1))),
    min: (...a) => Math.min(...a.map((v, i) => num(v, 'min', i + 1))),
    clamp: (x, lo, hi) => Math.min(Math.max(num(x, 'clamp'), num(lo, 'clamp', 2)), num(hi, 'clamp', 3)),
    round: (x) => { const n = num(x, 'round'); return n < 0 ? -Math.round(-n) : Math.round(n); },
    sign: (x) => Math.sign(num(x, 'sign')),
    fmod: (a, b) => num(a, 'fmod') % num(b, 'fmod', 2),
    random: () => 0.5, // детерминированно: конфиги не должны зависеть от случайности
    noise: () => 0,
  }));

  G.set('string', lib({
    format: (f, ...a) => fmt(tostr(f), a),
    rep: (s, n, sep) => { const parts = new Array(Math.max(0, Math.floor(num(n, 'rep', 2)))).fill(tostr(s)); return parts.join(sep === undefined ? '' : tostr(sep)); },
    sub: (s, i, j) => {
      s = tostr(s); const n = s.length;
      let a = Math.trunc(num(i === undefined ? 1 : i, 'sub', 2)); let b = Math.trunc(num(j === undefined ? -1 : j, 'sub', 3));
      if (a < 0) a = Math.max(n + a + 1, 1); else if (a === 0) a = 1;
      if (b < 0) b = n + b + 1; else if (b > n) b = n;
      return a > b ? '' : s.slice(a - 1, b);
    },
    len: (s) => tostr(s).length,
    upper: (s) => tostr(s).toUpperCase(), lower: (s) => tostr(s).toLowerCase(),
    reverse: (s) => [...tostr(s)].reverse().join(''),
    byte: (s, i = 1) => tostr(s).charCodeAt(Math.trunc(i) - 1),
    char: (...a) => String.fromCharCode(...a.map(Number)),
  }));

  const tbl = new LTable();
  // table.insert: различаем форму с 2 и с 3 аргументами
  tbl.set('insert', (args) => {
    const t = args[0];
    if (!isTable(t)) throw new LuaRuntimeError(`invalid argument #1 to 'insert' (table expected, got ${typeName(t)})`);
    const n = t.length();
    if (args.length >= 3) {
      const pos = Math.trunc(num(args[1], 'insert', 2));
      for (let i = n; i >= pos; i--) t.set(i + 1, t.get(i));
      t.set(pos, args[2]);
    } else t.set(n + 1, args[1]);
    return [];
  });
  tbl.set('remove', (args) => {
    const t = args[0];
    if (!isTable(t)) throw new LuaRuntimeError(`invalid argument #1 to 'remove' (table expected, got ${typeName(t)})`);
    const n = t.length();
    const pos = args[1] === undefined ? n : Math.trunc(num(args[1], 'remove', 2));
    if (n === 0) return [undefined];
    const v = t.get(pos);
    for (let i = pos; i < n; i++) t.set(i, t.get(i + 1));
    t.set(n, undefined);
    return [v];
  });
  tbl.set('concat', (args) => {
    const [t, sep, i, j] = args;
    const n = t.length();
    const from = i === undefined ? 1 : i; const to = j === undefined ? n : j;
    const parts = [];
    for (let k = from; k <= to; k++) parts.push(tostr(t.get(k)));
    return [parts.join(sep === undefined ? '' : tostr(sep))];
  });
  tbl.set('unpack', (args) => {
    const [t, i, j] = args;
    const from = i === undefined ? 1 : i; const to = j === undefined ? t.length() : j;
    const r = [];
    for (let k = from; k <= to; k++) r.push(t.get(k));
    return r;
  });
  tbl.set('find', (args) => {
    const [t, v, init] = args;
    const n = t.length();
    for (let k = init === undefined ? 1 : init; k <= n; k++) if (t.get(k) === v) return [k];
    return [undefined];
  });
  tbl.set('clear', (args) => { args[0].hash.clear(); return []; });
  tbl.set('getn', (args) => [args[0].length()]);
  tbl.set('sort', (args) => {
    const [t, cmp] = args;
    const n = t.length();
    const arr = [];
    for (let k = 1; k <= n; k++) arr.push(t.get(k));
    const less = cmp
      ? (a, b) => truthy(cmp([a, b])[0])
      : (a, b) => {
        if (typeof a !== typeof b) throw new LuaRuntimeError(`attempt to compare ${typeName(a)} with ${typeName(b)}`);
        return a < b;
      };
    arr.sort((a, b) => (less(a, b) ? -1 : less(b, a) ? 1 : 0));
    arr.forEach((v, k) => t.set(k + 1, v));
    return [];
  });
  G.set('table', tbl);
  G.set('unpack', tbl.get('unpack'));

  const color3 = new LTable();
  const c255 = (v) => Math.max(0, Math.min(255, Math.round(num(v, 'Color3'))));
  color3.set('fromRGB', (a) => [{ __type: 'Color3', r: c255(a[0] ?? 0), g: c255(a[1] ?? 0), b: c255(a[2] ?? 0) }]);
  color3.set('new', (a) => [{ __type: 'Color3', r: c255((a[0] ?? 0) * 255), g: c255((a[1] ?? 0) * 255), b: c255((a[2] ?? 0) * 255) }]);
  G.set('Color3', color3);
  const vec3 = new LTable();
  vec3.set('new', (a) => [{ __type: 'Vector3', x: num(a[0] ?? 0, 'Vector3.new'), y: num(a[1] ?? 0, 'Vector3.new'), z: num(a[2] ?? 0, 'Vector3.new') }]);
  G.set('Vector3', vec3);
  const vec2 = new LTable();
  vec2.set('new', (a) => [{ __type: 'Vector2', x: num(a[0] ?? 0, 'Vector2.new'), y: num(a[1] ?? 0, 'Vector2.new') }]);
  G.set('Vector2', vec2);

  const base = {
    print: (...a) => { out.push(a.map(tostr).join('\t')); return new Multi([]); },
    warn: (...a) => { out.push(a.map(tostr).join('\t')); return new Multi([]); },
    tostring: (v) => tostr(v),
    tonumber: (v, base2) => {
      if (typeof v === 'number') return v;
      if (typeof v !== 'string') return undefined;
      const s = v.trim();
      if (base2 !== undefined) { const n = parseInt(s, base2); return Number.isNaN(n) ? undefined : n; }
      if (s === '' || Number.isNaN(Number(s))) return undefined;
      return Number(s);
    },
    type: (v) => typeName(v),
    typeof: (v) => (v && v.__type) ? v.__type : typeName(v),
    select: (n, ...rest) => (n === '#' ? rest.length : new Multi(rest.slice(Math.trunc(n) - 1))),
    rawget: (t, k) => t.get(k), rawset: (t, k, v) => { t.set(k, v); return t; },
    rawequal: (a, b) => a === b, rawlen: (t) => t.length(),
    setmetatable: (t) => t, getmetatable: () => undefined,
    assert: (v, msg) => { if (!truthy(v)) throw new LuaRuntimeError(msg === undefined ? 'assertion failed!' : tostr(msg)); return new Multi([v]); },
    error: (msg) => { throw new LuaRuntimeError(tostr(msg)); },
  };
  for (const [k, f] of Object.entries(base)) G.set(k, wrap(f));
  G.set('ipairs', (a) => {
    const t = a[0];
    if (!isTable(t)) throw new LuaRuntimeError(`bad argument #1 to 'ipairs' (table expected, got ${typeName(t)})`);
    return [(s) => { const i = s[1] + 1; const v = t.get(i); return v === undefined ? [undefined] : [i, v]; }, t, 0];
  });
  const pairsFn = (a) => {
    const t = a[0];
    if (!isTable(t)) throw new LuaRuntimeError(`bad argument #1 to 'pairs' (table expected, got ${typeName(t)})`);
    const keys = t.keys(); let i = 0;
    return [() => {
      while (i < keys.length) { const k = keys[i++]; const v = t.get(k); if (v !== undefined) return [k, v]; }
      return [undefined];
    }, t, undefined];
  };
  G.set('pairs', pairsFn);
  G.set('next', (a) => { const t = a[0]; const keys = t.keys(); let i = a[1] === undefined ? 0 : keys.indexOf(a[1]) + 1; while (i < keys.length) { const k = keys[i++]; const v = t.get(k); if (v !== undefined) return [k, v]; } return [undefined]; });
  G.set('pcall', (a) => {
    try { return [true, ...a[0](a.slice(1))]; } catch (e) { if (e instanceof LuaRuntimeError) return [false, e.message]; throw e; }
  });
  G.set('_VERSION', 'Luau');
  return G;
}

// ---------------------------------------------------------------- интерпретатор
class Interp {
  constructor(out) {
    this.out = out;
    this.globals = makeStdlib(out);
    this.steps = 0;
  }

  tick(node) {
    if (++this.steps > MAX_STEPS) throw new LuaRuntimeError('Слишком долгое выполнение (возможен бесконечный цикл)', node && node.line);
  }

  err(node, msg) { return new LuaRuntimeError(msg, node && node.line); }

  lookup(scope, name) {
    const s = scope.find(name);
    if (s) return s.vars.get(name);
    return this.globals.get(name);
  }

  assignName(scope, name, value) {
    const s = scope.find(name);
    if (s) s.vars.set(name, value); else this.globals.set(name, value);
  }

  index(obj, key, node, desc) {
    if (isTable(obj)) return obj.get(key);
    if (typeof obj === 'string') {
      const sl = this.globals.get('string');
      return sl.get(key);
    }
    if (obj && obj.__type === 'Color3') {
      const m = { R: obj.r / 255, G: obj.g / 255, B: obj.b / 255 };
      return m[key];
    }
    if (obj && obj.__type === 'Vector3') return { X: obj.x, Y: obj.y, Z: obj.z, x: obj.x, y: obj.y, z: obj.z }[key];
    if (obj && obj.__type === 'Vector2') return { X: obj.x, Y: obj.y, x: obj.x, y: obj.y }[key];
    throw this.err(node, `attempt to index ${typeName(obj)} value${desc ? ` '${desc}'` : ''}`);
  }

  describe(e) {
    if (!e) return '';
    if (e.type === 'Name') return e.name;
    if (e.type === 'Member') return `${this.describe(e.object)}.${e.name}`;
    return '';
  }

  // Возвращает массив значений
  evalMulti(exprs, scope) {
    const out = [];
    exprs.forEach((e, i) => {
      if (i === exprs.length - 1 && (e.type === 'Call' || e.type === 'MethodCall' || e.type === 'Vararg')) out.push(...this.evalRaw(e, scope));
      else out.push(this.eval(e, scope));
    });
    return out;
  }

  eval(e, scope) {
    const v = this.evalRaw(e, scope);
    return Array.isArray(v) ? v[0] : v;
  }

  // Call/MethodCall/Vararg возвращают массив; остальные — одно значение
  evalRaw(e, scope) {
    this.tick(e);
    switch (e.type) {
      case 'Number': return e.value;
      case 'String': return e.value;
      case 'Nil': return undefined;
      case 'True': return true;
      case 'False': return false;
      case 'Vararg': return scope.find('...') ? scope.find('...').vars.get('...') : [];
      case 'Name': return this.lookup(scope, e.name);
      case 'Paren': return this.eval(e.expr, scope);
      case 'Cast': return this.eval(e.expr, scope);
      case 'Member': return this.index(this.eval(e.object, scope), e.name, e, this.describe(e.object));
      case 'Index': return this.index(this.eval(e.object, scope), this.eval(e.index, scope), e, this.describe(e.object));
      case 'Table': return this.evalTable(e, scope);
      case 'FunctionExpr': return this.makeFunction(e, scope);
      case 'IfExpr': return truthy(this.eval(e.cond, scope)) ? this.eval(e.then, scope) : this.eval(e.else, scope);
      case 'InterpString': return e.parts.map((p) => (typeof p === 'string' ? p : tostr(this.eval(p, scope)))).join('');
      case 'Unary': return this.unary(e, scope);
      case 'Binary': return this.binary(e, scope);
      case 'Call': {
        const f = this.eval(e.callee, scope);
        if (!isFn(f)) throw this.err(e, `attempt to call ${typeName(f)} value${this.describe(e.callee) ? ` '${this.describe(e.callee)}'` : ''}`);
        return this.callFn(f, this.evalMulti(e.args, scope), e);
      }
      case 'MethodCall': {
        const obj = this.eval(e.object, scope);
        const f = this.index(obj, e.name, e, this.describe(e.object));
        if (!isFn(f)) throw this.err(e, `attempt to call a ${typeName(f)} value (method '${e.name}')`);
        return this.callFn(f, [obj, ...this.evalMulti(e.args, scope)], e);
      }
      default: throw this.err(e, `Неподдерживаемое выражение: ${e.type}`);
    }
  }

  callFn(f, args, node) {
    this.tick(node);
    try {
      return f(args);
    } catch (ex) {
      if (ex instanceof LuaRuntimeError && !ex.line && node) ex.line = node.line;
      throw ex;
    }
  }

  makeFunction(fe, scope) {
    return (args) => {
      const s = new Scope(scope);
      fe.params.forEach((p, i) => s.vars.set(p, args[i]));
      if (fe.isVararg) s.vars.set('...', args.slice(fe.params.length));
      const r = this.execBlock(fe.body, s);
      return r && r.type === 'return' ? r.values : [];
    };
  }

  evalTable(e, scope) {
    const t = new LTable();
    let n = 0;
    e.items.forEach((it, i) => {
      if (it.kind === 'pos') {
        if (i === e.items.length - 1 && (it.value.type === 'Call' || it.value.type === 'MethodCall' || it.value.type === 'Vararg')) {
          for (const v of this.evalRaw(it.value, scope)) t.set(++n, v);
        } else { const v = this.eval(it.value, scope); n++; if (v !== undefined) t.set(n, v); }
      } else if (it.kind === 'named') {
        t.set(it.key, this.eval(it.value, scope));
      } else {
        const k = this.eval(it.key, scope);
        if (k === undefined) throw this.err(e, 'table index is nil');
        t.set(k, this.eval(it.value, scope));
      }
    });
    return t;
  }

  toNum(v, node, op) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
    throw this.err(node, `attempt to perform arithmetic (${op}) on ${typeName(v)} value`);
  }

  unary(e, scope) {
    const v = this.eval(e.operand, scope);
    switch (e.op) {
      case '-': return -this.toNum(v, e, 'unm');
      case 'not': return !truthy(v);
      case '#':
        if (typeof v === 'string') return v.length;
        if (isTable(v)) return v.length();
        throw this.err(e, `attempt to get length of ${typeName(v)} value`);
      default: throw this.err(e, `Неподдерживаемый оператор ${e.op}`);
    }
  }

  binary(e, scope) {
    if (e.op === 'and') { const l = this.eval(e.left, scope); return truthy(l) ? this.eval(e.right, scope) : l; }
    if (e.op === 'or') { const l = this.eval(e.left, scope); return truthy(l) ? l : this.eval(e.right, scope); }
    const l = this.eval(e.left, scope);
    const r = this.eval(e.right, scope);
    return this.arith(e.op, l, r, e);
  }

  arith(op, l, r, node) {
    switch (op) {
      case '+': return this.toNum(l, node, 'add') + this.toNum(r, node, 'add');
      case '-': return this.toNum(l, node, 'sub') - this.toNum(r, node, 'sub');
      case '*': return this.toNum(l, node, 'mul') * this.toNum(r, node, 'mul');
      case '/': return this.toNum(l, node, 'div') / this.toNum(r, node, 'div');
      case '//': return Math.floor(this.toNum(l, node, 'idiv') / this.toNum(r, node, 'idiv'));
      case '%': { const a = this.toNum(l, node, 'mod'); const b = this.toNum(r, node, 'mod'); return a - Math.floor(a / b) * b; }
      case '^': return this.toNum(l, node, 'pow') ** this.toNum(r, node, 'pow');
      case '..': {
        const ok = (v) => typeof v === 'string' || typeof v === 'number';
        if (!ok(l) || !ok(r)) throw this.err(node, `attempt to concatenate ${typeName(ok(l) ? r : l)} value`);
        return tostr(l) + tostr(r);
      }
      case '==': return l === r || (l && r && l.__type && l.__type === r.__type && JSON.stringify(l) === JSON.stringify(r));
      case '~=': return !this.arith('==', l, r, node);
      case '<': case '<=': case '>': case '>=': {
        if (!((typeof l === 'number' && typeof r === 'number') || (typeof l === 'string' && typeof r === 'string'))) {
          throw this.err(node, `attempt to compare ${typeName(l)} ${op === '<' || op === '<=' ? 'with' : 'with'} ${typeName(r)}`);
        }
        return op === '<' ? l < r : op === '<=' ? l <= r : op === '>' ? l > r : l >= r;
      }
      default: throw this.err(node, `Неподдерживаемый оператор ${op}`);
    }
  }

  // ---- операторы
  execBlock(body, scope) {
    for (const st of body) {
      const r = this.exec(st, scope);
      if (r) return r;
    }
    return undefined;
  }

  setTarget(t, value, scope) {
    if (t.type === 'Name') { this.assignName(scope, t.name, value); return; }
    if (t.type === 'Member' || t.type === 'Index') {
      const obj = this.eval(t.object, scope);
      const key = t.type === 'Member' ? t.name : this.eval(t.index, scope);
      if (!isTable(obj)) throw this.err(t, `attempt to index ${typeName(obj)} value${this.describe(t.object) ? ` '${this.describe(t.object)}'` : ''}`);
      if (key === undefined) throw this.err(t, 'table index is nil');
      obj.set(key, value);
      return;
    }
    throw this.err(t, 'Недопустимая цель присваивания');
  }

  exec(st, scope) {
    this.tick(st);
    switch (st.type) {
      case 'Local': {
        const vals = this.evalMulti(st.values, scope);
        st.names.forEach((n, i) => scope.vars.set(n.name, vals[i]));
        return undefined;
      }
      case 'LocalFunction': {
        scope.vars.set(st.name, undefined);
        scope.vars.set(st.name, this.makeFunction(st.func, scope));
        return undefined;
      }
      case 'Function': {
        let f = this.makeFunction(st.func, scope);
        if (st.isMethod) { const inner = f; f = (args) => inner(args); st.func.params.unshift('self'); }
        this.setTarget(st.target, f, scope);
        return undefined;
      }
      case 'Assign': {
        const vals = this.evalMulti(st.values, scope);
        st.targets.forEach((t, i) => this.setTarget(t, vals[i], scope));
        return undefined;
      }
      case 'CompoundAssign': {
        const cur = this.eval(st.target, scope);
        this.setTarget(st.target, this.arith(st.op, cur, this.eval(st.value, scope), st), scope);
        return undefined;
      }
      case 'CallStat': this.evalRaw(st.call, scope); return undefined;
      case 'Do': return this.execBlock(st.body, new Scope(scope));
      case 'Return': return { type: 'return', values: this.evalMulti(st.values, scope) };
      case 'Break': return { type: 'break' };
      case 'Continue': return { type: 'continue' };
      case 'If': {
        for (const c of st.clauses) if (truthy(this.eval(c.cond, scope))) return this.execBlock(c.body, new Scope(scope));
        return st.else ? this.execBlock(st.else, new Scope(scope)) : undefined;
      }
      case 'While': {
        while (truthy(this.eval(st.cond, scope))) {
          this.tick(st);
          const r = this.execBlock(st.body, new Scope(scope));
          if (r) { if (r.type === 'break') break; if (r.type === 'continue') continue; return r; }
        }
        return undefined;
      }
      case 'Repeat': {
        for (;;) {
          this.tick(st);
          const s = new Scope(scope);
          const r = this.execBlock(st.body, s);
          if (r) { if (r.type === 'break') break; if (r.type !== 'continue') return r; }
          if (truthy(this.eval(st.cond, s))) break;
        }
        return undefined;
      }
      case 'NumFor': {
        const a = this.toNum(this.eval(st.start, scope), st, 'for');
        const b = this.toNum(this.eval(st.limit, scope), st, 'for');
        const step = st.step ? this.toNum(this.eval(st.step, scope), st, 'for') : 1;
        if (step === 0) throw this.err(st, "'for' step is zero");
        for (let i = a; step > 0 ? i <= b : i >= b; i += step) {
          this.tick(st);
          const s = new Scope(scope);
          s.vars.set(st.var, i);
          const r = this.execBlock(st.body, s);
          if (r) { if (r.type === 'break') break; if (r.type === 'continue') continue; return r; }
        }
        return undefined;
      }
      case 'GenFor': {
        let vals = this.evalMulti(st.exprs, scope);
        let [f, state, ctl] = vals;
        if (isTable(f)) { [f, state, ctl] = this.globals.get('pairs')([f]); }
        if (!isFn(f)) throw this.err(st, `attempt to iterate over a ${typeName(f)} value`);
        for (;;) {
          this.tick(st);
          const res = this.callFn(f, [state, ctl], st);
          if (res[0] === undefined) break;
          ctl = res[0];
          const s = new Scope(scope);
          st.names.forEach((n, i) => s.vars.set(typeof n === 'string' ? n : n.name, res[i]));
          const r = this.execBlock(st.body, s);
          if (r) { if (r.type === 'break') break; if (r.type === 'continue') continue; return r; }
        }
        return undefined;
      }
      case 'TypeDecl': return undefined;
      default: throw this.err(st, `Неподдерживаемый оператор: ${st.type}`);
    }
  }
}

/**
 * Выполняет ModuleScript и возвращает значение `return`.
 * @returns {{ value:any, output:string[] }}
 * @throws LuauSyntaxError | LuaRuntimeError
 */
export function runModule(src) {
  const ast = parse(src);
  const out = [];
  const it = new Interp(out);
  const r = it.execBlock(ast.body, new Scope(null));
  const value = r && r.type === 'return' ? r.values[0] : undefined;
  return { value, output: out };
}

/** Lua-значение → обычный JS (таблицы 1..n → массивы, остальные → объекты; Color3 → {r,g,b}). */
export function toJs(v) {
  if (isTable(v)) {
    const n = v.length();
    if (n === v.hash.size) { const a = []; for (let i = 1; i <= n; i++) a.push(toJs(v.get(i))); return a; }
    const o = {};
    for (const k of v.keys()) o[String(k)] = toJs(v.get(k));
    return o;
  }
  if (v && v.__type === 'Color3') return { r: v.r, g: v.g, b: v.b };
  if (v && v.__type === 'Vector3') return { x: v.x, y: v.y, z: v.z };
  if (isFn(v)) return undefined;
  return v;
}
