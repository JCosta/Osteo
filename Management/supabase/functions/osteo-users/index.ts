// Supabase Edge Function: osteo-users
// Cria contas de acesso, repõe palavras-passe e remove contas — operações que
// precisam da chave de serviço e que, por isso, NUNCA podem correr no browser.
// Só a administradora (tabela osteo_admins) pode chamar esta função.
//
// Não precisa de secrets próprios: SUPABASE_URL e a chave de serviço já existem
// em todas as Edge Functions. Opcional: ALLOWED_ORIGIN (por omissão o site).
//
// Pedidos (POST JSON):
//   { action: "list" }                                   → últimas entradas de cada conta
//   { action: "create", email, display_name, role_id, password }
//   { action: "password", user_id, password }
//   { action: "update", user_id, email?, display_name? }   → corrige email de acesso e/ou nome
//   { action: "delete", user_id }

import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGIN") ?? "https://osteojoana.bistrobit.fyi")
  .split(",").map((s) => s.trim()).filter(Boolean);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clientKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const first = keys.default ?? Object.values(keys)[0];
    if (first) return String(first);
  } catch { /* ignora */ }
  return Deno.env.get("SUPABASE_ANON_KEY") ?? "";
}
// Chave de serviço: primeiro a clássica (JWT "service_role", sempre disponível nas Edge
// Functions); as chaves novas "sb_secret_…" só se a clássica não existir. Com algumas
// versões da biblioteca a chave nova não é reconhecida ao gravar na base de dados e o
// pedido passa como anónimo ("permission denied").
function serviceKey(): string {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const first = keys.default ?? Object.values(keys)[0];
    if (first) return String(first);
  } catch { /* ignora */ }
  return "";
}
function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });
}
const pwOk = (p: unknown) => typeof p === "string" && p.length >= 10 && p.length <= 72;

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405, origin);

  // 1) Só a administradora
  const url = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(url, clientKey(), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: me } = await user.auth.getUser();
  const { data: isAdmin, error: adminErr } = await user.rpc("osteo_is_admin");
  if (!me?.user || adminErr || isAdmin !== true) return json({ error: "Só a administradora gere utilizadores." }, 403, origin);

  const sk = serviceKey();
  if (!sk) return json({ error: "A função não encontrou a chave de serviço do Supabase.", stage: "configuração" }, 500, origin);
  const admin = createClient(url, sk, { auth: { persistSession: false, autoRefreshToken: false } });
  let stage = "início";
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400, origin); }

  // contas de administradora não se alteram por aqui (evita ficar sem acesso)
  const isAdminId = async (id: string) =>
    !!(await admin.from("osteo_admins").select("user_id").eq("user_id", id).maybeSingle()).data;

  try {
    switch (b.action) {
      case "ping": {   // diagnóstico: a chave de serviço consegue ler e gravar?
        stage = "ler utilizadores";
        const r = await admin.from("osteo_members").select("user_id", { count: "exact", head: true });
        if (r.error) throw r.error;
        stage = "ler contas";
        const u = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
        if (u.error) throw u.error;
        return json({ ok: true, members: r.count ?? 0, key: sk.startsWith("sb_") ? "nova" : "clássica" }, 200, origin);
      }
      case "list": {
        const { data: members } = await admin.from("osteo_members").select("user_id");
        const out: Record<string, { last_sign_in_at: string | null; confirmed: boolean }> = {};
        for (const m of members ?? []) {
          const { data } = await admin.auth.admin.getUserById(m.user_id);
          if (data?.user) out[m.user_id] = { last_sign_in_at: data.user.last_sign_in_at ?? null, confirmed: !!data.user.email_confirmed_at };
        }
        return json({ users: out }, 200, origin);
      }
      case "create": {
        const email = String(b.email ?? "").trim().toLowerCase();
        const name = String(b.display_name ?? "").trim().slice(0, 80) || null;
        const role = b.role_id ? String(b.role_id) : null;
        if (!EMAIL_RE.test(email)) return json({ error: "Email inválido." }, 400, origin);
        if (role && !UUID_RE.test(role)) return json({ error: "Perfil inválido." }, 400, origin);
        if (!pwOk(b.password)) return json({ error: "A palavra-passe provisória tem de ter pelo menos 10 caracteres." }, 400, origin);
        let uid: string | null = null;
        stage = "criar a conta";
        const c = await admin.auth.admin.createUser({ email, password: String(b.password), email_confirm: true });
        if (c.error) {
          // a conta já existe no projeto (ex.: criada noutro sítio): reaproveita-a
          if (!/already|registered|exists/i.test(c.error.message)) throw c.error;
          for (let page = 1; page <= 20 && !uid; page++) {
            const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
            const f = data?.users.find((u) => (u.email ?? "").toLowerCase() === email);
            if (f) uid = f.id;
            if (!data || data.users.length < 200) break;
          }
          if (!uid) throw c.error;
          stage = "verificar a conta existente";
          if (await isAdminId(uid)) return json({ error: "Essa conta já é de administradora." }, 400, origin);
        } else uid = c.data.user.id;
        stage = "dar o acesso (osteo_members)";
        const { error } = await admin.from("osteo_members").upsert({ user_id: uid, email, display_name: name, role_id: role, active: true });
        if (error) throw error;
        return json({ user_id: uid, existed: !!c.error }, 200, origin);
      }
      case "update": {
        const id = String(b.user_id ?? "");
        if (!UUID_RE.test(id)) return json({ error: "Utilizador inválido." }, 400, origin);
        if (await isAdminId(id)) return json({ error: "Os dados da administradora mudam-se no Supabase." }, 400, origin);
        const patch: Record<string, unknown> = {};
        if (b.display_name !== undefined) patch.display_name = String(b.display_name ?? "").trim().slice(0, 80) || null;
        if (b.email !== undefined) {
          const email = String(b.email ?? "").trim().toLowerCase();
          if (!EMAIL_RE.test(email)) return json({ error: "Email inválido." }, 400, origin);
          stage = "mudar o email de acesso";
          const cur = await admin.auth.admin.getUserById(id);
          if (cur.error) throw cur.error;
          if ((cur.data.user?.email ?? "").toLowerCase() !== email) {
            const u = await admin.auth.admin.updateUserById(id, { email, email_confirm: true });
            if (u.error) throw /already|registered|exists/i.test(u.error.message) ? new Error("Já existe outra conta com esse email.") : u.error;
          }
          patch.email = email;
        }
        stage = "atualizar os dados (osteo_members)";
        if (Object.keys(patch).length) {
          const { error } = await admin.from("osteo_members").update(patch).eq("user_id", id);
          if (error) throw error;
        }
        return json({ ok: true }, 200, origin);
      }
      case "password": {
        const id = String(b.user_id ?? "");
        if (!UUID_RE.test(id)) return json({ error: "Utilizador inválido." }, 400, origin);
        if (await isAdminId(id)) return json({ error: "A palavra-passe da administradora muda-se no Supabase." }, 400, origin);
        if (!pwOk(b.password)) return json({ error: "A palavra-passe tem de ter pelo menos 10 caracteres." }, 400, origin);
        const { error } = await admin.auth.admin.updateUserById(id, { password: String(b.password) });
        if (error) throw error;
        return json({ ok: true }, 200, origin);
      }
      case "delete": {
        const id = String(b.user_id ?? "");
        if (!UUID_RE.test(id)) return json({ error: "Utilizador inválido." }, 400, origin);
        if (id === me.user.id || await isAdminId(id)) return json({ error: "Não é possível apagar uma conta de administradora." }, 400, origin);
        const { error } = await admin.auth.admin.deleteUser(id);   // apaga também a linha em osteo_members
        if (error) throw error;
        return json({ ok: true }, 200, origin);
      }
      default:
        return json({ error: "Ação desconhecida." }, 400, origin);
    }
  } catch (e) {
    const err = e as { message?: string; code?: string };
    console.error("osteo-users", b.action, stage, err);
    return json({ error: err.message || "Erro inesperado.", code: err.code ?? null, stage }, 500, origin);
  }
});
