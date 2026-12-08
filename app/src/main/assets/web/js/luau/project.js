// Проверка проекта Roblox-скриптов: синтаксис Luau + статический анализ require / WaitForChild.
//
// Модель: из путей файлов строится дерево DataModel (как в Rojo):
//   src/ReplicatedStorage/X.lua            → ReplicatedStorage.X (ModuleScript)
//   src/ServerScriptService/X.server.lua   → ServerScriptService.X (Script)
//   src/StarterPlayerScripts/X.client.lua  → StarterPlayer.StarterPlayerScripts.X (LocalScript)
// Объекты, которые скрипты создают во время игры (Instance.new + .Name = "…", помощники вида
// makeFolder("Shell")), собираются в реестр: WaitForChild на такое имя считается корректным.

import { tryParse, walk } from './parser.js';

export const SERVICES = new Set([
  'Workspace', 'Players', 'Lighting', 'ReplicatedStorage', 'ReplicatedFirst', 'ServerScriptService', 'ServerStorage',
  'StarterGui', 'StarterPack', 'StarterPlayer', 'SoundService', 'TweenService', 'RunService', 'CollectionService',
  'UserInputService', 'ContextActionService', 'Debris', 'HttpService', 'MarketplaceService', 'TeleportService',
  'PhysicsService', 'PathfindingService', 'TextService', 'GuiService', 'ProximityPromptService', 'DataStoreService',
  'MessagingService', 'BadgeService', 'Chat', 'Teams', 'TextChatService', 'LocalizationService', 'GroupService',
  'AssetService', 'ContentProvider', 'SocialService', 'VRService', 'HapticService', 'Stats', 'RunService',
  'InsertService', 'MemoryStoreService', 'PolicyService', 'StarterPlayerScripts', 'NetworkClient', 'Selection',
  'TestService', 'ScriptContext', 'LogService', 'AnalyticsService', 'VoiceChatService', 'AvatarEditorService',
  'CoreGui', 'LocalizationService', 'ExperienceService', 'Visit', 'MaterialService', 'TimerService',
]);

const ROOTS = {
  ReplicatedStorage: ['ReplicatedStorage'], ServerScriptService: ['ServerScriptService'], ServerStorage: ['ServerStorage'],
  Workspace: ['Workspace'], ReplicatedFirst: ['ReplicatedFirst'], StarterGui: ['StarterGui'], StarterPack: ['StarterPack'],
  Lighting: ['Lighting'], SoundService: ['SoundService'], StarterPlayer: ['StarterPlayer'],
  StarterPlayerScripts: ['StarterPlayer', 'StarterPlayerScripts'], StarterCharacterScripts: ['StarterPlayer', 'StarterCharacterScripts'],
};

// Дочерние объекты, существующие всегда
const BUILTIN = {
  Workspace: ['Camera', 'Terrain'],
  StarterPlayer: ['StarterPlayerScripts', 'StarterCharacterScripts'],
};

const SCRIPT_RE = /\.(lua|luau)$/i;

export function isScriptPath(p) { return SCRIPT_RE.test(p); }

/** "X.server.lua" → { name:"X", className:"Script" } и т.п. */
export function classifyFile(path) {
  const base = path.split('/').pop();
  let m;
  if ((m = /^(.*)\.server\.luau?$/i.exec(base))) return { name: m[1], className: 'Script' };
  if ((m = /^(.*)\.client\.luau?$/i.exec(base))) return { name: m[1], className: 'LocalScript' };
  if ((m = /^(.*)\.luau?$/i.exec(base))) return { name: m[1], className: 'ModuleScript' };
  return null;
}

function mkNode(name, className, parent) {
  return { name, className, parent, children: new Map(), file: null };
}

/** Строит дерево DataModel по путям файлов. Возвращает { services, entries } */
export function buildTree(files) {
  const services = new Map();
  const svc = (n) => { if (!services.has(n)) services.set(n, mkNode(n, 'Service', null)); return services.get(n); };
  const entries = [];
  for (const path of Object.keys(files).sort()) {
    const cls = classifyFile(path);
    if (!cls) continue;
    const segs = path.split('/');
    const dirs = segs.slice(0, -1);
    const idx = dirs.findIndex((s) => ROOTS[s]);
    let chain; let detached = false;
    if (idx >= 0) chain = [...ROOTS[dirs[idx]], ...dirs.slice(idx + 1)];
    else {
      detached = true;
      chain = cls.className === 'Script' ? ['ServerScriptService'] : cls.className === 'LocalScript' ? ['StarterPlayer', 'StarterPlayerScripts'] : ['ReplicatedStorage'];
    }
    let cur = svc(chain[0]);
    for (const part of chain.slice(1)) {
      if (!cur.children.has(part)) cur.children.set(part, mkNode(part, 'Folder', cur));
      cur = cur.children.get(part);
    }
    let name = cls.name; let className = cls.className;
    let node;
    if (/^init$/.test(name)) { // init.server.lua — сам каталог становится скриптом
      node = cur; node.className = className; node.file = path;
    } else {
      node = mkNode(name, className, cur);
      node.file = path;
      cur.children.set(name, node);
    }
    entries.push({ path, name: node.name, className: node.className, node, detached, location: nodePath(node).join('/') });
  }
  return { services, entries };
}

