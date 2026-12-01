/* Sessão comum da área de Gestão (login email + palavra-passe no Supabase).
 * Requer, antes deste ficheiro: supabase-js (UMD) e shared/config.js.
 * Expõe window.MGMT = { sb, configured, hubUrl, session(), requireAdmin(), signIn(), signOut() }.
 */
(function (global) {
  'use strict';
  const cfg = global.MGMT_CONFIG || {};
  const configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && global.supabase);
  // Raiz da área de gestão (…/Management/), calculada a partir deste script
  const script = document.currentScript;
  const hubUrl = new URL('../', script ? script.src : location.href).href;

  const sb = configured
    ? global.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'mgmt-auth' },
      })
    : null;

  // Limpa o antigo token do GitHub que ficava guardado no browser
  try { localStorage.removeItem('voucherGenerator_ghToken'); } catch (e) { /* ignora */ }

  async function session() {
    if (!sb) return null;
    return (await sb.auth.getSession()).data.session;
  }
  let lastAdminError = null;
  async function isAdmin() {
    if (!sb) return false;
    const r = await sb.rpc('osteo_is_admin');
    lastAdminError = r.error ? (r.error.message || String(r.error.code || r.error)) : null;
    if (r.error) console.error('[gestão] osteo_is_admin falhou:', r.error);
    return !r.error && r.data === true;
  }
  function goLogin() {
    const next = location.pathname + location.search + location.hash;
    location.replace(hubUrl + '?next=' + encodeURIComponent(next));
  }
  /** Garante sessão de administradora; caso contrário, envia para o login. */
  async function requireAdmin() {
    if (!sb) return null;
    const s = await session();
    if (!s) { goLogin(); return new Promise(() => {}); }
    if (!(await isAdmin())) { await sb.auth.signOut(); goLogin(); return new Promise(() => {}); }
    return s;
  }
  async function signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    if (!(await isAdmin())) {
      const detail = lastAdminError;
      await sb.auth.signOut();
      throw new Error(detail
        ? 'Não consegui verificar as permissões no Supabase: ' + detail
        : 'Esta conta não tem permissões de administração.');
    }
    return data.session;
  }
  async function signOut() {
    if (sb) await sb.auth.signOut();
    location.href = hubUrl;
  }

  global.MGMT = { sb, configured, hubUrl, session, isAdmin, requireAdmin, signIn, signOut };
})(window);
