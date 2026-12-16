/* Botão "Colunas ▾": escolher que colunas extra aparecem numa lista em tabela.
 * MGMT_COLS.picker(host, 'pacientes', COLS, onChange) — COLS = [{ k, label, def, group }].
 * A escolha fica lembrada neste dispositivo (localStorage "mgmt-cols-<chave>"). */
(function (global) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function load(key, cols) {
    try {
      const s = JSON.parse(localStorage.getItem('mgmt-cols-' + key) || 'null');
      if (Array.isArray(s)) return s.filter(k => cols.some(c => c.k === k));
    } catch (e) { /* ignora */ }
    return cols.filter(c => c.def).map(c => c.k);
  }
  function save(key, on) { try { localStorage.setItem('mgmt-cols-' + key, JSON.stringify(on)); } catch (e) { /* ignora */ } }

  function picker(host, key, cols, onChange) {
    let on = load(key, cols), open = false;
    const draw = () => {
      let g = null;
      host.innerHTML = `<div class="colpick"><button type="button" class="colpick-b" aria-haspopup="true" aria-expanded="${open}">Colunas <span class="n">${on.length}</span> ▾</button>
        <div class="colpick-m ${open ? '' : 'hidden'}" role="menu" aria-label="Escolher colunas">
          ${cols.map(c => { const h = c.group && c.group !== g ? `<div class="g">${esc(g = c.group)}</div>` : ''; return h + `<label role="menuitemcheckbox" aria-checked="${on.includes(c.k)}"><input type="checkbox" value="${esc(c.k)}" ${on.includes(c.k) ? 'checked' : ''}> ${esc(c.label)}</label>`; }).join('')}
          <button type="button" class="colpick-r">↺ Repor colunas habituais</button></div></div>`;
      const b = host.querySelector('.colpick-b');
      b.onclick = e => { e.stopPropagation(); open = !open; draw(); if (open) { const i = host.querySelector('.colpick-m input'); if (i) i.focus(); } };
      host.querySelectorAll('.colpick-m input').forEach(i => i.onchange = () => {
        on = cols.filter(c => c.k === i.value ? i.checked : on.includes(c.k)).map(c => c.k);
        save(key, on); onChange(on); draw(); open = true; host.querySelector(`.colpick-m input[value="${CSS.escape(i.value)}"]`).focus();
      });
      host.querySelector('.colpick-r').onclick = () => { on = cols.filter(c => c.def).map(c => c.k); save(key, on); onChange(on); draw(); };
      host.querySelector('.colpick-m').onclick = e => e.stopPropagation();
    };
    document.addEventListener('click', () => { if (open) { open = false; draw(); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { open = false; draw(); host.querySelector('.colpick-b').focus(); } });
    draw();
    return { get: () => on.slice() };
  }
  global.MGMT_COLS = { picker, load };
})(window);
