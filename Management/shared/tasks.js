/* Lembretes da página inicial de Gestão (tabelas osteo_tasks e osteo_task_notes).
 * Uso: MGMT_TASKS.mount(document.getElementById('tasks'));
 */
(function (global) {
  'use strict';

  const CATS = {
    fatura:    { label: 'Emitir fatura',        icon: '🧾', color: '#8A6A2F', bg: '#F6EEDC' },
    relatorio: { label: 'Relatório clínico',    icon: '📄', color: '#3F6A8A', bg: '#E2ECF3' },
    contactar: { label: 'Contactar / acompanhar', icon: '📞', color: '#5C7A5E', bg: '#E3EBDF' },
    remarcar:  { label: 'Remarcar',             icon: '📅', color: '#A0573A', bg: '#F6E1D8' },
    revisao:   { label: 'Revisão',              icon: '🗓', color: '#5C5FA6', bg: '#E5E4F3' },
    outro:     { label: 'Outro',                icon: '📌', color: '#5B5B66', bg: '#ECECEF' },
  };
  const COLLAPSE_KEY = 'mgmt-tasks-collapsed';
  let collapsed = false;
  try { collapsed = localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { /* ignora */ }
  const TITLE_HINT = {
    fatura: n => `Emitir fatura${n ? ' — ' + n : ''}`,
    relatorio: n => `Redigir relatório clínico${n ? ' — ' + n : ''}`,
    contactar: n => `Questionar estado${n ? ' de ' + n : ''}`,
    remarcar: n => `Remarcar${n ? ' ' + n : ''}`,
    revisao: n => `Revisão${n ? ' — ' + n : ''}`,
    outro: () => '',
  };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const fmtD = iso => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}` + (y !== todayISO().slice(0, 4) ? `/${y}` : ''); };
  const fmtDT = ts => new Date(ts).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const relDay = iso => {
    const t = todayISO(); if (!iso) return '';
    if (iso === t) return 'hoje'; if (iso === addDays(t, 1)) return 'amanhã'; if (iso === addDays(t, -1)) return 'ontem';
    return fmtD(iso);
  };

  let root, sb, tasks = [], notesCount = {}, patients = [], showDone = false, catFilter = '';
  let exMode = global.MGMT && global.MGMT.exampleMode ? global.MGMT.exampleMode('lembretes') : 'sem';
  const exOk = t => !global.MGMT || !global.MGMT.exampleFilter || global.MGMT.exampleFilter(exMode)(t.id);

  function toast(msg) {
    const t = document.createElement('div'); t.className = 'tk-toast'; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2400);
  }
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

  /* ---------------- dados ---------------- */
  async function load() {
    const [t, n, p] = await Promise.all([
      sb.from('osteo_tasks').select('*').order('created_at', { ascending: false }),
      sb.from('osteo_task_notes').select('task_id'),
      sb.from('plg_patients').select('id,name,archived').order('name'),
    ]);
    tasks = must(t);
    notesCount = {}; (must(n) || []).forEach(x => { notesCount[x.task_id] = (notesCount[x.task_id] || 0) + 1; });
    patients = p.error ? [] : (p.data || []).filter(x => !x.archived);
  }

  // data efetiva para ordenar/agrupar: prazo, senão data planeada
  const eff = t => t.due_date || t.planned_date || null;
  function groupOf(t) {
    const d = eff(t), today = todayISO();
    if (!d) return 'semdata';
    if (t.due_date && t.due_date < today) return 'atraso';
    if (d < today) return 'atraso';
    if (d === today) return 'hoje';
    if (d <= addDays(today, 7)) return 'semana';
    return 'depois';
  }
  const GROUPS = [
    ['atraso', 'Em atraso'], ['hoje', 'Hoje'], ['semana', 'Próximos 7 dias'], ['depois', 'Mais tarde'], ['semdata', 'Sem data'],
  ];

  /* ---------------- render ---------------- */
  function render() {
    const nEx = tasks.filter(t => global.MGMT && global.MGMT.isExample && global.MGMT.isExample(t.id)).length;
    const open = tasks.filter(t => exOk(t) && t.status === 'aberta' && (!catFilter || t.category === catFilter));
    const done = tasks.filter(t => exOk(t) && t.status === 'concluida' && (!catFilter || t.category === catFilter))
      .sort((a, b) => String(b.done_at).localeCompare(String(a.done_at)));
    const nAtraso = open.filter(t => groupOf(t) === 'atraso').length, nHoje = open.filter(t => groupOf(t) === 'hoje').length;

    const byGroup = {};
    open.forEach(t => { (byGroup[groupOf(t)] = byGroup[groupOf(t)] || []).push(t); });
    Object.values(byGroup).forEach(list => list.sort((a, b) => String(eff(a) || '9999').localeCompare(String(eff(b) || '9999'))));

    root.innerHTML = `
      <div class="tk-head">
        <div>
          <h2><button class="tk-collapse" id="tk-collapse" aria-expanded="${!collapsed}" title="${collapsed ? 'Mostrar' : 'Recolher'} lembretes"><span class="tk-chev">${collapsed ? '▸' : '▾'}</span> Lembretes</button></h2>
          <div class="tk-sum">${open.length ? `${open.length} em aberto` : 'Nada pendente'}${nAtraso ? ` · <b class="late">${nAtraso} em atraso</b>` : ''}${nHoje ? ` · <b class="today">${nHoje} para hoje</b>` : ''}</div>
        </div>
        <div class="tk-filters ${collapsed ? 'hidden' : ''}">
          <select id="tk-cat" aria-label="Filtrar por tipo"><option value="">Todos os tipos</option>
            ${Object.entries(CATS).map(([k, c]) => `<option value="${k}" ${k === catFilter ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select>
          ${nEx ? `<select id="tk-ex" aria-label="Lembretes de exemplo"><option value="sem" ${exMode === 'sem' ? 'selected' : ''}>Sem exemplos</option><option value="com" ${exMode === 'com' ? 'selected' : ''}>Com exemplos (${nEx})</option><option value="so" ${exMode === 'so' ? 'selected' : ''}>Só exemplos</option></select>` : ''}
        </div>
      </div>

      <div class="tk-body ${collapsed ? 'hidden' : ''}">
      <form class="tk-add" id="tk-add" autocomplete="off">
        <select name="category" aria-label="Tipo">${Object.entries(CATS).map(([k, c]) => `<option value="${k}">${c.icon} ${c.label}</option>`).join('')}</select>
        <input name="patient" list="tk-patients" placeholder="Paciente (opcional)" aria-label="Paciente">
        <input name="title" placeholder="O que há a fazer?" aria-label="Lembrete" required maxlength="300">
        <input name="due_date" type="date" aria-label="Prazo" title="Prazo">
        <button class="tk-btn" type="submit">Adicionar</button>
        <datalist id="tk-patients">${patients.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
      </form>

      <div class="tk-list">
        ${open.length ? GROUPS.filter(([g]) => byGroup[g]).map(([g, label]) => `
          <div class="tk-group ${g}"><div class="tk-gh">${label}<span>${byGroup[g].length}</span></div>
            ${byGroup[g].map(row).join('')}</div>`).join('')
          : '<div class="tk-empty">Sem lembretes em aberto. Usa a linha acima para acrescentar um.</div>'}
      </div>

      ${done.length ? `<button class="tk-link" id="tk-toggle-done">${showDone ? 'Esconder' : 'Mostrar'} concluídos (${done.length})</button>
        ${showDone ? `<div class="tk-list done">${done.slice(0, 30).map(row).join('')}</div>` : ''}` : ''}
      </div>
    `;
    root.classList.toggle('collapsed', collapsed);
    root.querySelector('#tk-collapse').onclick = () => {
      collapsed = !collapsed;
      try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (e) { /* ignora */ }
      render();
    };

    // eventos
    const add = root.querySelector('#tk-add');
    const fillHint = () => {
      const title = add.title.value, cat = add.category.value, pn = add.patient.value.trim();
      if (!title || add.dataset.auto === '1') { add.title.value = TITLE_HINT[cat](pn); add.dataset.auto = add.title.value ? '1' : '0'; }
    };
    add.category.addEventListener('change', fillHint);
    add.patient.addEventListener('change', fillHint);
    add.title.addEventListener('input', () => { add.dataset.auto = '0'; });
    add.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(add).entries());
      const pn = fd.patient.trim(), pat = patients.find(p => p.name.toLowerCase() === pn.toLowerCase());
      const btn = add.querySelector('button'); btn.disabled = true;
      try {
        must(await sb.from('osteo_tasks').insert({
          title: fd.title.trim(), category: fd.category, due_date: fd.due_date || null,
          patient_id: pat ? pat.id : null, patient_name: pn || null,
        }));
        toast('Lembrete adicionado'); await refresh();
      } catch (err) { alert('Não foi possível adicionar: ' + err.message); btn.disabled = false; }
    });
    root.querySelector('#tk-cat').addEventListener('change', e => { catFilter = e.target.value; render(); });
    const exSel = root.querySelector('#tk-ex'); if (exSel) exSel.addEventListener('change', e => { exMode = global.MGMT.exampleMode('lembretes', e.target.value); render(); });
    const tg = root.querySelector('#tk-toggle-done'); if (tg) tg.onclick = () => { showDone = !showDone; render(); };
    root.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); toggleDone(b.dataset.toggle); }));
    root.querySelectorAll('.tk-row').forEach(r => {
      r.addEventListener('click', () => openTask(r.dataset.id));
      r.addEventListener('keydown', ev => { if (ev.key === 'Enter') openTask(r.dataset.id); });
    });
  }

  function row(t) {
    const c = CATS[t.category] || CATS.outro, today = todayISO(), done = t.status === 'concluida';
    const late = !done && t.due_date && t.due_date < today;
    const dates = [];
    if (t.planned_date) dates.push(`Planeado ${relDay(t.planned_date)}`);
    if (t.due_date) dates.push(`<span class="${late ? 'late' : ''}">Prazo ${relDay(t.due_date)}</span>`);
    if (done && t.done_at) dates.push(`Concluído ${relDay(t.done_at.slice(0, 10))}`);
    const n = notesCount[t.id] || 0;
    return `<div class="tk-row ${done ? 'is-done' : ''}" data-id="${esc(t.id)}" tabindex="0">
      <button class="tk-check" data-toggle="${esc(t.id)}" title="${done ? 'Reabrir' : 'Marcar como concluído'}" aria-label="${done ? 'Reabrir' : 'Concluir'}">${done ? '✓' : ''}</button>
      <div class="tk-main">
        <div class="tk-title">${esc(t.title)}</div>
        <div class="tk-meta">
          <span class="tk-cat" style="background:${c.bg};color:${c.color}">${c.icon} ${c.label}</span>
          ${t.patient_name ? (t.patient_id ? `<a class="tk-pat" href="${global.MGMT.hubUrl}Pacientes/ficha.html?id=${encodeURIComponent(t.patient_id)}" onclick="event.stopPropagation()" title="Abrir ficha">👤 ${esc(t.patient_name)}</a>` : `<span class="tk-pat">👤 ${esc(t.patient_name)}</span>`) : ''}
          ${dates.length ? `<span class="tk-dates">${dates.join(' · ')}</span>` : ''}
          ${n ? `<span class="tk-notes">💬 ${n}</span>` : ''}
        </div>
      </div>
      <span class="tk-chev">›</span>
    </div>`;
  }

  async function toggleDone(id) {
    const t = tasks.find(x => x.id === id); if (!t) return;
    const toDone = t.status !== 'concluida';
    try {
      must(await sb.from('osteo_tasks').update({ status: toDone ? 'concluida' : 'aberta', done_at: toDone ? new Date().toISOString() : null }).eq('id', id));
      toast(toDone ? 'Concluído ✓' : 'Reaberto'); await refresh();
    } catch (err) { alert(err.message); }
  }

  /* ---------------- detalhe ---------------- */
  async function openTask(id) {
    const t = tasks.find(x => x.id === id); if (!t) return;
    const bg = document.createElement('div'); bg.className = 'tk-modal-bg';
    bg.innerHTML = `<div class="tk-modal" role="dialog" aria-modal="true"><div class="tk-loading">A carregar…</div></div>`;
    document.body.appendChild(bg);
    const close = () => { bg.remove(); document.removeEventListener('keydown', onEsc); };
    const onEsc = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc);
    bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });

    let notes = [];
    try { notes = must(await sb.from('osteo_task_notes').select('*').eq('task_id', id).order('created_at', { ascending: false })); }
    catch (err) { notes = []; }

    const m = bg.querySelector('.tk-modal'), done = t.status === 'concluida';
    m.innerHTML = `
      <form id="tk-edit">
        <div class="tk-mh"><span class="tk-cat" style="background:${(CATS[t.category] || CATS.outro).bg};color:${(CATS[t.category] || CATS.outro).color}">${(CATS[t.category] || CATS.outro).icon} ${(CATS[t.category] || CATS.outro).label}</span>
          <span class="tk-st ${done ? 'done' : ''}">${done ? 'Concluído' + (t.done_at ? ' a ' + fmtDT(t.done_at) : '') : 'Em aberto'}</span></div>
        <label class="tk-f full">Lembrete<input name="title" value="${esc(t.title)}" required maxlength="300"></label>
        <div class="tk-grid">
          <label class="tk-f">Tipo<select name="category">${Object.entries(CATS).map(([k, c]) => `<option value="${k}" ${k === t.category ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></label>
          <label class="tk-f">Paciente<input name="patient" list="tk-patients-m" value="${esc(t.patient_name)}"><datalist id="tk-patients-m">${patients.map(p => `<option value="${esc(p.name)}">`).join('')}</datalist></label>
          <label class="tk-f">Data planeada<input name="planned_date" type="date" value="${esc(t.planned_date)}"></label>
          <label class="tk-f">Prazo<input name="due_date" type="date" value="${esc(t.due_date)}"></label>
        </div>
        <div class="tk-mactions">
          <button type="button" class="tk-btn danger" id="tk-del">Apagar</button>
          <span style="flex:1"></span>
          <button type="button" class="tk-btn ghost" id="tk-close">Fechar</button>
          <button type="submit" class="tk-btn ghost">Guardar alterações</button>
          <button type="button" class="tk-btn ${done ? 'ghost' : ''}" id="tk-done">${done ? 'Reabrir' : 'Marcar como concluído'}</button>
        </div>
      </form>
      <div class="tk-notes-box">
        <div class="tk-nh">Notas de acompanhamento</div>
        <form id="tk-note" class="tk-note-add"><textarea name="body" placeholder="ex.: Liguei à mãe — volta a ligar na sexta." required maxlength="4000"></textarea>
          <button class="tk-btn" type="submit">Adicionar nota</button></form>
        <div class="tk-timeline">${notes.length ? notes.map(n => `<div class="tk-n"><div class="tk-nd">${fmtDT(n.created_at)}<button class="tk-nx" data-del-note="${esc(n.id)}" title="Apagar nota">×</button></div><div class="tk-nb">${esc(n.body)}</div></div>`).join('')
          : '<div class="tk-empty small">Ainda sem notas. Usa-as para registar o andamento de tarefas que levam vários dias.</div>'}</div>
      </div>`;

    m.querySelector('#tk-close').onclick = close;
    m.querySelector('#tk-edit').onsubmit = async e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      const pn = fd.patient.trim(), pat = patients.find(p => p.name.toLowerCase() === pn.toLowerCase());
      try {
        must(await sb.from('osteo_tasks').update({ title: fd.title.trim(), category: fd.category, planned_date: fd.planned_date || null,
          due_date: fd.due_date || null, patient_name: pn || null, patient_id: pat ? pat.id : (pn === t.patient_name ? t.patient_id : null) }).eq('id', id));
        toast('Guardado'); close(); await refresh();
      } catch (err) { alert(err.message); }
    };
    m.querySelector('#tk-done').onclick = async () => { close(); await toggleDone(id); };
    m.querySelector('#tk-del').onclick = async () => {
      if (!confirm('Apagar este lembrete e as suas notas?')) return;
      try { must(await sb.from('osteo_tasks').delete().eq('id', id)); toast('Apagado'); close(); await refresh(); } catch (err) { alert(err.message); }
    };
    m.querySelector('#tk-note').onsubmit = async e => {
      e.preventDefault();
      const body = e.target.body.value.trim(); if (!body) return;
      try { must(await sb.from('osteo_task_notes').insert({ task_id: id, body })); close(); await refresh(); openTask(id); }
      catch (err) { alert(err.message); }
    };
    m.querySelectorAll('[data-del-note]').forEach(b => b.onclick = async () => {
      if (!confirm('Apagar esta nota?')) return;
      try { must(await sb.from('osteo_task_notes').delete().eq('id', b.dataset.delNote)); close(); await refresh(); openTask(id); }
      catch (err) { alert(err.message); }
    });
  }

  async function refresh() {
    try { await load(); render(); }
    catch (err) {
      root.innerHTML = `<div class="tk-head"><h2>Lembretes</h2></div><div class="tk-empty err">Não consegui carregar os lembretes: ${esc(err.message)}
        ${/osteo_tasks|does not exist|schema cache/i.test(err.message) ? '<br><small>Falta correr a migração <code>supabase/migracoes/2026-12-02-lembretes.sql</code> no Supabase.</small>' : ''}</div>`;
    }
  }

  global.MGMT_TASKS = {
    CATS,
    async mount(el) { root = el; sb = global.MGMT.sb; root.innerHTML = '<div class="tk-empty">A carregar lembretes…</div>'; await refresh(); },
  };
})(window);
