#!/usr/bin/env node
// CLI контент-машины: doctor, enqueue <file.json>, run [--dry-run], insights.
import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { loadEnv } from './env.mjs';
import { validatePost, formatKyivSchedule, formatPlatforms, formatPublishReport, formatFollowupCaption } from './validate.mjs';
import { getSignedMediaUrl } from './providers/storage.mjs';
import { checkMeta, publishFacebookReel, publishInstagramReel, publishInstagramStory } from './providers/meta.mjs';
import { checkThreads, publishThreads } from './providers/threads.mjs';
import { checkYouTube, publishYouTubeShort } from './providers/youtube.mjs';
import { checkTikTok, uploadTikTokDraft } from './providers/tiktok.mjs';
import { collectAndSendDueReports } from './analytics-report.mjs';

function supaHeaders(env, extra = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json', ...extra };
}

function requireSupa(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in content-machine/.env');
  }
}

async function sendTg(env, text, extra = {}) {
  if (!env.TG_BOT_TOKEN || !env.TG_OWNER_CHAT_ID) return null;
  const r = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TG_OWNER_CHAT_ID, text, parse_mode: 'HTML', ...extra }),
  });
  const d = await r.json().catch(() => null);
  return d?.ok ? d.result : null;
}

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TG_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4', '.mov': 'video/quicktime' };

async function sendTgDocument(env, localPath, caption = '') {
  if (!env.TG_BOT_TOKEN || !env.TG_OWNER_CHAT_ID) return null;
  const bytes = await readFile(localPath);
  const name = basename(localPath);
  const mime = TG_MIME[extname(localPath).toLowerCase()] || 'application/octet-stream';
  const fd = new FormData();
  fd.append('chat_id', env.TG_OWNER_CHAT_ID);
  if (caption) {
    fd.append('caption', caption);
    fd.append('parse_mode', 'HTML');
  }
  fd.append('document', new Blob([bytes], { type: mime }), name);
  const r = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendDocument`, { method: 'POST', body: fd });
  const d = await r.json().catch(() => null);
  return d?.ok ? d.result : null;
}

async function cmdDoctor(env) {
  const [meta, threads, yt, tt] = await Promise.all([
    checkMeta(env),
    checkThreads(env),
    checkYouTube(env),
    checkTikTok(env),
  ]);
  const rows = [
    ['Supabase URL + Service Key', Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY), env.SUPABASE_URL || 'not set'],
    ['Telegram Bot + Owner Chat', Boolean(env.TG_BOT_TOKEN && env.TG_OWNER_CHAT_ID), env.TG_OWNER_CHAT_ID ? `chat ${env.TG_OWNER_CHAT_ID}` : 'not set'],
    ['Instagram (Meta Graph API)', meta.instagram.ok, meta.instagram.detail],
    ['Facebook Reels (Meta API)', meta.facebook.ok, meta.facebook.detail],
    ['Threads API', threads.ok, threads.detail],
    ['YouTube Data API v3', yt.ok, yt.detail],
    ['TikTok Content API', tt.ok, tt.detail],
    ['NDA Blocklist Regex', true, env.NDA_BLOCK_REGEX ? 'configured' : 'empty (optional)'],
  ];
  console.log('Content Machine doctor:\n');
  for (const [name, ok, detail] of rows) {
    console.log(`${ok ? 'OK  ' : 'WAIT'} | ${name.padEnd(28)} | ${detail}`);
  }
}

async function cmdEnqueue(fileArg, env) {
  if (!fileArg) throw new Error('Usage: npm run cm:enqueue -- <post.json>');
  requireSupa(env);

  const abs = resolve(process.cwd(), fileArg);
  const post = JSON.parse(await readFile(abs, 'utf8'));
  const v = validatePost(post, { ndaRegex: env.NDA_BLOCK_REGEX });
  if (!v.ok) {
    console.error('Validation failed:\n- ' + v.errors.join('\n- '));
    process.exitCode = 1;
    return;
  }

  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const publishLog = Array.isArray(post.thread_replies) ? { thread_replies: post.thread_replies } : {};
  if (post.topic_tag?.trim()) publishLog.topic_tag = post.topic_tag.trim();
  if (Array.isArray(post.story_followup) && post.story_followup.length) {
    publishLog.story_followup = post.story_followup;
  }
  const payload = {
    slug: post.slug,
    platforms: post.platforms,
    title: post.title || null,
    caption: post.caption,
    first_comment: post.first_comment || null,
    media_path: post.media_path || null,
    cover_path: post.cover_path || null,
    utm_campaign: post.utm_campaign || null,
    scheduled_at: new Date(post.scheduled_at).toISOString(),
    status: 'pending_approval',
    publish_log: publishLog,
  };

  const res = await fetch(`${baseUrl}/rest/v1/content_queue`, {
    method: 'POST',
    headers: supaHeaders(env, { Prefer: 'return=representation' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Enqueue failed (${res.status}): ${await res.text()}`);
  const [row] = await res.json();

  const replies = Array.isArray(post.thread_replies) ? post.thread_replies.filter((x) => x?.trim()) : [];
  const followups = Array.isArray(post.story_followup) ? post.story_followup : [];
  const preview = [
    `🆕 <b>Пост на підтвердження</b>`,
    `📍 ${esc(formatPlatforms(row.platforms))}\n🕒 Час: <b>${esc(formatKyivSchedule(row.scheduled_at))}</b>`,
    post.topic_tag?.trim() ? `🏷 Тема Threads: ${esc(post.topic_tag.trim())}` : '',
    row.title ? `Заголовок: ${esc(row.title)}` : '',
    esc(row.caption.slice(0, 1200)),
    row.first_comment ? `💬 Перший коментар:\n${esc(row.first_comment)}` : '',
    ...replies.map((r, i) => `↪️ Реплай ${i + 1}:\n${esc(r.slice(0, 400))}`),
    followups.length ? `📎 Після публікації бот сам надішле матеріали для сторіс (${followups.length} шт.)` : '',
  ].filter(Boolean).join('\n\n');

  const tgRes = await sendTg(env, preview, {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '✅ За графіком', callback_data: `cq:ok:${row.id}` },
          { text: '🚀 Зараз', callback_data: `cq:now:${row.id}` },
        ],
        [{ text: '✖ Відхилити', callback_data: `cq:no:${row.id}` }],
      ],
    },
  });

  if (tgRes?.message_id) {
    await fetch(`${baseUrl}/rest/v1/content_queue?id=eq.${row.id}`, {
      method: 'PATCH',
      headers: supaHeaders(env),
      body: JSON.stringify({ tg_message_id: tgRes.message_id, updated_at: new Date().toISOString() }),
    });
  }
  console.log(`Queued ${row.slug} (${row.id}), Telegram notified: ${Boolean(tgRes)}`);
}

