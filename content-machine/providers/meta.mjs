// Официальный Meta Graph API v21.0 + Instagram Login API v22.0: Instagram Reels + Facebook Reels + проверка токена.
const FB_GRAPH = 'https://graph.facebook.com/v21.0';
const IG_GRAPH = 'https://graph.instagram.com/v22.0';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const igGraphBase = (token) => (String(token || '').startsWith('IG') ? IG_GRAPH : FB_GRAPH);

async function graphPost(base, path, params) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Meta API error (${res.status}): ${data.error?.message || JSON.stringify(data)}`);
  return data;
}

async function pollContainer(base, containerId, token, maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${base}/${containerId}?${new URLSearchParams({ fields: 'status_code,status', access_token: token })}`);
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

  const base = igGraphBase(token);
  const createParams = {
    media_type: 'REELS',
    video_url: mediaUrl,
    caption: job.caption,
    share_to_feed: 'true',
    access_token: token,
  };
  if (coverUrl) createParams.cover_url = coverUrl;

  const created = await graphPost(base, `/${igId}/media`, createParams);
  await pollContainer(base, created.id, token);
  const pub = await graphPost(base, `/${igId}/media_publish`, { creation_id: created.id, access_token: token });

  let commentId = null;
  let commentError = null;
  if (job.first_comment?.trim()) {
    try {
      const c = await graphPost(base, `/${pub.id}/comments`, { message: job.first_comment.trim(), access_token: token });
      commentId = c.id || null;
    } catch (e) {
      commentError = e.message;
    }
  }
  let permalink = null;
  try {
    const pRes = await fetch(`${base}/${pub.id}?${new URLSearchParams({ fields: 'permalink', access_token: token })}`);
    const pData = await pRes.json().catch(() => ({}));
    if (pRes.ok && pData.permalink) permalink = pData.permalink;
  } catch { /* опційне посилання */ }
  return {
    containerId: created.id,
    mediaId: pub.id,
    commentId,
    ...(commentError ? { commentError } : {}),
    hasCover: Boolean(coverUrl),
    permalink,
  };
}

export async function publishFacebookReel(job, mediaUrl, env) {
  const token = env.FB_PAGE_ACCESS_TOKEN || (!String(env.META_ACCESS_TOKEN || '').startsWith('IG') ? env.META_ACCESS_TOKEN : '');
  const pageId = env.FB_PAGE_ID;
  if (!token || !pageId) throw new Error('FB_PAGE_ID and FB_PAGE_ACCESS_TOKEN (or META_ACCESS_TOKEN) are required');
  if (!mediaUrl) throw new Error('Facebook Reels requires a video media URL');

  const start = await graphPost(FB_GRAPH, `/${pageId}/video_reels`, { upload_phase: 'start', access_token: token });
  const upRes = await fetch(start.upload_url, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, file_url: mediaUrl },
  });
  const upData = await upRes.json().catch(() => ({}));
  if (!upRes.ok || !upData.success) throw new Error(`FB Reel upload failed: ${JSON.stringify(upData)}`);

  const finish = await graphPost(FB_GRAPH, `/${pageId}/video_reels`, {
    upload_phase: 'finish',
    video_id: start.video_id,
    video_state: 'PUBLISHED',
    description: job.caption,
    access_token: token,
  });
  return {
    videoId: start.video_id,
    success: Boolean(finish.success),
    permalink: start.video_id ? `https://www.facebook.com/reel/${start.video_id}` : null,
  };
}

export async function publishInstagramStory(job, mediaUrl, env) {
  const token = env.META_ACCESS_TOKEN;
  const igId = env.IG_USER_ID;
  if (!token || !igId) throw new Error('META_ACCESS_TOKEN and IG_USER_ID are required');
  if (!mediaUrl) throw new Error('Instagram Stories requires a media URL');

  const base = igGraphBase(token);
  const isVideo = /\.(mp4|mov)$/i.test(String(job.media_path || mediaUrl));
  const createParams = {
    media_type: 'STORIES',
    access_token: token,
  };
  if (isVideo) createParams.video_url = mediaUrl;
  else createParams.image_url = mediaUrl;

  const created = await graphPost(base, `/${igId}/media`, createParams);
  if (isVideo) await pollContainer(base, created.id, token);
  else await wait(3000);
  const pub = await graphPost(base, `/${igId}/media_publish`, { creation_id: created.id, access_token: token });
  return { containerId: created.id, mediaId: pub.id, isVideo };
}

