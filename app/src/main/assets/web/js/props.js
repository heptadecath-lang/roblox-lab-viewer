// Декор и препятствия. Столы берутся из LabLayout.Tables, остальное повторяет BuildLab.server.lua
// (колонны, трубы, ящики, стойки) — привязано к размерам комнат, поэтому следует за изменениями Layout.Rooms.

export const rgb = (r, g, b) => (r << 16) | (g << 8) | b;

export const PALETTE = {
  concrete: rgb(88, 90, 86), floor: rgb(66, 68, 66), tileFloor: rgb(112, 118, 116), tile: rgb(128, 133, 130),
  rust: rgb(112, 62, 38), metal: rgb(48, 52, 54), door: rgb(74, 70, 60), wood: rgb(86, 64, 42),
  paper: rgb(205, 196, 170), barrel: rgb(125, 52, 36), glass: rgb(70, 120, 90),
};

/**
 * @returns {{ boxes: Array, cyls: Array, obstacles: Array<{x0,z0,x1,z1,name}> }}
 *  boxes: { x0,y0,z0,x1,y1,z1,color,rotY?,collide? }   cyls: { x,y,z,axis,len,dia,color,collide? }
 */
export function getProps(L) {
  const boxes = [];
  const cyls = [];
  const obstacles = [];
  const C = PALETTE;
  const box = (name, x0, y0, z0, x1, y1, z1, color, collide = true, rotY = 0) => {
    boxes.push({ name, x0, y0, z0, x1, y1, z1, color, rotY });
    if (collide) obstacles.push({ name, x0, z0, x1, z1 });
  };
  const cyl = (name, axis, len, dia, x, y, z, color, collide = false) => {
    cyls.push({ name, axis, len, dia, x, y, z, color });
    if (collide) { const r = dia / 2; obstacles.push({ name, x0: x - r, z0: z - r, x1: x + r, z1: z + r }); }
  };
  const R = L.Rooms;
  const mid = (r) => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
  const barrel = (x, z) => cyl('Barrel', 'Y', 4, 2.4, x, 2, z, C.barrel, true);
  const crate = (x, z, s = 3) => box('Crate', x - s / 2, 0, z - s / 2, x + s / 2, s, z + s / 2, C.wood, true, Math.PI / 6);
  const pipe = (axis, a0, a1, p, q, d, color = C.rust) => {
    const mid2 = (a0 + a1) / 2;
    if (axis === 'X') cyl('Pipe', 'X', a1 - a0, d, mid2, p, q, color);
    else if (axis === 'Z') cyl('Pipe', 'Z', a1 - a0, d, p, q, mid2, color);
    else cyl('Pipe', 'Y', a1 - a0, d, p, mid2, q, color);
  };

  // столы и документы — из Layout
  for (const t of L.Tables) {
    box('Table', t.x - 3, 2.8, t.z - 1.5, t.x + 3, 3.2, t.z + 1.5, C.wood, false);
    for (const dx of [-2.6, 2.6]) for (const dz of [-1.2, 1.2]) box('Leg', t.x + dx - 0.2, 0, t.z + dz - 0.2, t.x + dx + 0.2, 2.8, t.z + dz + 0.2, C.metal, false);
    obstacles.push({ name: 'Table', x0: t.x - 3, z0: t.z - 1.5, x1: t.x + 3, z1: t.z + 1.5 });
  }

  if (R.Corridor) {
    const r = R.Corridor;
    pipe('X', r.x0, r.x1, r.h - 2.8, r.z0 + 1, 1.0);
    pipe('X', r.x0, r.x1, r.h - 2.8, r.z1 - 1, 1.0);
    pipe('X', r.x0, r.x1, r.h - 4.6, r.z0 + 0.7, 0.5);
  }
  if (R.Entrance) {
    const r = R.Entrance;
    pipe('X', r.x0, r.x1, r.h - 3, r.z0 + 1, 0.9);
    pipe('Z', r.z0, r.z1, r.h - 3 > 0 ? r.x1 - 1 : r.x1, r.h - 3, 0.9);
    box('SealedHatch', r.x0 - 0.1, 0, -4, r.x0 + 0.5, 10, 4, C.metal, false);
    crate(r.x1 - 2.5, r.z0 + 2.5);
    crate(r.x1 - 2.5, r.z0 + 5.8, 2.4);
    barrel(r.x0 + 2, r.z1 - 2.5);
  }
  if (R.Hall) {
    const r = R.Hall; const [cx, cz] = mid(r);
    for (const [dx, dz] of [[-10, -6], [10, -6], [-10, 6], [10, 6]]) {
      box('Pillar', cx + dx - 2, 0, cz + dz - 2, cx + dx + 2, r.h, cz + dz + 2, C.concrete, true);
      pipe('Y', 0, r.h, cx + dx + 2.6, cz + dz, 0.8);
    }
    pipe('X', r.x0, r.x1, r.h - 4, r.z0 + 4, 1.6);
    pipe('X', r.x0, r.x1, r.h - 4, r.z1 - 4, 1.6);
    barrel(r.x1 - 6, r.z0 + 4); barrel(r.x1 - 3.5, r.z0 + 6); barrel(r.x0 + 4, r.z1 - 4); barrel(r.x0 + 6.5, r.z1 - 3);
    crate(r.x1 - 6, r.z1 - 4); crate(r.x1 - 9, r.z1 - 3, 2.4);
  }
  if (R.Lab) {
    const r = R.Lab; const [, cz] = mid(r);
    box('LabCounter', r.x0 + 4, 0, r.z0 + 0.3, r.x1 - 4, 3, r.z0 + 2.7, C.metal, true);
    box('LabCounterTop', r.x0 + 3.6, 3, r.z0, r.x1 - 3.6, 3.3, r.z0 + 3, C.tile, false);
    for (const dz of [-8, 0, 8]) {
      box('TankBase', r.x0 + 2, 0, cz + dz - 2, r.x0 + 6, 1, cz + dz + 2, C.metal, true);
      box('TankCap', r.x0 + 2, 10, cz + dz - 2, r.x0 + 6, 11, cz + dz + 2, C.metal, false);
      cyl('TankGlass', 'Y', 9, 3.4, r.x0 + 4, 5.5, cz + dz, C.glass);
    }
    pipe('X', r.x0, r.x1, r.h - 3, r.z0 + 2, 1.2);
  }
  if (R.Server) {
    const r = R.Server; const [, cz] = mid(r);
    for (let i = 0; i < 7; i++) box('ServerRack', r.x0 + 6 + 4 * i - 1.5, 0, cz - 12.5 - 1.5, r.x0 + 6 + 4 * i + 1.5, 8, cz - 12.5 + 1.5, C.metal, true);
    for (let i = 0; i < 5; i++) box('ServerRack', r.x0 + 6 + 4 * i - 1.5, 0, cz - 4 - 1.5, r.x0 + 6 + 4 * i + 1.5, 8, cz - 4 + 1.5, C.metal, true);
    pipe('X', r.x0, r.x1, r.h - 2, cz - 8, 0.7);
    pipe('X', r.x0, r.x1, r.h - 2, cz + 6, 0.7);
  }
  if (R.Exit) {
    const r = R.Exit; const ez = L.ExitZone || { x: (r.x0 + r.x1) / 2 };
    box('ExitDoorGlow', ez.x - 5, 0, r.z1 - 0.3, ez.x + 5, 10, r.z1, rgb(190, 215, 185), false);
    barrel(r.x0 + 2, r.z0 + 4); crate(r.x1 - 2, r.z0 + 4, 2.4);
    pipe('Z', r.z0, r.z1, r.x0 + 2, r.h - 3, 0.9);
  }
  return { boxes, cyls, obstacles };
}
