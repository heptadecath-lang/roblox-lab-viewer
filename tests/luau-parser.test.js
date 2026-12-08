import test from 'node:test';
import assert from 'node:assert/strict';
import { tryParse } from '../app/src/main/assets/web/js/luau/parser.js';

const ok = (src, name = src.slice(0, 40)) => test(`valid: ${name.replace(/\n/g, ' ')}`, () => {
  const r = tryParse(src);
  assert.equal(r.error, null, r.error && `${r.error.line}:${r.error.col} ${r.error.message}`);
});
const bad = (src, line, name, msgPart) => test(`error@${line}: ${name}`, () => {
  const r = tryParse(src);
  assert.ok(r.error, 'ожидалась ошибка');
  assert.equal(r.error.line, line, `${r.error.line}:${r.error.col} ${r.error.message}`);
  if (msgPart) assert.ok(r.error.message.includes(msgPart), r.error.message);
});

// ---------- валидный Luau (не должен считаться ошибкой)
ok('local x = 1\nx += 2\nx -= 1\nx *= 3\nx /= 2\nx //= 2\nx %= 5\nx ^= 2', 'compound numeric');
ok('local s = "a"\ns ..= "b"', 'compound concat ..=');
ok('local t = {}\nt.n += 1\nt["k"] ..= "x"\nt[1] -= 1', 'compound on fields');
ok('for i = 1, 10 do if i == 3 then continue end print(i) end', 'continue');
ok('while true do\n\tcontinue\nend', 'continue alone');
ok('local a: number = 5\nlocal b: string?, c: {number} = nil, {}', 'local with types');
ok('local function f(a: number, b: string?): (number, string) return a, b or "" end', 'typed function');
ok('type Point = { x: number, y: number }\nexport type Fn<T> = (T) -> T', 'type decl');
ok('type Callback = (name: string, ...any) -> ()\ntype U = number | string | nil', 'function & union types');
ok('local v = x :: number\nlocal w = (f() :: any).y', 'type cast');
ok('local x = if a then 1 elseif b then 2 else 3', 'if-expression');
ok('local name = "w"\nprint(`Hello {name}! {1 + 2} \\{ok\\}`)', 'interpolated string');
ok('local n = 1_000_000 + 0xFF + 0b1010 + 1e3 + .5', 'number literals');
ok('local s = [[long\nstring]] .. [==[x]]y]==]', 'long strings');
ok('--!strict\n--[[ block\ncomment ]] --[==[ x ]==]\nlocal a = 1 -- tail', 'comments');
ok('local t = { 1, 2; 3, a = 1, ["b"] = 2, [3] = 3, f = function() end, }', 'table constructor');
ok('local a = ("x"):rep(3)\nlocal b = #"abc" + -1\nlocal c = not nil', 'unary/method on paren');
ok('print "hello"\nprint { 1 }\nf{a=1}', 'call sugar');
ok('local a, b = 1\na, b = b, a\nobj.x, obj.y = 1, 2', 'multiple assignment');
ok('function M.sub:method(...) return ... end\nfunction M.f() end', 'function names');
ok('local x = 5 // 2 + 2 ^ 3 ^ 2 .. "a" .. "b"', 'operators');
ok('repeat local done = true until done', 'repeat-until sees local');
ok('local t = {} for k, v in t do end for k, v in pairs(t) do end for _, v: number in ipairs(t) do end', 'generic for');
ok('@native\nfunction f() end', 'attribute');
ok('local f = function<T>(x: T): T return x end', 'generic function expr');
ok('local ok = pcall(function() error("x") end)\nreturn ok', 'return value');
ok('do local a = 1 end ;\nlocal b = 2;', 'semicolons');
ok('local x = a.b.c:d(1)(2)[3].e', 'suffix chains');
ok('type T = { [string]: number }\ntype A = { number }\ntype R = { read x: number }', 'table types');
ok('local x: typeof(game) = game', 'typeof type');
ok('local \u043f = 1'.replace('\u043f', 'p') + '\nlocal s = "Привет, \\u{1F600}!"', 'unicode in strings');
ok('local continue = 5', 'continue as identifier (local)');

// ---------- ошибки с номером строки
bad('local x = 1\nlocal y = \nprint(x', 3, 'незакрытая скобка вызова', "')'");
bad('local x = 1\nif x == 1 then\n\tprint(x)\n', 4, 'нет end у if', "'end'");
bad('function f()\n\tlocal a = 1\n', 3, 'нет end у function');
bad('local x = 1\nend', 2, 'лишний end', 'end');
bad('local t = {\n\ta = 1,\n\tb = 2\n', 4, 'таблица не закрыта');
bad('local s = "abc\nlocal x = 1', 1, 'незавершённая строка');
bad('local x = 5 != 3', 1, 'оператор !=', '~=');
bad('local x = = 5', 1, 'двойное =');
bad('for i = 1 do end', 1, 'for без limit');
bad('local x = 1\nx = ', 2, 'нет выражения', 'выражение');
bad('x', 1, 'неполный оператор', 'Неполный');
bad('local 1x = 2', 1, 'плохое имя');
bad('return 1\nprint(2)', 2, 'return не последний');
bad('local x = {1, 2 3}', 1, 'нет запятой в таблице');
bad('--[[ нет закрытия\nlocal x = 1', 1, 'незакрытый комментарий');
bad('if x then\nelse if y then\nend', 3, 'else if без end');
bad('local a = `abc {}`', 1, 'пустая интерполяция');
bad('local a = "x\\q"', 1, 'плохой escape');
bad('print("a" "b")', 1, 'два литерала подряд');
bad('local function() end', 1, 'local function без имени');
bad('while true\n\tprint(1)\nend', 2, 'while без do');
bad('local x = 3 +', 1, 'оператор без правой части');
bad('x ==== 1', 1, 'мусор');
bad('repeat\n\tlocal a = 1\n', 3, 'нет until', 'until');
bad('local t = { a = }', 1, 'пустое значение поля');
bad('f(1,)', 1, 'висячая запятая в вызове');
