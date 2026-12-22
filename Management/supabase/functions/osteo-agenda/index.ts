// Supabase Edge Function: osteo-agenda
// Mostra na gestão as marcações da BUK. A BUK sincroniza a agenda com o Google
// Calendar da Joana; esta função lê o ENDEREÇO SECRETO iCal desse calendário
// (nunca chega ao browser) e devolve só os eventos do intervalo pedido, a quem
// tem o módulo "Agenda".
//
// Calendários: definidos na gestão (Definições → Calendários da Agenda, tabela
// osteo_calendars, só a administradora vê os links). Se a tabela estiver vazia,
// usa o secret GCAL_ICS_URL (vários: separar por vírgulas).
// Secrets (Edge Functions → Secrets):
//   GCAL_ICS_URL   opcional (ver acima)
//   AGENDA_TZ      opcional, por omissão Europe/Lisbon
//   ALLOWED_ORIGIN opcional, por omissão https://osteojoana.bistrobit.fyi
//
// Pedido: POST { from: "AAAA-MM-DD", to: "AAAA-MM-DD" }  (no máximo 62 dias)
// Resposta: { events: [{ uid, start, end, allDay, title, description, location, cal }], calendars: [{ id, name, color, kind }], tz, fetchedAt }
// Teste (só administradora): POST { test: "<link iCal>" } ou { test: "<id do calendário>" } → { ok, events, name }

import { createClient } from "jsr:@supabase/supabase-js@2";
import { eventsBetween } from "./ics.ts";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGIN") ?? "https://osteojoana.bistrobit.fyi").split(",").map((s) => s.trim()).filter(Boolean);
const TZ = Deno.env.get("AGENDA_TZ") || "Europe/Lisbon";
const CACHE_MS = 2 * 60 * 1000;
const cache = new Map<string, { at: number; text: string }>();

function clientKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const first = keys.default ?? Object.values(keys)[0];
    if (first) return String(first);
  } catch { /* ignora */ }
  return Deno.env.get("SUPABASE_ANON_KEY") ?? "";
}
function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return { "Access-Control-Allow-Origin": allow, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
const ISO = /^\d{4}-\d{2}-\d{2}$/;

type Cal = { id: string; name: string; color: string; kind: string; url: string };
const normUrl = (u: string) => u.trim().replace(/^webcal:\/\//i, "https://");
function admin() {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return key ? createClient(Deno.env.get("SUPABASE_URL")!, key, { auth: { persistSession: false } }) : null;
}
async function calendars(): Promise<Cal[]> {
  const a = admin();
  if (a) {
    const { data, error } = await a.from("osteo_calendars").select("id,name,color,kind,ics_url,sort").eq("active", true).order("sort").order("name");
    if (!error && data && data.length) return data.map((c) => ({ id: c.id, name: c.name, color: c.color, kind: c.kind, url: normUrl(c.ics_url) }));
  }
  return (Deno.env.get("GCAL_ICS_URL") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
    .map((u, i) => ({ id: "secret-" + i, name: i ? `Calendário ${i + 1}` : "Agenda", color: "#3F6B5A", kind: "buk", url: normUrl(u) }));
}

async function fetchIcs(url: string): Promise<string> {
  if (!/^https:\/\//i.test(url)) throw new Error("O link do calendário tem de começar por https:// (ou webcal://).");
  const c = cache.get(url);
  if (c && Date.now() - c.at < CACHE_MS) return c.text;
  const r = await fetch(url, { headers: { "Accept": "text/calendar" } });
  if (!r.ok) throw new Error(`O calendário respondeu ${r.status} — confirma o endereço secreto iCal.`);
  const text = await r.text();
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("O endereço não devolveu um calendário iCal.");
  cache.set(url, { at: Date.now(), text });
  return text;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405, origin);

  // 1) Só quem tem o módulo "Agenda" (ou a administradora)
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, clientKey(), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const can = await sb.rpc("osteo_can", { p_module: "agenda", p_need: "read" });
  let allowed = !can.error && can.data === true;
  if (can.error) { const adm = await sb.rpc("osteo_is_admin"); allowed = !adm.error && adm.data === true; }
  if (!allowed) return json({ error: "Sem acesso à agenda." }, 403, origin);

  // 2) Intervalo
  let b: { from?: string; to?: string; test?: string };
  try { b = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400, origin); }

  // Teste de um link (Definições → Calendários): só a administradora
  if (b.test) {
    const adm = await sb.rpc("osteo_is_admin");
    if (adm.error || adm.data !== true) return json({ error: "Só a administradora pode testar calendários." }, 403, origin);
    let url = String(b.test);
    if (!/^(https|webcal):\/\//i.test(url)) { const c = (await calendars()).find((x) => x.id === url); if (!c) return json({ error: "Calendário não encontrado." }, 404, origin); url = c.url; }
    try {
      const text = await fetchIcs(normUrl(url));
      const t = new Date(), iso = (d: Date) => d.toISOString().slice(0, 10);
      const evs = eventsBetween(text, iso(t), iso(new Date(t.getTime() + 30 * 86400000)), TZ);
      const name = (text.match(/^X-WR-CALNAME:(.*)$/m) || [])[1]?.trim() || "";
      return json({ ok: true, events: evs.length, name }, 200, origin);
    } catch (e) { return json({ ok: false, error: (e as Error).message }, 200, origin); }
  }
  const from = String(b.from || ""), to = String(b.to || "");
  if (!ISO.test(from) || !ISO.test(to) || to < from) return json({ error: "Datas inválidas." }, 400, origin);
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 62) return json({ error: "No máximo 62 dias de cada vez." }, 400, origin);

  // 3) Calendários
  const cals = await calendars();
  if (!cals.length) return json({ error: "A agenda ainda não tem calendários: junta um em Definições → Calendários da Agenda.", setup: true }, 503, origin);
  try {
    const all = [], failed: string[] = [];
    await Promise.all(cals.map(async (c) => {
      try { for (const e of eventsBetween(await fetchIcs(c.url), from, to, TZ)) all.push({ ...e, cal: c.id }); }
      catch (e) { console.error("osteo-agenda", c.name, (e as Error).message); failed.push(c.name); }
    }));
    if (failed.length === cals.length) throw new Error(`Não foi possível ler ${cals.length > 1 ? "nenhum calendário" : "o calendário"} — confirma o link em Definições → Calendários da Agenda.`);
    all.sort((x, y) => x.start.localeCompare(y.start));
    return json({ events: all, calendars: cals.map(({ url: _u, ...c }) => c), failed, tz: TZ, fetchedAt: new Date().toISOString() }, 200, origin);
  } catch (e) {
    console.error("osteo-agenda", e);
    return json({ error: (e as Error).message || "Não foi possível ler o calendário." }, 502, origin);
  }
});
