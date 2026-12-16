// Supabase Edge Function: osteo-publish-voucher
// Publica (cria ou atualiza) o ficheiro HTML de um vale no repositório do
// GitHub Pages. O token do GitHub fica APENAS aqui, como "secret" do Supabase;
// o browser só envia o pedido com a sessão da administradora.
//
// Secrets necessários (Edge Functions → Secrets):
//   GITHUB_TOKEN    token fine-grained com "Contents: Read and write" só em JCosta/Osteo
// Opcionais:
//   GITHUB_OWNER    (por omissão: JCosta)
//   GITHUB_REPO     (por omissão: Osteo)
//   GITHUB_BRANCH   (por omissão: main)
//   ALLOWED_ORIGIN  (por omissão: https://osteojoana.bistrobit.fyi)

import { createClient } from "jsr:@supabase/supabase-js@2";

const OWNER = Deno.env.get("GITHUB_OWNER") ?? "JCosta";
const REPO = Deno.env.get("GITHUB_REPO") ?? "Osteo";
const BRANCH = Deno.env.get("GITHUB_BRANCH") ?? "main";
const TOKEN = Deno.env.get("GITHUB_TOKEN") ?? "";
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGIN") ?? "https://osteojoana.bistrobit.fyi")
  .split(",").map((s) => s.trim()).filter(Boolean);

// Só é permitido escrever ficheiros de vales, nada mais no repositório.
const PATH_RE = /^Vouchers\/[a-z0-9-]{1,40}\/generated\/[A-Za-z0-9._-]{1,120}\.html$/;
const MAX_BYTES = 6 * 1024 * 1024;

// Chave pública do projeto: as novas (sb_publishable_…) ou a antiga "anon"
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
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405, origin);
  if (!TOKEN) return json({ error: "GITHUB_TOKEN não configurado na Edge Function." }, 500, origin);

  // 1) Só quem tem "Vales: escrita" (ou a administradora)
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, clientKey(), {
    global: { headers: { Authorization: auth } },
  });
  let allowed = false;
  const can = await sb.rpc("osteo_can", { p_module: "vales", p_need: "write" });
  if (!can.error) allowed = can.data === true;
  else { // base de dados ainda sem a migração de permissões
    const adm = await sb.rpc("osteo_is_admin");
    allowed = !adm.error && adm.data === true;
  }
  if (!allowed) return json({ error: "Sem permissão para publicar vales." }, 403, origin);

  // 2) Validar pedido
  let body: { path?: string; content?: string; message?: string };
  try { body = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400, origin); }
  const { path, content, message } = body;
  if (!path || !PATH_RE.test(path) || path.includes("..")) return json({ error: "Caminho não permitido." }, 400, origin);
  if (!content || typeof content !== "string" || content.length > MAX_BYTES * 1.4) {
    return json({ error: "Conteúdo em falta ou demasiado grande." }, 400, origin);
  }

  const api = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${path}`;
  const gh = {
    Authorization: `Bearer ${TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "osteo-publish-voucher",
  };

  // 3) Já existe? (para atualizar em vez de duplicar)
  let sha: string | undefined;
  const check = await fetch(`${api}?ref=${BRANCH}`, { headers: gh });
  if (check.status === 200) sha = (await check.json()).sha;
  else if (check.status !== 404) return json({ error: `GitHub: não consegui verificar o ficheiro (HTTP ${check.status}).` }, 502, origin);

  // 4) Criar / atualizar
  const put = await fetch(api, {
    method: "PUT",
    headers: { ...gh, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: String(message || (sha ? "Atualiza vale" : "Novo vale")).slice(0, 200),
      content,
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!put.ok) {
    const err = await put.json().catch(() => ({}));
    return json({ error: `GitHub: ${err.message ?? "HTTP " + put.status}` }, 502, origin);
  }
  return json({ ok: true, updated: !!sha, path }, 200, origin);
});
