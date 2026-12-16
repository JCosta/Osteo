/* Barra superior com o logótipo, em todas as páginas da gestão.
 * Junta o menu dos módulos e move para lá o utilizador e o botão "Sair" da página. */
(function () {
  'use strict';
  const me = document.currentScript;
  const hub = (me && me.src ? me.src.replace(/shared\/brand\.js.*$/, '') : '/Management/');
  const path = location.pathname;
  const LINKS = [
    ['Painel', '', p => /\/Management\/(index\.html)?$/.test(p)],
    ['Pacientes', 'Pacientes/', p => p.includes('/Pacientes/')],
    ['Assimetrias Cranianas', 'Assimetrias/', p => p.includes('/Assimetrias/')],
    ['Vales', 'Vouchers/', p => p.includes('/Vouchers/')],
  ];
  function build() {
    if (document.querySelector('.brandbar')) return;
    const bar = document.createElement('div');
    bar.className = 'brandbar';
    bar.innerHTML = `<div class="brandbar-in">
      <a class="bb-brand" href="${hub}" aria-label="Painel de gestão">
        <img src="${hub}shared/logo.png" alt="" width="40" height="40">
        <span><b>Joana Teixeira</b><small>Osteopata Pediátrica · Gestão</small></span>
      </a>
      <nav class="bb-nav" aria-label="Módulos">${LINKS.map(([l, h, on]) => `<a href="${hub}${h}"${on(path) ? ' class="on" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
      <div class="bb-right"></div>
    </div>`;
    document.body.prepend(bar);
    document.body.classList.add('has-brandbar');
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
