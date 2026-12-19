// «Маршрут до фіналу» — ЄДИНИЙ конфіг: ціль, станції, дата-запобіжник, рівні, банка.
// Імпортують сайт (src/donate.js), гра (src/game/*) і Edge Functions (mono-jar, tg-bot). Чистий ESM без залежностей.
// Міняти суми й тексти — тільки тут. Рівні (TIERS) ще й у SQL private.donor_tier — міняти разом.

export const GOAL_UAH = 50000;

// Станція відкривається сумою АБО сама в цей момент (ніч фінального ефіру, Київ). У станції може бути свій `at`.
export const FALLBACK_AT = '2027-01-03T23:59:00+02:00';

/** Рівні донатора, ₴ (сума всіх донатів з одним кодом). Публічно показуємо рівень, не суму. */
export const TIERS = { honor: 50, wagon: 200, gold: 500, vip: 1000, legend: 2000 };
export const TIER_ORDER = ['honor', 'wagon', 'gold', 'vip', 'legend'];
export const TIER_RANK = { honor: 1, wagon: 2, gold: 3, vip: 4, legend: 5 };
export function tierAtLeast(tier, min) {
  return (TIER_RANK[tier] || 0) >= (TIER_RANK[min] || 99);
}

/** Колективний івент «Вага цілого „Тарпана“»: 500 000 кг у 3 етапи. */
export const EVENT_GOAL_KG = 500000;
export const EVENT_STAGES = [
  { kg: 100000, label: '100 т · Локомотив' },
  { kg: 250000, label: '250 т · Пів складу' },
  { kg: 500000, label: '500 т · Весь «Тарпан»' },
];

export const JAR = {
  sendId: '3JsupE3YcV',
  // Довгий id банки зі сторінки send.monobank.ua (extJarId): публічна сума без токена — GET api.monobank.ua/bank/jar/<extJarId>
  extJarId: '34xCYE6pn6j141ZVfVpGTusuNp1HLqBg',
  url: 'https://send.monobank.ua/jar/3JsupE3YcV',
};

/**
 * Пряма оплата в 2 кліки (Apple Pay / Google Pay): посилання Donatello (`https://donatello.to/<slug>`)
 * або Приват24 Конверт (`https://next.privat24.ua/...`). Поки `url` порожній — працює переказ за карткою.
 */
export const PAY = {
  url: 'https://donatello.to/zaliznyi',
  provider: 'donatello', // 'donatello' | 'privat' | 'link'
  label: 'Apple Pay / Google Pay',
};

/** id — латиниця (зберігається в donations.station), uah — поріг відкриття. */
export const STATIONS = [
  { id: 'lozova', name: 'Лозова', uah: 0, title: 'Старт', text: 'Потяг на пероні. Кожна гривня штовхає його до Києва.' },
  { id: 'kharkiv', name: 'Харків', uah: 1500, title: 'Вагон підтримки', text: 'Сюрприз для всіх пасажирів. Анонс скоро.' },
  { id: 'poltava', name: 'Полтава', uah: 12000, title: 'Зимовий рейс', text: 'Сніг і гірлянди на всій трасі гри.' },
  { id: 'myrhorod', name: 'Миргород', uah: 20000, title: 'Потренуйся за Кирила', text: 'Міні-режим у грі: тренування замість Кирила.' },
  { id: 'lubny', name: 'Лубни', uah: 27000, title: 'Золотий «Тарпан»', text: 'Золотий потяг-прискорювач для всіх гравців.' },
  { id: 'hrebinka', name: 'Гребінка', uah: 35000, title: 'Кирило дякує', text: 'Відеозвернення Кирила до всіх пасажирів.' },
  { id: 'darnytsia', name: 'Дарниця', uah: 42000, title: 'Нічний Київ', text: 'Рівень з вогнями міста і салютом над Дніпром.' },
  { id: 'kyiv', name: 'Київ', uah: 50000, title: 'Мрія машиніста', text: 'Фінальна катсцена і ніки всіх пасажирів на фінальному поїзді.' },
];

/** Чи відкрита станція за сумою (₴) і моментом часу (мс, лише якщо станція має явну дату s.at). */
export function stationOpen(id, totalUah, nowMs) {
  const s = STATIONS.find((x) => x.id === id);
  if (!s) return false;
  return totalUah >= s.uah || (s.at ? nowMs >= Date.parse(s.at) : false);
}

/** Поточна станція: остання відкрита по порядку маршруту. */
export function stationIndex(totalUah, nowMs) {
  let i = 0;
  STATIONS.forEach((s, k) => { if (stationOpen(s.id, totalUah, nowMs)) i = k; });
  return i;
}

/** Положення «Тарпана» на карті: 0 … STATIONS.length − 1, дробове між станціями (за сумою; дата ставить його на станцію). */
export function trainPos(totalUah, nowMs) {
  const byDate = stationIndex(0, nowMs);
  for (let k = STATIONS.length - 1; k > 0; k--) {
    if (totalUah >= STATIONS[k].uah) return Math.max(k, byDate);
    if (totalUah >= STATIONS[k - 1].uah) {
      const a = STATIONS[k - 1].uah, b = STATIONS[k].uah;
      return Math.max(k - 1 + (totalUah - a) / (b - a), byDate);
    }
  }
  return byDate;
}

/** Код квитка з коментаря: «ЗХ-4821», «зх 4821», «ZX4821», «3Х-4821» → '4821'. Нема — null. */
export function codeFromComment(comment) {
  const m = String(comment || '').match(/(?:^|[^\p{L}\d])[ЗзZz3]\s*[ХхXx]\s*[-–—_.:#№]?\s*(\d{4,6})(?!\d)/u);
  return m ? m[1] : null;
}
