/* Sessão comum da área de Gestão (login email + palavra-passe no Supabase).
 * Requer, antes deste ficheiro: supabase-js (UMD) e shared/config.js.
 * Expõe window.MGMT = { sb, configured, hubUrl, session(), requireAdmin(), requireModule(), can(), signIn(), signOut() }.
 *
 * Permissões: cada utilizador tem, por módulo, "none" | "read" | "write" (ver
 * supabase/migracoes/2026-12-16-utilizadores-permissoes.sql). A base de dados é que
 * decide (RLS); aqui só se adapta o ecrã — esconder menus e botões que não servem.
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
  const ACCESS_KEY = 'mgmt-access';

  // Módulos com permissão própria (a mesma lista que osteo_modules() na base de dados)
  const MODULES = [
    { key: 'lembretes',     group: 'Painel',      label: 'Lembretes' },
    { key: 'pacientes',     group: 'Pacientes',   label: 'Lista e identificação', hint: 'nome, contactos, alertas, notas internas e alta' },
    { key: 'pac_anamnese',  group: 'Pacientes',   label: 'Anamnese' },
    { key: 'pac_diario',    group: 'Pacientes',   label: 'Diário clínico', hint: 'sessões, revisões e resumos para os pais' },
    { key: 'pac_avaliacao', group: 'Pacientes',   label: 'Avaliação' },
    { key: 'pac_fotos',     group: 'Pacientes',   label: 'Fotos' },
    { key: 'pac_consent',   group: 'Pacientes',   label: 'Consentimentos' },
    { key: 'assimetrias',   group: 'Assimetrias Cranianas', label: 'Medições e relatórios' },
    { key: 'vales',         group: 'Vales',       label: 'Gestão, gerador e configuração' },
    { key: 'definicoes',    group: 'Definições',  label: 'Perfil, contactos e modelos de texto', hint: 'todos podem usar os modelos e contactos; isto é para os alterar' },
    { key: 'agenda',        group: 'Agenda',      label: 'Marcações (BUK)', readOnly: true, hint: 'ver a agenda da clínica; as marcações gerem-se na BUK' },
    { key: 'auditoria',     group: 'Auditoria',   label: 'Registo de alterações', readOnly: true },
    { key: 'partilha',      group: 'Pacientes',   label: 'Partilhar fichas de pacientes', yesNo: true, hint: 'dar acesso a uma ficha sua a outra pessoa (só ver ou editar); sem isto, pode pedir à administradora' },
    { key: 'feedback',      group: 'Feedback',    label: 'Ver e tratar o feedback de todos', hint: 'todos podem enviar feedback e ver o seu; isto é para a equipa técnica' },
  ];
  const RANK = { none: 0, read: 1, write: 2 };
  let ACCESS = null;   // { member, admin, name, role, perms: { modulo: nível } }
  try { ACCESS = JSON.parse(localStorage.getItem(ACCESS_KEY) || 'null'); } catch (e) { ACCESS = null; }
  const FULL = () => Object.fromEntries(MODULES.map(m => [m.key, m.readOnly ? 'read' : 'write']));
  /** Nível neste módulo: 'none' | 'read' | 'write'. */
  function perm(mod) {
    if (!configured) return 'write';            // modo demonstração
    if (!ACCESS) return 'none';
    if (ACCESS.admin) return mod === 'auditoria' || mod === 'agenda' ? 'read' : 'write';
    return (ACCESS.perms && ACCESS.perms[mod]) || 'none';
  }
  const can = (mod, need) => RANK[perm(mod)] >= RANK[need || 'read'];
  /** Dados de exemplo (scripts supabase/exemplo-*.sql) usam ids reservados com este prefixo. */
  const EXAMPLE_PREFIX = '00000000-0000-4000-8000-';
  const isExample = id => String(id || '').startsWith(EXAMPLE_PREFIX);
  /** Filtro de exemplos ('sem' | 'so' | 'com'), lembrado neste dispositivo; por omissão escondidos. */
  const exampleMode = (key, set) => {
    const k = 'mgmt-ex-' + key;
    try { if (set !== undefined) localStorage.setItem(k, set); return localStorage.getItem(k) || 'sem'; } catch (e) { return set || 'sem'; }
  };
  const exampleFilter = mode => (mode === 'so' ? (id => isExample(id)) : mode === 'com' ? (() => true) : (id => !isExample(id)));
  const canAny = (mods, need) => mods.some(m => can(m, need));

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
  /** Confirma no servidor quem é e o que pode fazer; sem rede, usa a última resposta guardada neste dispositivo. */
  async function loadAccess(s) {
    if (!sb) return null;
    const uid = s && s.user && s.user.id;
    let r;
    try { r = await sb.rpc('osteo_my_access'); } catch (e) { r = { error: e }; }
    if (r.error && !netErr(r.error) && /osteo_my_access|function|schema cache|PGRST202/i.test(String(r.error.message || r.error.code || ''))) {
      // base de dados ainda sem a migração de permissões: só existe a administradora
      let a; try { a = await sb.rpc('osteo_is_admin'); } catch (e) { a = { error: e }; }
      r = a.error ? a : { data: { member: a.data === true, admin: a.data === true, perms: a.data === true ? FULL() : {} } };
    }
    if (!r.error) {
      ACCESS = r.data && r.data.member ? Object.assign({ uid }, r.data) : null;
      try {
        if (ACCESS) { localStorage.setItem(ACCESS_KEY, JSON.stringify(ACCESS)); localStorage.setItem(ADMIN_KEY, uid); }
        else { localStorage.removeItem(ACCESS_KEY); localStorage.removeItem(ADMIN_KEY); }
      } catch (e) { /* ignora */ }
      global.dispatchEvent(new Event('mgmt:access'));
      return ACCESS;
    }
    if (netErr(r.error) && uid) {
      try { const c = JSON.parse(localStorage.getItem(ACCESS_KEY) || 'null'); ACCESS = c && c.uid === uid ? c : (localStorage.getItem(ADMIN_KEY) === uid ? { uid, member: true, admin: true, perms: FULL() } : null); } catch (e) { ACCESS = null; }
      return ACCESS;
    }
    ACCESS = null;
    return null;
  }
  /** Pode entrar na gestão (administradora ou utilizador ativo). Nome antigo mantido. */
  async function isAdmin(s) { return !!(await loadAccess(s)); }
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
    if (!(await isAdmin(data.session))) { await sb.auth.signOut(); throw new Error('Esta conta não tem acesso à área de gestão (ou foi desativada).'); }
    registerSW();
    return data.session;
  }
  async function signOut() {
    const pend = global.OFF ? global.OFF.pending() : 0;
    if (pend && !confirm(`Há ${pend} alteração(ões) guardada(s) neste dispositivo que ainda não foram enviadas. Se saíres, ficam à espera até voltares a entrar neste browser. Sair na mesma?`)) return;
    try { localStorage.removeItem(ADMIN_KEY); localStorage.removeItem(ACCESS_KEY); } catch (e) { /* ignora */ }
    if (sb) await sb.auth.signOut().catch(() => {});
    location.href = hubUrl;
  }

  /** Mensagem de página inteira quando falta acesso a um módulo. */
  function denyPage(label) {
    const show = () => {
      document.body.classList.add('mgmt-denied');
      const box = document.createElement('div');
      box.className = 'mgmt-deny';
      box.innerHTML = `<b>Sem acesso</b><p>A tua conta não tem acesso a <i></i>. Se precisares, pede à administradora.</p><a href="${hubUrl}">← Voltar ao painel</a>`;
      box.querySelector('i').textContent = label;
      document.body.appendChild(box);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }
  /** Garante sessão E pelo menos leitura num dos módulos indicados; senão mostra "Sem acesso". */
  async function requireModule(mods, label, need) {
    const list = Array.isArray(mods) ? mods : [mods];
    const s = await requireAdmin();
    if (!configured) return s;
    if (!canAny(list, need || 'read')) { denyPage(label || list.join(', ')); return new Promise(() => {}); }
    document.documentElement.classList.toggle('mgmt-ro', !canAny(list, 'write'));
    return s;
  }
  /** Traduz a recusa da base de dados (RLS) numa frase compreensível. */
  function friendly(e) {
    const m = String((e && (e.message || e.error_description)) || e || '');
    if (/row-level security|permission denied|42501|violates row-level/i.test(m)) return 'Sem permissão para esta alteração — a tua conta só tem acesso de leitura aqui. Pede à administradora se precisares.';
    return m;
  }

  global.MGMT = {
    sb, configured, hubUrl, session, isAdmin, requireAdmin, requireModule, signIn, signOut,
    MODULES, perm, can, canAny, friendly, isExample, exampleMode, exampleFilter,
    get access() { return ACCESS; },
  };
})(window);
