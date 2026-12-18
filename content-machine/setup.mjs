#!/usr/bin/env node
// Локальный визуальный пошаговый мастер настройки контент-машины (127.0.0.1:4190).
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_ENV_PATH, KNOWN_ENV_KEYS, SECRET_ENV_KEYS, loadEnv, parseEnvFile, saveEnv } from './env.mjs';
import { checkMeta } from './providers/meta.mjs';
import { checkThreads } from './providers/threads.mjs';
import { checkYouTube } from './providers/youtube.mjs';
import { checkTikTok } from './providers/tiktok.mjs';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4190;

const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};

const html = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
};

function isAllowedHost(req) {
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  return host === '127.0.0.1' || host === 'localhost';
}

async function readJsonBody(req, limit = 65536) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error('Body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

async function checkSupabase(env) {
  const url = env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { configured: Boolean(url), ok: false, detail: 'нужен service_role ключ' };
  try {
    const r = await fetch(`${url}/rest/v1/rpc/get_event`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: '{}',
    });
    if (r.ok) return { configured: true, ok: true, detail: 'подключено' };
    return { configured: true, ok: false, detail: `HTTP ${r.status}` };
  } catch (e) {
    return { configured: true, ok: false, detail: e.message };
  }
}

async function checkTelegram(env) {
  const token = env.TG_BOT_TOKEN;
  const chatId = env.TG_OWNER_CHAT_ID;
  if (!token || !chatId) return { configured: false, ok: false, detail: 'нужен TG_BOT_TOKEN' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.ok) return { configured: true, ok: true, detail: `@${d.result.username} (чат ${chatId})` };
    return { configured: true, ok: false, detail: d.description || `HTTP ${r.status}` };
  } catch (e) {
    return { configured: true, ok: false, detail: e.message };
  }
}

