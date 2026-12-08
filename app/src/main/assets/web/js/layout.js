// Загрузка LabLayout.lua (через интерпретатор Luau) и проверка карты на согласованность.

import { runModule, toJs } from './luau/interp.js';
import { LuauSyntaxError } from './luau/parser.js';
import { LuaRuntimeError } from './luau/interp.js';

export const LAYOUT_PATH_RE = /(^|\/)LabLayout\.luau?$/i;

/** Ищет LabLayout.lua среди файлов и вычисляет. Возвращает { layout, error, path }. */
export function loadLayout(files) {
  const path = Object.keys(files).find((p) => LAYOUT_PATH_RE.test(p));
  if (!path) return { layout: null, path: null, error: { line: 0, message: 'Файл LabLayout.lua не найден в проекте' } };
  try {
    const { value } = runModule(files[path]);
    if (value === undefined || typeof value !== 'object') {
      return { layout: null, path, error: { line: 0, message: 'LabLayout.lua должен возвращать таблицу (return Layout)' } };
    }
    return { layout: normalizeLayout(toJs(value)), path, error: null };
  } catch (e) {
    if (e instanceof LuauSyntaxError || e instanceof LuaRuntimeError) {
      return { layout: null, path, error: { line: e.line || 0, col: e.col || 0, message: e.message } };
    }
    throw e;
  }
}