async function cmdRun(dryRun, env) {
  requireSupa(env);
  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const nowIso = new Date().toISOString();
  const q = new URLSearchParams({
    status: 'eq.approved',
    scheduled_at: `lte.${nowIso}`,
    order: 'scheduled_at.asc',
    limit: '5',
  });
  const res = await fetch(`${baseUrl}/rest/v1/content_queue?${q}`, { headers: supaHeaders(env) });
  if (!res.ok) throw new Error(`Fetch approved jobs failed (${res.status}): ${await res.text()}`);
  const jobs = await res.json();
  if (!jobs.length) {
    console.log('No due approved jobs.');
    return;
  }

  for (const job of jobs) {
    console.log(`${dryRun ? '[DRY RUN] ' : ''}Processing ${job.slug} (${job.platforms.join(', ')})`);
    const check = validatePost(
      { ...job, topic_tag: job.publish_log?.topic_tag, thread_replies: job.publish_log?.thread_replies },
      { ndaRegex: env.NDA_BLOCK_REGEX },
    );
    if (!check.ok) {
      console.error(`Blocked ${job.slug}: ${check.errors.join('; ')}`);
      if (!dryRun) {
        await fetch(`${baseUrl}/rest/v1/content_queue?id=eq.${job.id}`, {
          method: 'PATCH',
          headers: supaHeaders(env),
          body: JSON.stringify({ status: 'failed', publish_log: { ...job.publish_log, validation_errors: check.errors }, updated_at: new Date().toISOString() }),
        });
      }
      continue;
    }
    if (dryRun) continue;

    await fetch(`${baseUrl}/rest/v1/content_queue?id=eq.${job.id}`, {
      method: 'PATCH',
      headers: supaHeaders(env),
      body: JSON.stringify({ status: 'publishing', updated_at: new Date().toISOString() }),
    });

    const log = { ...(job.publish_log || {}), results: {} };
    let failed = false;

    let mediaUrl = null;
    let coverUrl = null;
    const needsRemoteMedia = job.platforms.some((p) => p === 'instagram' || p === 'instagram_story' || p === 'facebook' || p === 'threads');
    if (needsRemoteMedia && job.media_path) {
      mediaUrl = await getSignedMediaUrl(job.media_path, env, job.slug);
    }
    if (job.platforms.includes('instagram') && job.cover_path) {
      coverUrl = await getSignedMediaUrl(job.cover_path, env, job.slug);
    }

    const tasks = {
      instagram: () => publishInstagramReel(job, mediaUrl, coverUrl, env),
      instagram_story: () => publishInstagramStory(job, mediaUrl, env),
      facebook: () => publishFacebookReel(job, mediaUrl, env),
      threads: () => publishThreads(job, mediaUrl, env),
      youtube: () => publishYouTubeShort(job, env),
      tiktok: () => uploadTikTokDraft(job, env),
    };

    for (const p of job.platforms) {
      try {
        log.results[p] = { ok: true, data: await tasks[p]() };
      } catch (e) {
        failed = true;
        log.results[p] = { ok: false, error: e.message };
      }
    }

    const anyOk = Object.values(log.results).some((r) => r?.ok);
    const nextStatus = anyOk ? 'published' : 'failed';
    if (anyOk) log.published_at = new Date().toISOString();
    await fetch(`${baseUrl}/rest/v1/content_queue?id=eq.${job.id}`, {
      method: 'PATCH',
      headers: supaHeaders(env),
      body: JSON.stringify({ status: nextStatus, publish_log: log, updated_at: new Date().toISOString() }),
    });

    await sendTg(env, formatPublishReport(job, log.results, { failed }), { disable_web_page_preview: true });
    const followups = Array.isArray(job.publish_log?.story_followup) ? job.publish_log.story_followup : [];
    if (log.results?.instagram?.ok && followups.length) {
      for (let i = 0; i < followups.length; i++) {
        const item = followups[i];
        if (!item?.file) continue;
        try {
          await sendTgDocument(env, resolve(process.cwd(), item.file), formatFollowupCaption(item, i, followups.length));
        } catch (e) {
          console.error(`Followup send failed (${item.file}): ${e.message}`);
        }
      }
    }
    console.log(`${job.slug} -> ${nextStatus}`);
  }
}

