// Официальный Meta Graph API v21.0: Instagram Reels + Facebook Reels + проверка токена.
const GRAPH = 'https://graph.facebook.com/v21.0';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function graphPost(path, params) {
  const res = await fetch(`${GRAPH}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Meta API error (${res.status}): ${data.error?.message || JSON.stringify(data)}`);
  return data;
}

async function pollContainer(containerId, token, maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${GRAPH}/${containerId}?${new URLSearchParams({ fields: 'status_code,status', access_token: token })}`);
    const data = await res.json().catch(() => ({}));
    if (data.status_code === 'FINISHED') return;
    if (data.status_code === 'ERROR' || data.status_code === 'EXPIRED') {
      throw new Error(`IG media container ${containerId} failed: ${JSON.stringify(data)}`);
    }
    await wait(5000);
  }
  throw new Error(`IG media container ${containerId} timed out`);
}

export async function publishInstagramReel(job, mediaUrl, coverUrl, env) {
  const token = env.META_ACCESS_TOKEN;
  const igId = env.IG_USER_ID;
  if (!token || !igId) throw new Error('META_ACCESS_TOKEN and IG_USER_ID are required');
  if (!mediaUrl) throw new Error('Instagram Reels requires a video media URL');

  const createParams = {
    media_type: 'REELS',
    video_url: mediaUrl,
    caption: job.caption,
    share_to_feed: 'true',
    access_token: token,
  };
  if (coverUrl) createParams.cover_url = coverUrl;

  const created = await graphPost(`/${igId}/media`, createParams);
  await pollContainer(created.id, token);
  const pub = await graphPost(`/${igId}/media_publish`, { creation_id: created.id, access_token: token });

  let commentId = null;
  if (job.first_comment?.trim()) {
    const c = await graphPost(`/${pub.id}/comments`, { message: job.first_comment.trim(), access_token: token });
    commentId = c.id || null;
  }
  return { containerId: created.id, mediaId: pub.id, commentId };
}

export async function publishFacebookReel(job, mediaUrl, env) {
  const token = env.FB_PAGE_ACCESS_TOKEN || env.META_ACCESS_TOKEN;
  const pageId = env.FB_PAGE_ID;
  if (!token || !pageId) throw new Error('FB_PAGE_ID and FB_PAGE_ACCESS_TOKEN (or META_ACCESS_TOKEN) are required');
  if (!mediaUrl) throw new Error('Facebook Reels requires a video media URL');

  const start = await graphPost(`/${pageId}/video_reels`, { upload_phase: 'start', access_token: token });
  const upRes = await fetch(start.upload_url, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, file_url: mediaUrl },
  });
  const upData = await upRes.json().catch(() => ({}));
  if (!upRes.ok || !upData.success) throw new Error(`FB Reel upload failed: ${JSON.stringify(upData)}`);

  const finish = await graphPost(`/${pageId}/video_reels`, {
    upload_phase: 'finish',
    video_id: start.video_id,
    video_state: 'PUBLISHED',
    description: job.caption,
    access_token: token,
  });
  return { videoId: start.video_id, success: Boolean(finish.success) };
}

export async function checkMeta(env) {
  const token = env.META_ACCESS_TOKEN;
  const igId = env.IG_USER_ID;
  const fbId = env.FB_PAGE_ID;
  const fbToken = env.FB_PAGE_ACCESS_TOKEN || token;
  const result = {
    instagram: { configured: Boolean(token && igId), ok: false, detail: 'missing META_ACCESS_TOKEN or IG_USER_ID' },
    facebook: { configured: Boolean(fbToken && fbId), ok: false, detail: 'missing FB_PAGE_ACCESS_TOKEN or FB_PAGE_ID' },
  };
  if (result.instagram.configured) {
    try {
      const r = await fetch(`${GRAPH}/${igId}?${new URLSearchParams({ fields: 'id,username', access_token: token })}`);
      const d = await r.json();
      if (r.ok && d.id) result.instagram = { configured: true, ok: true, detail: `@${d.username || d.id}` };
      else result.instagram.detail = d.error?.message || `HTTP ${r.status}`;
    } catch (e) {
      result.instagram.detail = e.message;
    }
  }
  if (result.facebook.configured) {
    try {
      const r = await fetch(`${GRAPH}/${fbId}?${new URLSearchParams({ fields: 'id,name', access_token: fbToken })}`);
      const d = await r.json();
      if (r.ok && d.id) result.facebook = { configured: true, ok: true, detail: d.name || d.id };
      else result.facebook.detail = d.error?.message || `HTTP ${r.status}`;
    } catch (e) {
      result.facebook.detail = e.message;
    }
  }
  return result;
}
