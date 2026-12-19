// Міграція клієнтського localStorage між версіями: чистить застарілі кеші, зберігає прогрес гравця.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateClientStorage } from '../src/version.js';

function makeMemStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m.entries()),
  };
}

test('migrateClientStorage з v1 на schema 3 чистить кеші, нормалізує zk:depot і береже прогрес', () => {
  const st = makeMemStorage({
    'zk:state': '{"stale":true}',
    'zk:route': '{"stale":true}',
    'zk:nick': '"Олег"',
    'zk:ticket': '{"code":"T123","tier":"vip"}',
    'zk:streak': '{"count":5}',
    'zk:ach': '{"first":true}',
    'zk:depot': '{"totalKg":120,"runs":4,"skin":"neon"}',
  });

  const r1 = migrateClientStorage(st, 3, '3.1.0-test');
  assert.equal(r1.migrated, true);
  assert.equal(r1.fromSchema, 0);
  assert.equal(r1.toSchema, 3);
  assert.deepEqual(r1.clearedKeys, ['zk:state', 'zk:route']);

  assert.equal(st.getItem('zk:state'), null);
  assert.equal(st.getItem('zk:route'), null);
  assert.equal(st.getItem('zk:nick'), '"Олег"');
  assert.equal(st.getItem('zk:ticket'), '{"code":"T123","tier":"vip"}');
  assert.equal(st.getItem('zk:streak'), '{"count":5}');
  assert.equal(st.getItem('zk:ach'), '{"first":true}');
  assert.equal(st.getItem('zk:schema'), '3');
  assert.equal(st.getItem('zk:build'), '3.1.0-test');

  const depot = JSON.parse(st.getItem('zk:depot'));
  assert.equal(depot.totalKg, 120);
  assert.equal(depot.runs, 4);
  assert.equal(depot.skin, 'neon');
  assert.equal(depot.bossesTotal, 0);
  assert.equal(depot.donorTier, null);

  // Повторний запуск ідемпотентний
  const r2 = migrateClientStorage(st, 3, '3.1.0-test');
  assert.equal(r2.migrated, false);
  assert.deepEqual(r2.clearedKeys, []);
});

test('migrateClientStorage скидає невідомий skin у default, не видаляючи статистику', () => {
  const st = makeMemStorage({
    'zk:depot': '{"totalKg":330,"runs":7,"skin":"removed_legacy_skin"}',
  });
  const r = migrateClientStorage(st, 3, '3.1.0-test');
  assert.equal(r.migrated, true);
  const depot = JSON.parse(st.getItem('zk:depot'));
  assert.equal(depot.skin, 'default');
  assert.equal(depot.totalKg, 330);
  assert.equal(depot.runs, 7);
});