async function cmdInsights(env) {
  requireSupa(env);
  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const [aRes, eRes, qRes] = await Promise.all([
    fetch(`${baseUrl}/rest/v1/rpc/bot_analytics`, { method: 'POST', headers: supaHeaders(env), body: '{}' }),
    fetch(`${baseUrl}/rest/v1/rpc/get_event`, { method: 'POST', headers: supaHeaders(env, { 'Accept-Profile': 'private' }), body: '{}' }),
    fetch(`${baseUrl}/rest/v1/content_queue?select=slug,status,platforms,scheduled_at&order=scheduled_at.desc&limit=5`, { headers: supaHeaders(env) }),
  ]);
  const analytics = await aRes.json();
  const ev = await eRes.json();
  const recent = await qRes.json();

  const w = analytics.week || {};
  const s = w.sources || {};
  console.log('Сводка за 7 дней (kyrylo.site):');
  console.log(`- Уникальных: ${w.visitors ?? 0} | Сегодня: ${analytics.today?.visitors ?? 0}`);
  console.log(`- Источники (7д): Instagram ${s.instagram ?? 0} | Threads ${s.threads ?? 0} | TikTok ${s.tiktok ?? 0} | Telegram ${s.telegram ?? 0} | другое ${s.other ?? 0}`);
  console.log(`- Топ кампаний (7д): ${(w.campaigns || []).map((c) => `${c.c}=${c.n}`).join(', ') || 'пока нет UTM'}`);
  console.log(`- Ивент ${ev.id}: ${ev.total_kg ?? 0} / ${ev.goal_kg ?? 5000} кг (${ev.runs ?? 0} забегов, ${ev.players ?? 0} игроков)`);
  console.log(`- Последние в очереди: ${Array.isArray(recent) && recent.length ? recent.map((r) => `${r.slug}[${r.status}]`).join(', ') : 'очередь пуста'}`);
}

async function cmdReport(forceLatest, env) {
  requireSupa(env);
  const sent = await collectAndSendDueReports(env, { supaHeaders, sendTg, forceLatest });
  console.log(`Analytics reports sent: ${sent}`);
}

async function cmdWatch(intervalSec = 30) {
  const sec = Math.max(5, Math.min(3600, Math.round(Number(intervalSec) || 30)));
  console.log(`Content Machine watcher started (every ${sec}s). Reading content-machine/.env fresh on each tick.`);
  let tick = 0;
  for (;;) {
    try {
      const freshEnv = await loadEnv();
      await cmdRun(false, freshEnv);
      if (tick % 10 === 0) {
        await collectAndSendDueReports(freshEnv, { supaHeaders, sendTg });
      }
    } catch (e) {
      console.error(`[${new Date().toISOString()}] Watch tick error: ${e.message}`);
    }
    tick++;
    await new Promise((r) => setTimeout(r, sec * 1000));
  }
}

const env = await loadEnv();
const args = process.argv.slice(2);
const cmd = args[0] || 'doctor';

if (cmd === 'doctor') await cmdDoctor(env);
else if (cmd === 'enqueue') await cmdEnqueue(args[1], env);
else if (cmd === 'run') await cmdRun(args.includes('--dry-run'), env);
else if (cmd === 'watch') await cmdWatch(args[1]);
else if (cmd === 'report') await cmdReport(args.includes('--now'), env);
else if (cmd === 'insights') await cmdInsights(env);
else {
  console.error(`Unknown command: ${cmd}. Use doctor | enqueue <file.json> | run [--dry-run] | watch [sec] | report [--now] | insights`);
  process.exitCode = 1;
}