function normalizeLayout(L) {
  L.Rooms = L.Rooms || {};
  L.Doors = Array.isArray(L.Doors) ? L.Doors : [];
  L.Lamps = L.Lamps || {};
  L.Tables = Array.isArray(L.Tables) ? L.Tables : [];
  L.Anomalies = Array.isArray(L.Anomalies) ? L.Anomalies : [];
  L.BuildOrder = Array.isArray(L.BuildOrder) ? L.BuildOrder : Object.keys(L.Rooms);
  return L;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const inRoom = (r, x, z, m = 0) => x >= r.x0 + m && x <= r.x1 - m && z >= r.z0 + m && z <= r.z1 - m;

export function roomAt(L, x, z) {
  for (const [name, r] of Object.entries(L.Rooms)) if (inRoom(r, x, z)) return name;
  return null;
}

/** Какие две комнаты соединяет дверь. Возвращает [a, b] или null. */
export function doorRooms(L, d) {
  const W = L.WALL;
  const rooms = Object.entries(L.Rooms);
  const eps = 0.01;
  if (d.axis === 'X') {
    // стена поперёк X: слева комната с x1 = d.x - W/2, справа с x0 = d.x + W/2
    const a = rooms.find(([, r]) => Math.abs(r.x1 - (d.x - W / 2)) < eps && d.z > r.z0 && d.z < r.z1);
    const b = rooms.find(([, r]) => Math.abs(r.x0 - (d.x + W / 2)) < eps && d.z > r.z0 && d.z < r.z1);
    return a && b ? [a[0], b[0]] : null;
  }
  const a = rooms.find(([, r]) => Math.abs(r.z1 - (d.z - W / 2)) < eps && d.x > r.x0 && d.x < r.x1);
  const b = rooms.find(([, r]) => Math.abs(r.z0 - (d.z + W / 2)) < eps && d.x > r.x0 && d.x < r.x1);
  return a && b ? [a[0], b[0]] : null;
}

/**
 * Проверка карты. Возвращает [{ severity:'error'|'warn'|'info', where, message }].
 */
export function validateLayout(L) {
  const out = [];
  const add = (severity, where, message) => out.push({ severity, where, message });

  for (const k of ['WALL', 'DOOR_W', 'DOOR_H']) if (!isNum(L[k]) || L[k] <= 0) add('error', k, `${k} должно быть положительным числом`);
  if (out.some((i) => i.severity === 'error')) return out;
  const W = L.WALL; const DW = L.DOOR_W; const DH = L.DOOR_H;

  const rooms = Object.entries(L.Rooms);
  if (rooms.length === 0) { add('error', 'Rooms', 'Не задано ни одной комнаты'); return out; }
  for (const [n, r] of rooms) {
    if (![r.x0, r.x1, r.z0, r.z1, r.h].every(isNum)) { add('error', `Rooms.${n}`, 'x0, x1, z0, z1, h должны быть числами'); continue; }
    if (r.x1 <= r.x0 || r.z1 <= r.z0) add('error', `Rooms.${n}`, 'x1/z1 должны быть больше x0/z0');
    if (r.h <= 0) add('error', `Rooms.${n}`, 'Высота h должна быть положительной');
    if (r.h < DH) add('warn', `Rooms.${n}`, `Высота ${r.h} меньше высоты двери DOOR_H=${DH}`);
  }
  if (out.some((i) => i.severity === 'error')) return out;

  // порядок постройки
  for (const n of L.BuildOrder) if (!L.Rooms[n]) add('error', 'BuildOrder', `В BuildOrder указана несуществующая комната «${n}»`);
  for (const [n] of rooms) if (!L.BuildOrder.includes(n)) add('warn', 'BuildOrder', `Комната «${n}» не входит в BuildOrder — она не будет построена`);

  // пересечения комнат (их интерьеры не должны перекрываться)
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i][1]; const b = rooms[j][1];
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1) add('error', 'Rooms', `Комнаты «${rooms[i][0]}» и «${rooms[j][0]}» пересекаются`);
      else if (a.x0 - W < b.x1 && b.x0 - W < a.x1 && a.z0 - W < b.z1 && b.z0 - W < a.z1 &&
        !(a.x0 === b.x1 + W || b.x0 === a.x1 + W || a.z0 === b.z1 + W || b.z0 === a.z1 + W) && !(a.x0 >= b.x1 + W || b.x0 >= a.x1 + W || a.z0 >= b.z1 + W || b.z0 >= a.z1 + W)) {
        add('warn', 'Rooms', `Стены комнат «${rooms[i][0]}» и «${rooms[j][0]}» накладываются`);
      }
    }
  }

  // двери
  const ids = new Set();
  const edges = [];
  for (const d of L.Doors) {
    const w = `Doors.${d.id}`;
    if (typeof d.id !== 'string' || !d.id) { add('error', 'Doors', 'У двери нет id'); continue; }
    if (ids.has(d.id)) add('error', w, 'Повторяющийся id двери');
    ids.add(d.id);
    if (d.axis !== 'X' && d.axis !== 'Z') { add('error', w, `axis должен быть "X" или "Z", а не ${JSON.stringify(d.axis)}`); continue; }
    if (!isNum(d.x) || !isNum(d.z)) { add('error', w, 'x и z должны быть числами'); continue; }
    if (d.code !== undefined && !/^\d{1,8}$/.test(String(d.code))) add('warn', w, `Код ${JSON.stringify(d.code)} — не из цифр (кейпад вводит только 0–9, макс. 8 символов)`);
    if (typeof d.code === 'string' && d.code.length > 4) add('warn', w, 'Кейпад клиента принимает не более 4 символов (MAX_LEN = 4)');
    const rr = doorRooms(L, d);
    if (!rr) add('error', w, `Дверь (${d.x}, ${d.z}) не стоит в стене между двумя комнатами — проём упрётся в пустоту`);
    else {
      edges.push({ id: d.id, a: rr[0], b: rr[1], code: d.code });
      const A = L.Rooms[rr[0]]; const B = L.Rooms[rr[1]];
      const lo = d.axis === 'X' ? Math.max(A.z0, B.z0) : Math.max(A.x0, B.x0);
      const hi = d.axis === 'X' ? Math.min(A.z1, B.z1) : Math.min(A.x1, B.x1);
      const c = d.axis === 'X' ? d.z : d.x;
      if (c - DW / 2 < lo || c + DW / 2 > hi) add('warn', w, `Проём шириной ${DW} выходит за общую часть стены «${rr[0]}» ↔ «${rr[1]}»`);
      add('info', w, `${rr[0]} ↔ ${rr[1]}${d.code ? `, код ${d.code}` : ', без кода'}`);
    }
  }

  // лампы
  let lampTotal = 0;
  for (const [room, list] of Object.entries(L.Lamps)) {
    const r = L.Rooms[room];
    if (!r) { add('error', `Lamps.${room}`, 'Лампы заданы для несуществующей комнаты'); continue; }
    list.forEach((p, i) => {
      lampTotal++;
      if (!Array.isArray(p) || !isNum(p[0]) || !isNum(p[1])) add('error', `Lamps.${room}[${i + 1}]`, 'Лампа должна быть { x, z }');
      else if (!inRoom(r, p[0], p[1])) add('error', `Lamps.${room}[${i + 1}]`, `Лампа (${p[0]}, ${p[1]}) вне комнаты «${room}»`);
    });
  }
  for (const [n] of rooms) if (!(L.Lamps[n] && L.Lamps[n].length)) add('warn', `Lamps.${n}`, `В комнате «${n}» нет ламп — BuildLab упадёт на Layout.Lamps[roomName]`);
  add('info', 'Lamps', `Всего ламп: ${lampTotal}`);
  if (!(L.LampFlickerChance >= 0 && L.LampDeadChance >= 0 && L.LampFlickerChance + L.LampDeadChance <= 1)) add('warn', 'Lamps', 'LampFlickerChance + LampDeadChance должно быть в пределах 0…1');

  // столы
  for (const [i, t] of L.Tables.entries()) {
    const r = L.Rooms[t.room];
    const w = `Tables[${i + 1}]`;
    if (!r) { add('error', w, `Стол в несуществующей комнате «${t.room}»`); continue; }
    if (!inRoom(r, t.x, t.z)) add('error', w, `Стол (${t.x}, ${t.z}) вне комнаты «${t.room}»`);
    else if (!inRoom(r, t.x - 3, t.z - 1.5) || !inRoom(r, t.x + 3, t.z + 1.5)) add('warn', w, `Стол (${t.x}, ${t.z}) 6×3 упирается в стену комнаты «${t.room}»`);
  }

  // аномалии
  const KINDS = { electra: ['damage', 'period'], fry: ['damage'], slow: ['speed'] };
  for (const a of L.Anomalies) {
    const w = `Anomalies.${a.id}`;
    if (!KINDS[a.kind]) { add('warn', w, `Неизвестный kind «${a.kind}» — Anomalies.server.lua его пропустит (STYLE[a.kind] == nil)`); continue; }
    for (const f of ['x', 'z', 'r', ...KINDS[a.kind]]) if (!isNum(a[f])) add('error', w, `Поле ${f} обязательно для ${a.kind}`);
    if (!isNum(a.x) || !isNum(a.z)) continue;
    const rn = roomAt(L, a.x, a.z);
    if (!rn) add('error', w, `Центр аномалии (${a.x}, ${a.z}) вне любой комнаты`);
    else if (isNum(a.r)) {
      const r = L.Rooms[rn];
      if (a.x - a.r < r.x0 || a.x + a.r > r.x1 || a.z - a.r < r.z0 || a.z + a.r > r.z1) add('warn', w, `Радиус ${a.r} выходит за стены комнаты «${rn}»`);
    }
  }

  // спавн и выход
  if (L.Spawn && isNum(L.Spawn.x)) {
    const rn = roomAt(L, L.Spawn.x, L.Spawn.z);
    if (!rn) add('error', 'Spawn', `Спавн (${L.Spawn.x}, ${L.Spawn.z}) вне комнат — игрок упадёт в пустоту`);
    else add('info', 'Spawn', `Спавн в комнате «${rn}»`);
  } else add('error', 'Spawn', 'Не задан Layout.Spawn { x, z }');
  if (L.ExitZone && isNum(L.ExitZone.x)) {
    const rn = roomAt(L, L.ExitZone.x, L.ExitZone.z);
    if (!rn) add('error', 'ExitZone', 'Зона выхода вне комнат');
    else add('info', 'ExitZone', `Зона выхода в комнате «${rn}»`);
  } else add('error', 'ExitZone', 'Не задан Layout.ExitZone { x, z, sx, sz }');

  // прохождение: достижимость комнат с учётом кодов из документов на столах
  const startRoom = L.Spawn && isNum(L.Spawn.x) ? roomAt(L, L.Spawn.x, L.Spawn.z) : null;
  if (startRoom) {
    const reach = new Set([startRoom]);
    const known = new Set();
    const codeWhere = {};
    const absorb = () => {
      let changed = false;
      for (const t of L.Tables) {
        if (!t.doc || !reach.has(t.room)) continue;
        for (const m of String(t.doc).match(/\d{3,8}/g) || []) if (!known.has(m)) { known.add(m); codeWhere[m] = t.room; changed = true; }
      }
      return changed;
    };
    let progress = true;
    while (progress) {
      progress = absorb();
      for (const e of edges) {
        const open = !e.code || known.has(String(e.code));
        if (!open) continue;
        if (reach.has(e.a) && !reach.has(e.b)) { reach.add(e.b); progress = true; }
        if (reach.has(e.b) && !reach.has(e.a)) { reach.add(e.a); progress = true; }
      }
    }
    for (const e of edges) {
      if (e.code) {
        if (known.has(String(e.code))) add('info', `Doors.${e.id}`, `Код ${e.code} лежит в документе в комнате «${codeWhere[String(e.code)]}»`);
        else add('error', `Doors.${e.id}`, `Код ${e.code} нигде не найден в доступных документах — дверь не открыть`);
      }
    }
    for (const [n] of rooms) if (!reach.has(n)) add('error', 'Прохождение', `Комната «${n}» недостижима от спавна`);
    const exitRoom = L.ExitZone && isNum(L.ExitZone.x) ? roomAt(L, L.ExitZone.x, L.ExitZone.z) : null;
    if (exitRoom && reach.has(exitRoom)) add('info', 'Прохождение', 'Выход достижим: все коды находятся по порядку');
  }
  return out;
}
