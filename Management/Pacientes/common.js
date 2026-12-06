/* Pacientes — utilitários de interface partilhados pela lista e pela ficha. */
(function (global) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);
  const fmtDate = (iso, long) => {
    if (!iso) return '';
    const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
    return d.toLocaleDateString('pt-PT', long ? { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' } : { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
  };
  function age(birth, at) {
    if (!birth) return '';
    const days = daysBetween(birth, at || todayISO());
    if (days < 0) return '';
    if (days < 31) return `${Math.floor(days / 7)} sem.`;
    const m = Math.floor(days / 30.4375);
    if (m < 24) return `${m} ${m === 1 ? 'mês' : 'meses'}`;
    const y = Math.floor(days / 365.25);
    return `${y} anos`;
  }
  function reviewBadge(date) {
    if (!date) return '';
    const d = daysBetween(todayISO(), date);
    const cls = d < 0 ? 'late' : d <= 7 ? 'soon' : '';
    const txt = d < 0 ? `Revisão em atraso (${fmtDate(date)})` : d === 0 ? 'Revisão hoje' : d === 1 ? 'Revisão amanhã' : `Revisão ${fmtDate(date)}`;
    return `<span class="rv ${cls}">📅 ${txt}</span>`;
  }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }
  let escHandler = null;
  function openModal(html, opts) {
    closeModal();
    const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'px-modal';
    bg.innerHTML = `<div class="modal ${opts && opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(bg);
    bg.addEventListener('mousedown', e => { if (e.target === bg) closeModal(); });
    escHandler = e => { if (e.key === 'Escape') closeModal(); };
    document.addEventListener('keydown', escHandler);
    setTimeout(() => { const f = bg.querySelector('input:not([type=hidden]):not([type=checkbox]),select,textarea'); if (f && innerWidth > 640) f.focus(); }, 40);
    return bg;
  }
  function closeModal() {
    const m = document.getElementById('px-modal'); if (m) m.remove();
    if (escHandler) { document.removeEventListener('keydown', escHandler); escHandler = null; }
  }
  /** Campo de formulário a partir da definição em forms.js */
  function field(f, value) {
    const v = value == null ? '' : value;
    const attrs = `name="${f.k}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.ph ? `placeholder="${esc(f.ph)}"` : ''}`;
    let input;
    if (f.type === 'textarea') input = `<textarea ${attrs}>${esc(v)}</textarea>`;
    else if (f.type === 'select') input = `<select ${attrs}>${(v && !f.options.includes(v) ? f.options.concat(v) : f.options).map(o => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${o ? esc(o) : '—'}</option>`).join('')}</select>`;
    else input = `<input ${attrs} type="${f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}" ${f.type === 'number' ? 'step="any" inputmode="decimal"' : ''} value="${esc(v)}">`;
    return `<label class="f ${f.full ? 'full' : ''}">${esc(f.label)}${input}</label>`;
  }
  function readForm(form, numericKeys) {
    const o = {};
    new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; });
    (numericKeys || []).forEach(k => { if (o[k] !== undefined) o[k] = o[k] === '' ? null : Number(String(o[k]).replace(',', '.')); });
    return o;
  }
  global.PU = { esc, todayISO, addDays, daysBetween, fmtDate, age, reviewBadge, toast, openModal, closeModal, field, readForm };
})(window);
