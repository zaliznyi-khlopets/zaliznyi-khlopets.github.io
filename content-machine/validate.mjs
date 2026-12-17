// Предполётная проверка постов контент-машины: лимит хештегов IG, запрет тире (—/–) и локальный NDA-фильтр.

export const ALLOWED_PLATFORMS = ['instagram', 'facebook', 'threads', 'youtube', 'tiktok'];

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
    ...(Array.isArray(post.thread_replies) ? post.thread_replies : []),
  ].filter((x) => typeof x === 'string' && x.length > 0);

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
