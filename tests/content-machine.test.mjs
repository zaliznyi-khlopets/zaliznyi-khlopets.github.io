import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePost, formatKyivSchedule, formatPlatforms, formatPublishReport, formatFollowupCaption } from '../content-machine/validate.mjs';
import { dueCheckpoints, summarizeSiteEvents, buildIntelligenceReport } from '../content-machine/analytics-report.mjs';
import { loadEnv, parseEnvFile, saveEnv } from '../content-machine/env.mjs';
import { igGraphBase, publishInstagramReel } from '../content-machine/providers/meta.mjs';
import { createSetupServer } from '../content-machine/setup.mjs';

const VALID_POST = {
  slug: 'ep11-wanted',
  platforms: ['instagram', 'threads', 'youtube'],
  title: 'Скинув 5 кг і вилетів через антибонус? 11 випуск Зважені та щасливі',
  caption: 'Скинув 5 кг на зважуванні в 11 випуску.\n\n#зваженітащасливі #зваженітащасливі2026 #залізнийхлопець #стб #kyrylosite',
  first_comment: 'Гра і прогнози на фінал на kyrylo.site, посилання в шапці.',
  scheduled_at: '2026-12-18T17:00:00Z',
};

test('validatePost приймає валідний пост з 5 хештегами для IG, Threads і YT', () => {
  const res = validatePost(VALID_POST);
  assert.equal(res.ok, true);
  assert.deepEqual(res.errors, []);
});

test('validatePost відхиляє пост з >5 хештегами для Instagram', () => {
  const res = validatePost({
    ...VALID_POST,
    caption: 'Текст #один #два #три #чотири #пять #шість',
  });
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /at most 5 hashtags/i);
});

test('validatePost відхиляє довге (—) та середнє (–) тире в тексті й коментарях', () => {
  const r1 = validatePost({ ...VALID_POST, caption: 'Факт — перевірено' });
  const r2 = validatePost({ ...VALID_POST, first_comment: 'Деталі – в профілі' });
  assert.equal(r1.ok, false);
  assert.equal(r2.ok, false);
  assert.match(r1.errors[0], /not allowed/);
});

test('validatePost відхиляє заголовок YouTube понад 100 символів', () => {
  const res = validatePost({
    ...VALID_POST,
    title: 'А'.repeat(101),
  });
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /<= 100/);
});

test('validatePost блокує локальний NDA regex коли заданий, і пропускає без нього', () => {
  const resBlocked = validatePost(
    { ...VALID_POST, caption: 'Секретний спойлер' },
    { ndaRegex: 'спойлер' },
  );
  assert.equal(resBlocked.ok, false);
  assert.match(resBlocked.errors[0], /NDA/);

  const resOpen = validatePost({ ...VALID_POST, caption: 'Звичайний тизер' });
  assert.equal(resOpen.ok, true);
});

test('saveEnv та loadEnv зберігають секрети при порожніх полях, прибирають переноси і беруть значення в лапки', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-env-'));
  const envPath = join(dir, '.env');
  try {
    await saveEnv({
      SUPABASE_URL: 'https://example.supabase.co',
      TG_BOT_TOKEN: '12345:secret-token\nline2',
      NDA_BLOCK_REGEX: 'слово #тест',
      UNKNOWN_IGNORED: 'nope',
    }, envPath);

    await saveEnv({
      SUPABASE_URL: 'https://example.supabase.co',
      TG_BOT_TOKEN: '',
      TG_OWNER_CHAT_ID: '5599520867',
    }, envPath);

    const fileVals = await parseEnvFile(envPath);
    assert.equal(fileVals.TG_BOT_TOKEN, '12345:secret-token line2');
    assert.equal(fileVals.TG_OWNER_CHAT_ID, '5599520867');
    assert.equal(fileVals.NDA_BLOCK_REGEX, 'слово #тест');
    assert.equal(fileVals.UNKNOWN_IGNORED, undefined);

    const loaded = await loadEnv(envPath);
    assert.equal(loaded.TG_BOT_TOKEN, '12345:secret-token line2');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setup server віддає покроковий майстер з робочими Meta посиланнями та не розкриває секрети', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-srv-'));
  const envPath = join(dir, '.env');
  await saveEnv({ TG_BOT_TOKEN: 'secret-bot-tok-xyz', TG_OWNER_CHAT_ID: '5599520867' }, envPath);
  const server = createSetupServer(envPath);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { port } = server.address();
    const pageRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(pageRes.status, 200);
    const body = await pageRes.text();
    assert.match(body, /https:\/\/developers\.facebook\.com\//);
    assert.equal(body.includes('developers.facebook.com/apps/'), false);

    const statusRes = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.deepEqual(statusJson.fields.TG_BOT_TOKEN, { secret: true, set: true });
    assert.deepEqual(statusJson.fields.TG_OWNER_CHAT_ID, { secret: false, value: '5599520867' });
    assert.equal(JSON.stringify(statusJson).includes('secret-bot-tok-xyz'), false);
  } finally {
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});

