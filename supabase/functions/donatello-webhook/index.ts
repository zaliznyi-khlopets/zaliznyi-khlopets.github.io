// Webhook Donatello → «Маршрут до фіналу» (Apple Pay / Google Pay донати в реальному часі).
// Налаштування в кабінеті Donatello → API / Webhooks:
//   URL: https://ivdikiopsyhcqkggezid.supabase.co/functions/v1/donatello-webhook?secret=<DONATELLO_WEBHOOK_SECRET>
//   (або заголовок X-Donatello-Secret / X-Token). Імен платників і повних коментарів не зберігаємо — лише код «ЗХ-…» і суму.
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
  const amount = Number(d.amount ?? d.amount_uah ?? 0);
  const currency = String(d.currency ?? "UAH").toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0 || currency !== "UAH") return text("ignored", 200);

  const amountKop = Math.round(amount * 100);
  const idRaw = String(d.pubId ?? d.id ?? d.orderId ?? `${Date.now()}-${amountKop}`).slice(0, 56);
  const opId = `don_${idRaw}`;
  const msg = `${String(d.message ?? "")} ${String(d.clientName ?? d.nickname ?? "")}`;
  const num = codeFromComment(msg);
  const atIso = typeof d.createdAt === "string" && !Number.isNaN(Date.parse(d.createdAt))
    ? new Date(d.createdAt).toISOString()
    : new Date().toISOString();

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: st } = await db.from("donate_state").select("jar_kop").eq("id", true).single();
  const prevKop = Number(st?.jar_kop ?? 0);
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
      jar_kop: prevKop + amountKop,
      jar_at: atIso,
      token_ok: true,
      synced_at: new Date().toISOString(),
      last_error: null,
      updated_at: new Date().toISOString(),
    }).eq("id", true);
  }
  return text(`ok:${added}`);
});
