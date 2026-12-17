#!/usr/bin/env node
// Локальный визуальный мастер настройки ключей контент-машины (127.0.0.1:4190).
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
  <title>Залізний хлопець · Настройка контент-машины</title>
  <style>
    :root { --bg:#0d1016; --card:#161b24; --line:#262f3f; --text:#eef2f7; --muted:#97a3b6; --acc:#ff6b2c; --ok:#22c55e; --warn:#f59e0b; --err:#ef4444; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.45; padding-bottom:92px; }
    .wrap { max-width:780px; margin:0 auto; padding:24px 16px; }
    h1 { font-size:24px; margin:0 0 6px; }
    .sub { color:var(--muted); margin:0 0 22px; font-size:14px; }
    .banner { padding:12px 14px; border-radius:12px; margin-bottom:16px; font-size:14px; display:none; }
    .banner.ok { display:block; background:rgba(34,197,94,.14); border:1px solid rgba(34,197,94,.45); }
    .banner.err { display:block; background:rgba(239,68,68,.14); border:1px solid rgba(239,68,68,.45); }
    .card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:18px; margin-bottom:16px; }
    .card-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .card h2 { font-size:17px; margin:0; }
    .badge { font-size:12px; padding:3px 9px; border-radius:999px; background:#232b3a; color:var(--muted); }
    .badge.ok { background:rgba(34,197,94,.16); color:#86efac; }
    .links { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:14px; }
    .link-btn { display:inline-block; padding:7px 12px; border-radius:9px; background:#202736; color:#cfe0ff; text-decoration:none; font-size:13px; border:1px solid #2d384d; cursor:pointer; }
    .link-btn:hover { background:#293347; }
    .grid { display:grid; grid-template-columns:1fr; gap:12px; }
    @media (min-width:620px) { .grid-2 { grid-template-columns:1fr 1fr; } }
    label { display:block; font-size:13px; color:var(--muted); margin-bottom:5px; }
    .state-dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; background:#475569; vertical-align:middle; }
    .state-dot.on { background:var(--ok); }
    input { width:100%; padding:10px 12px; border-radius:10px; border:1px solid var(--line); background:#0c0f15; color:var(--text); font-size:14px; }
    input:focus { outline:none; border-color:var(--acc); }
    .uri-box { display:flex; gap:8px; align-items:center; background:#0c0f15; border:1px solid var(--line); padding:8px 10px; border-radius:10px; margin-bottom:12px; font-size:13px; word-break:break-all; }
    .uri-box code { flex:1; color:#cbd5e1; }
    .bar { position:fixed; left:0; right:0; bottom:0; background:rgba(13,16,22,.94); backdrop-filter:blur(8px); border-top:1px solid var(--line); padding:12px 16px; }
    .bar-in { max-width:780px; margin:0 auto; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
    .btn-primary { background:var(--acc); color:#fff; border:0; border-radius:12px; padding:12px 20px; font-size:15px; font-weight:600; cursor:pointer; }
    .btn-primary:disabled { opacity:.6; cursor:wait; }
    .status-list { display:grid; gap:8px; margin-top:12px; }
    .st-row { display:flex; justify-content:space-between; gap:10px; padding:8px 10px; border-radius:10px; background:#0f131b; font-size:13px; }
    .st-ok { color:#86efac; }
    .st-wait { color:#fcd34d; }
    .hint { font-size:12px; color:var(--muted); margin-top:6px; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Настройка контент-машины</h1>
    <p class="sub">Всё сохраняется локально на твоём ПК и не попадает в Git. Пустые поля секретов не стирают уже сохранённые ключи.</p>

    <div id="banner" class="banner"></div>

    <div class="card">
      <div class="card-head">
        <h2>1. База и Telegram (2 минуты, старт здесь)</h2>
        <span class="badge ok">Telegram ID уже подставлен</span>
      </div>
      <div class="links">
        <a class="link-btn" href="https://supabase.com/dashboard/project/ivdikiopsyhcqkggezid/settings/api" target="_blank" rel="noopener">Открыть ключи Supabase</a>
        <a class="link-btn" href="https://t.me/BotFather" target="_blank" rel="noopener">Открыть @BotFather в Telegram</a>
      </div>
      <div class="grid grid-2">
        <div>
          <label for="SUPABASE_URL"><span class="state-dot" data-dot="SUPABASE_URL"></span>Supabase URL</label>
          <input id="SUPABASE_URL" placeholder="https://ivdikiopsyhcqkggezid.supabase.co" />
        </div>
        <div>
          <label for="TG_OWNER_CHAT_ID"><span class="state-dot" data-dot="TG_OWNER_CHAT_ID"></span>Telegram Chat ID владельца</label>
          <input id="TG_OWNER_CHAT_ID" placeholder="5599520867" />
        </div>
        <div>
          <label for="SUPABASE_SERVICE_ROLE_KEY"><span class="state-dot" data-dot="SUPABASE_SERVICE_ROLE_KEY"></span>Supabase service_role ключ (секрет)</label>
          <input id="SUPABASE_SERVICE_ROLE_KEY" type="password" autocomplete="off" placeholder="Вставь service_role из Supabase Settings -> API" />
        </div>
        <div>
          <label for="TG_BOT_TOKEN"><span class="state-dot" data-dot="TG_BOT_TOKEN"></span>Токен Telegram-бота (TG_BOT_TOKEN)</label>
          <input id="TG_BOT_TOKEN" type="password" autocomplete="off" placeholder="Токен из @BotFather" />
        </div>
      </div>
      <p class="hint">После заполнения этой карточки уже можно жать «Сохранить и проверить всё» — очереди и подтверждение в Telegram заработают сразу.</p>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>2. Meta: Instagram Reels + Facebook + Threads</h2>
      </div>
      <div class="links">
        <a class="link-btn" href="https://developers.facebook.com/apps/" target="_blank" rel="noopener">Meta Developers Apps</a>
        <a class="link-btn" href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a>
      </div>
      <div class="grid grid-2">
        <div>
          <label for="META_ACCESS_TOKEN"><span class="state-dot" data-dot="META_ACCESS_TOKEN"></span>Meta Access Token (IG + FB)</label>
          <input id="META_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Оставь пустым, чтобы не менять" />
        </div>
        <div>
          <label for="IG_USER_ID"><span class="state-dot" data-dot="IG_USER_ID"></span>Instagram Business/Creator User ID</label>
          <input id="IG_USER_ID" placeholder="Например 178414..." />
        </div>
        <div>
          <label for="FB_PAGE_ID"><span class="state-dot" data-dot="FB_PAGE_ID"></span>Facebook Page ID</label>
          <input id="FB_PAGE_ID" placeholder="ID страницы Facebook" />
        </div>
        <div>
          <label for="FB_PAGE_ACCESS_TOKEN"><span class="state-dot" data-dot="FB_PAGE_ACCESS_TOKEN"></span>Facebook Page Access Token (если отдельный)</label>
          <input id="FB_PAGE_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Опционально" />
        </div>
        <div>
          <label for="THREADS_USER_ID"><span class="state-dot" data-dot="THREADS_USER_ID"></span>Threads User ID</label>
          <input id="THREADS_USER_ID" placeholder="ID или me" />
        </div>
        <div>
          <label for="THREADS_ACCESS_TOKEN"><span class="state-dot" data-dot="THREADS_ACCESS_TOKEN"></span>Threads Access Token</label>
          <input id="THREADS_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Токен Threads API" />
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>3. YouTube Shorts (вход в 1 клик)</h2>
      </div>
      <div class="links">
        <a class="link-btn" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud Credentials</a>
        <button class="link-btn" type="button" id="ytOauthBtn">Войти в Google (YouTube)</button>
      </div>
      <div class="uri-box">
        <span>Redirect URI для Google Cloud:</span>
        <code id="redirUri">${redirectUri}</code>
        <button class="link-btn" type="button" id="copyUriBtn">Копировать</button>
      </div>
      <div class="grid grid-2">
        <div>
          <label for="YT_CLIENT_ID"><span class="state-dot" data-dot="YT_CLIENT_ID"></span>YouTube OAuth Client ID</label>
          <input id="YT_CLIENT_ID" type="password" autocomplete="off" placeholder="...apps.googleusercontent.com" />
        </div>
        <div>
          <label for="YT_CLIENT_SECRET"><span class="state-dot" data-dot="YT_CLIENT_SECRET"></span>YouTube Client Secret</label>
          <input id="YT_CLIENT_SECRET" type="password" autocomplete="off" placeholder="GOCSPX-..." />
        </div>
      </div>
      <div style="margin-top:12px;">
        <label for="YT_REFRESH_TOKEN"><span class="state-dot" data-dot="YT_REFRESH_TOKEN"></span>YouTube Refresh Token (заполнится сам после «Войти в Google»)</label>
        <input id="YT_REFRESH_TOKEN" type="password" autocomplete="off" placeholder="Можно не трогать, жми Войти в Google" />
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>4. TikTok черновики и локальный NDA-фильтр</h2>
      </div>
      <div class="links">
        <a class="link-btn" href="https://developers.tiktok.com/apps/" target="_blank" rel="noopener">TikTok Developers</a>
      </div>
      <div class="grid grid-2">
        <div>
          <label for="TIKTOK_ACCESS_TOKEN"><span class="state-dot" data-dot="TIKTOK_ACCESS_TOKEN"></span>TikTok Access Token</label>
          <input id="TIKTOK_ACCESS_TOKEN" type="password" autocomplete="off" placeholder="Токен Content Posting API" />
        </div>
        <div>
          <label for="NDA_BLOCK_REGEX"><span class="state-dot" data-dot="NDA_BLOCK_REGEX"></span>Локальный NDA-фильтр (regex, опционально)</label>
          <input id="NDA_BLOCK_REGEX" type="password" autocomplete="off" placeholder="Стоп-слова финала только у тебя на ПК" />
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2>Статус подключений</h2>
      </div>
      <div id="statusList" class="status-list"></div>
    </div>
  </div>

  <div class="bar">
    <div class="bar-in">
      <span id="saveNote" class="hint">Готово к сохранению</span>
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
          $(k).placeholder = info.set ? 'Сохранено (оставь пустым, чтобы не менять)' : $(k).placeholder;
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
      for (const item of d.checks || []) {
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
    }

    async function saveFields() {
      const patch = {};
      for (const k of KEYS) {
        const val = $(k).value.trim();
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
        if ($(k).type === 'password') $(k).value = '';
      }
      await loadStatus();
    }

    $('copyUriBtn').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('redirUri').textContent);
      $('copyUriBtn').textContent = 'Скопировано';
      setTimeout(() => ($('copyUriBtn').textContent = 'Копировать'), 1500);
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
        await saveFields();
        await runCheck();
        $('saveNote').textContent = 'Сохранено в content-machine/.env';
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