test('igGraphBase маршрутизує IG токени на graph.instagram.com, а EAA на graph.facebook.com', () => {
  assert.equal(igGraphBase('IGAA123'), 'https://graph.instagram.com/v22.0');
  assert.equal(igGraphBase('EAA123'), 'https://graph.facebook.com/v21.0');
});

test('всі локальні чернетки в content-machine/drafts проходять validatePost без помилок', async (t) => {
  const dir = 'content-machine/drafts';
  if (!existsSync(dir)) return t.skip('local drafts folder absent in clean checkout');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 3);
  for (const f of files) {
    const post = JSON.parse(await readFile(join(dir, f), 'utf8'));
    const res = validatePost(post);
    assert.equal(res.ok, true, `${f}: ${res.errors.join('; ')}`);
  }
});

test('formatKyivSchedule та formatPlatforms форматують час по Києву зрозуміло для людини', () => {
  const now = new Date('2026-12-18T16:30:00Z');
  assert.equal(formatKyivSchedule('2026-12-18T17:30:00+00:00', now), 'Сьогодні, 18.12 о 19:30 (Київ)');
  assert.equal(formatKyivSchedule('2026-12-19T12:00:00Z', now), 'Завтра, 19.12 о 14:00 (Київ)');
  assert.equal(formatKyivSchedule('2026-12-21T17:00:00Z', now), '21.12 о 19:00 (Київ)');
  assert.equal(formatPlatforms(['instagram', 'facebook']), 'Instagram Reels, Facebook Reels');
});

test('validatePost перевіряє Threads topic_tag за правилами API', () => {
  assert.equal(validatePost({ ...VALID_POST, topic_tag: 'Зважені та щасливі' }).ok, true);
  assert.equal(validatePost({ ...VALID_POST, topic_tag: '#зважені' }).ok, false);
  assert.equal(validatePost({ ...VALID_POST, topic_tag: 'A & B' }).ok, false);
  assert.equal(validatePost({ ...VALID_POST, topic_tag: 'A'.repeat(51) }).ok, false);
});

test('validatePost та formatPlatforms підтримують instagram_story', () => {
  const story = {
    slug: 'ep11-story-1',
    platforms: ['instagram_story'],
    media_path: 'promo/out/stories/ep11-story-1-teaser.png',
    caption: 'Новий Reels вже в стрічці!',
    scheduled_at: '2026-12-18T19:35:00+02:00',
  };
  assert.equal(validatePost(story).ok, true);
  assert.equal(formatPlatforms(['instagram_story']), 'Instagram Stories');
});

test('formatPublishReport формує зрозумілий звіт із деталями, посиланнями і чеклістом', () => {
  const now = new Date('2026-12-18T17:30:00Z');
  const threadsReport = formatPublishReport(
    { slug: 't1', platforms: ['threads'], caption: 'Скинути 5 кг за тиждень\nЩе текст' },
    { threads: { ok: true, data: { hasVideo: true, replyIds: ['r1', 'r2'], topicTag: 'Зважені та щасливі', permalink: 'https://www.threads.net/@u/post/1' } } },
    { failed: false, now },
  );
  assert.match(threadsReport, /Опубліковано!/);
  assert.match(threadsReport, /відео · \+2 реплаї · тема «Зважені та щасливі»/);
  assert.match(threadsReport, /https:\/\/www\.threads\.net\/@u\/post\/1/);

  const reelsReport = formatPublishReport(
    {
      slug: 'r1',
      platforms: ['instagram', 'facebook'],
      caption: 'Відео відповідь',
      publish_log: { story_followup: [{ file: 'promo/out/stories/ep11-story-2-game.png' }] },
    },
    {
      instagram: { ok: true, data: { hasCover: true, commentId: 'c1', permalink: 'https://www.instagram.com/reel/abc/' } },
      facebook: { ok: false, error: 'Token error' },
    },
    { failed: true, now },
  );
  assert.match(reelsReport, /Опубліковано частково/);
  assert.match(reelsReport, /Instagram Reels.*відео · обкладинка · 1-й коментар/);
  assert.match(reelsReport, /Facebook Reels.*Token error/);
  assert.match(reelsReport, /Що зробити в Instagram/);
  assert.match(reelsReport, /готові матеріали \(1 слайд\)/);

  const cap = formatFollowupCaption(
    { sticker_url: 'https://kyrylo.site/game/?utm_source=ig', sticker_text: 'Грати за Кирила', note: 'Одразу після репосту' },
    0,
    1,
  );
  assert.match(cap, /Матеріал для сторіс \(1\/1\)<\/b> · Одразу після репосту/);
  assert.match(cap, /<code>https:\/\/kyrylo\.site\/game\/\?utm_source=ig<\/code>/);
  assert.match(cap, /<code>Грати за Кирила<\/code>/);
});

