// Callback Donatello → «Маршрут до фіналу» (оплата карткою, Apple Pay, Google Pay, крипто в реальному часі).
// Налаштування в кабінеті Donatello → API → Колбеки (https://donatello.to/panel/doc-api?tab=callbacks):
//   Метод: POST
//   API Key: <DONATELLO_WEBHOOK_SECRET> (Donatello шле в заголовку X-Key)
//   URL: https://ivdikiopsyhcqkggezid.supabase.co/functions/v1/donatello-webhook
// Імен платників і повних коментарів не зберігаємо — лише код «ЗХ-…» і суму.
import { createClient } from "npm:@supabase/supabase-js@2";
import { codeFromComment, STATIONS, stationIndex } from "../_shared/donate-route.js";

const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

const enc = new TextEncoder();
function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

/** Розбирає createdAt від Donatello: Unix у секундах (10 цифр), мілісекундах (13 цифр) або ISO-рядок. */
function parseAt(v: unknown): string {
  if (typeof v === "number" && Number.isFinite(v)) {
    return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  }
  if (typeof v === "string" && v.trim()) {
    const s = v.trim();
    if (/^\d{10,13}$/.test(s)) {
      const n = Number(s);
      return new Date(n < 1e12 ? n * 1000 : n).toISOString();
    }
    const ms = Date.parse(s);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  return new Date().toISOString();
}

/** Сума в гривнях: прямий UAH-донат або actualAmount/actualCurrency після конвертації EU/крипто. */
function resolveUahAmount(d: Record<string, unknown>): number {
  const cur = String(d.currency ?? "UAH").toUpperCase();
  const actCur = String(d.actualCurrency ?? "").toUpperCase();
  if (cur === "UAH") return Number(d.amount ?? d.amount_uah ?? 0);
  if (actCur === "UAH") return Number(d.actualAmount ?? 0);
  return 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return text("not found", 404);
  const secret = Deno.env.get("DONATELLO_WEBHOOK_SECRET");
  if (!secret) return text("not configured", 503);

  const url = new URL(req.url);
  const got = req.headers.get("x-key") || req.headers.get("x-donatello-secret") || req.headers.get("x-token") || url.searchParams.get("secret") || "";
  if (!safeEqual(got, secret)) return text("forbidden", 403);

  let raw: Record<string, unknown>;
  try {
    raw = await req.json();
  } catch {
    return text("bad json", 400);
  }
  const d = (raw.data && typeof raw.data === "object" ? raw.data : raw) as Record<string, unknown>;
  const amount = resolveUahAmount(d);
  if (!Number.isFinite(amount) || amount <= 0) return text("ignored", 200);

  const amountKop = Math.round(amount * 100);
  const idRaw = String(d.pubId ?? d.id ?? d.orderId ?? `${Date.now()}-${amountKop}`).slice(0, 56);
  const opId = `don_${idRaw}`;
  const msg = `${String(d.message ?? "")} ${String(d.clientName ?? d.nickname ?? "")}`;
  const num = codeFromComment(msg);
  const atIso = parseAt(d.createdAt);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const [{ data: st }, { data: dons }] = await Promise.all([
    db.from("donate_state").select("jar_kop").eq("id", true).single(),
    db.from("donations").select("amount_kop").like("op_id", "don_%"),
  ]);
  const monoKop = Number(st?.jar_kop ?? 0);
  const donKop = (dons ?? []).reduce((s, r) => s + Number(r.amount_kop ?? 0), 0);
  const prevKop = monoKop + donKop;
  const station = STATIONS[stationIndex(prevKop / 100, Date.parse(atIso))].id;

  const { data: res, error } = await db.rpc("mono_ingest", {
    p_ops: [{ op_id: opId, amount_kop: amountKop, balance_kop: prevKop + amountKop, at: atIso, num, station }],
  });
  if (error) {
    console.error("donatello ingest error:", error.message);
    return text("ingest error", 500);
  }
  const added = Number((res as { added?: number } | null)?.added ?? 0);
  if (added > 0) {
    await db.from("donate_state").update({
      jar_at: new Date().toISOString(),
      token_ok: true,
      synced_at: new Date().toISOString(),
      last_error: null,
      updated_at: new Date().toISOString(),
    }).eq("id", true);
  }
  return text(`ok:${added}`);
});
