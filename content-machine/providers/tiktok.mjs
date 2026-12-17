// Официальный TikTok Content Posting API v2: загрузка видео в Черновики (Inbox) на телефон.
import { readFile } from 'node:fs/promises';

export async function uploadTikTokDraft(job, env) {
  const token = env.TIKTOK_ACCESS_TOKEN;
  if (!token) throw new Error('TIKTOK_ACCESS_TOKEN is required');
  if (!job.media_path) throw new Error('TikTok draft upload requires media_path');

  const bytes = await readFile(job.media_path);
  const size = bytes.byteLength;

  const init = await fetch('https://open.tiktokapis.com/v2/post/inbox/video/init/', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      source_info: {
        source: 'FILE_UPLOAD',
        video_size: size,
        chunk_size: size,
        total_chunk_count: 1,
      },
    }),
  });
  const data = await init.json().catch(() => ({}));
  if (!init.ok || data.error?.code !== 'ok') {
    throw new Error(`TikTok init failed (${init.status}): ${data.error?.message || JSON.stringify(data)}`);
  }
  const uploadUrl = data.data?.upload_url;
  const publishId = data.data?.publish_id;
  if (!uploadUrl) throw new Error('TikTok init missing upload_url');

  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'content-type': 'video/mp4',
      'content-length': String(size),
      'content-range': `bytes 0-${size - 1}/${size}`,
    },
    body: bytes,
  });
  if (!put.ok) throw new Error(`TikTok upload failed (${put.status}): ${await put.text()}`);
  return { publishId, mode: 'inbox_draft' };
}

export async function checkTikTok(env) {
  const token = env.TIKTOK_ACCESS_TOKEN;
  if (!token) return { configured: false, ok: false, detail: 'missing TIKTOK_ACCESS_TOKEN' };
  try {
    const r = await fetch('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8' },
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.error?.code === 'ok') {
      return { configured: true, ok: true, detail: d.data?.creator_nickname || 'ok' };
    }
    return { configured: true, ok: false, detail: d.error?.message || `HTTP ${r.status}` };
  } catch (e) {
    return { configured: true, ok: false, detail: e.message };
  }
}
