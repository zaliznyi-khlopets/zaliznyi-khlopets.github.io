// Генератор траси: детермінізм seed, прохідність, різноманіття. Запуск: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, deadCell, trapCell, BLOCKS, RAKES, rakeLength, speedAt } from '../src/game/patterns.js';
import { FINISH_AT } from '../src/game/route.js';

const SEEDS = Array.from({ length: 200 }, (_, i) => 20261205 + i * 7919);
const plan = (T) => JSON.stringify({ o: T.obstacles, i: T.items, e: T.events });

test('один seed — однакова траса', () => {
  for (const s of SEEDS.slice(0, 10)) assert.equal(plan(buildTrack(s)), plan(buildTrack(s)));
});

test('різні seed — різні траси', () => {
  const a = buildTrack(SEEDS[0]), b = buildTrack(SEEDS[1]);
  assert.notEqual(plan(a), plan(b));
  // перші 500 м теж різні: «кожен забіг інакший» з першої хвилини
  const head = (T) => T.log.filter((x) => x.ok && x.d < 500).map((x) => x.name).join();
  const heads = new Set(SEEDS.slice(0, 30).map((s) => head(buildTrack(s))));
  assert.ok(heads.size >= 25, `унікальних початків ${heads.size}/30`);
});

test('кожна траса прохідна від старту до фінішу', () => {
  for (const s of SEEDS) {
    const T = buildTrack(s);
    assert.equal(deadCell(T), -1, `seed ${s}: глухий кут на ${deadCell(T)} м`);
  }
});

test('платформи й дахи не ведуть у глухий кут (регресія 492м / 614м)', () => {
  for (const s of [...SEEDS.slice(0, 120), 20261210, 20261211, 20261212, 20261213, 20261214]) {
    const T = buildTrack(s);
    assert.equal(trapCell(T), -1, `seed ${s}: пастка після платформи/даху на ${trapCell(T)} м`);
  }
});

test('бібліотека: 30+ блоків, кожен трапляється', () => {
  assert.ok(Object.keys(BLOCKS).length >= 30, `блоків ${Object.keys(BLOCKS).length}`);
  const seen = new Set();
  for (const s of SEEDS.slice(0, 80)) for (const x of buildTrack(s).log) if (x.ok) seen.add(x.name);
  const never = Object.keys(BLOCKS).filter((k) => !seen.has(k));
  assert.deepEqual(never, [], `не трапились: ${never}`);
});

test('складність росте: у другій половині більше перешкод за секунду бігу й більше важких блоків', () => {
  const time = (a, b) => { let t = 0; for (let d = a; d < b; d++) t += 1 / speedAt(d); return t; };
  const H = FINISH_AT / 2;
  let a = 0, b = 0, ha = 0, hb = 0;
  for (const s of SEEDS.slice(0, 40)) {
    const T = buildTrack(s);
    for (const o of T.obstacles) { if (o.d < H) a++; else b++; }
    for (const x of T.log) if (x.ok && BLOCKS[x.name]?.hard >= 3) { if (x.d < H) ha++; else hb++; }
  }
  const ra = a / time(0, H), rb = b / time(H, FINISH_AT);
  assert.ok(rb > ra * 1.15, `перешкод/с: ${ra.toFixed(3)} → ${rb.toFixed(3)}`);
  assert.ok(hb > ha * 1.5, `важких блоків: ${ha} → ${hb}`);
});

test('перешкоди не накладаються в одній колії', () => {
  const solid = new Set(['train', 'signal', 'barrier', 'beam', 'buffer', 'ramp']);
  for (const s of SEEDS.slice(0, 40)) {
    const T = buildTrack(s);
    const by = [[], [], []];
    for (const o of T.obstacles) if (solid.has(o.kind) && !o.s) by[o.lane].push(o);
    for (const lane of by) {
      lane.sort((x, y) => x.d - y.d);
      for (let i = 1; i < lane.length; i++) assert.ok(lane[i].d >= lane[i - 1].d + lane[i - 1].len - 1.01, `seed ${s}: ${lane[i - 1].kind}@${lane[i - 1].d} і ${lane[i].kind}@${lane[i].d}`);
    }
  }
});

