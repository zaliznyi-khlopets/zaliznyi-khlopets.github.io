// Автоматичне оновлення додатку, скидання застарілого кешу та міграція localStorage між версіями.
/* global __APP_VERSION__, __BUILD_ID__, __SCHEMA_VERSION__ */

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '3.1.0';
export const BUILD_ID = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';
export const SCHEMA_VERSION = typeof __SCHEMA_VERSION__ !== 'undefined' ? __SCHEMA_VERSION__ : 3;

const VALID_SKINS = new Set(['default', 'christmas', 'neon', 'gold', 'tarpan_night', 'vip_gold', 'tarpan_prime']);
const STALE_CACHE_KEYS = ['zk:state', 'zk:route'];

/**
 * Безпечна міграція локального сховища гравця між мажорними версіями.
 * Чистить тільки застарілі кеші сервера й нормалізує zk:depot, НЕ зачіпаючи нік, квиток, серію та досягнення.
 */
export function migrateClientStorage(storage, targetSchema = SCHEMA_VERSION, buildId = BUILD_ID) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { migrated: false, fromSchema: 0, toSchema: targetSchema, clearedKeys: [] };
  }
  const fromSchema = Math.max(0, Math.floor(Number(storage.getItem('zk:schema') || 0)));
  if (fromSchema >= targetSchema) {
    try {
      if (storage.getItem('zk:build') !== String(buildId)) storage.setItem('zk:build', String(buildId));
    } catch { /* приватний режим */ }
    return { migrated: false, fromSchema, toSchema: targetSchema, clearedKeys: [] };
  }

  const clearedKeys = [];
  for (const key of STALE_CACHE_KEYS) {
    try {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        clearedKeys.push(key);
      }
    } catch { /* приватний режим */ }
  }

  try {
    const rawDepot = storage.getItem('zk:depot');
    if (rawDepot) {
      const d = JSON.parse(rawDepot);
      const norm = {
        totalKg: Math.max(0, Number(d?.totalKg) || 0),
        bossesTotal: Math.max(0, Math.floor(Number(d?.bossesTotal) || 0)),
        maxBosses: Math.max(0, Math.floor(Number(d?.maxBosses) || 0)),
        parriesTotal: Math.max(0, Math.floor(Number(d?.parriesTotal) || 0)),
        runs: Math.max(0, Math.floor(Number(d?.runs) || 0)),
        skin: VALID_SKINS.has(d?.skin) ? d.skin : 'default',
        donorTier: d?.donorTier ?? null,
      };
      storage.setItem('zk:depot', JSON.stringify(norm));
    }
  } catch {
    try { storage.removeItem('zk:depot'); clearedKeys.push('zk:depot'); } catch { /* ignore */ }
  }

  try {
    storage.setItem('zk:schema', String(targetSchema));
    storage.setItem('zk:build', String(buildId));
  } catch { /* приватний режим */ }

  return { migrated: true, fromSchema, toSchema: targetSchema, clearedKeys };
}

/** Видаляє усі браузерні Cache Storage і просить активний Service Worker оновитися та очиститися. */
export async function purgeBrowserCaches() {
  try {
    if (typeof caches !== 'undefined' && caches?.keys) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch { /* ігноруємо */ }
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      if (reg?.active) reg.active.postMessage({ type: 'PURGE_ALL' });
      if (reg?.update) await reg.update().catch(() => {});
    }
  } catch { /* ігноруємо */ }
}

/**
 * Слідкує за /version.json (no-store) і vite:preloadError.
 * Якщо гравець не зайнятий забігом — очищує кеш і тихо перезавантажує сторінку;
 * якщо йде гра — викликає onPending(remote), щоб показати ненав'язливу плашку оновлення.
 */
export function initAutoUpdate({ isBusy = () => false, onPending = null } = {}) {
  try {
    migrateClientStorage(localStorage);
  } catch { /* приватний режим */ }

  let pending = null;
  let lastCheckAt = 0;

  async function applyPending() {
    const target = pending?.buildId || 'manual';
    try { sessionStorage.setItem('zk:reloaded-build', target); } catch { /* ignore */ }
    await purgeBrowserCaches();
    location.reload();
  }

  async function checkNow(force = false) {
    if (BUILD_ID === 'dev') return null;
    const nowTs = Date.now();
    if (!force && nowTs - lastCheckAt < 60_000) return pending;
    lastCheckAt = nowTs;

    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistration().then((r) => r?.update?.()).catch(() => {});
      }
      const res = await fetch(`/version.json?t=${nowTs}`, { cache: 'no-store' });
      if (!res || !res.ok) return null;
      const remote = await res.json();
      if (!remote?.buildId || remote.buildId === BUILD_ID) return null;

      let alreadyReloaded = false;
      try { alreadyReloaded = sessionStorage.getItem('zk:reloaded-build') === remote.buildId; } catch { /* ignore */ }
      if (alreadyReloaded) return null;

      pending = remote;
      if (!isBusy()) {
        await applyPending();
        return remote;
      }
      onPending?.(remote);
      return remote;
    } catch {
      return null;
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('vite:preloadError', async (ev) => {
      try {
        if (sessionStorage.getItem('zk:reloaded-chunk') === '1') return;
        sessionStorage.setItem('zk:reloaded-chunk', '1');
      } catch { /* ignore */ }
      ev?.preventDefault?.();
      await purgeBrowserCaches();
      location.reload();
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkNow(false);
      });
    }
    setTimeout(() => { checkNow(true); }, 1500);
    setInterval(() => { checkNow(false); }, 5 * 60_000);
  }

  return { checkNow, applyPending, getPending: () => pending, version: APP_VERSION, buildId: BUILD_ID };
}
