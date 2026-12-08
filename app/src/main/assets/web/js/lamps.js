// Состояния ламп (как BuildLab.server.lua): steady / flicker / dead.
// Roblox Random нельзя воспроизвести бит-в-бит, поэтому используется свой генератор с тем же LampSeed:
// доли мёртвых/мигающих ламп совпадают с конфигом, а конкретный набор — детерминирован между запусками.

export function makeRng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return next;
}

/** → массив { room, index (с 1), x, z, state } в порядке BuildOrder. */
export function assignLampStates(L) {
  const rng = makeRng(L.LampSeed);
  const dead = L.LampDeadChance ?? 0.15;
  const flicker = L.LampFlickerChance ?? 0.45;
  const out = [];
  for (const room of L.BuildOrder) {
    const list = (L.Lamps && L.Lamps[room]) || [];
    list.forEach((p, i) => {
      const roll = rng();
      let state = 'steady';
      if (roll < dead) state = 'dead';
      else if (roll < dead + flicker) state = 'flicker';
      if (room === 'Entrance' && i === 0) state = 'steady'; // у спавна всегда есть свет
      out.push({ room, index: i + 1, x: p[0], z: p[1], state });
    });
  }
  return out;
}
