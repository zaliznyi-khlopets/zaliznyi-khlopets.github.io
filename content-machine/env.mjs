// Лёгкий загрузчик content-machine/.env без внешних зависимостей.
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Загружает KEY=VALUE из content-machine/.env, не перезаписывая уже заданные переменные среды. */
export async function loadEnv(envPath = resolve(HERE, '.env')) {
  const out = { ...process.env };
  try {
    const raw = await readFile(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (out[key] === undefined || out[key] === '') out[key] = val;
    }
  } catch {
    // .env ещё не создан — просто возвращаем process.env
  }
  return out;
}
