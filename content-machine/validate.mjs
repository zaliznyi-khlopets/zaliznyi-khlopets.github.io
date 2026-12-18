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

/** Проверяет пост перед постановкой в очередь или публикацией. Возвращает { ok, errors }. */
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