function nodePath(node) {
  const p = [];
  for (let n = node; n; n = n.parent) p.unshift(n.name);
  return p;
}

// ---------------------------------------------------------------- реестр объектов, создаваемых скриптами
function collectRuntimeNames(ast, reg) {
  // 1) помощники: функции, которые присваивают параметр в .Name
  const helpers = new Map(); // имя функции → индекс параметра
  const scanFn = (fname, fe) => {
    if (!fname || !fe) return;
    walk(fe.body, (n) => {
      if (n.type === 'Assign' && n.targets.length === 1 && n.targets[0].type === 'Member' && n.targets[0].name === 'Name'
        && n.values[0] && n.values[0].type === 'Name') {
        const pi = fe.params.indexOf(n.values[0].name);
        if (pi >= 0) helpers.set(fname, pi);
      }
    });
  };
  walk(ast, (n) => {
    if (n.type === 'LocalFunction') scanFn(n.name, n.func);
    else if (n.type === 'Function' && n.target.type === 'Name') scanFn(n.target.name, n.func);
    else if (n.type === 'Local') n.names.forEach((nm, i) => { if (n.values[i] && n.values[i].type === 'FunctionExpr') scanFn(nm.name, n.values[i]); });
  });
  const addValue = (v) => {
    if (!v) return;
    if (v.type === 'String') reg.names.add(v.value);
    else if (v.type === 'Binary' && v.op === '..') {
      let l = v.left;
      while (l.type === 'Binary' && l.op === '..') l = l.left;
      if (l.type === 'String' && l.value) reg.prefixes.add(l.value);
    } else if (v.type === 'MethodCall' && v.name === 'format' && v.object.type === 'Paren' && v.object.expr.type === 'String') {
      const pre = v.object.expr.value.split('%')[0];
      if (pre) reg.prefixes.add(pre);
    } else if (v.type === 'IfExpr') { addValue(v.then); addValue(v.else); }
  };
  // 2) присваивания .Name и вызовы помощников
  walk(ast, (n) => {
    if (n.type === 'Assign' && n.targets.length === 1 && n.targets[0].type === 'Member' && n.targets[0].name === 'Name') addValue(n.values[0]);
    if (n.type === 'Call' && n.callee.type === 'Name' && helpers.has(n.callee.name)) addValue(n.args[helpers.get(n.callee.name)]);
  });
}

function makeRegistry() {
  return {
    names: new Set(),
    prefixes: new Set(),
    match(name) {
      if (this.names.has(name)) return true;
      for (const p of this.prefixes) if (name.startsWith(p)) return true;
      return false;
    },
  };
}

// ---------------------------------------------------------------- анализ одного скрипта
const GAME = { k: 'game' };

class Scope {
  constructor(parent) { this.vars = new Map(); this.parent = parent; }
  find(n) { for (let s = this; s; s = s.parent) if (s.vars.has(n)) return s; return null; }
}

class Checker {
  constructor(entry, tree, reg, issues) {
    this.entry = entry; this.tree = tree; this.reg = reg; this.issues = issues;
  }

  report(severity, n, message) {
    this.issues.push({ severity, line: n ? n.line : 0, col: n ? n.col : 0, message });
  }

  service(name) {
    return { k: 'inst', segs: [name], node: this.tree.services.get(name) || null, runtime: false };
  }

  child(d, name) {
    if (!d || d.k !== 'inst') return null;
    if (d.node && d.node.children.has(name)) {
      return { k: 'inst', segs: [...d.segs, name], node: d.node.children.get(name), runtime: false };
    }
    if ((BUILTIN[d.segs.join('/')] || []).includes(name)) return { k: 'inst', segs: [...d.segs, name], node: null, runtime: false };
    if (this.reg.match(name)) return { k: 'inst', segs: [...d.segs, name], node: null, runtime: true };
    return null;
  }

