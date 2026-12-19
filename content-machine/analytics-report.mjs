// Інтелектуальна маркетингова аналітика: звіт на ключових інтервалах (+1ч, +6ч, +24ч, +72ч) зі зрізами до/після, порівнянням мереж і рекомендаціями.
import { formatKyivSchedule, formatPlatforms } from './validate.mjs';
import { fetchThreadsInsights } from './providers/threads.mjs';
import { fetchInstagramInsights, fetchFacebookInsights } from './providers/meta.mjs';

export const CHECKPOINTS = [
  { key: '1h', hours: 1, title: 'Пульс старта (+1 год)' },
  { key: '6h', hours: 6, title: 'Хвиля прайм-тайму (+6 год)' },
  { key: '24h', hours: 24, title: 'Підсумок доби (+24 год)' },
  { key: '72h', hours: 72, title: 'Довгий хвіст (+72 год)' },
];

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtNum = (n) => new Intl.NumberFormat('uk-UA').format(Math.round(Number(n) || 0));

/** Повертає актуальний чекпоінт для публікації: пропускає застарілі, якщо вже настав пізніший. */
export function dueCheckpoints(job, now = new Date()) {
  const pubIso = job?.publish_log?.published_at || job?.scheduled_at;
  const pubMs = Date.parse(pubIso);
  if (!Number.isFinite(pubMs)) return [];
  const elapsedH = (now.getTime() - pubMs) / 3600e3;
  const sent = job?.publish_log?.analytics_checkpoints || {};
  const due = CHECKPOINTS.filter((cp) => elapsedH >= cp.hours && !sent[cp.key]);
  return due.length ? [due[due.length - 1]] : [];
}

function emptyBucket() {
  return {
    visitors: 0,
    bySource: { instagram: 0, threads: 0, facebook: 0, other: 0 },
    campaignVisitors: 0,
    gameStarts: 0,
    runs: 0,
    totalKg: 0,
    shares: 0,
    jarOpens: 0,
    donateClicks: 0,
    pwaInstalls: 0,
    avenueClicks: 0,
  };
}

function collectBucket(rows, campaign) {
  const visitors = new Set();
  const campVisitors = new Set();
  const srcVisitors = { instagram: new Set(), threads: new Set(), facebook: new Set(), other: new Set() };
  const b = emptyBucket();

  for (const ev of rows) {
    const vis = ev.visitor || ev.session;
    const srcRaw = String(ev.source || '').toLowerCase();
    const src = srcRaw.includes('insta') || srcRaw === 'ig'
      ? 'instagram'
      : srcRaw.includes('thread')
      ? 'threads'
      : srcRaw.includes('fb') || srcRaw.includes('facebook')
      ? 'facebook'
      : 'other';
    if (vis) {
      visitors.add(vis);
      srcVisitors[src].add(vis);
      if (campaign && String(ev.props?.c || '') === campaign) campVisitors.add(vis);
    }
    if (ev.name === 'game_start') b.gameStarts++;
    else if (ev.name === 'run_end') {
      b.runs++;
      b.totalKg += Math.max(0, Math.min(50000, Number(ev.props?.kg) || 0));
    } else if (ev.name === 'share') b.shares++;
    else if (ev.name === 'jar_open') b.jarOpens++;
    else if (ev.name === 'cta_click' && ev.props?.id === 'pay_direct') b.donateClicks++;
    else if (ev.name === 'pwa_install') b.pwaInstalls++;
    else if (ev.name === 'avenue_click') b.avenueClicks++;
  }

  b.visitors = visitors.size;
  b.campaignVisitors = campVisitors.size;
  b.totalKg = Math.round(b.totalKg * 10) / 10;
  for (const k of Object.keys(b.bySource)) b.bySource[k] = srcVisitors[k].size;
  return b;
}

/** Агрегує події сайту/гри у вікні [startMs, endMs] і базовому вікні [prevStartMs, startMs]. */
export function summarizeSiteEvents(events, { startMs, endMs, prevStartMs, campaign = '' } = {}) {
  const curRows = [];
  const prevRows = [];
  for (const ev of Array.isArray(events) ? events : []) {
    const t = Date.parse(ev.created_at);
    if (!Number.isFinite(t)) continue;
    if (t >= startMs && t <= endMs) curRows.push(ev);
    else if (t >= prevStartMs && t < startMs) prevRows.push(ev);
  }
  const cur = collectBucket(curRows, campaign);
  const prev = collectBucket(prevRows, campaign);
  const visitorsLiftPct = prev.visitors > 0
    ? Math.round(((cur.visitors - prev.visitors) / prev.visitors) * 100)
    : cur.visitors > 0 ? 100 : 0;
  const visitToGamePct = cur.visitors > 0 ? Math.round((cur.gameStarts / cur.visitors) * 100) : 0;
  const runToJarPct = cur.runs > 0 ? Math.round((cur.jarOpens / cur.runs) * 100) : 0;
  return { cur, prev, visitorsLiftPct, visitToGamePct, runToJarPct };
}

