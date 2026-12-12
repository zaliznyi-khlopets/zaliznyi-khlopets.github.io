// Банка monobank → «Маршрут до фіналу». Зове pg_cron раз на хвилину (private.mono_tick, заголовок x-cron-key).
//   1. Сума банки — публічно, без токена: GET api.monobank.ua/bank/jar/<extJarId>.
//   2. Є секрет MONO_TOKEN — виписка банки: донати з кодом «ЗХ-…» у коментарі сідають у квитки.
//      jarId шукаємо в /personal/client-info за sendId і кешуємо (ліміт monobank — 1 запит на 60 с, тому
//      client-info і виписка — у різні хвилини). Імен відправників і коментарів не зберігаємо.
// Токен не логуємо і нікуди не віддаємо. verify_jwt = off, захист — x-cron-key.
import { createClient } from "npm:@supabase/supabase-js@2";
import { JAR } from "../_shared/donate-route.js";
import { findJarId, nextFrom, statementWindow, type StmtItem, toOps } from "./mono.ts";

const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
const enc = new TextEncoder();
function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}
const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers, signal: AbortSignal.timeout(8000) });

Deno.serve(async (req) => {
  if (req.method !== "POST") return text("not found", 404);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: s } = await db.from("settings").select("cron_key").eq("id", true).single();
  if (!s || !safeEqual(req.headers.get("x-cron-key") ?? "", s.cron_key)) return text("forbidden", 403);
  const { data: st, error } = await db.from("donate_state").select("*").eq("id", true).single();
  if (error || !st) return text("no state", 500);

  const now = new Date();
  const patch: Record<string, unknown> = { updated_at: now.toISOString() };
  const log: string[] = [];

  // 1. Публічна сума банки
  try {
    const r = await get(`https://api.monobank.ua/bank/jar/${JAR.extJarId}`);
    const j = r.ok ? await r.json() : null;
    // 0 = накопичене приховане в налаштуваннях банки: не затираємо суму з виписки
    if (j && Number.isFinite(j.amount) && j.amount > 0) { patch.jar_kop = Math.round(j.amount); patch.jar_at = now.toISOString(); }
    else log.push(`public ${r.status}`);
  } catch { log.push("public timeout"); }

  // 2. Виписка (лише з токеном)
  const token = Deno.env.get("MONO_TOKEN");
  if (!token) {
    patch.token_ok = false; // квитки чекають; сайт працює
  } else {
    const h = { "X-Token": token };
    try {
      if (!st.account_id) {
        const r = await get("https://api.monobank.ua/personal/client-info", h);
        if (r.status === 401 || r.status === 403) { patch.token_ok = false; patch.last_error = "token: monobank не прийняв токен"; }
        else if (r.ok) {
          const id = findJarId(await r.json(), JAR.sendId);
          if (id) { patch.account_id = id; patch.token_ok = true; patch.last_error = null; }
          else { patch.token_ok = false; patch.last_error = "jar: у цьому акаунті немає банки " + JAR.sendId; }
        } else log.push(`client-info ${r.status}`); // 429 — спробуємо за хвилину
      } else {
        const win = statementWindow(st.stmt_from, st.last_error === "full_page", Math.floor(now.getTime() / 1000));
        const r = await get(`https://api.monobank.ua/personal/statement/${st.account_id}/${win.from}/${win.to}`, h);
        if (r.status === 401 || r.status === 403) { patch.token_ok = false; patch.last_error = "token: monobank не прийняв токен"; }
        else if (r.status === 400) {
          const body = (await r.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 140);
          // не стираємо account_id у нескінченному циклі; скидаємо лише якщо monobank прямо каже про невідомий рахунок
          if (/unknown|not found|account/i.test(body)) patch.account_id = null;
          patch.last_error = `statement 400: ${body || "bad request"}`.slice(0, 200);
          log.push(patch.last_error as string);
        } else if (r.ok) {
          const items = (await r.json()) as StmtItem[];
          const next = nextFrom(win, items.length);
          if (!next.fullPage) {
            const ops = toOps(items);
            if (ops.length) {
              const { data, error: e } = await db.rpc("mono_ingest", { p_ops: ops });
              if (e) throw new Error(`ingest: ${e.message}`);
              log.push(`ingest ${JSON.stringify(data)}`);
              const last = ops[ops.length - 1];
              if (patch.jar_kop === undefined && last.balance_kop !== null) { patch.jar_kop = last.balance_kop; patch.jar_at = now.toISOString(); }
            }
          }
          patch.stmt_from = new Date(next.from * 1000).toISOString();
          patch.synced_at = now.toISOString();
          patch.token_ok = true;
          patch.last_error = next.fullPage ? "full_page" : null;
        } else log.push(`statement ${r.status}`);
      }
    } catch (e) {
      patch.last_error = `error: ${(e instanceof Error ? e.message : String(e)).slice(0, 150)}`;
    }
  }

  const { error: ue } = await db.from("donate_state").update(patch).eq("id", true);
  if (ue) return text(`state: ${ue.message}`, 500);
  if (log.length) console.log(log.join("; "));
  return text("ok");
});
