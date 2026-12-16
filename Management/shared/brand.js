/* Barra superior com o logótipo, em todas as páginas da gestão.
 * Junta o menu dos módulos e move para lá o utilizador e o botão "Sair" da página. */
(function () {
  'use strict';
  const me = document.currentScript;
  const hub = (me && me.src ? me.src.replace(/shared\/brand\.js.*$/, '') : '/Management/');
  const path = location.pathname;
  const PAC = ['pacientes', 'pac_anamnese', 'pac_diario', 'pac_avaliacao', 'pac_fotos', 'pac_consent', 'assimetrias'];
  // [rótulo, endereço, ativo?, módulos que dão acesso (null = todos)]
  const LINKS = [
    ['Painel', '', p => /\/Management\/(index\.html)?$/.test(p), null],
    ['Pacientes', 'Pacientes/', p => p.includes('/Pacientes/'), PAC],
    ['Assimetrias Cranianas', 'Assimetrias/', p => p.includes('/Assimetrias/'), ['assimetrias']],
    ['Vales', 'Vouchers/', p => p.includes('/Vouchers/'), ['vales']],
    ['Utilizadores', 'Utilizadores/', p => p.includes('/Utilizadores/'), 'admin'],
    ['Feedback', 'Feedback/', p => p.includes('/Feedback/'), ['feedback']],
  ];
  const M = () => window.MGMT;
  const allowed = mods => {
    const m = M();
    if (!mods || !m || !m.configured) return mods !== 'admin' || !(m && m.configured);
    if (mods === 'admin') return !!(m.access && m.access.admin);
    return m.canAny(mods);
  };
  function build() {
    if (document.querySelector('.brandbar')) return;
    const bar = document.createElement('div');
    bar.className = 'brandbar';
    bar.innerHTML = `<div class="brandbar-in">
      <a class="bb-brand" href="${hub}" aria-label="Painel de gestão">
        <img src="${hub}shared/logo.png" alt="" width="40" height="40">
        <span><b>Joana Teixeira</b><small>Osteopata Pediátrica · Gestão</small></span>
      </a>
      <nav class="bb-nav" aria-label="Módulos">${LINKS.map(([l, h, on], i) => `<a data-i="${i}" href="${hub}${h}"${on(path) ? ' class="on" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
      <div class="bb-right"><span class="bb-ro hidden" title="A tua conta pode ver esta página, mas não alterar">Só leitura</span>
        <button type="button" class="bb-fb" title="Enviar um erro, uma ideia ou uma dúvida à equipa técnica">💬 <span class="lb">Feedback</span></button></div>
    </div>`;
    document.body.prepend(bar);
    document.body.classList.add('has-brandbar');
    const applyAccess = () => {
      bar.querySelectorAll('.bb-nav a').forEach(a => a.classList.toggle('hidden', !allowed(LINKS[a.dataset.i][3])));
      bar.querySelector('.bb-ro').classList.toggle('hidden', !document.documentElement.classList.contains('mgmt-ro') || document.body.classList.contains('mgmt-denied'));
      const m = M(), signed = m && m.configured && m.access;
      bar.querySelector('.bb-fb').classList.toggle('hidden', !signed);
    };
    applyAccess();
    window.addEventListener('mgmt:access', applyAccess);
    new MutationObserver(applyAccess).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    bar.querySelector('.bb-fb').onclick = () => window.MGMT_FEEDBACK && window.MGMT_FEEDBACK.open();
    const fb = document.createElement('script'); fb.src = hub + 'shared/feedback.js'; document.head.appendChild(fb);
    const right = bar.querySelector('.bb-right');
    const user = document.getElementById('top-actions') || document.getElementById('userbar');
    if (user) {
      right.appendChild(user);
      // em ecrãs pequenos os atalhos ficam só com o ícone
      user.querySelectorAll('.ub-link').forEach(a => {
        const m = a.textContent.match(/^(\S+)\s+(.+)$/);
        if (m && !a.querySelector('.lb')) { a.innerHTML = `<span class="ic">${m[1]}</span> <span class="lb">${m[2]}</span>`; a.title = m[2]; }
      });
    }
    // a navegação entre módulos de cada página fica só para ecrãs pequenos
    document.querySelectorAll('nav.view-tabs').forEach(n => { if (/Painel/.test(n.textContent)) n.classList.add('module-nav'); });
  }
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
})();
