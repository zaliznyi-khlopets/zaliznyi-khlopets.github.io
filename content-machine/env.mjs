// Чтение и безопасное обновление content-machine/.env без внешних зависимостей.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ENV_PATH = resolve(HERE, '.env');

export const KNOWN_ENV_KEYS = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'TG_BOT_TOKEN',
  'TG_OWNER_CHAT_ID',
  'META_ACCESS_TOKEN',
  'META_APP_ID',
  'META_APP_SECRET',
  'IG_USER_ID',
  'FB_PAGE_ID',
  'FB_PAGE_ACCESS_TOKEN',
  'THREADS_USER_ID',
  'THREADS_ACCESS_TOKEN',
  'YT_CLIENT_ID',
  'YT_CLIENT_SECRET',
  'YT_REFRESH_TOKEN',
  'TIKTOK_ACCESS_TOKEN',
  'NDA_BLOCK_REGEX',
];

export const SECRET_ENV_KEYS = new Set([
  'SUPABASE_SERVICE_ROLE_KEY',
  'TG_BOT_TOKEN',
  'META_ACCESS_TOKEN',
  'META_APP_SECRET',
  'FB_PAGE_ACCESS_TOKEN',
  'THREADS_ACCESS_TOKEN',
  'YT_CLIENT_ID',
  'YT_CLIENT_SECRET',
  'YT_REFRESH_TOKEN',
  'TIKTOK_ACCESS_TOKEN',
  'NDA_BLOCK_REGEX',
]);

/** Читает только указанный .env-файл, не смешивая с process.env. */
export async function parseEnvFile(envPath = DEFAULT_ENV_PATH) {
  const out = {};
  try {
    const raw = await readFile(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
        val = val.slice(1, -1).replace(/\\"/g, '"');
      } else if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
  } catch {
    // .env ещё не создан
  }
  return out;
}

/** Загружает KEY=VALUE из content-machine/.env, не перезаписывая уже заданные переменные среды. */
export async function loadEnv(envPath = DEFAULT_ENV_PATH) {
  const fileVals = await parseEnvFile(envPath);
  const out = { ...process.env };
  for (const [key, val] of Object.entries(fileVals)) {
    if (out[key] === undefined || out[key] === '') out[key] = val;
  }
  return out;
}

function formatEnvValue(val) {
  if (/[\s#"']/.test(val)) return `"${val.replace(/"/g, '\\"')}"`;
  return val;
}

/** Обновляет только известные ключи в .env, сохраняя ранее записанные секреты при пустых полях. */
export async function saveEnv(patch, envPath = DEFAULT_ENV_PATH, opts = {}) {
  const existing = await parseEnvFile(envPath);
  const merged = {};
  for (const key of KNOWN_ENV_KEYS) {
    if (existing[key] !== undefined && existing[key] !== '') merged[key] = existing[key];
    if (patch && Object.hasOwn(patch, key)) {
      const clean = String(patch[key] ?? '').replace(/[\r\n]+/g, ' ').trim();
      if (clean === '') {
        if (opts.allowClear) delete merged[key];
      } else {
        merged[key] = clean;
      }
    }
  }
  const lines = ['# Локальные секреты контент-машины (в .gitignore, никогда не комитить)'];
  for (const key of KNOWN_ENV_KEYS) {
    lines.push(`${key}=${merged[key] !== undefined ? formatEnvValue(merged[key]) : ''}`);
  }
  await writeFile(envPath, `${lines.join('\n')}\n`, 'utf8');
  return merged;
}
