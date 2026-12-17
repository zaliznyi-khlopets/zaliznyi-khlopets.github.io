// Временная загрузка локального медиа в приватный бакет Supabase Storage (нужно Meta/Threads API для URL видео/обложки).
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

const MIME = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const BUCKET = 'content-media';

async function ensurePrivateBucket(supaUrl, key) {
  const res = await fetch(`${supaUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
  });
  if (!res.ok && res.status !== 409) {
    const msg = await res.text();
    if (!/already exists/i.test(msg)) throw new Error(`Bucket create failed (${res.status}): ${msg}`);
  }
}

/** Загружает локальный файл в приватный бакет и возвращает подписанный URL на 2 часа. */
export async function getSignedMediaUrl(localPath, env, slug = 'post') {
  const supaUrl = env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supaUrl || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for media staging');

  await ensurePrivateBucket(supaUrl, key);

  const ext = extname(localPath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const objectKey = `${slug}/${Date.now()}-${basename(localPath).replace(/[^A-Za-z0-9._-]/g, '_')}`;
  const bytes = await readFile(localPath);

  const up = await fetch(`${supaUrl}/storage/v1/object/${BUCKET}/${objectKey}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'content-type': contentType,
      'x-upsert': 'true',
    },
    body: bytes,
  });
  if (!up.ok) throw new Error(`Storage upload failed (${up.status}): ${await up.text()}`);

  const sign = await fetch(`${supaUrl}/storage/v1/object/sign/${BUCKET}/${objectKey}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: 7200 }),
  });
  if (!sign.ok) throw new Error(`Storage sign failed (${sign.status}): ${await sign.text()}`);
  const data = await sign.json();
  const rel = data.signedURL || data.signedUrl;
  if (!rel) throw new Error('Missing signedURL in storage response');
  return rel.startsWith('http') ? rel : `${supaUrl}/storage/v1${rel}`;
}