async function parseIgInsights(base, mediaId, token, metrics) {
  const r = await fetch(`${base}/${mediaId}/insights?${new URLSearchParams({ metric: metrics, access_token: token })}`);
  const d = await r.json().catch(() => ({}));
  return { r, d };
}

export async function fetchInstagramInsights(mediaId, env) {
  const token = env.META_ACCESS_TOKEN;
  if (!token || !mediaId) return { ok: false, error: 'missing token or mediaId' };
  const base = igGraphBase(token);
  try {
    const [metaRes, ins1] = await Promise.all([
      fetch(`${base}/${mediaId}?${new URLSearchParams({ fields: 'like_count,comments_count,permalink', access_token: token })}`),
      parseIgInsights(base, mediaId, token, 'views,reach,saved,shares'),
    ]);
    const meta = await metaRes.json().catch(() => ({}));
    let ins = ins1;
    if ((!ins.r.ok || ins.d?.error) && /metric|views/i.test(String(ins.d?.error?.message || ''))) {
      ins = await parseIgInsights(base, mediaId, token, 'plays,reach,saved,shares');
    }
    const out = {
      ok: Boolean(metaRes.ok || ins.r.ok),
      views: 0,
      reach: 0,
      saved: 0,
      shares: 0,
      likes: Number(meta.like_count || 0),
      comments: Number(meta.comments_count || 0),
      permalink: meta.permalink || null,
    };
    for (const row of Array.isArray(ins.d?.data) ? ins.d.data : []) {
      const val = Number(row.total_value?.value ?? row.values?.[0]?.value ?? 0) || 0;
      if (row.name === 'views' || row.name === 'plays') out.views = Math.max(out.views, val);
      else if (row.name === 'reach' || row.name === 'saved' || row.name === 'shares') out[row.name] = val;
    }
    if (!out.ok) out.error = ins.d?.error?.message || meta.error?.message || 'IG insights unavailable';
    return out;
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export async function fetchFacebookInsights(videoId, env) {
  const token = env.FB_PAGE_ACCESS_TOKEN || (!String(env.META_ACCESS_TOKEN || '').startsWith('IG') ? env.META_ACCESS_TOKEN : '');
  if (!token || !videoId) return { ok: false, error: 'missing token or videoId' };
  try {
    const q = new URLSearchParams({ fields: 'views,likes.summary(true),comments.summary(true)', access_token: token });
    const r = await fetch(`${FB_GRAPH}/${videoId}?${q}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) return { ok: false, error: d.error?.message || `HTTP ${r.status}` };
    return {
      ok: true,
      views: Number(d.views || 0),
      likes: Number(d.likes?.summary?.total_count || 0),
      comments: Number(d.comments?.summary?.total_count || 0),
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export async function checkMeta(env) {
  const token = env.META_ACCESS_TOKEN;
  const igId = env.IG_USER_ID;
  const fbId = env.FB_PAGE_ID;
  const fbToken = env.FB_PAGE_ACCESS_TOKEN || (!String(token || '').startsWith('IG') ? token : '');
  const result = {
    instagram: { configured: Boolean(token && igId), ok: false, detail: 'missing META_ACCESS_TOKEN or IG_USER_ID' },
    facebook: { configured: Boolean(fbToken && fbId), ok: false, detail: 'missing FB_PAGE_ACCESS_TOKEN or FB_PAGE_ID' },
  };
  if (result.instagram.configured) {
    try {
      const base = igGraphBase(token);
      const isIgLogin = String(token).startsWith('IG');
      const endpoint = isIgLogin
        ? `${base}/me?${new URLSearchParams({ fields: 'user_id,username', access_token: token })}`
        : `${base}/${igId}?${new URLSearchParams({ fields: 'id,username', access_token: token })}`;
      const r = await fetch(endpoint);
      const d = await r.json();
      if (r.ok && (d.user_id || d.id)) {
        result.instagram = { configured: true, ok: true, detail: `@${d.username || d.user_id || d.id}` };
      } else {
        result.instagram.detail = d.error?.message || `HTTP ${r.status}`;
      }
    } catch (e) {
      result.instagram.detail = e.message;
    }
  }
  if (result.facebook.configured) {
    try {
      const r = await fetch(`${FB_GRAPH}/${fbId}?${new URLSearchParams({ fields: 'id,name', access_token: fbToken })}`);
      const d = await r.json();
      if (r.ok && d.id) result.facebook = { configured: true, ok: true, detail: d.name || d.id };
      else result.facebook.detail = d.error?.message || `HTTP ${r.status}`;
    } catch (e) {
      result.facebook.detail = e.message;
    }
  }
  return result;
}
