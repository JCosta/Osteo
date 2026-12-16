// Supabase Edge Function: osteo-agenda
// Mostra na gestão as marcações da BUK. A BUK sincroniza a agenda com o Google
// Calendar da Joana; esta função lê o ENDEREÇO SECRETO iCal desse calendário
// (nunca chega ao browser) e devolve só os eventos do intervalo pedido, a quem
// tem o módulo "Agenda".
//
// Secrets (Edge Functions → Secrets):
//   GCAL_ICS_URL   endereço secreto no formato iCal (Google Calendar → Definições
//                  do calendário → Integrar calendário). Vários: separar por vírgulas.
//   AGENDA_TZ      opcional, por omissão Europe/Lisbon
//   ALLOWED_ORIGIN opcional, por omissão https://osteojoana.bistrobit.fyi
//
// Pedido: POST { from: "AAAA-MM-DD", to: "AAAA-MM-DD" }  (no máximo 62 dias)
// Resposta: { events: [{ uid, start, end, allDay, title, description, location, cal }], tz, fetchedAt }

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

async function fetchIcs(url: string): Promise<string> {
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
  let b: { from?: string; to?: string };
  try { b = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400, origin); }
  const from = String(b.from || ""), to = String(b.to || "");
  if (!ISO.test(from) || !ISO.test(to) || to < from) return json({ error: "Datas inválidas." }, 400, origin);
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 62) return json({ error: "No máximo 62 dias de cada vez." }, 400, origin);

  // 3) Calendários
  const urls = (Deno.env.get("GCAL_ICS_URL") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!urls.length) return json({ error: "A agenda ainda não está ligada: falta o secret GCAL_ICS_URL no Supabase (ver LEIA-ME → Agenda).", setup: true }, 503, origin);
  try {
    const all = [];
    for (const [i, url] of urls.entries()) {
      for (const e of eventsBetween(await fetchIcs(url), from, to, TZ)) all.push({ ...e, cal: i });
    }
    all.sort((x, y) => x.start.localeCompare(y.start));
    return json({ events: all, tz: TZ, fetchedAt: new Date().toISOString() }, 200, origin);
  } catch (e) {
    console.error("osteo-agenda", e);
    return json({ error: (e as Error).message || "Não foi possível ler o calendário." }, 502, origin);
  }
});