function renderPage(port) {
  const redirectUri = `http://${HOST}:${port}/oauth/youtube/callback`;
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Залізний хлопець · Мастер настройки</title>
  <style>
    :root { --bg:#0d1016; --card:#161b24; --line:#262f3f; --text:#eef2f7; --muted:#97a3b6; --acc:#ff6b2c; --ok:#22c55e; --warn:#f59e0b; --err:#ef4444; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.5; padding-bottom:96px; }
    .wrap { max-width:800px; margin:0 auto; padding:24px 16px; }
    h1 { font-size:24px; margin:0 0 6px; }
    .sub { color:var(--muted); margin:0 0 16px; font-size:14px; }
    .progress-box { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:12px 16px; margin-bottom:18px; }
    .progress-top { display:flex; justify-content:space-between; font-size:14px; font-weight:600; margin-bottom:8px; }
    .progress-track { height:8px; background:#0b0e13; border-radius:999px; overflow:hidden; }
    .progress-fill { height:100%; width:0%; background:linear-gradient(90deg,var(--acc),var(--ok)); transition:width .25s ease; }
    .banner { padding:12px 14px; border-radius:12px; margin-bottom:16px; font-size:14px; display:none; }
    .banner.ok { display:block; background:rgba(34,197,94,.14); border:1px solid rgba(34,197,94,.45); }
    .banner.err { display:block; background:rgba(239,68,68,.14); border:1px solid rgba(239,68,68,.45); }
    .card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:18px; margin-bottom:16px; }
    .card-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .card h2 { font-size:17px; margin:0; }
    .badge { font-size:12px; padding:3px 10px; border-radius:999px; background:#232b3a; color:var(--muted); }
    .badge.ok { background:rgba(34,197,94,.16); color:#86efac; }
    .steps { list-style:none; margin:0 0 14px; padding:0; display:grid; gap:8px; }
    .steps li { display:flex; gap:10px; align-items:flex-start; background:#10141c; border:1px solid #202837; border-radius:11px; padding:10px 12px; font-size:13.5px; }
    .num { flex:0 0 22px; height:22px; border-radius:50%; background:#232c3d; color:#fff; font-size:12px; font-weight:700; display:inline-flex; align-items:center; justify-content:center; margin-top:1px; }
    .links { display:flex; gap:8px; flex-wrap:wrap; margin:8px 0 12px; }
    .link-btn { display:inline-block; padding:8px 12px; border-radius:9px; background:#202736; color:#cfe0ff; text-decoration:none; font-size:13px; border:1px solid #2d384d; cursor:pointer; font-weight:500; }
    .link-btn:hover { background:#293347; }
    .btn-sec { background:#1e293b; color:#e2e8f0; border:1px solid #334155; border-radius:10px; padding:9px 14px; font-size:13.5px; font-weight:600; cursor:pointer; }
    .btn-sec:hover { background:#273549; }
    .grid { display:grid; grid-template-columns:1fr; gap:12px; }
    @media (min-width:620px) { .grid-2 { grid-template-columns:1fr 1fr; } }
    label { display:block; font-size:13px; color:var(--muted); margin-bottom:5px; }
    .state-dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; background:#475569; vertical-align:middle; }
    .state-dot.on { background:var(--ok); }
    input { width:100%; padding:10px 12px; border-radius:10px; border:1px solid var(--line); background:#0c0f15; color:var(--text); font-size:14px; }
    input:focus { outline:none; border-color:var(--acc); }
    .copy-box { display:flex; gap:8px; align-items:center; background:#0c0f15; border:1px solid var(--line); padding:8px 10px; border-radius:10px; margin:8px 0 12px; font-size:12.5px; word-break:break-all; }
    .copy-box code { flex:1; color:#cbd5e1; }
    details { margin-top:12px; border-top:1px solid var(--line); padding-top:10px; }
    summary { cursor:pointer; font-size:13px; color:var(--muted); }
    .bar { position:fixed; left:0; right:0; bottom:0; background:rgba(13,16,22,.95); backdrop-filter:blur(8px); border-top:1px solid var(--line); padding:12px 16px; }
    .bar-in { max-width:800px; margin:0 auto; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
    .btn-primary { background:var(--acc); color:#fff; border:0; border-radius:12px; padding:12px 20px; font-size:15px; font-weight:600; cursor:pointer; }
    .btn-primary:disabled { opacity:.6; cursor:wait; }
    .status-list { display:grid; gap:8px; margin-top:10px; }
    .st-row { display:flex; justify-content:space-between; gap:10px; padding:8px 10px; border-radius:10px; background:#0f131b; font-size:13px; }
    .st-ok { color:#86efac; }
    .st-wait { color:#fcd34d; }
    .hint { font-size:12.5px; color:var(--muted); margin:6px 0 0; }
    .inline-res { font-size:13px; margin-top:8px; color:#93c5fd; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Мастер настройки контент-машины</h1>
    <p class="sub">Иди просто сверху вниз по шагам. Все ключи сохраняются локально на твоём ПК и не попадают в Git.</p>

    <div class="progress-box">
      <div class="progress-top">
        <span id="progText">Готово 0 из 7 подключений</span>
        <span id="progHint" class="hint" style="margin:0;">Начни с Шага 1</span>
      </div>
      <div class="progress-track"><div id="progFill" class="progress-fill"></div></div>
    </div>

    <div id="banner" class="banner"></div>

    <div class="card">
      <div class="card-head">
        <h2>Шаг 1. База и Telegram (2 минуты, начни здесь)</h2>
        <span class="badge ok">URL и Chat ID уже заполнены</span>
      </div>
      <ol class="steps">
        <li><span class="num">1</span><div>Открой ключи Supabase и внизу в блоке <b>Secret keys -> default</b> нажми иконку копирования рядом с глазом, чтобы скопировать ключ <code>sb_secret_...</code> (или старый <code>service_role</code> во вкладке <b>View legacy API keys</b>).<div class="links"><a class="link-btn" href="https://supabase.com/dashboard/project/ivdikiopsyhcqkggezid/settings/api-keys" target="_blank" rel="noopener">1. Открыть ключи Supabase</a></div></div></li>
        <li><span class="num">2</span><div>Открой <b>@BotFather</b> в Telegram, напиши <code>/mybots</code>, выбери своего бота, нажми <b>API Token</b> и скопируй строку токена.<div class="links"><a class="link-btn" href="https://t.me/BotFather" target="_blank" rel="noopener">2. Открыть @BotFather</a></div></div></li>
        <li><span class="num">3</span><div>Вставь оба ключа ниже и нажми кнопку проверки. На этом шаге очередь постов и кнопки в Telegram уже заработают.</div></li>
      </ol>
      <div class="grid grid-2">
        <div>
          <label for="SUPABASE_URL"><span class="state-dot" data-dot="SUPABASE_URL"></span>Supabase URL (готово)</label>
          <input id="SUPABASE_URL" placeholder="https://ivdikiopsyhcqkggezid.supabase.co" />
        </div>
        <div>
          <label for="TG_OWNER_CHAT_ID"><span class="state-dot" data-dot="TG_OWNER_CHAT_ID"></span>Твой Telegram ID (готово)</label>
          <input id="TG_OWNER_CHAT_ID" placeholder="5599520867" />
        </div>
        <div>
          <label for="SUPABASE_SERVICE_ROLE_KEY"><span class="state-dot" data-dot="SUPABASE_SERVICE_ROLE_KEY"></span>Supabase Secret key (sb_secret_...)</label>
          <input id="SUPABASE_SERVICE_ROLE_KEY" type="password" autocomplete="off" placeholder="Вставь ключ sb_secret_... (или service_role)" />
        </div>
        <div>
          <label for="TG_BOT_TOKEN"><span class="state-dot" data-dot="TG_BOT_TOKEN"></span>Токен Telegram-бота</label>
          <input id="TG_BOT_TOKEN" type="password" autocomplete="off" placeholder="Вставь токен из @BotFather" />
        </div>
      </div>
      <div class="links" style="margin-top:12px;">
        <button class="btn-sec" type="button" id="step1Btn">Сохранить и проверить Шаг 1</button>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>Шаг 2. Instagram + Facebook + Threads (5 минут)</h2>
      </div>
      <ol class="steps">
        <li><span class="num">1</span><div>Убедись, что Instagram <code>@kirill26092002</code> переключён в <b>Профессиональный</b> аккаунт и привязан к публичной Странице Facebook.<div class="links"><a class="link-btn" href="https://business.facebook.com/latest/settings/instagram_account" target="_blank" rel="noopener">Проверить привязку IG и FB</a></div></div></li>
        <li><span class="num">2</span><div>Открой <b>Meta for Developers</b> (без старой ссылки /apps/), нажми справа вверху <b>Начать / Мои приложения -> Создать приложение -> Другое -> Бизнес</b>, назови <code>Zaliznyi Content</code> и создай.<div class="links"><a class="link-btn" href="https://developers.facebook.com/" target="_blank" rel="noopener">Открыть Meta for Developers</a></div></div></li>
        <li><span class="num">3</span><div>В панели своего приложения открой 2-ю строку <b>«Управление сообщениями и контентом в Instagram» -> Настройка API с помощью входа через Instagram -> Добавить аккаунт</b> (добавь <code>@kirill26092002</code>) и нажми <b>Сгенерировать токен</b>. (Или для полной связки Instagram + Facebook + Аналитики открой <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener" style="color:#93c5fd;">Graph API Explorer</a> и отметь 9 прав: <code>business_management</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>pages_manage_posts</code>, <code>publish_video</code>, <code>instagram_basic</code>, <code>instagram_content_publish</code>, <code>instagram_manage_comments</code>, <code>instagram_manage_insights</code>).</div></li>
        <li><span class="num">4</span><div>Вставь полученный токен (<code>IG...</code> или <code>EAA...</code>) ниже и нажми <b>«Найти мой Instagram и Facebook автоматически»</b>. Числовые ID найдутся сами.</div></li>
      </ol>
      <div>
        <label for="META_ACCESS_TOKEN"><span class="state-dot" data-dot="META_ACCESS_TOKEN"></span>Meta Access Token (для Instagram и Facebook)</label>
        <input id="META_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Вставь токен из Graph API Explorer" />
      </div>
      <details style="margin-top:10px;border-top:0;padding-top:0;">
        <summary>Чтобы токен жил 60 дней вместо 1 часа (App ID и App Secret из Settings -> Basic)</summary>
        <div class="grid grid-2" style="margin-top:8px;">
          <div>
            <label for="META_APP_ID"><span class="state-dot" data-dot="META_APP_ID"></span>Meta App ID</label>
            <input id="META_APP_ID" autocomplete="off" placeholder="Из Настройки приложения -> Основное" />
          </div>
          <div>
            <label for="META_APP_SECRET"><span class="state-dot" data-dot="META_APP_SECRET"></span>Meta App Secret</label>
            <input id="META_APP_SECRET" type="password" autocomplete="off" placeholder="Секрет приложения" />
          </div>
        </div>
      </details>
      <div class="links" style="margin-top:10px;">
        <button class="btn-sec" type="button" id="metaDiscoverBtn">Найти мой Instagram и Facebook автоматически</button>
      </div>
      <div id="metaDiscoverMsg" class="inline-res"></div>

      <ol class="steps" style="margin-top:14px;">
        <li><span class="num">5</span><div>(Для Threads) В том же приложении на <b>developers.facebook.com</b> добавь продукт <b>Threads API</b>, сгенерируй токен с правами <code>threads_basic, threads_content_publish, threads_manage_insights</code> и нажми кнопку ниже.</div></li>
      </ol>
      <div>
        <label for="THREADS_ACCESS_TOKEN"><span class="state-dot" data-dot="THREADS_ACCESS_TOKEN"></span>Threads Access Token</label>
        <input id="THREADS_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Вставь токен Threads API" />
      </div>
      <div class="links" style="margin-top:10px;">
        <button class="btn-sec" type="button" id="threadsDiscoverBtn">Найти мой Threads автоматически</button>
      </div>
      <div id="threadsDiscoverMsg" class="inline-res"></div>

      <details>
        <summary>Показать найденные ID (заполняются сами после кнопок выше)</summary>
        <div class="grid grid-2" style="margin-top:10px;">
          <div>
            <label for="IG_USER_ID"><span class="state-dot" data-dot="IG_USER_ID"></span>Instagram User ID</label>
            <input id="IG_USER_ID" placeholder="Найдётся само" />
          </div>
          <div>
            <label for="FB_PAGE_ID"><span class="state-dot" data-dot="FB_PAGE_ID"></span>Facebook Page ID</label>
            <input id="FB_PAGE_ID" placeholder="Найдётся само" />
          </div>
          <div>
            <label for="FB_PAGE_ACCESS_TOKEN"><span class="state-dot" data-dot="FB_PAGE_ACCESS_TOKEN"></span>Facebook Page Token</label>
            <input id="FB_PAGE_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Найдётся само" />
          </div>
          <div>
            <label for="THREADS_USER_ID"><span class="state-dot" data-dot="THREADS_USER_ID"></span>Threads User ID</label>
            <input id="THREADS_USER_ID" placeholder="Найдётся само" />
          </div>
        </div>
      </details>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>Шаг 3. YouTube Shorts (3 минуты, вход в 1 клик)</h2>
      </div>
      <ol class="steps">
        <li><span class="num">1</span><div>Включи YouTube API в Google Cloud (кнопка <b>Enable</b>).<div class="links"><a class="link-btn" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">1. Включить YouTube Data API v3</a></div></div></li>
        <li><span class="num">2</span><div>Открой экран согласия, выбери <b>External</b> и добавь свою почту Google (от YouTube-канала) в <b>Test users</b>.<div class="links"><a class="link-btn" href="https://console.cloud.google.com/apis/credentials/consent" target="_blank" rel="noopener">2. Настроить Test users</a></div></div></li>
        <li><span class="num">3</span><div>Создай ключ: <b>+ Create Credentials -> OAuth client ID -> Web application</b>. В поле <b>Authorized redirect URIs</b> вставь адрес из рамки ниже.<div class="links"><a class="link-btn" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">3. Создать OAuth Client ID</a></div>
          <div class="copy-box"><code id="redirUri">${redirectUri}</code><button class="link-btn" type="button" data-copy="redirUri">Копировать URI</button></div>
        </li>
        <li><span class="num">4</span><div>Вставь <b>Client ID</b> и <b>Client Secret</b> ниже и нажми <b>«Войти в Google (YouTube)»</b>. Refresh Token подтянется сам.</div></li>
      </ol>
      <div class="grid grid-2">
        <div>
          <label for="YT_CLIENT_ID"><span class="state-dot" data-dot="YT_CLIENT_ID"></span>YouTube Client ID</label>
          <input id="YT_CLIENT_ID" type="password" autocomplete="off" placeholder="...apps.googleusercontent.com" />
        </div>
        <div>
          <label for="YT_CLIENT_SECRET"><span class="state-dot" data-dot="YT_CLIENT_SECRET"></span>YouTube Client Secret</label>
          <input id="YT_CLIENT_SECRET" type="password" autocomplete="off" placeholder="GOCSPX-..." />
        </div>
      </div>
      <div class="links" style="margin-top:12px;">
        <button class="btn-sec" type="button" id="ytOauthBtn">Войти в Google (YouTube)</button>
      </div>
      <details>
        <summary>Дополнительно: ручной ввод Refresh Token (заполняется сам)</summary>
        <div style="margin-top:10px;">
          <label for="YT_REFRESH_TOKEN"><span class="state-dot" data-dot="YT_REFRESH_TOKEN"></span>YouTube Refresh Token</label>
          <input id="YT_REFRESH_TOKEN" type="password" autocomplete="off" placeholder="Заполнится автоматически после входа через Google" />
        </div>
      </details>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>Шаг 4. TikTok черновики и защита от спойлеров</h2>
      </div>
      <ol class="steps">
        <li><span class="num">1</span><div>(По желанию) Открой <b>TikTok for Developers</b>, создай приложение, подключи <b>Content Posting API</b> с правом <code>video.upload</code> и вставь токен. Видео будут падать к тебе в Черновики на телефон.<div class="links"><a class="link-btn" href="https://developers.tiktok.com/" target="_blank" rel="noopener">Открыть TikTok Developers</a></div></div></li>
        <li><span class="num">2</span><div>(Локальный NDA-фильтр) Можно указать через <code>|</code> слова, которые запрещено выпускать до финала 3 января.</div></li>
      </ol>
      <div class="grid grid-2">
        <div>
          <label for="TIKTOK_ACCESS_TOKEN"><span class="state-dot" data-dot="TIKTOK_ACCESS_TOKEN"></span>TikTok Access Token</label>
          <input id="TIKTOK_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Токен Content Posting API" />
        </div>
        <div>
          <label for="NDA_BLOCK_REGEX"><span class="state-dot" data-dot="NDA_BLOCK_REGEX"></span>Локальный NDA-фильтр (через |)</label>
          <input id="NDA_BLOCK_REGEX" type="password" autocomplete="off" placeholder="Например: стопслово1|стопслово2" />
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>Статус всех подключений</h2>
      </div>
      <div id="statusList" class="status-list"></div>
    </div>
  </div>

  <div class="bar">
    <div class="bar-in">
      <span id="saveNote" class="hint" style="margin:0;">Заполни Шаг 1 и нажми кнопку справа</span>
      <button id="saveBtn" class="btn-primary" type="button">Сохранить и проверить всё</button>
    </div>
  </div>

  <script>
    const KEYS = ${JSON.stringify(KNOWN_ENV_KEYS)};
    const $ = (id) => document.getElementById(id);

    function showBanner(kind, msg) {
      const b = $('banner');
      b.className = 'banner ' + kind;
      b.textContent = msg;
    }

    const q = new URLSearchParams(location.search);
    if (q.get('yt') === 'ok') showBanner('ok', 'YouTube успешно авторизован, refresh token сохранён в .env.');
    if (q.get('yt') === 'err') showBanner('err', 'Ошибка OAuth YouTube: ' + (q.get('msg') || 'проверь Client ID / Secret и Redirect URI'));

    async function loadStatus() {
      const r = await fetch('/api/status');
      const d = await r.json();
      for (const k of KEYS) {
        const info = d.fields?.[k];
        if (!info) continue;
        const dot = document.querySelector('[data-dot="' + k + '"]');
        if (info.secret) {
          if (dot) dot.classList.toggle('on', Boolean(info.set));
          if (info.set) $(k).placeholder = 'Сохранено (оставь пустым, чтобы не менять)';
        } else {
          if (dot) dot.classList.toggle('on', Boolean(info.value));
          if (info.value) $(k).value = info.value;
        }
      }
    }

    async function runCheck() {
      const list = $('statusList');
      list.innerHTML = '<div class="st-row"><span>Проверяю подключения...</span></div>';
      const r = await fetch('/api/check');
      const d = await r.json();
      list.innerHTML = '';
      const checks = d.checks || [];
      let ready = 0;
      for (const item of checks) {
        if (item.ok) ready += 1;
        const row = document.createElement('div');
        row.className = 'st-row';
        const left = document.createElement('span');
        left.textContent = item.label;
        const right = document.createElement('span');
        right.className = item.ok ? 'st-ok' : 'st-wait';
        right.textContent = (item.ok ? 'OK · ' : 'Ждёт · ') + item.detail;
        row.append(left, right);
        list.append(row);
      }
      $('progText').textContent = 'Готово ' + ready + ' из ' + checks.length + ' подключений';
      $('progFill').style.width = checks.length ? Math.round((ready / checks.length) * 100) + '%' : '0%';
      const supaOk = checks.find((c) => c.id === 'supabase')?.ok;
      const tgOk = checks.find((c) => c.id === 'telegram')?.ok;
      $('progHint').textContent = supaOk && tgOk ? 'База и Telegram работают!' : 'Начни с Шага 1';
    }

    async function saveFields() {
      const patch = {};
      for (const k of KEYS) {
        const el = $(k);
        if (!el) continue;
        const val = el.value.trim();
        if (val) patch[k] = val;
      }
      const r = await fetch('/api/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || 'Save failed');
      for (const k of KEYS) {
        if ($(k)?.type === 'password') $(k).value = '';
      }
      await loadStatus();
    }

    async function saveAndCheck(noteEl) {
      await saveFields();
      await runCheck();
      if (noteEl) noteEl.textContent = 'Сохранено в content-machine/.env';
    }

    document.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = $(btn.getAttribute('data-copy'));
        if (!target) return;
        await navigator.clipboard.writeText(target.textContent);
        const orig = btn.textContent;
        btn.textContent = 'Скопировано';
        setTimeout(() => (btn.textContent = orig), 1500);
      });
    });

    $('step1Btn').addEventListener('click', async () => {
      const btn = $('step1Btn');
      btn.disabled = true;
      try {
        await saveAndCheck($('saveNote'));
      } catch (e) {
        showBanner('err', e.message);
      } finally {
        btn.disabled = false;
      }
    });

    $('metaDiscoverBtn').addEventListener('click', async () => {
      const btn = $('metaDiscoverBtn');
      const out = $('metaDiscoverMsg');
      btn.disabled = true;
      out.textContent = 'Ищу привязанные Instagram и Facebook...';
      try {
        const token = $('META_ACCESS_TOKEN').value.trim();
        const appId = $('META_APP_ID')?.value.trim() || '';
        const appSecret = $('META_APP_SECRET')?.value.trim() || '';
        const r = await fetch('/api/meta-discover', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token, appId, appSecret }),
        });
        const d = await r.json();
        if (!r.ok || !d.ok) throw new Error(d.error || 'Не удалось найти аккаунты');
        $('META_ACCESS_TOKEN').value = '';
        if (appSecret && $('META_APP_SECRET')) $('META_APP_SECRET').value = '';
        await loadStatus();
        await runCheck();
        const suffix = d.longLived ? ' · токен продлён на 60 дней' : (d.exchangeNote ? ' · ' + d.exchangeNote : '');
        if (d.mode === 'instagram_login') {
          out.textContent = 'Найдено: Instagram @' + d.igUsername + ' (ID ' + d.igId + ', прямой вход Instagram)' + suffix;
        } else {
          out.textContent = 'Найдено: FB "' + d.pageName + '" (ID ' + d.pageId + ')' + (d.igUsername ? ', IG @' + d.igUsername + ' (ID ' + d.igId + ')' : ' (IG пока не привязан к этой странице FB)') + suffix;
        }
      } catch (e) {
        out.textContent = 'Ошибка: ' + e.message;
      } finally {
        btn.disabled = false;
      }
    });

    $('threadsDiscoverBtn').addEventListener('click', async () => {
      const btn = $('threadsDiscoverBtn');
      const out = $('threadsDiscoverMsg');
      btn.disabled = true;
      out.textContent = 'Проверяю Threads токен...';
      try {
        const token = $('THREADS_ACCESS_TOKEN').value.trim();
        const r = await fetch('/api/threads-discover', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const d = await r.json();
        if (!r.ok || !d.ok) throw new Error(d.error || 'Не удалось найти Threads');
        $('THREADS_ACCESS_TOKEN').value = '';
        await loadStatus();
        await runCheck();
        out.textContent = 'Найдено: Threads @' + d.username + ' (ID ' + d.userId + ')';
      } catch (e) {
        out.textContent = 'Ошибка: ' + e.message;
      } finally {
        btn.disabled = false;
      }
    });

    $('ytOauthBtn').addEventListener('click', async () => {
      try {
        await saveFields();
        location.href = '/oauth/youtube/start';
      } catch (e) {
        showBanner('err', e.message);
      }
    });

    $('saveBtn').addEventListener('click', async () => {
      const btn = $('saveBtn');
      btn.disabled = true;
      $('saveNote').textContent = 'Сохраняю и проверяю...';
      try {
        await saveAndCheck($('saveNote'));
      } catch (e) {
        showBanner('err', e.message);
        $('saveNote').textContent = 'Ошибка сохранения';
      } finally {
        btn.disabled = false;
      }
    });

    loadStatus().then(runCheck);
  </script>
</body>
</html>`;
}

export function createSetupServer(envPath = DEFAULT_ENV_PATH) {
  const pendingStates = new Map();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${HOST}`);
    const port = server.address()?.port || DEFAULT_PORT;

    try {
      if (req.method === 'GET' && url.pathname === '/') {
        return html(res, 200, renderPage(port));
      }

      if (req.method === 'GET' && url.pathname === '/api/status') {
        const vals = await parseEnvFile(envPath);
        const fields = {};
        for (const k of KNOWN_ENV_KEYS) {
          const val = vals[k] || '';
          fields[k] = SECRET_ENV_KEYS.has(k)
            ? { secret: true, set: Boolean(val) }
            : { secret: false, value: val };
        }
        return json(res, 200, { ok: true, fields });
      }

      if (req.method === 'POST' && url.pathname === '/api/save') {
        if (!isAllowedHost(req)) return json(res, 403, { ok: false, error: 'Forbidden host' });
        const body = await readJsonBody(req);
        await saveEnv(body, envPath);
        return json(res, 200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/meta-discover') {
        if (!isAllowedHost(req)) return json(res, 403, { ok: false, error: 'Forbidden host' });
        const body = await readJsonBody(req);
        const env = await loadEnv(envPath);
        let token = String(body.token || env.META_ACCESS_TOKEN || '').trim();
        const appId = String(body.appId || env.META_APP_ID || '').trim();
        const appSecret = String(body.appSecret || env.META_APP_SECRET || '').trim();
        if (!token) return json(res, 400, { ok: false, error: 'Сначала вставь Meta Access Token' });

        if (appId || appSecret) {
          await saveEnv({ META_APP_ID: appId, META_APP_SECRET: appSecret }, envPath);
        }

        let longLived = false;
        let exchangeNote = '';
        if (!token.startsWith('IG') && appId && appSecret) {
          try {
            const exQ = new URLSearchParams({
              grant_type: 'fb_exchange_token',
              client_id: appId,
              client_secret: appSecret,
              fb_exchange_token: token,
            });
            const exR = await fetch(`https://graph.facebook.com/v21.0/oauth/access_token?${exQ}`);
            const exD = await exR.json().catch(() => ({}));
            if (exR.ok && exD.access_token) {
              token = String(exD.access_token).trim();
              longLived = true;
            } else if (exD.error?.message) {
              exchangeNote = `обмен на 60д не прошёл: ${exD.error.message}`;
            }
          } catch (e) {
            exchangeNote = `обмен на 60д не прошёл: ${e.message}`;
          }
        }

        if (token.startsWith('IG')) {
          const iq = new URLSearchParams({ fields: 'user_id,username', access_token: token });
          const ir = await fetch(`https://graph.instagram.com/v22.0/me?${iq}`);
          const idata = await ir.json().catch(() => ({}));
          const igId = String(idata.user_id || idata.id || '');
          if (!ir.ok || idata.error || !igId) {
            return json(res, 400, { ok: false, error: idata.error?.message || `HTTP ${ir.status}` });
          }
          await saveEnv({ META_ACCESS_TOKEN: token, IG_USER_ID: igId }, envPath);
          return json(res, 200, {
            ok: true,
            mode: 'instagram_login',
            igId,
            igUsername: idata.username || igId,
            pageName: '',
            pageId: '',
            longLived,
            exchangeNote,
          });
        }

        const q = new URLSearchParams({
          fields: 'id,name,access_token,instagram_business_account{id,username}',
          access_token: token,
        });
        const r = await fetch(`https://graph.facebook.com/v21.0/me/accounts?${q}`);
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error) {
          return json(res, 400, { ok: false, error: d.error?.message || `HTTP ${r.status}` });
        }
        const pages = Array.isArray(d.data) ? d.data : [];
        if (!pages.length) {
          return json(res, 400, { ok: false, error: 'Страницы Facebook не найдены. Проверь галочки pages_show_list и выбери свою страницу при генерации токена.' });
        }
        const picked = pages.find((p) => p.instagram_business_account?.id) || pages[0];
        const ig = picked.instagram_business_account;
        await saveEnv({
          META_ACCESS_TOKEN: token,
          FB_PAGE_ID: picked.id,
          FB_PAGE_ACCESS_TOKEN: picked.access_token || '',
          IG_USER_ID: ig?.id || '',
        }, envPath);

        if (!ig?.id) {
          return json(res, 200, {
            ok: true,
            pageId: picked.id,
            pageName: picked.name,
            igId: '',
            igUsername: '',
            longLived,
            exchangeNote,
          });
        }
        return json(res, 200, {
          ok: true,
          pageId: picked.id,
          pageName: picked.name,
          igId: ig.id,
          igUsername: ig.username || ig.id,
          longLived,
          exchangeNote,
        });
      }

      if (req.method === 'POST' && url.pathname === '/api/threads-discover') {
        if (!isAllowedHost(req)) return json(res, 403, { ok: false, error: 'Forbidden host' });
        const body = await readJsonBody(req);
        const env = await loadEnv(envPath);
        const token = String(body.token || env.THREADS_ACCESS_TOKEN || '').trim();
        if (!token) return json(res, 400, { ok: false, error: 'Сначала вставь Threads Access Token' });

        const q = new URLSearchParams({ fields: 'id,username', access_token: token });
        const r = await fetch(`https://graph.threads.net/v1.0/me?${q}`);
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error || !d.id) {
          return json(res, 400, { ok: false, error: d.error?.message || `HTTP ${r.status}` });
        }
        await saveEnv({ THREADS_ACCESS_TOKEN: token, THREADS_USER_ID: d.id }, envPath);
        return json(res, 200, { ok: true, userId: d.id, username: d.username || d.id });
      }

      if (req.method === 'GET' && url.pathname === '/api/check') {
        const env = await loadEnv(envPath);
        const [supa, tg, meta, threads, yt, tt] = await Promise.all([
          checkSupabase(env),
          checkTelegram(env),
          checkMeta(env),
          checkThreads(env),
          checkYouTube(env),
          checkTikTok(env),
        ]);
        const checks = [
          { id: 'supabase', label: 'Supabase (content_queue)', ...supa },
          { id: 'telegram', label: 'Telegram-бот', ...tg },
          { id: 'instagram', label: 'Instagram Reels', ...meta.instagram },
          { id: 'facebook', label: 'Facebook Reels', ...meta.facebook },
          { id: 'threads', label: 'Threads', ...threads },
          { id: 'youtube', label: 'YouTube Shorts', ...yt },
          { id: 'tiktok', label: 'TikTok черновики', ...tt },
        ];
        return json(res, 200, { ok: true, checks });
      }

      if (req.method === 'GET' && url.pathname === '/oauth/youtube/start') {
        const env = await loadEnv(envPath);
        if (!env.YT_CLIENT_ID || !env.YT_CLIENT_SECRET) {
          res.writeHead(302, { Location: '/?yt=err&msg=' + encodeURIComponent('Сначала заполни YouTube Client ID и Client Secret') });
          return res.end();
        }
        const state = randomBytes(16).toString('hex');
        pendingStates.set(state, Date.now());
        if (pendingStates.size > 20) {
          const oldest = pendingStates.keys().next().value;
          pendingStates.delete(oldest);
        }
        const redirectUri = `http://${HOST}:${port}/oauth/youtube/callback`;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', env.YT_CLIENT_ID);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/yt-analytics.readonly');
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        authUrl.searchParams.set('state', state);
        res.writeHead(302, { Location: authUrl.toString() });
        return res.end();
      }

      if (req.method === 'GET' && url.pathname === '/oauth/youtube/callback') {
        const state = url.searchParams.get('state') || '';
        const code = url.searchParams.get('code') || '';
        const err = url.searchParams.get('error');
        if (err) {
          res.writeHead(302, { Location: '/?yt=err&msg=' + encodeURIComponent(err) });
          return res.end();
        }
        if (!pendingStates.has(state) || !code) {
          res.writeHead(302, { Location: '/?yt=err&msg=' + encodeURIComponent('Неверный state или отсутствует code') });
          return res.end();
        }
        pendingStates.delete(state);

        const env = await loadEnv(envPath);
        const redirectUri = `http://${HOST}:${port}/oauth/youtube/callback`;
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: env.YT_CLIENT_ID,
            client_secret: env.YT_CLIENT_SECRET,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
          }),
        });
        const tokenData = await tokenRes.json().catch(() => ({}));
        if (!tokenRes.ok || !tokenData.refresh_token) {
          const msg = tokenData.error_description || tokenData.error || 'Google не вернул refresh_token (попробуй заново с prompt=consent)';
          res.writeHead(302, { Location: '/?yt=err&msg=' + encodeURIComponent(msg) });
          return res.end();
        }
        await saveEnv({ YT_REFRESH_TOKEN: tokenData.refresh_token }, envPath);
        res.writeHead(302, { Location: '/?yt=ok' });
        return res.end();
      }

      return json(res, 404, { ok: false, error: 'Not found' });
    } catch (e) {
      return json(res, 500, { ok: false, error: e.message });
    }
  });

  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const port = Number(process.env.CM_SETUP_PORT || DEFAULT_PORT);
  const server = createSetupServer(DEFAULT_ENV_PATH);
  server.listen(port, HOST, () => {
    console.log(`Content Machine setup UI: http://${HOST}:${port}`);
  });
}
