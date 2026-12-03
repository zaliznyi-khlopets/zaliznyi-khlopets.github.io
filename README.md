# zaliznyi-khlopets.github.io
Залізний хлопець — сайт, табло ваги та гра Кирила. Дизайн-система — `DESIGN.md`, правила — `CLAUDE.md`, `docs/`.

```
npm i
npm run dev            # http://localhost:5173  (?mock=full|start|many|error|closed|slow — состояния на моках)
npm run build          # dist/, деплой — GitHub Actions из main (.github/workflows/deploy.yml)
node scripts/states.mjs http://localhost:5173/ docs/review/s1/states   # снимки состояний
node scripts/og.mjs    # OG-картинки public/og/*.png (нужен dev-сервер)
```

Supabase: публичные `SUPABASE_URL` и `SUPABASE_ANON_KEY` — в Settings → Secrets and variables → Actions → **Variables**.
Без них сайт показывает только стартовый вес и не принимает прогнозы.
Место под 3D-Кирилла (S3): `window.__zkPlatform.setHero(object3D)` в `src/scene/platform.js`.
