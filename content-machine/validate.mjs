// Предполётная проверка постов контент-машины: лимит хештегов IG, запрет тире (—/–) и локальный NDA-фильтр.

export const ALLOWED_PLATFORMS = ['instagram', 'instagram_story', 'facebook', 'threads', 'youtube', 'tiktok'];

const PLATFORM_LABELS = {
  instagram: 'Instagram Reels',
  instagram_story: 'Instagram Stories',
  facebook: 'Facebook Reels',
  threads: 'Threads',
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
};

const kyivDayFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const kyivPartsFmt = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatPlatforms(platforms) {
  return (Array.isArray(platforms) ? platforms : []).map((p) => PLATFORM_LABELS[p] || p).join(', ');
}

/** Людяний формат дати/часу за Києвом: «Сьогодні, 18.12 о 19:30 (Київ)» / «Завтра, 19.12 о 14:00 (Київ)». */
export function formatKyivSchedule(iso, now = new Date()) {
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return String(iso || '');
  const parts = Object.fromEntries(kyivPartsFmt.formatToParts(dt).map((p) => [p.type, p.value]));
  const ddmm = `${parts.day}.${parts.month}`;
  const hhmm = `${parts.hour}:${parts.minute}`;
  const targetDay = kyivDayFmt.format(dt);
  const todayDay = kyivDayFmt.format(now);
  const tomorrowDay = kyivDayFmt.format(new Date(now.getTime() + 86400e3));
  const prefix = targetDay === todayDay ? 'Сьогодні, ' : targetDay === tomorrowDay ? 'Завтра, ' : '';
  return `${prefix}${ddmm} о ${hhmm} (Київ)`;
}

const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Людяний звіт про публікацію в Telegram із деталями, посиланнями й чеклістом після Reels. */
export function formatPublishReport(job, results = {}, { failed = false, now = new Date() } = {}) {
  const anyOk = Object.values(results || {}).some((r) => r?.ok);
  const head = failed && anyOk
    ? '⚠️ <b>Опубліковано частково</b>'
    : failed
    ? '⚠️ <b>Є помилка при публікації</b>'
    : '✅ <b>Опубліковано!</b>';
  const snippet = String(job?.title || job?.caption || '').split(/\r?\n/).find((l) => l.trim()) || job?.slug || '';
  const clip = snippet.length > 90 ? `${snippet.slice(0, 89)}…` : snippet;
  const meta = `🕒 ${escHtml(formatKyivSchedule(now.toISOString(), now))}${clip ? `\n📝 «${escHtml(clip)}»` : ''}`;

  const lines = (Array.isArray(job?.platforms) ? job.platforms : []).map((p) => {
    const label = PLATFORM_LABELS[p] || p;
    const res = results?.[p];
    if (!res?.ok) {
      return `❌ <b>${escHtml(label)}</b> · ${escHtml(res?.error || 'невідома помилка')}`;
    }
    const d = res.data || {};
    let details = '';
    if (p === 'threads') {
      details = [
        d.hasVideo ? 'відео' : 'текст',
        Array.isArray(d.replyIds) && d.replyIds.length ? `+${d.replyIds.length} реплаї` : '',
        d.topicTag ? `тема «${d.topicTag}»` : '',
      ].filter(Boolean).join(' · ');
    } else if (p === 'instagram') {
      details = [
        'відео',
        d.hasCover ? 'обкладинка' : '',
        d.commentId ? '1-й коментар' : d.commentError ? 'без авто-коментаря' : '',
      ].filter(Boolean).join(' · ');
    } else if (p === 'facebook') {
      details = 'відео опубліковано';
    } else if (p === 'instagram_story') {
      details = d.isVideo ? 'відео-сторіс' : 'фото-сторіс';
    } else {
      details = 'опубліковано';
    }
    const baseLine = `✅ <b>${escHtml(label)}</b>${details ? ` (${escHtml(details)})` : ''}`;
    return d.permalink ? `${baseLine}\n🔗 ${escHtml(d.permalink)}` : baseLine;
  });

  const blocks = [head, meta, lines.join('\n\n')].filter(Boolean);
  const followups = Array.isArray(job?.story_followup)
    ? job.story_followup
    : Array.isArray(job?.publish_log?.story_followup)
    ? job.publish_log.story_followup
    : [];
  if (results?.instagram?.ok) {
    const igCommentStep = results.instagram.data?.commentError && job?.first_comment?.trim()
      ? `1. Відкрий Reels за посиланням вище, встав і закріпи перший коментар (тапни, щоб скопіювати):\n<code>${escHtml(job.first_comment.trim())}</code>`
      : '1. Відкрий Reels за посиланням вище, свайпни наш перший коментар вліво -> «Закріпити»';
    blocks.push(
      [
        '👉 <b>Що зробити в Instagram (20 сек):</b>',
        igCommentStep,
        '2. Натисни ✈️ під відео -> «Додати у сторіс» (щоб Reels став клікабельним)',
        followups.length > 0
          ? `3. Одразу нижче я прикріпив готові матеріали (${followups.length} слайд) та посилання в 1 тап -> закинь у сторіс слідом`
          : '3. Закинь слідом сторіс зі стікером-посиланням на гру',
      ].join('\n'),
    );
  }
  return blocks.join('\n\n');
}