function buildInsightsAndMoves({ job, checkpoint, social = {}, site }) {
  const wins = [];
  const leaks = [];
  const moves = [];
  const cur = site?.cur || emptyBucket();
  const prev = site?.prev || emptyBucket();

  const th = social.threads;
  const ig = social.instagram;
  const fb = social.facebook;

  const totalSocialViews = (th?.ok ? th.views : 0) + (ig?.ok ? ig.views : 0) + (fb?.ok ? fb.views : 0);
  const igEng = ig?.ok ? ig.likes + ig.comments + ig.saved + ig.shares : 0;
  const thEng = th?.ok ? th.likes + th.replies + th.reposts + th.quotes : 0;

  if (ig?.ok && fb?.ok && ig.views > 0 && fb.views >= 0) {
    if (ig.views >= fb.views * 2 && ig.views >= 50) wins.push(`Instagram Reels веде з відривом (${fmtNum(ig.views)} проти ${fmtNum(fb.views)} у Facebook)`);
    else if (fb.views > ig.views && fb.views >= 50) wins.push(`Facebook Reels несподівано обігнав Instagram (${fmtNum(fb.views)} проти ${fmtNum(ig.views)})`);
  }
  if (ig?.ok && ig.saved > 0) wins.push(`Сильний інтерес у Reels: ${fmtNum(ig.saved)} збережень і ${fmtNum(ig.shares)} репостів`);
  if (th?.ok && (th.replies > 0 || th.reposts > 0)) wins.push(`У Threads уже є діалог (${th.replies} реплаїв, ${th.reposts} репостів)`);
  if (site?.visitorsLiftPct >= 20 && cur.visitors >= 3) wins.push(`Трафік на сайт виріс на +${site.visitorsLiftPct}% (${cur.visitors} проти ${prev.visitors} до публікації)`);
  if (cur.gameStarts > 0 && site?.visitToGamePct >= 35) wins.push(`Висока залученість у гру: ${site.visitToGamePct}% відвідувачів запустили забіг`);
  if (cur.donateClicks > 0 || cur.jarOpens > 0) wins.push(`Гріють банку: ${cur.jarOpens} відкриттів, ${cur.donateClicks} кліків на оплату`);

  if (th?.ok && th.views >= 80 && cur.bySource.threads === 0) leaks.push(`У Threads ${fmtNum(th.views)} переглядів, але поки 0 переходів на сайт (підніми посилання свіжим реплаєм)`);
  if (ig?.ok && ig.views >= 150 && cur.bySource.instagram <= 1) leaks.push(`Reels дає перегляди (${fmtNum(ig.views)}), але трафік у гру слабкий (перевір сторіс-стікер з посиланням)`);
  if (cur.visitors >= 8 && cur.gameStarts === 0) leaks.push(`Люди заходять на сайт (${cur.visitors}), але не стартують гру`);
  if (cur.runs >= 3 && cur.jarOpens === 0) leaks.push(`Гравці бігають (${cur.runs} забігів), але ще не клікають «Підтримати Кирила»`);
  if (th?.ok && th.views < 30 && checkpoint.hours >= 1) leaks.push(`Повільний старт у Threads (${fmtNum(th.views)} переглядів): спробуй кинути короткий байт-реплай під свій пост`);

  if (checkpoint.key === '1h') {
    if (th?.ok) moves.push('Відповідай на кожен перший коментар у Threads у першу годину: алгоритм одразу подвоїть покази в стрічці.');
    if (ig?.ok && !cur.bySource.instagram) moves.push('Якщо ще не закинув слайд із посиланням у Stories після репосту Reels, саме час докинути.');
  } else if (checkpoint.key === '6h') {
    moves.push('Підніми пост вечірнім коментарем зі скріном найкращого результату з табло дня.');
  } else if (checkpoint.key === '24h') {
    if (totalSocialViews > 0 && cur.visitors > 0) {
      moves.push(`Зафіксуй формат: ${fmtNum(totalSocialViews)} переглядів у мережах дали ${cur.visitors} візитів і ${cur.runs} забігів. Наступний пост роби у тій самій подачі, що виграла сьогодні.`);
    } else {
      moves.push('Доба завершена: візьми найактивніший коментар під постом як тему наступного короткого ролика.');
    }
  } else {
    moves.push('Reels добрав довгий хвіст. Можна перепакувати найкращий момент у новий хук або закріпити лідера тижня.');
  }

  if (!wins.length) wins.push('Пост у роботі, базові сигнали з мереж і сайту збираються чисто.');
  if (!leaks.length) leaks.push('Явних провалів у воронці зараз немає.');

  return { wins: wins.slice(0, 3), leaks: leaks.slice(0, 2), moves: moves.slice(0, 2), igEng, thEng };
}

