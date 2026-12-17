// Telegram-бот «Залізний хлопець»: webhook (verify_jwt = off, защита — секретный заголовок Telegram).
//   POST /tg-bot          — webhook от Telegram (проверяем X-Telegram-Bot-Api-Secret-Token)
//   GET  /tg-bot/setup    — разовая установка webhook (идемпотентно, токен нигде не показывается)
//   POST /tg-bot/digest   — недельная сводка, зовёт pg_cron с заголовком x-cron-key
// Секрет TG_BOT_TOKEN кладёт Олег в Supabase Secrets. Секрет webhook = HMAC(токен, "zk-webhook"), отдельно хранить не нужно.
import { handleUpdate } from "./bot.ts";
import { formatAnalytics } from "./analytics.ts";
import { makeStore } from "./store.ts";

const enc = new TextEncoder();
const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)))].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

const COMMANDS = [
  { command: "stats", description: "Аналітика" },
  { command: "jar", description: "Банка і маршрут до фіналу" },
  { command: "queue", description: "Черга постів" },
  { command: "donors", description: "Донатери з сумами" },
  { command: "del", description: "Прибрати нік: /del нік" },
  { command: "invite", description: "Код для Кирила" },
  { command: "help", description: "Довідка" },
];

Deno.serve(async (req) => {
  const token = Deno.env.get("TG_BOT_TOKEN");
  if (!token) return text("TG_BOT_TOKEN не задано в Supabase Secrets.", 503);
  const supaUrl = Deno.env.get("SUPABASE_URL")!;
  const store = makeStore(supaUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const webhookSecret = await hmacHex(token, "zk-webhook");
  const path = new URL(req.url).pathname.replace(/\/+$/, "");

  const tg = async (method: string, body: Record<string, unknown> = {}) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return await r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
  };

  if (req.method === "GET" && path.endsWith("/setup")) {
    try {
      const me = await tg("getMe");
      if (!me.ok) return text(`Telegram не прийняв токен: ${me.description}. Перевір TG_BOT_TOKEN у Secrets.`, 400);
      const hook = await tg("setWebhook", {
        url: `${supaUrl}/functions/v1/tg-bot`, secret_token: webhookSecret,
        allowed_updates: ["message", "callback_query"], max_connections: 5,
      });
      if (!hook.ok) return text(`setWebhook не вдався: ${hook.description}`, 502);
      await tg("setMyCommands", { commands: COMMANDS });
      return text(`webhook ok, бот @${me.result.username}. Тепер напиши йому /start і одноразовий код.`);
    } catch {
      return text("Не вдалося зв'язатися з Telegram, спробуй ще раз за хвилину.", 502);
    }
  }

  if (req.method === "POST" && path.endsWith("/digest")) {
    const key = req.headers.get("x-cron-key") ?? "";
    if (!safeEqual(key, await store.cronKey())) return text("forbidden", 403);
    const msg = "🗓 <b>Тижневе зведення</b>\n\n" + formatAnalytics(await store.analytics());
    for (const chat of await store.ownerChats()) await tg("sendMessage", { chat_id: chat, text: msg, parse_mode: "HTML" });
    return text("ok");
  }

  if (req.method === "POST" && path.endsWith("/tg-bot")) {
    if (!safeEqual(req.headers.get("x-telegram-bot-api-secret-token") ?? "", webhookSecret)) return text("forbidden", 401);
    try {
      await handleUpdate(await req.json(), { store, tg, now: () => new Date() });
    } catch (e) {
      console.error("update failed", e instanceof Error ? e.message : e); // 200, щоб Telegram не повторював
    }
    return text("ok");
  }

  return text("not found", 404);
});
