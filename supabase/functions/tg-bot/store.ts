// Хранилище бота поверх Supabase (service_role: ключ подставляет среда Edge Functions).
import { createClient } from "npm:@supabase/supabase-js@2";
import type { Store } from "./bot.ts";

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
// deno-lint-ignore no-explicit-any
const must = (r: { data: any; error: { message: string } | null }): any => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

export function makeStore(url: string, serviceKey: string): Store & { cronKey(): Promise<string> } {
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  return {
    async getRole(chatId) {
      const d = must(await db.from("bot_chats").select("role").eq("chat_id", chatId).maybeSingle());
      return (d?.role as "owner" | "editor") ?? null;
    },
    async claimInvite(code, chatId) {
      return must(await db.rpc("bot_claim_invite", { p_code: code, p_chat: chatId })) as "owner" | "editor" | null;
    },
    async createInvite() {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const code = "ZK-" + [...crypto.getRandomValues(new Uint8Array(10))].map((x) => alphabet[x % alphabet.length]).join("");
      must(await db.from("bot_invites").insert({ code_hash: await sha256(code), role: "editor" }));
      return code;
    },
    async getWeight(episode) {
      return must(await db.from("weigh_ins").select("episode, weight_kg, publish_at").eq("episode", episode).maybeSingle());
    },
    async getPrevWeight(episode) {
      const d = must(await db.from("weigh_ins").select("episode, weight_kg").lt("episode", episode).order("episode", { ascending: false }).limit(1));
      return d[0] ?? null;
    },
    async upsertWeight(episode, kg, publishAt) {
      must(await db.from("weigh_ins").upsert({ episode, weight_kg: kg, publish_at: publishAt.toISOString() }, { onConflict: "episode" }));
    },
    async getFinale() {
      const d = must(await db.from("settings").select("finale_air_at, finale_result_kg, finale_result_publish_at").eq("id", true).single());
      return { air_at: d.finale_air_at, result_kg: d.finale_result_kg, result_publish_at: d.finale_result_publish_at };
    },
    async setFinaleAir(at) {
      must(await db.from("settings").update({ finale_air_at: at.toISOString(), updated_at: new Date().toISOString() }).eq("id", true));
    },
    async setFinaleResult(kg, publishAt) {
      must(await db.from("settings").update({ finale_result_kg: kg, finale_result_publish_at: publishAt.toISOString(), updated_at: new Date().toISOString() }).eq("id", true));
    },
    async hideNick(nick) {
      return must(await db.rpc("bot_hide_nick", { p_nick: nick })) as { records: number; forecasts: number };
    },
    async donors() {
      return must(await db.rpc("bot_donors")) as never;
    },
    async jar() {
      return must(await db.rpc("bot_jar")) as never;
    },
    async stats() {
      return must(await db.rpc("bot_stats")) as never;
    },
    async analytics() {
      return must(await db.rpc("bot_analytics")) as never;
    },
    async ownerChats() {
      return must(await db.from("bot_chats").select("chat_id").eq("role", "owner")).map((r: { chat_id: number }) => r.chat_id);
    },
    async listQueue() {
      return must(await db
        .from("content_queue")
        .select("id, slug, platforms, caption, scheduled_at, status")
        .in("status", ["pending_approval", "approved"])
        .order("scheduled_at", { ascending: true })
        .limit(8));
    },
    async decideQueue(id, decision) {
      const patch = decision === "now"
        ? { status: "approved", scheduled_at: new Date().toISOString(), updated_at: new Date().toISOString() }
        : { status: decision, updated_at: new Date().toISOString() };
      return must(await db
        .from("content_queue")
        .update(patch)
        .eq("id", id)
        .select("id, slug, platforms, caption, scheduled_at, status")
        .maybeSingle());
    },
    async cronKey() {
      return must(await db.from("settings").select("cron_key").eq("id", true).single()).cron_key as string;
    },
  };
}
