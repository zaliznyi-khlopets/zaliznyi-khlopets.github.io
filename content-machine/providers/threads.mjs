// Официальный Threads API (graph.threads.net): одиночный пост, видео-пост или цепочка реплаев.
const THREADS = 'https://graph.threads.net/v1.0';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function threadsPost(path, params) {
  const res = await fetch(`${THREADS}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Threads API error (${res.status}): ${data.error?.message || JSON.stringify(data)}`);
  return data;
}

async function pollThreadsContainer(id, token, maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${THREADS}/${id}?${new URLSearchParams({ fields: 'status,error_message', access_token: token })}`);
    const data = await res.json().catch(() => ({}));
    if (data.status === 'FINISHED') return;
    if (data.status === 'ERROR' || data.status === 'EXPIRED') {
      throw new Error(`Threads container ${id} failed: ${data.error_message || JSON.stringify(data)}`);
    }
    await wait(4000);
  }
  throw new Error(`Threads container ${id} timed out`);
}

export async function publishThreads(job, mediaUrl, env) {
  const token = env.THREADS_ACCESS_TOKEN;
  const userId = env.THREADS_USER_ID || 'me';
  if (!token) throw new Error('THREADS_ACCESS_TOKEN is required');

  const createParams = {
    media_type: mediaUrl ? 'VIDEO' : 'TEXT',
    text: job.caption,
    access_token: token,
  };
  const topicTag = String(job.topic_tag || job.publish_log?.topic_tag || '').trim();
  if (topicTag) createParams.topic_tag = topicTag;
  if (mediaUrl) createParams.video_url = mediaUrl;

  const created = await threadsPost(`/${userId}/threads`, createParams);
  if (mediaUrl) await pollThreadsContainer(created.id, token);
  const pub = await threadsPost(`/${userId}/threads_publish`, { creation_id: created.id, access_token: token });

  const replies = [];
  let parentId = pub.id;
  const chain = Array.isArray(job.thread_replies)
    ? job.thread_replies
    : Array.isArray(job.publish_log?.thread_replies)
    ? job.publish_log.thread_replies
    : [];

  for (const replyText of chain) {
    if (!replyText?.trim()) continue;
    const rc = await threadsPost(`/${userId}/threads`, {
      media_type: 'TEXT',
      text: replyText.trim(),
      reply_to_id: parentId,
      access_token: token,
    });
    const rp = await threadsPost(`/${userId}/threads_publish`, { creation_id: rc.id, access_token: token });
    parentId = rp.id;
    replies.push(rp.id);
  }
  let permalink = null;
  try {
    const pRes = await fetch(`${THREADS}/${pub.id}?${new URLSearchParams({ fields: 'permalink', access_token: token })}`);
    const pData = await pRes.json().catch(() => ({}));
    if (pRes.ok && pData.permalink) permalink = pData.permalink;
  } catch { /* опційне посилання */ }
  return { rootId: pub.id, replyIds: replies, topicTag: topicTag || null, hasVideo: Boolean(mediaUrl), permalink };
}

export async function fetchThreadsInsights(mediaId, env) {
  const token = env.THREADS_ACCESS_TOKEN;
  if (!token || !mediaId) return { ok: false, error: 'missing token or mediaId' };
  try {
    const q = new URLSearchParams({ metric: 'views,likes,replies,reposts,quotes', access_token: token });
    const r = await fetch(`${THREADS}/${mediaId}/insights?${q}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) return { ok: false, error: d.error?.message || `HTTP ${r.status}` };
    const out = { ok: true, views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0 };
    for (const row of Array.isArray(d.data) ? d.data : []) {
      const val = Number(row.total_value?.value ?? row.values?.[0]?.value ?? 0) || 0;
      if (row.name in out) out[row.name] = val;
    }
    return out;
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

export async function checkThreads(env) {
  const token = env.THREADS_ACCESS_TOKEN;
  if (!token) return { configured: false, ok: false, detail: 'missing THREADS_ACCESS_TOKEN' };
  try {
    const r = await fetch(`${THREADS}/me?${new URLSearchParams({ fields: 'id,username', access_token: token })}`);
    const d = await r.json();
    if (r.ok && d.id) return { configured: true, ok: true, detail: `@${d.username || d.id}` };
    return { configured: true, ok: false, detail: d.error?.message || `HTTP ${r.status}` };
  } catch (e) {
    return { configured: true, ok: false, detail: e.message };
  }
}
