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

  // Wi-Fi instável: um pedido pendurado passa a erro de rede (e a gravação fica na fila do dispositivo)
  function fetchWithTimeout(input, init) {
    const url = String(input && input.url || input);
    const ms = /\/storage\/v1\/object\//.test(url) ? 90000 : 20000;
    if (init && init.signal) return fetch(input, init);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    return fetch(input, Object.assign({}, init, { signal: ctl.signal })).finally(() => clearTimeout(t));
  }
  const sb = configured
    ? global.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'mgmt-auth' },
        global: { fetch: fetchWithTimeout },
      })
    : null;
  const NET_RE = /failed to fetch|networkerror|load failed|network request failed|fetch failed|abort|timeout/i;
  const netErr = e => !navigator.onLine || !!(e && NET_RE.test(String(e.message || e)));
  const ADMIN_KEY = 'mgmt-admin-ok';

  // Limpa o antigo token do GitHub que ficava guardado no browser
  try { localStorage.removeItem('voucherGenerator_ghToken'); } catch (e) { /* ignora */ }

  /** Sessão guardada; sem rede (token por renovar) usa a que está no dispositivo. */
  async function session() {
    if (!sb) return null;
    let r;
    try { r = await sb.auth.getSession(); } catch (e) { r = { data: { session: null }, error: e }; }
    if (r.data && r.data.session) return r.data.session;
    if (!navigator.onLine || netErr(r.error)) {
      try { const raw = JSON.parse(localStorage.getItem('mgmt-auth') || 'null'); if (raw && raw.user) return Object.assign({ offline: true }, raw); } catch (e) { /* ignora */ }
    }
    return null;
  }
  /** Confirma no servidor; sem rede, aceita a última confirmação feita neste dispositivo. */
  async function isAdmin(s) {
    if (!sb) return false;
    const uid = s && s.user && s.user.id;
    let r;
    try { r = await sb.rpc('osteo_is_admin'); } catch (e) { r = { error: e }; }
    if (!r.error) {
      try { r.data === true && uid ? localStorage.setItem(ADMIN_KEY, uid) : localStorage.removeItem(ADMIN_KEY); } catch (e) { /* ignora */ }
      return r.data === true;
    }
    if (netErr(r.error) && uid) { try { return localStorage.getItem(ADMIN_KEY) === uid; } catch (e) { return false; } }
    return false;
  }
  function registerSW() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    navigator.serviceWorker.register(hubUrl + 'sw.js', { scope: hubUrl }).catch(() => {});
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
    if (!(await isAdmin(s))) { if (navigator.onLine) await sb.auth.signOut(); goLogin(); return new Promise(() => {}); }
    registerSW();
    return s;
  }
  async function signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    if (!(await isAdmin(data.session))) { await sb.auth.signOut(); throw new Error('Esta conta não tem permissões de administração.'); }
    registerSW();
    return data.session;
  }
  async function signOut() {
    const pend = global.OFF ? global.OFF.pending() : 0;
    if (pend && !confirm(`Há ${pend} alteração(ões) guardada(s) neste dispositivo que ainda não foram enviadas. Se saíres, ficam à espera até voltares a entrar neste browser. Sair na mesma?`)) return;
    try { localStorage.removeItem(ADMIN_KEY); } catch (e) { /* ignora */ }
    if (sb) await sb.auth.signOut().catch(() => {});
    location.href = hubUrl;
  }

  global.MGMT = { sb, configured, hubUrl, session, isAdmin, requireAdmin, signIn, signOut };
})(window);