test('dueCheckpoints обирає вчасний інтервал (+1ч, +6ч, +24ч, +72ч) і не спамить старими', () => {
  const pub = '2026-12-18T17:00:00Z';
  assert.deepEqual(dueCheckpoints({ scheduled_at: pub }, new Date('2026-12-18T17:45:00Z')), []);
  assert.equal(dueCheckpoints({ scheduled_at: pub }, new Date('2026-12-18T18:05:00Z'))[0].key, '1h');
  assert.equal(
    dueCheckpoints({ scheduled_at: pub, publish_log: { analytics_checkpoints: { '1h': { at: 'x' } } } }, new Date('2026-12-18T18:30:00Z')).length,
    0,
  );
  assert.equal(dueCheckpoints({ scheduled_at: pub }, new Date('2026-12-19T18:00:00Z'))[0].key, '24h');
});

test('summarizeSiteEvents та buildIntelligenceReport рахують ліфт до/після, воронку й висновки', () => {
  const startMs = Date.parse('2026-12-18T17:00:00Z');
  const prevStartMs = Date.parse('2026-12-18T16:00:00Z');
  const endMs = Date.parse('2026-12-18T18:00:00Z');
  const events = [
    { created_at: '2026-12-18T16:20:00Z', visitor: 'v0', name: 'page_open', source: 'instagram', props: {} },
    { created_at: '2026-12-18T17:10:00Z', visitor: 'v1', name: 'page_open', source: 'threads', props: { c: 'ep11_wanted' } },
    { created_at: '2026-12-18T17:11:00Z', visitor: 'v1', name: 'game_start', source: 'threads', props: {} },
    { created_at: '2026-12-18T17:14:00Z', visitor: 'v1', name: 'run_end', source: 'threads', props: { kg: 46 } },
    { created_at: '2026-12-18T17:15:00Z', visitor: 'v2', name: 'page_open', source: 'instagram', props: { c: 'ep11_wanted' } },
    { created_at: '2026-12-18T17:16:00Z', visitor: 'v3', name: 'page_open', source: 'instagram', props: { c: 'ep11_wanted' } },
    { created_at: '2026-12-18T17:17:00Z', visitor: 'v3', name: 'jar_open', source: 'instagram', props: {} },
    { created_at: '2026-12-18T17:18:00Z', visitor: 'v3', name: 'cta_click', source: 'instagram', props: { id: 'pay_direct' } },
  ];
  const site = summarizeSiteEvents(events, { startMs, endMs, prevStartMs, campaign: 'ep11_wanted' });
  assert.equal(site.prev.visitors, 1);
  assert.equal(site.cur.visitors, 3);
  assert.equal(site.visitorsLiftPct, 200);
  assert.equal(site.cur.campaignVisitors, 3);
  assert.equal(site.cur.runs, 1);
  assert.equal(site.cur.totalKg, 46);
  assert.equal(site.cur.donateClicks, 1);

  const html = buildIntelligenceReport({
    job: { slug: 'ep11', platforms: ['instagram', 'facebook'], utm_campaign: 'ep11_wanted', caption: 'Скинув 5 кг!' },
    checkpoint: { key: '1h', hours: 1, title: 'Пульс старта (+1 год)' },
    social: {
      instagram: { ok: true, views: 420, reach: 310, likes: 38, comments: 6, saved: 9, shares: 5 },
      facebook: { ok: true, views: 85, likes: 4, comments: 0 },
    },
    site,
    now: new Date(endMs),
  });
  assert.match(html, /Аналітика: Пульс старта \(\+1 год\)/);
  assert.match(html, /\+200%/);
  assert.match(html, /Instagram Reels веде з відривом/);
  assert.match(html, /Висновки й куди тиснути/);
  assert.equal(/[—–]/.test(html), false);
});