/** Збирає форматований HTML-звіт маркетингової аналітики для Telegram (без довгих тире). */
export function buildIntelligenceReport({ job, checkpoint, social = {}, site, prevSnapshot = null, now = new Date() }) {
  const snippet = String(job?.title || job?.caption || '').split(/\r?\n/).find((l) => l.trim()) || job?.slug || '';
  const clip = snippet.length > 75 ? `${snippet.slice(0, 74)}…` : snippet;
  const header = `📊 <b>Аналітика: ${esc(checkpoint.title)}</b>\n📌 ${esc(formatPlatforms(job.platforms))} · ${esc(formatKyivSchedule(now.toISOString(), now))}\n📝 «${esc(clip)}»`;

  const socialLines = [];
  if (social.threads) {
    const t = social.threads;
    if (t.ok) {
      const prevV = prevSnapshot?.social?.threads?.views;
      const deltaV = prevV != null ? ` (+${fmtNum(Math.max(0, t.views - prevV))})` : '';
      socialLines.push(`🧵 <b>Threads</b>: ${fmtNum(t.views)} перегл.${deltaV} · ❤️ ${t.likes} · 💬 ${t.replies} · 🔁 ${t.reposts}`);
    } else socialLines.push(`🧵 <b>Threads</b>: дані поки недоступні (${esc(t.error)})`);
  }
  if (social.instagram) {
    const i = social.instagram;
    if (i.ok) {
      const prevV = prevSnapshot?.social?.instagram?.views;
      const deltaV = prevV != null ? ` (+${fmtNum(Math.max(0, i.views - prevV))})` : '';
      socialLines.push(`📸 <b>Instagram Reels</b>: ${fmtNum(i.views)} перегл.${deltaV} · охоплення ${fmtNum(i.reach)} · ❤️ ${i.likes} · 💬 ${i.comments} · 🔖 ${i.saved} · ↗ ${i.shares}`);
    } else socialLines.push(`📸 <b>Instagram Reels</b>: дані поки недоступні (${esc(i.error)})`);
  }
  if (social.facebook) {
    const f = social.facebook;
    if (f.ok) {
      const prevV = prevSnapshot?.social?.facebook?.views;
      const deltaV = prevV != null ? ` (+${fmtNum(Math.max(0, f.views - prevV))})` : '';
      socialLines.push(`📘 <b>Facebook Reels</b>: ${fmtNum(f.views)} перегл.${deltaV} · ❤️ ${f.likes} · 💬 ${f.comments}`);
    } else socialLines.push(`📘 <b>Facebook Reels</b>: дані поки недоступні (${esc(f.error)})`);
  }

  const c = site.cur;
  const p = site.prev;
  const liftSign = site.visitorsLiftPct > 0 ? `+${site.visitorsLiftPct}%` : `${site.visitorsLiftPct}%`;
  const siteBlock = [
    `🌐 <b>Сайт і гра (за цей час vs до посту):</b>`,
    `• Візитів: <b>${fmtNum(c.visitors)}</b> (було ${fmtNum(p.visitors)}, <b>${liftSign}</b>)${job.utm_campaign ? ` · за UTM: <b>${fmtNum(c.campaignVisitors)}</b>` : ''}`,
    `• Джерела: IG ${c.bySource.instagram} · Threads ${c.bySource.threads} · FB ${c.bySource.facebook}`,
    `• Воронка: старт гри <b>${c.gameStarts}</b> (${site.visitToGamePct}%) -> фінішів <b>${c.runs}</b> (−${fmtNum(c.totalKg)} кг) -> відкрили банку <b>${c.jarOpens}</b> (${site.runToJarPct}%) -> клік донату <b>${c.donateClicks}</b>`,
    `• Додатково: PWA +${c.pwaInstalls} · шарів ${c.shares} · Avenue +${c.avenueClicks}`,
  ].join('\n');

  const intel = buildInsightsAndMoves({ job, checkpoint, social, site });
  const verdictBlock = [
    `🧠 <b>Висновки й куди тиснути:</b>`,
    ...intel.wins.map((w) => `✅ ${esc(w)}`),
    ...intel.leaks.map((l) => `⚠️ ${esc(l)}`),
    ...intel.moves.map((m) => `🎯 <b>Хід:</b> ${esc(m)}`),
  ].join('\n');

  return [header, socialLines.join('\n'), siteBlock, verdictBlock].filter(Boolean).join('\n\n');
}