  parentOf(d) {
    if (!d || d.k !== 'inst' || d.segs.length < 2) return null;
    return { k: 'inst', segs: d.segs.slice(0, -1), node: d.node ? d.node.parent : null, runtime: d.runtime };
  }

  scriptDesc() {
    const segs = nodePath(this.entry.node);
    return { k: 'inst', segs, node: this.entry.node, runtime: false };
  }

  block(body, scope) { for (const st of body) this.node(st, scope); }

  fn(fe, scope, withSelf) {
    const s = new Scope(scope);
    if (withSelf) s.vars.set('self', null);
    for (const p of fe.params) s.vars.set(p, null);
    if (fe.isVararg) s.vars.set('...', null);
    this.block(fe.body, s);
  }

  children(n, scope) {
    for (const k of Object.keys(n)) {
      if (k === 'line' || k === 'col' || k === 'type') continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach((c) => this.sub(c, scope));
      else this.sub(v, scope);
    }
  }

  sub(v, scope) {
    if (!v || typeof v !== 'object') return;
    if (v.type) { this.node(v, scope); return; }
    if (Array.isArray(v)) { v.forEach((c) => this.sub(c, scope)); return; }
    for (const k of Object.keys(v)) this.sub(v[k], scope);
  }

  node(n, scope) {
    switch (n.type) {
      case 'Chunk': this.block(n.body, scope); return null;
      case 'Local': {
        const ds = n.values.map((v) => this.node(v, scope));
        n.names.forEach((nm, i) => scope.vars.set(nm.name, ds[i] || null));
        return null;
      }
      case 'LocalFunction': scope.vars.set(n.name, null); this.fn(n.func, scope, false); return null;
      case 'Function':
        if (n.target.type === 'Member') this.node(n.target.object, scope);
        this.fn(n.func, scope, n.isMethod);
        return null;
      case 'FunctionExpr': this.fn(n, scope, false); return null;
      case 'If':
        for (const c of n.clauses) { this.node(c.cond, scope); this.block(c.body, new Scope(scope)); }
        if (n.else) this.block(n.else, new Scope(scope));
        return null;
      case 'While': this.node(n.cond, scope); this.block(n.body, new Scope(scope)); return null;
      case 'Do': this.block(n.body, new Scope(scope)); return null;
      case 'Repeat': { const s = new Scope(scope); this.block(n.body, s); this.node(n.cond, s); return null; }
      case 'NumFor': {
        this.node(n.start, scope); this.node(n.limit, scope); if (n.step) this.node(n.step, scope);
        const s = new Scope(scope); s.vars.set(n.var, null); this.block(n.body, s); return null;
      }
      case 'GenFor': {
        n.exprs.forEach((e) => this.node(e, scope));
        const s = new Scope(scope);
        n.names.forEach((nm) => s.vars.set(typeof nm === 'string' ? nm : nm.name, null));
        this.block(n.body, s); return null;
      }
      case 'Assign': {
        const ds = n.values.map((v) => this.node(v, scope));
        n.targets.forEach((t, i) => {
          if (t.type === 'Name') { const sc = scope.find(t.name); if (sc) sc.vars.set(t.name, ds[i] || null); } else this.node(t, scope);
        });
        return null;
      }
      case 'Name': {
        const sc = scope.find(n.name);
        if (sc) return sc.vars.get(n.name);
        if (n.name === 'game') return GAME;
        if (n.name === 'workspace') return this.service('Workspace');
        if (n.name === 'script') return this.scriptDesc();
        return null;
      }
      case 'Paren': return this.node(n.expr, scope);
      case 'Cast': return this.node(n.expr, scope);
      case 'Member': {
        const o = this.node(n.object, scope);
        if (o === GAME) return SERVICES.has(n.name) ? this.service(n.name) : null;
        if (o && o.k === 'inst') {
          if (n.name === 'Parent') return this.parentOf(o);
          if (o.segs.length === 1 && o.segs[0] === 'Players' && n.name === 'LocalPlayer' && this.entry.className === 'Script') {
            this.report('warn', n, 'Players.LocalPlayer на сервере всегда nil — используйте Players.PlayerAdded или LocalScript');
          }
          return this.child(o, n.name);
        }
        return null;
      }
      case 'MethodCall': return this.methodCall(n, scope);
      case 'Call': return this.call(n, scope);
      default: this.children(n, scope); return null;
    }
  }

  strArg(a) { return a && a.type === 'String' ? a.value : null; }

