/* Barra de topo (logótipo, Feedback, utilizador, Sair) e MENU LATERAL com todas as
 * áreas da gestão, em todas as páginas.
 * - Computador: menu fixo à esquerda; "Recolher" deixa só os ícones (fica lembrado).
 * - Telemóvel/tablet (< 1024 px): o menu abre como gaveta no botão ☰ da barra de topo.
 * - Cada pessoa só vê as entradas a que tem acesso (ver shared/auth.js). */
(function () {
  'use strict';
  const me = document.currentScript;
  const hub = (me && me.src ? me.src.replace(/shared\/brand\.js.*$/, '') : '/Management/');
  const path = location.pathname;
  const COLLAPSE_KEY = 'mgmt-nav-collapsed';
  const PAC = ['pacientes', 'pac_anamnese', 'pac_diario', 'pac_avaliacao', 'pac_fotos', 'pac_consent', 'assimetrias'];

  // ícones de traço simples (24×24)
  const I = {
    painel: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z"/>',
    pacientes: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.6 14.2c2.4-.3 4.3 1.3 4.9 4.3"/>',
    assim: '<ellipse cx="12" cy="12.5" rx="7" ry="8"/><path d="M12 4.5v16M5.5 9.5c2 1 4 1.3 6.5 1.3"/>',
    agenda: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    vales: '<rect x="3" y="8" width="18" height="12" rx="1.5"/><path d="M3 12h18M12 8v12M12 8c-1.5-3-5-3.5-5-1.2C7 8 9.5 8 12 8zm0 0c1.5-3 5-3.5 5-1.2C17 8 14.5 8 12 8z"/>',
    defin: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    audit: '<path d="M12 3l7 3v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
    users: '<circle cx="10" cy="8" r="3.5"/><path d="M3 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6"/><path d="M16 11.5l1.6 1.6 3.2-3.2"/>',
    feedback: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
    passa: '<path d="M3 7.5h11a3 3 0 013 3v0a3 3 0 01-3 3H8l-3 3v-3.2"/><path d="M17 9.5h1.5a2.5 2.5 0 012.5 2.5v0a2.5 2.5 0 01-2.5 2.5H18v2.5l-2.5-2.5"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
    chev: '<path d="M15 6l-6 6 6 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  };
  const svg = (k, cls) => `<svg class="${cls || 'ic'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;

  // [grupo, rótulo, endereço, ícone, ativo?, módulos que dão acesso (null = todos; 'admin'), externo?]
  const LINKS = [
    ['', 'Painel', '', 'painel', p => /\/Management\/(index\.html)?$/.test(p), null],
    ['Clínica', 'Pacientes', 'Pacientes/', 'pacientes', p => p.includes('/Pacientes/'), PAC],
    ['Clínica', 'Assimetrias Cranianas', 'Assimetrias/', 'assim', p => p.includes('/Assimetrias/'), ['assimetrias']],
    ['Clínica', 'Notas Clínicas', 'NotasClinicas/', 'passa', p => p.includes('/NotasClinicas/') || p.includes('/PassaPalavra/'), null],
    ['Clínica', 'Agendamentos', 'https://buk.pt/joanateixeiraosteopata', 'agenda', () => false, null, true],
    ['Negócio', 'Vales', 'Vouchers/', 'vales', p => p.includes('/Vouchers/'), ['vales']],
    ['Administração', 'Definições', 'Definicoes/', 'defin', p => p.includes('/Definicoes/'), ['definicoes']],
    ['Administração', 'Utilizadores', 'Utilizadores/', 'users', p => p.includes('/Utilizadores/'), 'admin'],
    ['Administração', 'Auditoria', 'Auditoria/', 'audit', p => p.includes('/Auditoria/'), ['auditoria']],
    ['Administração', 'Feedback', 'Feedback/', 'feedback', p => p.includes('/Feedback/'), null],
  ];
  const M = () => window.MGMT;
  const allowed = mods => {
    const m = M();
    if (!m || !m.configured) return mods !== 'admin';          // modo demonstração
    if (!mods) return true;
    if (mods === 'admin') return !!(m.access && m.access.admin);
    return m.canAny(mods);
  };
  const signedIn = () => { const m = M(); return !m || !m.configured || !!m.access; };
  let collapsed = false;
  try { collapsed = localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { /* ignora */ }

  function build() {
    if (document.querySelector('.brandbar')) return;
    const html = document.documentElement;
    // ---- barra de topo
    const bar = document.createElement('div');
    bar.className = 'brandbar';
    bar.innerHTML = `<div class="brandbar-in">
      <button type="button" class="bb-menu" aria-label="Abrir menu" aria-expanded="false" aria-controls="sidenav">${svg('menu')}</button>
      <a class="bb-brand" href="${hub}" aria-label="Painel de gestão">
        <img src="${hub}shared/logo.png" alt="" width="40" height="40">
        <span><b>Joana Teixeira</b><small>Osteopata Pediátrica · Gestão</small></span>
      </a>
      <div class="bb-right"><span class="bb-ro hidden" title="A tua conta pode ver esta página, mas não alterar">Só leitura</span>
        <button type="button" class="bb-fb" title="Enviar um erro, uma ideia ou uma dúvida à equipa técnica">💬 <span class="lb">Feedback</span></button></div>
    </div>`;
    // ---- menu lateral
    const nav = document.createElement('nav');
    nav.className = 'sidenav'; nav.id = 'sidenav'; nav.setAttribute('aria-label', 'Menu principal');
    let g = null, items = '';
    LINKS.forEach(([grp, label, href, ic, on, , ext], i) => {
      if (grp !== g) { g = grp; if (grp) items += `<div class="sn-g">${grp}</div>`; }
      const url = ext ? href : hub + href, act = on(path);
      items += `<a class="sn-a${act ? ' on' : ''}" data-i="${i}" href="${url}"${act ? ' aria-current="page"' : ''}${ext ? ' target="_blank" rel="noopener"' : ''} title="${label}">${svg(ic)}<span class="sn-l">${label}</span>${ext ? svg('ext', 'sn-ext') : ''}</a>`;
    });
    nav.innerHTML = `<div class="sn-head"><img src="${hub}shared/logo.png" alt=""><span><b>Joana Teixeira</b><small>Osteopata Pediátrica</small></span></div>
      <div class="sn-scroll">${items}</div>
      <button type="button" class="sn-collapse">${svg('chev')}<span class="sn-l">Recolher</span></button>`;
    const scrim = document.createElement('div'); scrim.className = 'sn-scrim';
    document.body.prepend(scrim); document.body.prepend(nav); document.body.prepend(bar);
    document.body.classList.add('has-brandbar');
    html.classList.toggle('sn-collapsed', collapsed);

    // ---- abrir/fechar (gaveta) e recolher (computador)
    const menuBtn = bar.querySelector('.bb-menu');
    const setOpen = open => {
      html.classList.toggle('sn-open', open); menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
      if (open) { const a = nav.querySelector('.sn-a.on:not(.hidden)') || nav.querySelector('.sn-a:not(.hidden)'); if (a) a.focus(); }
    };
    menuBtn.onclick = () => setOpen(!html.classList.contains('sn-open'));
    scrim.onclick = () => setOpen(false);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && html.classList.contains('sn-open')) { setOpen(false); menuBtn.focus(); } });
    nav.querySelectorAll('.sn-a').forEach(a => a.addEventListener('click', () => setOpen(false)));
    const colBtn = nav.querySelector('.sn-collapse');
    const syncCol = () => { colBtn.setAttribute('aria-label', collapsed ? 'Expandir menu' : 'Recolher menu'); colBtn.title = collapsed ? 'Expandir menu' : 'Recolher menu'; colBtn.querySelector('.sn-l').textContent = collapsed ? 'Expandir' : 'Recolher'; colBtn.setAttribute('aria-expanded', String(!collapsed)); };
    colBtn.onclick = () => { collapsed = !collapsed; html.classList.toggle('sn-collapsed', collapsed); try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (e) { /* ignora */ } syncCol(); };
    syncCol();

    // ---- permissões: só aparece o que a pessoa pode abrir
    const applyAccess = () => {
      const show = signedIn() && !document.querySelector('#login:not(.hidden)');
      document.body.classList.toggle('has-sidenav', show);
      nav.querySelectorAll('.sn-a').forEach(a => a.classList.toggle('hidden', !allowed(LINKS[a.dataset.i][5])));
      nav.querySelectorAll('.sn-g').forEach(h => {      // grupo sem entradas visíveis desaparece
        let n = h.nextElementSibling, any = false;
        while (n && !n.classList.contains('sn-g')) { if (!n.classList.contains('hidden')) any = true; n = n.nextElementSibling; }
        h.classList.toggle('hidden', !any);
      });
      bar.querySelector('.bb-ro').classList.toggle('hidden', !html.classList.contains('mgmt-ro') || document.body.classList.contains('mgmt-denied'));
      const m = M();
      bar.querySelector('.bb-fb').classList.toggle('hidden', !(m && m.configured && m.access));
    };
    applyAccess();
    window.addEventListener('mgmt:access', applyAccess);
    new MutationObserver(applyAccess).observe(html, { attributes: true, attributeFilter: ['class'] });
    const login = document.getElementById('login');
    if (login) new MutationObserver(applyAccess).observe(login, { attributes: true, attributeFilter: ['class'] });

    // notas clínicas por ler: número no menu
    const ppLink = [...nav.querySelectorAll('.sn-a')].find(a => LINKS[a.dataset.i][2] === 'NotasClinicas/');
    let ppBusy = false;
    const ppCount = async () => {
      const m = M(); if (!ppLink || ppBusy || !m || !m.configured || !m.access || !m.access.uid || !navigator.onLine) return;
      ppBusy = true;
      try {
        // notas recebidas por ler + respostas novas às notas que enviei
        const [r, s] = await Promise.all([
          m.sb.from('osteo_referrals').select('id', { count: 'exact', head: true }).eq('to_user', m.access.uid).is('read_at', null),
          m.sb.from('osteo_referrals').select('id', { count: 'exact', head: true }).eq('from_user', m.access.uid).not('reply', 'is', null).is('from_seen_at', null),
        ]);
        const n = (r.error ? 0 : (r.count || 0)) + (s.error ? 0 : (s.count || 0));
        let b = ppLink.querySelector('.sn-badge');
        if (n && !b) { b = document.createElement('span'); b.className = 'sn-badge'; ppLink.appendChild(b); }
        if (b) { b.textContent = n > 9 ? '9+' : n; b.classList.toggle('hidden', !n); }
        ppLink.title = n ? `Notas Clínicas — ${n} por ler (notas recebidas e respostas)` : 'Notas Clínicas';
      } catch (e) { /* sem contagem */ } finally { ppBusy = false; }
    };
    // pedidos de partilha pendentes (só para a administradora): número em Utilizadores
    const usLink = [...nav.querySelectorAll('.sn-a')].find(a => LINKS[a.dataset.i][2] === 'Utilizadores/');
    const reqCount = async () => {
      const m = M(); if (!usLink || !m || !m.configured || !m.access || !m.access.admin || !navigator.onLine) return;
      try {
        const r = await m.sb.from('osteo_share_requests').select('id', { count: 'exact', head: true }).eq('status', 'pendente');
        const n = r.error ? 0 : (r.count || 0);
        let b = usLink.querySelector('.sn-badge');
        if (n && !b) { b = document.createElement('span'); b.className = 'sn-badge'; usLink.appendChild(b); }
        if (b) { b.textContent = n > 9 ? '9+' : n; b.classList.toggle('hidden', !n); }
        usLink.title = n ? `Utilizadores — ${n} pedido(s) de partilha` : 'Utilizadores';
      } catch (e) { /* sem contagem */ }
    };
    const both = () => { ppCount(); reqCount(); };
    window.addEventListener('mgmt:access', both); window.addEventListener('mgmt:pp', both); window.addEventListener('online', both);
    setTimeout(reqCount, 700); setInterval(reqCount, 120000);
    setTimeout(ppCount, 600); setInterval(ppCount, 120000);
    bar.querySelector('.bb-fb').onclick = () => window.MGMT_FEEDBACK && window.MGMT_FEEDBACK.open();
    const fb = document.createElement('script'); fb.src = hub + 'shared/feedback.js'; document.head.appendChild(fb);

    // utilizador e "Sair" da página passam para a barra de topo (os atalhos ficam no menu lateral)
    const user = document.getElementById('top-actions') || document.getElementById('userbar');
    if (user) bar.querySelector('.bb-right').appendChild(user);
    // a navegação entre módulos que cada página tinha deixa de ser precisa
    document.querySelectorAll('nav.view-tabs').forEach(n => { if (/Painel/.test(n.textContent)) n.classList.add('module-nav'); });
  }
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
})();
