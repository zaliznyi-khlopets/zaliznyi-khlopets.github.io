// Разбор команд бота. Чистый модуль, без Deno/Node-специфики.
export type PublishSpec =
  | { kind: "now" }
  | { kind: "sunday"; hh: number; mm: number }
  | { kind: "at"; day: number; month: number; year?: number; hh: number; mm: number };

export type Cmd =
  | { type: "start"; code?: string }
  | { type: "help" }
  | { type: "stats" }
  | { type: "donors" }
  | { type: "jar" }
  | { type: "queue" }
  | { type: "invite" }
  | { type: "del"; nick: string }
  | { type: "weight"; kg: number; episode: number; publish: PublishSpec | null }
  | { type: "finale_date"; day: number; month: number; year?: number; hh: number; mm: number }
  | { type: "finale_result"; kg: number; publish: PublishSpec | null }
  | { type: "invalid"; hint: string }
  | { type: "unknown" };

const W = "(?<![\\p{L}\\d])"; // «граница слова» для кириллицы (\b её не понимает)
const WE = "(?![\\p{L}\\d])";
const re = (s: string) => new RegExp(s, "u");

const AT = re(`${W}(\\d{1,2})[./](\\d{1,2})(?:[./](\\d{2,4}))?\\s+(?:(?:о|в|at)\\s+)?(\\d{1,2}):(\\d{2})${WE}`);
const SUN = re(`${W}(?:нд|нед|неділ[яюі]|вс|воскресенье|sun)\\s*(?:(?:о|в)\\s+)?(\\d{1,2}):(\\d{2})${WE}`);
const NOW = re(`${W}(?:зараз|одразу|негайно|сейчас|now)${WE}`);
const EPISODE = re(`${W}(?:ефір|эфир|ефир|епізод|выпуск|ep)\\s*№?\\s*(\\d{1,2})(?!\\d)`);
const WEIGHT = re(`(?<![\\d.])(\\d{2,3})(?:\\.(\\d+))?(?![\\d.])`);

const validTime = (hh: number, mm: number) => hh >= 0 && hh < 24 && mm >= 0 && mm < 60;
const validDate = (d: number, m: number) => d >= 1 && d <= 31 && m >= 1 && m <= 12;
const fullYear = (y?: string) => (y === undefined ? undefined : y.length === 2 ? 2000 + +y : +y);

const normalize = (s: string) => s.toLowerCase().replace(/,/g, ".").replace(/\s+/g, " ").trim();

/** Вырезает из текста время публикации. bad=true — нашли, но числа невозможные. */
export function extractPublish(s: string): { spec: PublishSpec | null; rest: string; bad?: boolean } {
  let m = s.match(AT);
  if (m) {
    const [day, month, hh, mm] = [+m[1], +m[2], +m[4], +m[5]];
    const rest = s.replace(AT, " ").trim();
    if (!validDate(day, month) || !validTime(hh, mm)) return { spec: null, rest, bad: true };
    return { spec: { kind: "at", day, month, year: fullYear(m[3]), hh, mm }, rest };
  }
  m = s.match(SUN);
  if (m) {
    const [hh, mm] = [+m[1], +m[2]];
    const rest = s.replace(SUN, " ").trim();
    if (!validTime(hh, mm)) return { spec: null, rest, bad: true };
    return { spec: { kind: "sunday", hh, mm }, rest };
  }
  if (NOW.test(s)) return { spec: { kind: "now" }, rest: s.replace(NOW, " ").trim() };
  return { spec: null, rest: s };
}

/** Вес 40–400 кг, не более одного знака после точки. */
function parseKg(whole: string, frac?: string): number | null {
  if (frac !== undefined && frac.length > 1) return null;
  const kg = +`${whole}${frac !== undefined ? "." + frac : ""}`;
  return kg >= 40 && kg <= 400 ? kg : null;
}

export function parseCommand(text: string): Cmd {
  const raw = text.trim();
  const sl = raw.match(/^\/(\w+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
  if (sl) {
    const arg = (sl[2] ?? "").trim();
    switch (sl[1].toLowerCase()) {
      case "start": return { type: "start", code: arg || undefined };
      case "help": return { type: "help" };
      case "stats": return { type: "stats" };
      case "donors": return { type: "donors" };
      case "jar": return { type: "jar" };
      case "queue": return { type: "queue" };
      case "invite": return { type: "invite" };
      case "del": return arg ? { type: "del", nick: arg } : { type: "invalid", hint: "Напиши так: /del нік" };
      default: return { type: "unknown" };
    }
  }

  const s = normalize(raw);

  const fin = s.match(re(`^(?:фінал|финал|final)${WE}\\s*(.*)$`));
  if (fin) {
    const rest = fin[1].trim();
    const d = rest.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?:\s+(?:(?:о|в)\s+)?(\d{1,2}):(\d{2}))?$/);
    if (d && validDate(+d[1], +d[2])) {
      const hh = d[4] === undefined ? 19 : +d[4];
      const mm = d[5] === undefined ? 0 : +d[5];
      if (!validTime(hh, mm)) return { type: "invalid", hint: "Час має бути від 00:00 до 23:59" };
      return { type: "finale_date", day: +d[1], month: +d[2], year: fullYear(d[3]), hh, mm };
    }
    const { spec, rest: r, bad } = extractPublish(rest);
    if (bad) return { type: "invalid", hint: "Не зрозумів час публікації. Приклад: фінал 104.6 нд 21:30" };
    const w = r.replace(/кг/g, " ").trim().match(re(`^${WEIGHT.source}$`));
    if (!w) return { type: "invalid", hint: "Приклади: «фінал 27.12 19:00» (дата ефіру) або «фінал 104.6» (підсумок)" };
    const kg = parseKg(w[1], w[2]);
    if (kg === null) return { type: "invalid", hint: "Вага має бути від 40 до 400 кг, один знак після крапки" };
    return { type: "finale_result", kg, publish: spec };
  }

  const ep = s.match(EPISODE);
  if (ep) {
    const episode = +ep[1];
    if (episode < 1 || episode > 60) return { type: "invalid", hint: "Номер ефіру від 1 до 60" };
    const { spec, rest, bad } = extractPublish(s.replace(EPISODE, " "));
    if (bad) return { type: "invalid", hint: "Не зрозумів час публікації. Приклад: 168.4 ефір 10 нд 21:30" };
    const w = rest.replace(/кг/g, " ").trim().match(re(`^${WEIGHT.source}$`));
    if (!w) return { type: "invalid", hint: "Приклад: 168.4 ефір 10" };
    const kg = parseKg(w[1], w[2]);
    if (kg === null) return { type: "invalid", hint: "Вага має бути від 40 до 400 кг, один знак після крапки" };
    return { type: "weight", kg, episode, publish: spec };
  }

  return { type: "unknown" };
}