export function formatFollowupCaption(item, idx = 0, total = 1) {
  const note = item?.note ? ` · ${escHtml(item.note)}` : '';
  const parts = [`📲 <b>Матеріал для сторіс (${idx + 1}/${total})</b>${note}`];
  if (item?.sticker_url) {
    parts.push(`🔗 Посилання для стікера (тапни, щоб скопіювати):\n<code>${escHtml(item.sticker_url)}</code>`);
  }
  if (item?.sticker_text) {
    parts.push(`🏷 Текст стікера (тапни, щоб скопіювати):\n<code>${escHtml(item.sticker_text)}</code>`);
  }
  return parts.join('\n\n');
}

/** Предполётная перевірка поста перед постановкою в чергу або публікацією. Повертає { ok, errors }. */
export function validatePost(post, opts = {}) {
  const errors = [];
  if (!post || typeof post !== 'object') {
    return { ok: false, errors: ['Post payload must be an object'] };
  }

  if (!post.slug || typeof post.slug !== 'string' || !post.slug.trim()) {
    errors.push('Missing post slug');
  }

  if (!Array.isArray(post.platforms) || post.platforms.length === 0) {
    errors.push('platforms must be a non-empty array');
  } else {
    const bad = post.platforms.filter((p) => !ALLOWED_PLATFORMS.includes(p));
    if (bad.length) errors.push(`Unsupported platforms: ${bad.join(', ')}`);
  }

  if (!post.caption || typeof post.caption !== 'string' || !post.caption.trim()) {
    errors.push('caption is required');
  }

  if (!post.scheduled_at || !Number.isFinite(Date.parse(post.scheduled_at))) {
    errors.push('scheduled_at must be a valid ISO date string');
  }

  const textParts = [
    post.title,
    post.caption,
    post.first_comment,
    post.topic_tag,
    ...(Array.isArray(post.thread_replies) ? post.thread_replies : []),
  ].filter((x) => typeof x === 'string' && x.length > 0);

  if (post.topic_tag !== undefined && post.topic_tag !== null) {
    if (typeof post.topic_tag !== 'string') {
      errors.push('topic_tag must be a string');
    } else {
      const tag = post.topic_tag.trim();
      if (tag.length > 50) errors.push(`Threads topic_tag must be <= 50 chars (found ${tag.length})`);
      if (/[#&.]/.test(tag)) errors.push('Threads topic_tag cannot contain #, &, or .');
    }
  }

  for (const txt of textParts) {
    if (/[—–]/.test(txt)) {
      errors.push('Em-dash (—) and en-dash (–) are not allowed in copy');
      break;
    }
  }

  if (Array.isArray(post.platforms) && post.platforms.includes('instagram') && typeof post.caption === 'string') {
    const tags = post.caption.match(/#[^\s#]+/g) || [];
    if (tags.length > 5) {
      errors.push(`Instagram allows at most 5 hashtags (found ${tags.length})`);
    }
  }

  if (Array.isArray(post.platforms) && post.platforms.includes('youtube')) {
    if (!post.title || typeof post.title !== 'string' || !post.title.trim()) {
      errors.push('YouTube Shorts requires a title');
    } else if (post.title.trim().length > 100) {
      errors.push(`YouTube title must be <= 100 chars (found ${post.title.trim().length})`);
    }
  }

  if (Array.isArray(post.platforms) && post.platforms.some((p) => p === 'threads' || p === 'instagram' || p === 'facebook')) {
    const rapidLossRx = /(скинути|скинув|скидаємо|схуднути|схуд)\s+[\d\s.,]+\s*кг\s+за\s+(тиждень|день|добу|один\s+забіг|забіг)/iu;
    for (const txt of textParts) {
      if (rapidLossRx.test(txt)) {
        errors.push('Meta weight-loss moderation risk: avoid rapid kg loss phrases');
        break;
      }
    }
    if (post.platforms.includes('threads')) {
      for (const txt of textParts) {
        if (/#схуднення(?![\p{L}\p{N}_])/iu.test(txt)) {
          errors.push('Threads moderation risk: avoid #схуднення hashtag');
          break;
        }
      }
    }
  }

  const nda = opts.ndaRegex;
  if (nda) {
    const rx = nda instanceof RegExp ? nda : new RegExp(String(nda), 'iu');
    for (const txt of textParts) {
      if (rx.test(txt)) {
        errors.push('NDA blocklist match');
        break;
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
