// Иконки: сетка 24, штрих 1.75, скруглённые концы, currentColor (DESIGN.md → Бренд → Иконки)
const p = (d, extra = '') => `<svg class="ico" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;

export const icons = {
  arrow: p('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  down: p('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  chevron: p('<path d="M6 9l6 6 6-6"/>'),
  play: p('<path d="M8 5.5v13a.6.6 0 0 0 .9.5l10.4-6.5a.6.6 0 0 0 0-1L8.9 5a.6.6 0 0 0-.9.5Z"/>'),
  ticket: p('<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v8a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2Z"/><path d="M15 6v12" stroke-dasharray="2 2.5"/>'),
  download: p('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  share: p('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>'),
  soundOn: p('<path d="M4 10v4h3l5 4V6L7 10Z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>'),
  soundOff: p('<path d="M4 10v4h3l5 4V6L7 10Z"/><path d="m16 10 4 4M20 10l-4 4"/>'),
  close: p('<path d="M6 6l12 12M18 6 6 18"/>'),
  retry: p('<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/>'),
  train: p('<rect x="5" y="3" width="14" height="14" rx="4"/><path d="M5 11h14M9 21l-2-4M15 21l2-4M9 14h.01M15 14h.01"/>'),
  heart: p('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>'),
  instagram: p('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.2 6.8h.01"/>'),
  threads: p('<path d="M15.8 12a3.8 3.8 0 1 0-1.1 2.7c1.2.8 3.1.4 3.8-1.4.8-2.2-.1-6.1-3.4-7.8A7.8 7.8 0 1 0 17.8 18"/>'),
  tiktok: p('<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3a5 5 0 0 0 5 5"/>'),
  telegram: p('<path d="m21 4-3 16-6.5-5.5L18 8l-9 5.5L3 11.5Z"/>'),
  youtube: p('<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10 9.5 5 2.5-5 2.5Z"/>'),
  crown: p('<path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4Z"/>'),
  star: p('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z"/>'),
  sparkles: p('<path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7Z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/>'),
  bolt: p('<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>'),
  phone: p('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/>'),
  shield: p('<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6Z"/>'),
};
