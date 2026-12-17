// Флаги и ссылки. Меняются без правки вёрстки.
export const config = {
  siteUrl: 'https://kyrylo.site',
  shortUrl: 'kyrylo.site',
  // Банка monobank і маршрут до фіналу — supabase/functions/_shared/donate-route.js
  socials: [
    { id: 'instagram', label: 'Instagram', handle: '@kirill26092002', url: 'https://www.instagram.com/kirill26092002/' },
    { id: 'threads', label: 'Threads', handle: '@kirill26092002', url: 'https://www.threads.net/@kirill26092002' },
    // TikTok / Telegram — добавить, когда Олег пришлёт ссылки (пустой url = не показывать)
    { id: 'tiktok', label: 'TikTok', handle: '@kyrylo.ch', url: 'https://www.tiktok.com/@kyrylo.ch' },
    { id: 'telegram', label: 'Telegram', handle: '', url: '' },
  ],
  startKg: 190,
  goalKg: 90,
  forecastMin: 70,
  forecastMax: 170,
  forecastDefault: 110,
};