export async function collectAndSendDueReports(env, { supaHeaders, sendTg, now = new Date(), forceLatest = false } = {}) {
  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, '');
  const sinceIso = new Date(now.getTime() - 5 * 86400e3).toISOString();
  const q = new URLSearchParams({
    status: 'eq.published',
    scheduled_at: `gte.${sinceIso}`,
    order: 'scheduled_at.desc',
    limit: '10',
  });
  const res = await fetch(`${baseUrl}/rest/v1/content_queue?${q}`, { headers: supaHeaders(env) });
  if (!res.ok) throw new Error(`Fetch published jobs failed (${res.status}): ${await res.text()}`);
  const jobs = await res.json();
  if (!Array.isArray(jobs) || !jobs.length) return 0;

  let sentCount = 0;
  const targetJobs = forceLatest ? [jobs[0]] : jobs;

  for (const job of targetJobs) {
    const cps = forceLatest
      ? [{ key: 'now', hours: Math.max(0.1, (now.getTime() - Date.parse(job.publish_log?.published_at || job.scheduled_at)) / 3600e3), title: 'Зріз прямо зараз' }]
      : dueCheckpoints(job, now);
    if (!cps.length) continue;

    const cp = cps[0];
    const pubMs = Date.parse(job.publish_log?.published_at || job.scheduled_at);
    const endMs = now.getTime();
    const spanMs = Math.max(600e3, endMs - pubMs);
    const prevStartMs = pubMs - spanMs;
    const results = job.publish_log?.results || {};

    const evQuery = new URLSearchParams({
      select: 'created_at,visitor,session,name,source,props',
      created_at: `gte.${new Date(prevStartMs).toISOString()}`,
      order: 'created_at.asc',
      limit: '5000',
    });

    const [threadsIns, igIns, fbIns, evRes] = await Promise.all([
      results.threads?.ok && results.threads?.data?.rootId ? fetchThreadsInsights(results.threads.data.rootId, env) : Promise.resolve(null),
      results.instagram?.ok && results.instagram?.data?.mediaId ? fetchInstagramInsights(results.instagram.data.mediaId, env) : Promise.resolve(null),
      results.facebook?.ok && results.facebook?.data?.videoId ? fetchFacebookInsights(results.facebook.data.videoId, env) : Promise.resolve(null),
      fetch(`${baseUrl}/rest/v1/analytics_events?${evQuery}`, { headers: supaHeaders(env) }),
    ]);

    const events = evRes.ok ? await evRes.json().catch(() => []) : [];
    const social = {};
    if (threadsIns) social.threads = threadsIns;
    if (igIns) social.instagram = igIns;
    if (fbIns) social.facebook = fbIns;

    const site = summarizeSiteEvents(events, { startMs: pubMs, endMs, prevStartMs, campaign: job.utm_campaign || '' });
    const prevMap = job.publish_log?.analytics_checkpoints || {};
    const prevKey = [...CHECKPOINTS].reverse().find((x) => prevMap[x.key])?.key;
    const reportHtml = buildIntelligenceReport({
      job,
      checkpoint: cp,
      social,
      site,
      prevSnapshot: prevKey ? prevMap[prevKey] : null,
      now,
    });

    const tgMsg = await sendTg(env, reportHtml, { disable_web_page_preview: true });
    if (tgMsg) {
      sentCount++;
      if (!forceLatest) {
        const updatedLog = {
          ...(job.publish_log || {}),
          analytics_checkpoints: {
            ...prevMap,
            [cp.key]: { at: now.toISOString(), social, cur: site.cur },
          },
        };
        await fetch(`${baseUrl}/rest/v1/content_queue?id=eq.${job.id}`, {
          method: 'PATCH',
          headers: supaHeaders(env),
          body: JSON.stringify({ publish_log: updatedLog, updated_at: now.toISOString() }),
        });
      }
      console.log(`Analytics sent: ${job.slug} [${cp.key}]`);
    }
  }
  return sentCount;
}