  methodCall(n, scope) {
    const o = this.node(n.object, scope);
    const argDescs = n.args.map((a) => this.node(a, scope));
    void argDescs;
    const name0 = this.strArg(n.args[0]);
    if (n.name === 'GetService' && o === GAME && name0 !== null) {
      if (!SERVICES.has(name0)) { this.report('error', n, `GetService("${name0}"): неизвестный сервис Roblox`); return null; }
      return this.service(name0);
    }
    if ((n.name === 'WaitForChild' || n.name === 'FindFirstChild') && name0 !== null && o && o.k === 'inst') {
      const d = this.child(o, name0);
      if (d) return d;
      const where = o.segs.join('.');
      if (n.name === 'WaitForChild') {
        if (n.args.length >= 2) this.report('warn', n, `WaitForChild("${name0}", таймаут): в «${where}» нет такого объекта — вернёт nil по истечении таймаута`);
        else this.report('error', n, `WaitForChild("${name0}"): в «${where}» нет такого объекта — скрипт зависнет (infinite yield). Проверьте имя или создайте объект`);
      } else {
        this.report('warn', n, `FindFirstChild("${name0}"): в «${where}» нет такого объекта — всегда вернёт nil`);
      }
      return null;
    }
    return null;
  }

  call(n, scope) {
    const isRequire = n.callee.type === 'Name' && n.callee.name === 'require' && !scope.find('require');
    if (!isRequire) { this.node(n.callee, scope); n.args.forEach((a) => this.node(a, scope)); return null; }
    const arg = n.args[0];
    if (!arg) { this.report('error', n, 'require() без аргумента'); return null; }
    const d = this.node(arg, scope);
    if (arg.type === 'Number') { this.report('info', n, 'require по ID ассета не проверяется'); return null; }
    if (arg.type === 'String') { this.report('error', n, 'require("строка") в Roblox не работает — передайте объект ModuleScript'); return null; }
    if (d && d.k === 'inst' && d.node && d.node.className !== 'ModuleScript') {
      const what = d.node.className === 'Service' || d.node.className === 'Folder' ? 'не скрипт' : d.node.className;
      this.report('error', n, `require(${d.segs.join('.')}): это ${what}, а нужен ModuleScript`);
    }
    return null;
  }
}

/**
 * Проверяет проект.
 * @param {Record<string,string>} files путь → текст
 */
export function checkProject(files) {
  const tree = buildTree(files);
  const parsed = new Map();
  const reg = makeRegistry();
  const results = [];
  for (const e of tree.entries) {
    const r = tryParse(files[e.path]);
    parsed.set(e.path, r);
    if (r.ast) collectRuntimeNames(r.ast, reg);
  }
  for (const e of tree.entries) {
    const issues = [];
    const r = parsed.get(e.path);
    if (r.error) issues.push({ severity: 'error', line: r.error.line, col: r.error.col, message: `Синтаксическая ошибка: ${r.error.message}` });
    else new Checker(e, tree, reg, issues).node(r.ast, new Scope(null));

    if (e.className === 'LocalScript' && e.location.startsWith('ServerScriptService')) {
      issues.push({ severity: 'warn', line: 1, col: 1, message: 'LocalScript в ServerScriptService не запустится — перенесите в StarterPlayerScripts' });
    }
    if (e.className === 'Script' && /^(ReplicatedStorage|StarterPlayer)(\/|$)/.test(e.location)) {
      issues.push({ severity: 'warn', line: 1, col: 1, message: `Script в ${e.location.split('/')[0]} не запустится — нужен ServerScriptService` });
    }
    if (e.detached) {
      issues.push({ severity: 'info', line: 1, col: 1, message: `Путь не содержит имени сервиса Roblox — считаю, что скрипт лежит в ${e.location.split('/').slice(0, -1).join('/')}` });
    }
    issues.sort((a, b) => a.line - b.line || a.col - b.col);
    results.push({
      path: e.path, name: e.name, className: e.className, location: e.location,
      lines: files[e.path].split('\n').length, issues,
      errors: issues.filter((i) => i.severity === 'error').length,
      warnings: issues.filter((i) => i.severity === 'warn').length,
    });
  }
  const docs = Object.keys(files).filter((p) => !classifyFile(p));
  const summary = {
    files: results.length,
    errors: results.reduce((s, r) => s + r.errors, 0),
    warnings: results.reduce((s, r) => s + r.warnings, 0),
    clean: results.filter((r) => r.errors === 0 && r.warnings === 0).length,
  };
  return { scripts: results, docs, summary, tree, runtimeNames: [...reg.names].sort() };
}
