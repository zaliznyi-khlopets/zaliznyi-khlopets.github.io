# Content Machine (`kyrylo.site`)

Локальный оркестратор автопостинга и аналитики для Instagram Reels, Facebook Reels, Threads, YouTube Shorts и TikTok (черновики) с подтверждением в 1 кнопку через Telegram-бота.

## Быстрый старт

1. Открой визуальный мастер настройки (без ручного редактирования файлов):
   ```powershell
   npm run cm:setup
   ```
   и перейди на `http://127.0.0.1:4190` (или вручную скопируй `content-machine/.env.example` в `content-machine/.env`, файл в `.gitignore`).
2. Проверь готовность токенов:
   ```powershell
   npm run cm:doctor
   ```
3. Поставь локальный JSON-черновик в очередь на подтверждение в Telegram:
   ```powershell
   npm run cm:enqueue -- content-machine/drafts/ep11-wanted.json
   ```
4. После нажатия кнопки в Telegram (`За графіком` / `Зараз`) запусти публикацию:
   ```powershell
   npm run cm:run
   ```
   (для сухой проверки без отправки в API: `npm run cm:run -- --dry-run`)
5. Сводка роста по сайту и ивенту:
   ```powershell
   npm run cm:insights
   ```
