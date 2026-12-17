// Логика живой погони за рекордами в HUD: без DOM и Three.js, покрыта unit-тестами.
const PRIORITY = { friend: 4, board: 3, best: 2, event: 1 };
const round1 = (v) => Math.round(Number(v) * 10) / 10;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const normNick = (s) => String(s || '').trim().toLowerCase();

const FALLBACK_MILESTONES = [
  { id: 'm-15', kind: 'event', rank: null, tag: 'ЦІЛЬ', label: 'Перші −15 кг', kg: 15 },
  { id: 'm-30', kind: 'event', rank: null, tag: 'ЦІЛЬ', label: 'Залізний темп', kg: 30 },
  { id: 'm-45', kind: 'event', rank: null, tag: 'ШТАМП', label: 'Рекорд ефіру', kg: 45 },
];

/**
 * Строит восходящую лестницу целей для текущего забігу.
 * @returns {Array<{id:string, kind:'friend'|'board'|'best'|'event', rank:number|null, tag:string, label:string, kg:number}>}
 */
export function buildLadder({
  mode = 'day',
  entries = [],
  rival = null,
  bestKg = 0,
  myNick = '',
  eventActive = false,
} = {}) {
  const candidates = [];
  const cleanBest = Number.isFinite(Number(bestKg)) ? round1(bestKg) : 0;
  const me = normNick(myNick);

  if (rival && Number(rival.kg) > 0) {
    candidates.push({
      id: 'friend',
      kind: 'friend',
      rank: null,
      tag: 'ВИКЛИК',
      label: String(rival.nick || '').trim() || 'Друг',
      kg: round1(rival.kg),
    });
  }

  const validEntries = (Array.isArray(entries) ? entries : [])
    .map((e, i) => ({
      rank: Number(e?.rank ?? e?.pos) || (i + 1),
      nick: String(e?.nick || '').trim() || 'Гість',
      kg: round1(e?.kg),
    }))
    .filter((e) => Number.isFinite(e.kg) && e.kg > 0);

  if (mode === 'day' && validEntries.length > 0) {
    for (const e of validEntries) {
      const isMe = me && normNick(e.nick) === me && cleanBest > 0 && Math.abs(e.kg - cleanBest) < 0.05;
      candidates.push({
        id: `rank-${e.rank}`,
        kind: 'board',
        rank: e.rank,
        tag: `#${e.rank}`,
        label: isMe ? 'Твій рекорд' : e.nick,
        kg: e.kg,
      });
    }
  } else if (mode === 'free' && validEntries.length > 0) {
    const top = validEntries[0];
    candidates.push({
      id: 'day-top',
      kind: 'board',
      rank: 1,
      tag: '#1 ДНЯ',
      label: top.nick || 'Лідер дня',
      kg: top.kg,
    });
  }

  if (cleanBest > 0) {
    const hasCloseHigher = candidates.some(
      (c) => (PRIORITY[c.kind] > PRIORITY.best) && Math.abs(c.kg - cleanBest) < 0.15,
    );
    if (!hasCloseHigher) {
      candidates.push({
        id: 'best',
        kind: 'best',
        rank: null,
        tag: 'РЕКОРД',
        label: 'Твій кращий',
        kg: cleanBest,
      });
    }
  }

  if (eventActive) {
    const hasClosePriority = candidates.some(
      (c) => (c.kind === 'board' || c.kind === 'friend') && Math.abs(c.kg - 45) < 0.5,
    );
    if (!hasClosePriority || validEntries.length === 0 || mode === 'free') {
      candidates.push({
        id: 'event-45',
        kind: 'event',
        rank: null,
        tag: 'ШТАМП',
        label: 'Проти антибонусу',
        kg: 45,
      });
    }
  }

  if (candidates.length === 0) {
    return FALLBACK_MILESTONES.map((m) => ({ ...m }));
  }

  // Сортируем по возрастанию kg; при равном kg приоритетнее (friend > board > best > event),
  // а среди записей табло — более высокий ранг (меньший rank).
  candidates.sort((a, b) => {
    if (a.kg !== b.kg) return a.kg - b.kg;
    const pDiff = PRIORITY[b.kind] - PRIORITY[a.kind];
    if (pDiff !== 0) return pDiff;
    if (a.kind === 'board' && b.kind === 'board') return (a.rank || 999) - (b.rank || 999);
    return 0;
  });

  // Дедупликация по точному kg: оставляем первый элемент (с наивысшим приоритетом).
  const ladder = [];
  for (const c of candidates) {
    if (ladder.length && ladder[ladder.length - 1].kg === c.kg) continue;
    ladder.push(c);
  }
  return ladder;
}

/**
 * Вычисляет текущую цель погони, прогресс до неё, «горячую зону» и новые обгоны.
 */
