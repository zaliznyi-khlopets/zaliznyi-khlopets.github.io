import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePost, formatKyivSchedule, formatPlatforms, formatPublishReport, formatFollowupCaption } from '../content-machine/validate.mjs';
import { loadEnv, parseEnvFile, saveEnv } from '../content-machine/env.mjs';
import { igGraphBase } from '../content-machine/providers/meta.mjs';
import { createSetupServer } from '../content-machine/setup.mjs';

const VALID_POST = {
  slug: 'ep11-wanted',
  platforms: ['instagram', 'threads', 'youtube'],
  title: 'Скинув 5 кг і вилетів через антибонус? 11 випуск Зважені та щасливі',
  caption: 'Скинув 5 кг на зважуванні в 11 випуску.\n\n#зваженітащасливі #зваженітащасливі2026 #залізнийхлопець #стб #схуднення',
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
  assert.match(reelsReport, /Є помилка при публікації/);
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
