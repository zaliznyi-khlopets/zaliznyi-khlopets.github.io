// Сезонне авто-перемикання різдвяного оновлення: 1 грудня – 15 січня (або ?winter=1 / ?winter=0).
export function isWinterSeason(
  date = new Date(),
  search = typeof location !== 'undefined' ? location.search : '',
) {
  if (search) {
    const q = new URLSearchParams(search);
    if (q.get('winter') === '0') return false;
    if (q.get('winter') === '1' || q.get('mock') === 'ep11') return true;
  }
  const m = date.getMonth();
  const d = date.getDate();
  return m === 11 || (m === 0 && d <= 15);
}

export const WINTER = isWinterSeason();