export function evalChase(ladder, lostKg, prevPassed = 0) {
  if (!Array.isArray(ladder) || ladder.length === 0) return { active: false };
  const lost = Math.max(0, Number(lostKg) || 0);

  let passedCount = 0;
  while (passedCount < ladder.length && lost > ladder[passedCount].kg + 1e-6) {
    passedCount++;
  }

  const safePrev = clamp(Number(prevPassed) || 0, 0, ladder.length);
  const effectivePassed = Math.max(safePrev, passedCount);
  const passedNow = effectivePassed > safePrev ? ladder.slice(safePrev, effectivePassed) : [];

  let overtookBoardCount = 0;
  let bestRankBeaten = null;
  for (let i = 0; i < effectivePassed; i++) {
    const item = ladder[i];
    if (item.kind === 'board') {
      overtookBoardCount++;
      if (item.rank != null && (bestRankBeaten == null || item.rank < bestRankBeaten)) {
        bestRankBeaten = item.rank;
      }
    }
  }

  const topTarget = ladder[ladder.length - 1];
  const nextIdx = ladder.findIndex((t) => lost <= t.kg + 1e-6);

  if (nextIdx === -1) {
    const leadBy = Math.max(0.1, round1(lost - topTarget.kg));
    return {
      active: true,
      isLeader: true,
      target: topTarget,
      remaining: 0,
      leadBy,
      progress: 1,
      hot: false,
      passedCount: effectivePassed,
      passedNow,
      overtookBoardCount,
      bestRankBeaten,
      topTarget,
    };
  }

  const nextTarget = ladder[nextIdx];
  const prevKg = nextIdx > 0 ? ladder[nextIdx - 1].kg : 0;
  const span = Math.max(0.1, nextTarget.kg - prevKg);
  const progress = clamp((lost - prevKg) / span, 0, 1);
  const remaining = Math.max(0.1, round1(nextTarget.kg - lost));

  return {
    active: true,
    isLeader: false,
    target: nextTarget,
    remaining,
    leadBy: 0,
    progress,
    hot: remaining <= 2.5,
    passedCount: effectivePassed,
    passedNow,
    overtookBoardCount,
    bestRankBeaten,
    topTarget,
  };
}

/**
 * Короткий текст всплывающего баннера + уровень звука при обгоне цели.
 */
export function overtakeMessage(passedNow, state) {
  if (!Array.isArray(passedNow) || passedNow.length === 0) return null;

  if (state?.isLeader && passedNow.some((t) => t.rank === 1)) {
    return { text: '👑 НОВИЙ ЛІДЕР ДНЯ!', tone: 'crown' };
  }
  if (passedNow.some((t) => t.kind === 'friend')) {
    return { text: 'Рекорд друга побито!', tone: 'crown' };
  }
  if (passedNow.length === 1 && passedNow[0].kind === 'best') {
    return { text: 'Новий особистий рекорд!', tone: 'crown' };
  }
  if (passedNow.length === 1 && passedNow[0].id === 'event-45') {
    return { text: '★ −45 кг! Штамп відкрито!', tone: 'crown' };
  }
  if (passedNow.length >= 2) {
    const top = passedNow[passedNow.length - 1];
    return {
      text: top.rank ? `Обійшов ${passedNow.length} · ти вже #${top.rank}!` : `Обійшов ${passedNow.length} цілі!`,
      tone: top.rank === 1 ? 'crown' : 'rank',
    };
  }
  const single = passedNow[0];
  if (single.rank != null) {
    return { text: `Обійшов #${single.rank} ${single.label}!`, tone: single.rank === 1 ? 'crown' : 'rank' };
  }
  return { text: `${single.label} позаду!`, tone: 'rank' };
}

/**
 * Итог погони для экрана результата (мотивация «добить в следующем забеге»).
 */
export function endChaseSummary(ladder, lostKg, fmtKgFn) {
  if (!Array.isArray(ladder) || ladder.length === 0 || !(lostKg > 0)) return null;
  const st = evalChase(ladder, lostKg, 0);
  if (!st.active) return null;

  if (st.isLeader) {
    if (st.topTarget.rank === 1) {
      return { text: `👑 Ти побив рекорд дня (+${fmtKgFn(st.leadBy)} кг)! Запиши нік у топ`, done: true };
    }
    if (st.topTarget.kind === 'best') {
      return { text: `👑 Новий особистий рекорд (+${fmtKgFn(st.leadBy)} кг)!`, done: true };
    }
    return { text: `👑 Усі цілі забігу побито (+${fmtKgFn(st.leadBy)} кг)!`, done: true };
  }

  const t = st.target;
  const gap = fmtKgFn(st.remaining);
  const targetName = t.rank ? `#${t.rank} (${t.label})` : t.label;

  if (st.overtookBoardCount > 0) {
    return { text: `Обійшов ${st.overtookBoardCount} у топі · до ${targetName} ще ${gap} кг`, done: true };
  }
  if (st.remaining <= 5) {
    return { text: `До ${targetName} бракувало лише ${gap} кг — ще забіг?`, done: false };
  }
  return { text: `Наступна ціль: ${targetName} (ще ${gap} кг)`, done: false };
}
