// Флаги и ссылки. Меняются без правки вёрстки.
export const config = {
  siteUrl: 'https://zaliznyi-khlopets.github.io',
  shortUrl: 'zaliznyi-khlopets.github.io',
  // Банка monobank: пока пусто — блок «Підтримка» скрыт. Олег даст ссылку в конце.
  supportUrl: '',
  socials: [
    { id: 'instagram', label: 'Instagram', handle: '@kirill26092002', url: 'https://www.instagram.com/kirill26092002/' },
    // TikTok / Telegram — добавить, когда Олег пришлёт ссылки (пустой url = не показывать)
    { id: 'tiktok', label: 'TikTok', handle: '', url: '' },
    { id: 'telegram', label: 'Telegram', handle: '', url: '' },
  ],
  startKg: 190,
  goalKg: 90,
  forecastMin: 70,
  forecastMax: 170,
  forecastDefault: 110,
};
