/* Modelos de texto reutilizáveis (tabela osteo_templates).
 * Uso: MGMT_TPL.attach(textarea, 'pais' | 'profissional' | 'sessao' | 'geral')
 * Acrescenta um botão "📋 Modelos" por cima do campo: inserir um modelo no
 * cursor ou guardar o texto atual como novo modelo.
 */
(function (global) {
  'use strict';
  const CATS = { pais: 'Para os pais', profissional: 'Para profissionais', sessao: 'Sessões', geral: 'Geral' };
  let cache = null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const css = `
  .tpl-bar{ display:flex; justify-content:flex-end; margin:-.15rem 0 .25rem; }
  .tpl-btn{ background:none; border:1px solid #B9CDCB; border-radius:999px; padding:.18rem .65rem; font-size:.7rem; cursor:pointer; color:#33452F; font-family:inherit; }
  .tpl-btn:hover{ background:#EEF3EC; }
  .tpl-pop{ position:fixed; z-index:200; background:#FFFDF8; border:1px solid #B9CDCB; border-radius:12px; box-shadow:0 20px 40px -20px rgba(0,0,0,.35);
    width:min(380px, calc(100vw - 24px)); max-height:min(420px, 70vh); display:flex; flex-direction:column; overflow:hidden; font-family:Inter, sans-serif; }
  .tpl-pop input{ margin:.6rem; padding:.45rem .65rem; border:1px solid #B9CDCB; border-radius:8px; font-size:.82rem; background:#FBF5EA; }
  .tpl-list{ overflow:auto; padding:0 .4rem .4rem; }
  .tpl-it{ padding:.45rem .55rem; border-radius:8px; cursor:pointer; }
  .tpl-it:hover, .tpl-it:focus{ background:#EEF3EC; outline:none; }
  .tpl-it b{ font-size:.8rem; display:block; color:#33452F; }
  .tpl-it span{ font-size:.72rem; opacity:.7; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .tpl-it small{ font-size:.6rem; opacity:.55; text-transform:uppercase; letter-spacing:.06em; }
  .tpl-foot{ border-top:1px solid #E3EAE4; padding:.45rem .6rem; display:flex; gap:.4rem; justify-content:space-between; align-items:center; }
  .tpl-foot a, .tpl-foot button{ font-size:.72rem; }
  .tpl-foot button{ background:#5C7A5E; color:#fff; border:none; border-radius:999px; padding:.3rem .75rem; cursor:pointer; font-family:inherit; }
  .tpl-empty{ font-size:.76rem; opacity:.65; padding:.6rem; }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  async function load(force) {
    if (cache && !force) return cache;
    const r = await global.MGMT.sb.from('osteo_templates').select('*').order('title');
    if (r.error) throw new Error(r.error.message);
    cache = r.data || []; return cache;
  }
  function insertAt(ta, text) {
    const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
    const before = ta.value.slice(0, s), after = ta.value.slice(e);
    const sep = before && !/\n$/.test(before) ? '\n' : '';
    ta.value = before + sep + text + after;
    const pos = (before + sep + text).length; ta.focus(); ta.setSelectionRange(pos, pos);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function close() { document.querySelectorAll('.tpl-pop').forEach(p => p.remove()); document.removeEventListener('mousedown', outside, true); }
  function outside(e) { if (!e.target.closest('.tpl-pop') && !e.target.closest('.tpl-btn')) close(); }

  async function open(btn, ta, cat) {
    close();
    const pop = document.createElement('div'); pop.className = 'tpl-pop';
    const r = btn.getBoundingClientRect();
    pop.style.top = Math.min(r.bottom + 6, innerHeight - 300) + 'px';
    pop.style.left = Math.max(12, Math.min(r.right - 380, innerWidth - 392)) + 'px';
    pop.innerHTML = `<input type="search" placeholder="Procurar modelo…"><div class="tpl-list"><div class="tpl-empty">A carregar…</div></div>
      <div class="tpl-foot"><a href="${global.MGMT.hubUrl}Definicoes/#modelos" target="_blank" rel="noopener">Gerir modelos</a><button type="button">＋ Guardar texto atual</button></div>`;
    document.body.appendChild(pop);
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
    const list = pop.querySelector('.tpl-list'), q = pop.querySelector('input');
    let items = [];
    try { items = await load(); } catch (e) { list.innerHTML = `<div class="tpl-empty">Modelos indisponíveis: ${esc(e.message)}</div>`; return; }
    const render = () => {
      const t = q.value.trim().toLowerCase();
      const vis = items.filter(x => (x.category === cat || x.category === 'geral' || !cat) && (!t || (x.title + ' ' + x.body).toLowerCase().includes(t)));
      list.innerHTML = vis.length ? vis.map(x => `<div class="tpl-it" tabindex="0" data-id="${esc(x.id)}"><small>${esc(CATS[x.category] || '')}</small><b>${esc(x.title)}</b><span>${esc(x.body)}</span></div>`).join('')
        : '<div class="tpl-empty">Sem modelos para este campo. Escreve o texto e usa "Guardar texto atual".</div>';
      list.querySelectorAll('.tpl-it').forEach(el => {
        const pick = () => { insertAt(ta, items.find(x => x.id === el.dataset.id).body); close(); };
        el.onclick = pick; el.onkeydown = e => { if (e.key === 'Enter') pick(); };
      });
    };
    q.oninput = render; render(); q.focus();
    pop.querySelector('.tpl-foot button').onclick = async () => {
      const body = ta.value.trim(); if (!body) { alert('Escreve primeiro o texto no campo.'); return; }
      const title = prompt('Nome do modelo:', body.split('\n')[0].slice(0, 60)); if (!title) return;
      const r2 = await global.MGMT.sb.from('osteo_templates').insert({ title: title.trim(), category: cat || 'geral', body });
      if (r2.error) { alert(r2.error.message); return; }
      await load(true); render();
    };
  }

  function attach(ta, cat) {
    if (!ta || ta.dataset.tpl || !global.MGMT || !global.MGMT.sb) return;
    ta.dataset.tpl = '1';
    const bar = document.createElement('div'); bar.className = 'tpl-bar';
    bar.innerHTML = '<button type="button" class="tpl-btn" title="Inserir um modelo de texto">📋 Modelos</button>';
    ta.parentNode.insertBefore(bar, ta);
    bar.firstChild.onclick = () => open(bar.firstChild, ta, cat);
  }

  global.MGMT_TPL = { attach, load, CATS, invalidate: () => { cache = null; } };
})(window);