test('сила (бонус) трапляється кожні ~0,5 км, серце — не більше одного', () => {
  for (const s of SEEDS.slice(0, 40)) {
    const T = buildTrack(s);
    const powers = T.items.filter((i) => ['sneakers', 'tarpan', 'whistle', 'magnet', 'heart'].includes(i.kind));
    assert.ok(powers.length >= 4, `seed ${s}: сил ${powers.length}`);
    assert.ok(powers.filter((p) => p.kind === 'heart').length <= 1);
  }
});

test('довжини составів', () => { assert.ok(Math.abs(rakeLength('coaches') - (48 + 1.1)) < 1e-9); assert.ok(RAKES.flats.deck); });

test('маршрут з Полтавою (контракт S5-W): траси прохідні, міст через Дніпро — після Києва', async () => {
  const { ROUTE } = await import('../src/game/route.js');
  const saved = ROUTE.map((s) => ({ ...s }));
  ROUTE.splice(0, ROUTE.length,
    { name: 'Лозова', at: 0, gen: 'Лозової' }, { name: 'Харків', at: 850, gen: 'Харкова' }, { name: 'Полтава', at: 1700, gen: 'Полтави' },
    { name: 'Київ', at: 2550, gen: 'Києва' }, { name: 'Нове життя', at: 3400, gen: 'Нового життя' });
  try {
    for (const s of SEEDS.slice(0, 30)) {
      const T = buildTrack(s);
      assert.equal(deadCell(T), -1, `seed ${s}`);
      const dn = T.events.find((e) => e.id === 'dnipro');
      assert.ok(dn && dn.d > 2550, 'міст через Дніпро після Києва');
      assert.ok(T.events.some((e) => e.id === 'steppe'), 'перегін «Нічний степ» після Полтави');
    }
  } finally { ROUTE.splice(0, ROUTE.length, ...saved); }
});

test('контракт S5-W: составы з consists.RAKES, траси прохідні', async () => {
  const { adoptRakes } = await import('../src/game/patterns.js');
  const F = (name) => ({ name, flip: true });
  // форма як у consists.js S5-W (docs/GAME.md, «Контракт мира»)
  const W = {
    coaches: { list: ['kupe', 'kupe', 'plats'], roof: true }, plats: { list: ['plats', 'plats', 'kupe'], roof: true },
    boxes: { list: ['boxcar', 'boxcar', 'hopper'], roof: true }, hoppers: { list: ['hopper', 'hopper', 'hopper'], roof: true },
    mixedRoof: { list: ['kupe', 'boxcar', 'hopper'], roof: true }, tarpan: { list: ['tarpan_head', 'tarpan_car', F('tarpan_head')], roof: false },
    er: { list: ['er9_head', 'er9_car', 'er9_car', F('er9_head')], roof: false }, erShort: { list: ['er9_head', F('er9_head')], roof: false },
    intercity: { list: ['hrcs2_head', 'hrcs2_car', F('hrcs2_head')], roof: false }, passenger: { list: ['chs4', 'kupe', 'kupe', 'plats'], roof: false },
    freight: { list: ['te116', F('te116'), 'tank', 'hopper', 'boxcar'], roof: false }, shunter: { list: ['chme3', 'tank', 'tank'], roof: false },
    coal: { list: ['gondola', 'gondola', 'gondola'], roof: false }, locoPair: { list: ['vl80', F('vl80')], roof: false },
    flats: { list: ['flatcar', 'flatcar'], roof: false, deck: 1.62 },
  };
  const rakes = adoptRakes(W);
  const lens = { kupe: 24, plats: 24, boxcar: 14, hopper: 13, tarpan_head: 16, tarpan_car: 15, er9_head: 14.5, er9_car: 14, hrcs2_head: 18, hrcs2_car: 17, chs4: 17, te116: 18, tank: 11, chme3: 13, gondola: 13, vl80: 16, flatcar: 12 };
  const names = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const T = buildTrack(seed * 101, { lens, rakes });
    assert.equal(deadCell(T), -1, `сид ${seed * 101}`);
    assert.equal(trapCell(T), -1, `пастка сид ${seed * 101}`);
    for (const o of T.obstacles) if (o.kind === 'train') for (const c of o.cars) names.add(typeof c === 'string' ? c : c.name);
  }
  for (const n of ['kupe', 'er9_head', 'hrcs2_head', 'te116', 'chme3', 'gondola']) assert.ok(names.has(n), n);
  assert.ok(!names.has('coach') && !names.has('elektrychka_head'), 'старі вагони не лізуть, коли є контракт');
});