test('formatPublishReport показує Опубліковано частково, без авто-коментаря та копійований 1-й коментар при частковій помилці', () => {
  const now = new Date('2026-12-18T17:30:00Z');
  const partialReport = formatPublishReport(
    {
      slug: 'r-partial',
      platforms: ['instagram', 'facebook'],
      caption: 'Антибонус в 11 випуску',
      first_comment: 'Пиши результат у коментарях!',
      publish_log: { story_followup: [{ file: 'promo/out/stories/ep11-story-2-game.png' }] },
    },
    {
      instagram: {
        ok: true,
        data: {
          hasCover: true,
          commentId: null,
          commentError: '(#10) Application does not have permission for this action',
          permalink: 'https://www.instagram.com/reel/xyz/',
        },
      },
      facebook: { ok: false, error: 'pages_manage_posts missing' },
    },
    { failed: true, now },
  );
  assert.match(partialReport, /Опубліковано частково/);
  assert.match(partialReport, /без авто-коментаря/);
  assert.match(partialReport, /<code>Пиши результат у коментарях!<\/code>/);
  assert.match(partialReport, /Що зробити в Instagram/);

  const fullFail = formatPublishReport(
    { slug: 'r-fail', platforms: ['facebook'], caption: 'Тест' },
    { facebook: { ok: false, error: 'Token error' } },
    { failed: true, now },
  );
  assert.match(fullFail, /Є помилка при публікації/);
});

test('publishInstagramReel не падає при помилці 400 на першому коментарі і повертає mediaId + commentError', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/ig1/media')) {
      return new Response(JSON.stringify({ id: 'cont_1' }), { status: 200 });
    }
    if (u.includes('/cont_1?')) {
      return new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 });
    }
    if (u.endsWith('/ig1/media_publish')) {
      return new Response(JSON.stringify({ id: 'med_1' }), { status: 200 });
    }
    if (u.endsWith('/med_1/comments')) {
      return new Response(JSON.stringify({ error: { message: '(#10) Application does not have permission for this action' } }), { status: 400 });
    }
    if (u.includes('/med_1?')) {
      return new Response(JSON.stringify({ permalink: 'https://www.instagram.com/reel/med_1/' }), { status: 200 });
    }
    throw new Error(`Unexpected fetch URL in test: ${u}`);
  };
  try {
    const res = await publishInstagramReel(
      { caption: 'Текст', first_comment: 'Перший комент' },
      'https://cdn.example/video.mp4',
      'https://cdn.example/cover.png',
      { META_ACCESS_TOKEN: 'EAA_TEST', IG_USER_ID: 'ig1' },
    );
    assert.equal(res.mediaId, 'med_1');
    assert.equal(res.commentId, null);
    assert.match(res.commentError, /permission/);
    assert.equal(res.hasCover, true);
    assert.equal(res.permalink, 'https://www.instagram.com/reel/med_1/');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('validatePost блокує тригери Meta по швидкому схудненню та #схуднення в Threads', () => {
  const r1 = validatePost({
    ...VALID_POST,
    platforms: ['threads'],
    caption: 'Скинути 5 кг за тиждень і вилетіти через антибонус',
  });
  assert.equal(r1.ok, false);
  assert.match(r1.errors.join(' '), /weight-loss moderation risk/i);

  const r2 = validatePost({
    ...VALID_POST,
    platforms: ['instagram'],
    caption: 'Хто зможе скинути 45 кг за один забіг?',
  });
  assert.equal(r2.ok, false);
  assert.match(r2.errors.join(' '), /weight-loss moderation risk/i);

  const r3 = validatePost({
    ...VALID_POST,
    platforms: ['threads'],
    caption: 'Новий рекорд у 3D-грі! #схуднення',
  });
  assert.equal(r3.ok, false);
  assert.match(r3.errors.join(' '), /#схуднення/i);

  const rClean = validatePost({
    ...VALID_POST,
    platforms: ['threads'],
    caption: 'Dashuliazagika і Ліля пробігли 30+ км і вперлись у стелю 5 000! Нова планка 50 000.',
  });
  assert.equal(rClean.ok, true);
});
