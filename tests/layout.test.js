import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runModule, toJs } from '../app/src/main/assets/web/js/luau/interp.js';
import { loadLayout, validateLayout, doorRooms } from '../app/src/main/assets/web/js/layout.js';

const P = 'app/src/main/assets/project/';
const layoutSrc = fs.readFileSync(P + 'src/ReplicatedStorage/LabLayout.lua', 'utf8');
const ev = (src) => toJs(runModule(src).value);

test('интерпретатор: арифметика, строки, таблицы', () => {
  assert.deepEqual(ev('return { 1 + 2 * 3, 7 // 2, 2 ^ 3, 7 % 3, "a" .. 1 }'), [7, 3, 8, 1, 'a1']);
  assert.deepEqual(ev('local t = {} for i = 1, 3 do table.insert(t, i * 2) end return t'), [2, 4, 6]);
  assert.deepEqual(ev('local s = "" for _, v in { "a", "b" } do s ..= v end return { s }'), ['ab']);
  assert.deepEqual(ev('local n = 0 for k, v in { a = 1, b = 2 } do n += v end return { n }'), [3]);
  assert.deepEqual(ev('return { ("%d-%s-%.1f"):format(5, "x", 2.55) , string.rep("ab", 2), math.clamp(15, 0, 10) }'), ['5-x-2.5', 'abab', 10]);
  assert.deepEqual(ev('local i = 0 repeat i += 1 if i == 2 then continue end until i >= 3 return { i }'), [3]);
  assert.deepEqual(ev('local function f(...) return select("#", ...) end return { f(1, 2, 3), if 1 > 2 then "a" else "b" }'), [3, 'b']);
});

test('интерпретатор: ошибки с номером строки', () => {
  assert.throws(() => runModule('local t = nil\nreturn t.x'), (e) => e.line === 2 && /index nil/.test(e.message));
  assert.throws(() => runModule('return 1 + {}'), (e) => e.line === 1 && /arithmetic/.test(e.message));
  assert.throws(() => runModule('while true do end'), (e) => /долгое/.test(e.message));
  assert.throws(() => runModule('return game.Workspace'), (e) => /index nil/.test(e.message));
});

test('LabLayout.lua вычисляется целиком', () => {
  const { layout, error } = loadLayout({ 'src/ReplicatedStorage/LabLayout.lua': layoutSrc });
  assert.equal(error, null);
  assert.equal(layout.WALL, 2);
  assert.equal(Object.keys(layout.Rooms).length, 6);
  assert.equal(layout.Doors.length, 5);
  assert.deepEqual(layout.Doors.filter((d) => d.code).map((d) => [d.id, d.code]), [['D3', '1986'], ['D4', '0426'], ['D5', '2604']]);
  assert.equal(layout.Lamps.Corridor.length, 8);
  assert.deepEqual(layout.Lamps.Corridor[7], [90, 0]);
  assert.equal(layout.Anomalies.map((a) => a.id).join(), 'Electra,Fry,Fog');
  assert.equal(layout.Tables.find((t) => t.x === 138).doc, undefined);
  assert.deepEqual(layout.Lighting.FogColor, { r: 12, g: 16, b: 14 });
});

test('карта X-18 проходит проверку без ошибок', () => {
  const { layout } = loadLayout({ 'LabLayout.lua': layoutSrc });
  const issues = validateLayout(layout);
  const bad = issues.filter((i) => i.severity !== 'info');
  assert.deepEqual(bad, []);
  assert.ok(issues.some((i) => i.where === 'Прохождение' && /Выход достижим/.test(i.message)));
  assert.deepEqual(doorRooms(layout, layout.Doors[2]), ['Lab', 'Hall']);
  assert.deepEqual(doorRooms(layout, layout.Doors[0]), ['Entrance', 'Corridor']);
  assert.deepEqual(doorRooms(layout, layout.Doors[4]), ['Hall', 'Exit']);
});

test('валидатор ловит поломки карты', () => {
  const mod = (fn) => { const { layout } = loadLayout({ 'LabLayout.lua': layoutSrc }); fn(layout); return validateLayout(layout); };
  const has = (issues, sev, re) => issues.some((i) => i.severity === sev && re.test(`${i.where} ${i.message}`));
  assert.ok(has(mod((l) => { l.Doors[2].z = -20; }), 'error', /D3.*не стоит в стене/));
  assert.ok(has(mod((l) => { l.Doors[3].code = '9999'; }), 'error', /D4.*не найден/));
  assert.ok(has(mod((l) => { l.Doors[1].id = 'D1'; }), 'error', /Повторяющийся/));
  assert.ok(has(mod((l) => { l.Lamps.Hall[0] = [500, 0]; }), 'error', /вне комнаты/));
  assert.ok(has(mod((l) => { l.Spawn = { x: 999, z: 0 }; }), 'error', /Спавн/));
  assert.ok(has(mod((l) => { l.Tables[1].doc = 'нет кода'; }), 'error', /Код 1986 нигде/));
  assert.ok(has(mod((l) => { l.Anomalies[0].kind = 'lava'; }), 'warn', /Неизвестный kind/));
  assert.ok(has(mod((l) => { delete l.Lamps.Exit; }), 'warn', /нет ламп/));
  assert.ok(has(mod((l) => { l.BuildOrder = ['Hall']; }), 'warn', /не входит в BuildOrder/));
});

test('loadLayout: синтаксическая и runtime-ошибка', () => {
  let r = loadLayout({ 'src/LabLayout.lua': 'local L = {}\nL.x = = 1\nreturn L' });
  assert.equal(r.error.line, 2);
  r = loadLayout({ 'src/LabLayout.lua': 'local L = {}\nL.a.b = 1\nreturn L' });
  assert.equal(r.error.line, 2);
  r = loadLayout({ 'a.lua': 'return {}' });
  assert.match(r.error.message, /не найден/);
});
