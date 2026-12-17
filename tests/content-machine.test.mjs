import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePost } from '../content-machine/validate.mjs';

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
