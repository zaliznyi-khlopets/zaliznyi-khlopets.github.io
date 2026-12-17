// Официальный YouTube Data API v3: обновление OAuth2 токена и загрузка Shorts через resumable upload.
import { readFile } from 'node:fs/promises';

export async function refreshAccessToken(env) {
  const { YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN } = env;
  if (!YT_CLIENT_ID || !YT_CLIENT_SECRET || !YT_REFRESH_TOKEN) {
    throw new Error('YT_CLIENT_ID, YT_CLIENT_SECRET and YT_REFRESH_TOKEN are required');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: YT_CLIENT_ID,
      client_secret: YT_CLIENT_SECRET,
      refresh_token: YT_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`YouTube OAuth refresh failed (${res.status}): ${data.error_description || data.error || JSON.stringify(data)}`);
  }
  return data.access_token;
}

export async function publishYouTubeShort(job, env) {
  if (!job.media_path) throw new Error('YouTube Shorts requires media_path');
  const accessToken = await refreshAccessToken(env);
  const bytes = await readFile(job.media_path);

  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json; charset=utf-8',
      'X-Upload-Content-Length': String(bytes.byteLength),
      'X-Upload-Content-Type': 'video/mp4',
    },
    body: JSON.stringify({
      snippet: {
        title: job.title,
        description: job.caption,
        categoryId: '24',
      },
      status: {
        privacyStatus: 'public',
        selfDeclaredMadeForKids: false,
      },
    }),
  });
  if (!init.ok) throw new Error(`YouTube upload init failed (${init.status}): ${await init.text()}`);
  const uploadUrl = init.headers.get('location');
  if (!uploadUrl) throw new Error('YouTube upload init returned no Location header');

  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-length': String(bytes.byteLength) },
    body: bytes,
  });
  const data = await put.json().catch(() => ({}));
  if (!put.ok || !data.id) throw new Error(`YouTube video upload failed (${put.status}): ${JSON.stringify(data)}`);
  return { videoId: data.id, url: `https://youtube.com/shorts/${data.id}` };
}

export async function checkYouTube(env) {
  const { YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN } = env;
  if (!YT_CLIENT_ID || !YT_CLIENT_SECRET || !YT_REFRESH_TOKEN) {
    return { configured: false, ok: false, detail: 'missing YT_CLIENT_ID/SECRET/REFRESH_TOKEN' };
  }
  try {
    const token = await refreshAccessToken(env);
    const r = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const d = await r.json();
    const title = d.items?.[0]?.snippet?.title;
    if (r.ok && title) return { configured: true, ok: true, detail: title };
    return { configured: true, ok: false, detail: d.error?.message || `HTTP ${r.status}` };
  } catch (e) {
    return { configured: true, ok: false, detail: e.message };
  }
}
