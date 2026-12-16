/* Pacientes — ficha clínica (separadores: resumo, dados, anamnese, diário,
 * avaliação, assimetria craniana, fotos, consentimentos). */
'use strict';
const $ = s => document.querySelector(s);
const { esc, fmtDate, age, reviewBadge, toast, openModal, closeModal, todayISO, addDays, daysBetween, field, readForm } = PU;
const pid = new URLSearchParams(location.search).get('id');

const S = { p: null, anam: {}, sessions: [], assessments: [], consents: [], photos: [], meas: [], clinics: [], tab: 'resumo', showAll: false, dirty: false };
let chart = null;

const TABS = [
  ['resumo', 'Resumo'], ['dados', 'Dados e anamnese'], ['diario', 'Diário clínico'],
  ['avaliacao', 'Avaliação'], ['assimetria', 'Assimetria craniana'], ['fotos', 'Fotos'], ['consentimentos', 'Consentimentos'],
];
// separador → módulos de permissão (ver shared/auth.js); o Resumo é para todos
const TAB_MOD = { dados: ['pacientes', 'pac_anamnese'], diario: ['pac_diario'], avaliacao: ['pac_avaliacao'],
  assimetria: ['assimetrias'], fotos: ['pac_fotos', 'assimetrias'], consentimentos: ['pac_consent'] };
const canTab = (t, need) => (need !== 'write' || S.patWrite !== false) && (!TAB_MOD[t] || MGMT.canAny(TAB_MOD[t], need));
/** Separador só de leitura: campos bloqueados, botões de ação escondidos (a base de dados recusa na mesma). */
function lockTab(root) {
  root.classList.add('ro');
  root.querySelectorAll('input, select, textarea').forEach(el => { if (!el.closest('.ro-ok')) el.disabled = true; });
  if (!root.querySelector(':scope > .ro-note')) root.insertAdjacentHTML('afterbegin', '<div class="ro-note">👁 Só leitura — a tua conta pode ver este separador, mas não alterar.</div>');
}
const profile = () => S.p.profile || 'bebe';
const ga = () => (S.anam && S.anam.gestacao_semanas) || null;   // semanas de gestação (anamnese) → idade corrigida
const showAsym = () => S.p.asymmetry_tracking || ['bebe', 'crianca'].includes(profile());
const clinicName = id => { const c = S.clinics.find(x => x.id === id); return c ? c.name : null; };
const clinicOptions = sel => `<option value="">—</option>` + S.clinics.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

window.addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });

(async function init() {
  if (!MGMT.configured) { $('#no-config').classList.remove('hidden'); $('#loading').remove(); return; }
  const s = await MGMT.requireModule(['pacientes','pac_anamnese','pac_diario','pac_avaliacao','pac_fotos','pac_consent','assimetrias'], 'Pacientes');
  $('#who').textContent = (s && s.user && s.user.email) || '';
  $('#top-actions').classList.remove('hidden');
  $('#btn-logout').onclick = () => MGMT.signOut();
  if (!pid) { location.replace('./'); return; }
  try { await loadAll(); }
  catch (e) { $('#main').innerHTML = `<a class="back" href="./">← Pacientes</a><div class="error">Não foi possível abrir a ficha: ${esc(e.message)}</div>`; return; }
  const ALIAS = { anamnese: 'dados' };   // links antigos (#anamnese)
  const h = ALIAS[location.hash.slice(1)] || location.hash.slice(1);
  if (TABS.some(t => t[0] === h)) S.tab = h;
  const novaQ = new URLSearchParams(location.search).get('nova');   // vindo da Agenda: abrir "Nova sessão" com a data da consulta
  if (novaQ && /^\d{4}-\d{2}-\d{2}$/.test(novaQ) && MGMT.can('pac_diario', 'write')) { S.tab = 'diario'; history.replaceState(null, '', location.pathname + '?id=' + encodeURIComponent(pid) + '#diario'); setTimeout(() => sessionModal(null, { date: novaQ }), 0); }
  if (h !== location.hash.slice(1)) history.replaceState(null, '', '#' + h);
  render();
  window.addEventListener('hashchange', () => {
    const t = ALIAS[location.hash.slice(1)] || location.hash.slice(1);
    if (t !== location.hash.slice(1)) history.replaceState(null, '', '#' + t);
    if (TABS.some(x => x[0] === t) && t !== S.tab) { if (S.dirty && !confirm('Há alterações na ficha por guardar. Sair sem guardar?')) { history.replaceState(null, '', '#' + S.tab); return; } S.dirty = false; S.draft = null; S.tab = t; render(); }
  });
})();

async function loadAll() {
  const [p, anam, sessions, assessments, consents, photos, meas, clinics, pshares, refs, shr, sreq] = await Promise.all([
    PD.getPatient(pid), PD.getAnamnesis(pid),
    PD.list('osteo_sessions', pid, 'session_date'), PD.list('osteo_assessments', pid, 'assessed_on'),
    PD.list('osteo_consents', pid, 'granted_on'), PD.list('osteo_photos', pid, 'taken_on'),
    PD.measurements(pid), PD.clinics().catch(() => []), PD.list('osteo_session_shares', pid, 'created_at').catch(() => []),
    navigator.onLine && window.PP ? PP.forPatient(pid).catch(() => []) : [],
    navigator.onLine && window.PP ? PP.shares(pid).catch(() => []) : [],
    navigator.onLine && window.PP ? PP.requests(pid).catch(() => []) : [],
  ]);
  Object.assign(S, { p, anam, sessions, assessments, consents, photos, meas, clinics, pshares, refs: refs || [], shr: shr || [], sreq: sreq || [] });
  // como vejo esta ficha: responsável / âmbito "todos" / partilha (só ver ou editar)
  const acc = MGMT.access || {};
  S.mine = !MGMT.configured || acc.admin || acc.scope === 'todos' || !p.owner_id || p.owner_id === acc.uid;
  S.myShare = S.mine ? null : (S.shr.find(x => x.user_id === acc.uid) || { level: 'read' });
  S.patWrite = S.mine || S.myShare.level === 'write';
  S.canShare = !!(acc.admin || (MGMT.can('partilha', 'write') && p.owner_id === acc.uid));
  if ((S.shr.length || S.sreq.length) && navigator.onLine && window.PP) await colleagueNames();
  document.title = `${p.name} · Ficha`;
}

/* ================= cabeçalho + separadores ================= */
function render() {
  const p = S.p, pr = PX.PROFILES[profile()] || PX.PROFILES.adulto;
  const counts = { diario: S.sessions.length, avaliacao: S.assessments.length, fotos: S.photos.length + S.meas.filter(m => m.photo_path).length, assimetria: S.meas.length };
  const tabs = TABS.filter(t => (t[0] !== 'assimetria' || showAsym()) && canTab(t[0]));
  if (!tabs.some(t => t[0] === S.tab)) S.tab = 'resumo';
  const contact = [p.phone, p.email, p.guardian_contact].filter(Boolean)[0];
  $('#main').innerHTML = `
    <a class="back" href="./">← Pacientes</a>
    <section class="px-head">
      <div class="av">${pr.icon}</div>
      <div style="min-width:0">
        <h2>${esc(p.name)}</h2>
        <div class="sub">${esc(pr.label)}${p.birth_date ? ` · ${age(p.birth_date, null, ga())} (${fmtDate(p.birth_date)})` : ''}${p.guardian_name && PX.isMinor(profile()) ? ` · EE: ${esc(p.guardian_name)}` : ''}${contact ? ` · ${esc(contact)}` : ''}</div>
        <div class="tags">
          ${p.asymmetry_tracking ? '<span class="tag asym">Assimetria craniana</span>' : ''}
          ${PU.correctedBirth(p.birth_date, ga()) ? `<span class="tag prem" title="Marcos e avaliações lidos pela idade corrigida até aos 2 anos">Prematuro · ${esc(ga())} semanas</span>` : ''}
          ${p.usual_clinic_name ? `<span class="tag">📍 ${esc(p.usual_clinic_name)}</span>` : ''}
          ${p.archived ? '<span class="tag">Alta / arquivado</span>' : ''}
          ${S.myShare ? `<span class="tag shared" title="Ficha de outra profissional partilhada contigo">👥 Partilhada contigo · ${S.myShare.level === 'write' ? 'ver e editar' : 'só ver'}${S.myShare.expires_at ? ' até ' + fmtDate(S.myShare.expires_at) : ''}</span>` : ''}
          ${!S.myShare && S.shr.length ? `<span class="tag shared">👥 Partilhada com ${S.shr.length}</span>` : ''}
          ${reviewBadge(p.next_review_date)}
        </div>
        ${p.alerts ? `<div class="tag alert" style="margin-top:.5rem;white-space:normal;border-radius:10px;padding:.35rem .7rem">⚠ ${esc(p.alerts)}</div>` : ''}
      </div>
      <div class="acts">
        ${MGMT.can('pac_diario', 'write') && S.patWrite ? `<button class="btn" id="h-session">＋ Sessão</button>
        <button class="btn ghost" id="h-review">📅 Revisão</button>` : ''}
        ${S.myShare ? '' : '<button class="btn ghost" id="h-share" title="Dar acesso a esta ficha a outra pessoa da plataforma">👥 Partilhar</button>'}
        <button class="btn ghost" id="h-pp" title="Nota sobre este paciente para uma colega (ex.: terapia da fala) ou para a receção">📝 Nota clínica</button>
        ${p.phone || p.guardian_contact ? `<a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/${esc(String(p.phone || p.guardian_contact).replace(/\D/g, '').replace(/^(?!351)(9\d{8})$/, '351$1'))}">WhatsApp</a>` : ''}
      </div>
    </section>
    <nav class="ptabs" role="tablist">${tabs.map(([k, l]) => `<button class="ptab ${k === S.tab ? 'on' : ''}" data-t="${k}" role="tab">${l}${counts[k] ? `<span class="n">${counts[k]}</span>` : ''}</button>`).join('')}</nav>
    <section id="tab"></section>`;
  document.querySelectorAll('.ptab').forEach(b => b.onclick = () => { location.hash = b.dataset.t; });
  if ($('#h-session')) { $('#h-session').onclick = () => sessionModal(); $('#h-review').onclick = () => reviewModal(); }
  $('#h-pp').onclick = () => ppModal();
  if ($('#h-share')) $('#h-share').onclick = () => S.canShare ? shareModal() : requestShareModal();
  const on = $('.ptab.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (chart) { chart.destroy(); chart = null; }
  ({ resumo: tabResumo, dados: tabDados, diario: tabDiario, avaliacao: tabAvaliacao,
     assimetria: tabAssimetria, fotos: tabFotos, consentimentos: tabConsent })[S.tab]();
  if (S.tab !== 'dados' && S.tab !== 'resumo' && !canTab(S.tab, 'write')) lockTab($('#tab'));
}
async function refresh(tab) { await loadAll(); if (tab) { S.tab = tab; history.replaceState(null, '', '#' + tab); } render(); }

/* ================= resumo ================= */
function consentStatus(type) {
  const rows = S.consents.filter(c => c.consent_type === type).sort((a, b) => (b.granted_on || '').localeCompare(a.granted_on || '') || (b.created_at || '').localeCompare(a.created_at || ''));
  const c = rows[0];
  if (!c) return { key: 'none', label: 'Por registar' };
  if (c.granted && !c.revoked_on) return { key: 'ok', label: `Autorizado em ${fmtDate(c.granted_on)}`, row: c };
  return { key: 'no', label: c.revoked_on ? `Revogado em ${fmtDate(c.revoked_on)}` : `Recusado em ${fmtDate(c.granted_on)}`, row: c };
}
function tabResumo() {
  const p = S.p;
  const ev = [];
  S.sessions.forEach(s => ev.push({ d: s.session_date, ic: '🩺', t: `<b>${esc(PX.SESSION_TYPES[s.session_type] || 'Sessão')}</b>${s.clinic_name ? ' · ' + esc(s.clinic_name) : ''}${(s.reason || s.subjective) ? `<br><span style="opacity:.8">${esc((s.reason || s.subjective).slice(0, 140))}${(s.reason || s.subjective).length > 140 ? '…' : ''}</span>` : ''}`, go: 'diario' }));
  S.meas.forEach(m => { const c = PLG.compute(m); ev.push({ d: m.measured_on, ic: '📐', t: `<b>Medição craniana</b>${c.cvai != null ? ` · CVAI ${PLG.fmt(c.cvai, 2)}%` : ''}${c.ci != null ? ` · IC ${PLG.fmt(c.ci)}` : ''}`, go: 'assimetria' }); });
  S.assessments.forEach(a => ev.push({ d: a.assessed_on, ic: '📊', t: '<b>Avaliação</b>' + (a.notes ? ` · ${esc(a.notes.slice(0, 100))}` : ''), go: 'avaliacao' }));
  const byDay = {}; S.photos.forEach(f => { byDay[f.taken_on] = (byDay[f.taken_on] || 0) + 1; });
  Object.entries(byDay).forEach(([d, n]) => ev.push({ d, ic: '📷', t: `<b>${n} foto${n > 1 ? 's' : ''}</b>`, go: 'fotos' }));
  ev.sort((a, b) => (b.d || '').localeCompare(a.d || ''));

  const missing = Object.keys(PX.CONSENTS).filter(k => ['dados_saude', 'fotos'].includes(k) && consentStatus(k).key !== 'ok');
  const anamFilled = Object.values(S.anam || {}).filter(v => v !== '' && v != null).length;
  const lastAssess = S.assessments.slice().sort((a, b) => (b.assessed_on || '').localeCompare(a.assessed_on || ''))[0];

  $('#tab').innerHTML = `<div class="sec-grid">
    <div>
      <div class="panel"><div class="panel-head"><h3>Linha do tempo</h3><button class="btn sm" id="r-new">＋ Sessão</button></div>
        ${ev.length ? `<div class="timeline">${ev.slice(0, 25).map(e => `<div class="tl" data-go="${e.go}" style="cursor:pointer"><div class="ic">${e.ic}</div><div><div class="d">${fmtDate(e.d, true)}</div><div class="t">${e.t}</div></div></div>`).join('')}</div>`
          : '<div class="empty-box">Sem registos ainda. Começa pela anamnese e pela primeira sessão.</div>'}
      </div>
    </div>
    <div>
      <div class="panel"><h3>Próxima revisão</h3>
        ${p.next_review_date ? `<p style="margin:.2rem 0 .7rem;font-size:.95rem"><b>${fmtDate(p.next_review_date, true)}</b> ${reviewBadge(p.next_review_date)}</p><p class="usage-note">Há um lembrete automático no painel.</p>` : '<p style="font-size:.85rem;opacity:.75;margin:.2rem 0 .7rem">Sem revisão marcada.</p>'}
        <button class="btn ghost sm" id="r-review">${p.next_review_date ? 'Alterar' : 'Marcar revisão'}</button>
      </div>
      <div class="panel"><h3>Estado da ficha</h3>
        <div class="timeline" style="gap:.4rem;font-size:.82rem">
          <div class="tl" data-go="dados" style="cursor:pointer"><div class="ic">${anamFilled ? '✅' : '⬜'}</div><div class="t">Anamnese ${anamFilled ? `(${anamFilled} campos)` : 'por preencher'}</div></div>
          <div class="tl" data-go="consentimentos" style="cursor:pointer"><div class="ic">${missing.length ? '⚠️' : '✅'}</div><div class="t">${missing.length ? 'Consentimentos em falta: ' + missing.map(k => PX.CONSENTS[k].label.toLowerCase()).join(', ') : 'Consentimentos essenciais registados'}</div></div>
          <div class="tl" data-go="avaliacao" style="cursor:pointer"><div class="ic">${lastAssess ? '📊' : '⬜'}</div><div class="t">${lastAssess ? 'Última avaliação a ' + fmtDate(lastAssess.assessed_on) : 'Sem avaliações'}</div></div>
        </div>
      </div>
      ${S.myShare ? '' : `<div class="panel"><div class="panel-head"><h3>👥 Partilhado com</h3><button class="btn ghost sm" id="r-share">＋ Partilhar</button></div>${shareList()}</div>`}
      <div class="panel"><div class="panel-head"><h3>📝 Notas clínicas</h3><button class="btn ghost sm" id="r-pp">＋ Nova nota</button></div>
        ${S.refs.length ? `<div class="pp-list">${S.refs.map(ppLine).join('')}</div>` : '<p class="usage-note" style="margin:.2rem 0 0">Notas de encaminhamento para colegas da plataforma (ex.: terapia da fala). Quem recebe vê só a nota, nunca a ficha.</p>'}
      </div>
      <div class="panel"><h3>Dados principais</h3>
        <div class="kv">
          ${kv('Motivo', p.main_complaint || S.anam.motivo)}${kv('Encaminhado por', p.referred_by || S.anam.encaminhado)}
          ${kv('Telefone', p.phone)}${kv('Email', p.email)}
          ${PX.isMinor(profile()) ? kv('Encarregado(a) de educação', p.guardian_name) + kv('Contacto EE', p.guardian_contact) : kv('Profissão', p.occupation)}
          ${p.notes ? `<div class="full"><span>Notas internas</span>${esc(p.notes)}</div>` : ''}
        </div>
      </div>
    </div></div>`;
  document.querySelectorAll('[data-go]').forEach(el => el.onclick = () => { location.hash = el.dataset.go; });
  if (!(S.patWrite && MGMT.can('pac_diario', 'write'))) { $('#r-new').remove(); $('#r-review').remove(); }
  else { $('#r-new').onclick = () => sessionModal(); $('#r-review').onclick = () => reviewModal(); }
  $('#r-pp').onclick = () => ppModal();
  // respostas novas mostradas aqui contam como vistas
  const me = (MGMT.access || {}).uid, unseen = S.refs.filter(r => r.from_user === me && r.reply && 'from_seen_at' in r && !r.from_seen_at);
  if (unseen.length && navigator.onLine) Promise.all(unseen.map(r => PP.update(r.id, { from_seen_at: new Date().toISOString() }).then(x => Object.assign(r, x)).catch(() => {})))
    .then(() => window.dispatchEvent(new Event('mgmt:pp')));
  if ($('#r-share')) $('#r-share').onclick = () => S.canShare ? shareModal() : requestShareModal();
  document.querySelectorAll('[data-unshare]').forEach(b => b.onclick = async () => {
    const who = b.dataset.name;
    if (!confirm(`Retirar o acesso de ${who} a esta ficha? Deixa de a ver a partir de agora.`)) return;
    try { await PP.unshare(pid, b.dataset.unshare); toast(`Acesso de ${who} retirado`); await refresh('resumo'); } catch (e) { toast(MGMT.friendly(e)); }
  });
  document.querySelectorAll('[data-cancelreq]').forEach(b => b.onclick = async () => {
    try { await PP.updateRequest(b.dataset.cancelreq, { status: 'cancelado' }); toast('Pedido cancelado'); await refresh('resumo'); } catch (e) { toast(MGMT.friendly(e)); }
  });
}
const kv = (l, v) => v ? `<div><span>${esc(l)}</span>${esc(v)}</div>` : '';

/* ================= partilha da ficha (como "Partilhar" no Jira) ================= */
let NAMES = null;
async function colleagueNames() {
  if (!NAMES) { try { NAMES = Object.fromEntries((await PP.colleagues()).map(c => [c.user_id, c])); } catch (e) { NAMES = {}; } }
  return NAMES;
}
function shareList() {
  const n = id => (NAMES && NAMES[id] && NAMES[id].name) || 'colega';
  const pend = S.sreq.filter(r => r.status === 'pendente'), dec = S.sreq.filter(r => ['aprovado', 'recusado'].includes(r.status)).slice(0, 3);
  const rows = S.shr.map(s => `<div class="sh-it"><div class="sh-av">${esc(n(s.user_id).slice(0, 2).toUpperCase())}</div><div class="sh-b"><b>${esc(n(s.user_id))}</b>
      <small>${s.level === 'write' ? '✎ ver e editar' : '👁 só ver'}${s.expires_at ? ' · até ' + fmtDate(s.expires_at) : ''}${s.expires_at && s.expires_at < todayISO() ? ' (expirou)' : ''}</small></div>
      ${S.canShare ? `<button class="sh-x" data-unshare="${esc(s.user_id)}" data-name="${esc(n(s.user_id))}" title="Retirar acesso" aria-label="Retirar acesso de ${esc(n(s.user_id))}">✕</button>` : ''}</div>`).join('');
  const reqs = pend.map(r => `<div class="sh-it req"><div class="sh-av">⏳</div><div class="sh-b"><b>${esc(r.user_name || n(r.user_id))}</b><small>pedido à administradora · ${r.level === 'write' ? 'ver e editar' : 'só ver'}</small></div>
      ${r.requested_by === (MGMT.access || {}).uid ? `<button class="sh-x" data-cancelreq="${esc(r.id)}" title="Cancelar pedido">✕</button>` : ''}</div>`).join('')
    + dec.filter(r => r.status === 'recusado').map(r => `<div class="sh-it req no"><div class="sh-av">✕</div><div class="sh-b"><b>${esc(r.user_name || n(r.user_id))}</b><small>pedido recusado${r.decision_note ? ': ' + esc(r.decision_note) : ''}</small></div></div>`).join('');
  return rows || reqs ? `<div class="sh-list">${rows}${reqs}</div>` : '<p class="usage-note" style="margin:.2rem 0 0">Só tu vês esta ficha. Podes dar acesso a uma colega — só ver, ou ver e editar.</p>';
}
function shareFields(cols, prefix) {
  const taken = new Set(S.shr.map(s => s.user_id).concat(S.sreq.filter(r => r.status === 'pendente').map(r => r.user_id), [S.p.owner_id]));
  const list = cols.filter(c => !taken.has(c.user_id));
  const minor = PX.isMinor(profile()), cs = consentStatus('partilha_profissionais');
  return { list, html: `
    <label class="f full">Com quem *<select name="to" required><option value="">— escolhe —</option>${list.map(c => `<option value="${esc(c.user_id)}">${esc(c.name)}${c.role ? ' — ' + esc(c.role) : ''}</option>`).join('')}</select></label>
    <div class="full pp-kinds" role="radiogroup" aria-label="Nível de acesso">
      <label><input type="radio" name="level" value="read" checked><b>👁 Só ver</b><small>consulta a ficha, não altera nada</small></label>
      <label><input type="radio" name="level" value="write"><b>✎ Ver e editar</b><small>pode registar sessões, avaliações…</small></label></div>
    <label class="f">Até <small>(opcional)</small><input type="date" name="until" min="${todayISO()}"></label>
    <label class="f full">${prefix === 'req' ? 'Porque precisas de partilhar *' : 'Nota <small>(opcional — fica no histórico)</small>'}<textarea name="note" rows="2" ${prefix === 'req' ? 'required' : ''} placeholder="ex.: A Inês acompanha a Leonor durante as minhas férias."></textarea></label>
    <p class="full usage-note">Quem recebe vê a ficha dentro dos módulos do seu perfil (ex.: sem “Fotos” não vê fotos).</p>
    <label class="chk full"><input type="checkbox" name="consent" ${cs.key === 'ok' ? 'checked' : ''}> ${minor ? 'Os pais autorizaram' : 'O paciente autorizou'} partilhar a ficha com esta pessoa
      <small>${cs.key === 'ok' ? `(consentimento “partilha com profissionais”: ${esc(cs.label.toLowerCase())})` : '(não há consentimento de partilha com profissionais registado na ficha)'}</small></label>` };
}
function readShareForm(f, err, needNote) {
  if (!f.to.value) { err.textContent = 'Escolhe a pessoa.'; return null; }
  if (needNote && f.note.value.trim().length < 3) { err.textContent = 'Explica em poucas palavras porque precisas de partilhar.'; f.note.focus(); return null; }
  if (!f.consent.checked) { err.textContent = 'Confirma que a partilha foi autorizada.'; return null; }
  return { user_id: f.to.value, level: f.level.value, expires_at: f.until.value || null, note: f.note.value.trim() || null };
}
async function shareModal() {
  if (!navigator.onLine) { toast('Sem ligação: a partilha só pode ser feita com rede.'); return; }
  const cols = Object.values(await colleagueNames());
  const { list, html } = shareFields(cols, 'share');
  const bg = openModal(`<h3>👥 Partilhar a ficha de ${esc(S.p.name)}</h3>
    <p class="hint">A pessoa passa a ver esta ficha na lista dela, marcada como partilhada. Podes retirar o acesso quando quiseres; tudo fica na Auditoria.</p>
    ${list.length ? `<form id="shf" class="form-grid">${html}</form>` : '<div class="empty-box">Não há mais ninguém com quem partilhar.</div>'}
    <div class="modal-error" id="sh-err"></div>
    <div class="modal-actions"><button class="btn ghost" id="sh-c">Cancelar</button>${list.length ? '<button class="btn" id="sh-ok">Partilhar</button>' : ''}</div>`, { wide: true });
  bg.querySelector('#sh-c').onclick = closeModal;
  if (!list.length) return;
  const f = bg.querySelector('#shf'), err = bg.querySelector('#sh-err');
  bg.querySelector('#sh-ok').onclick = async () => {
    err.textContent = '';
    const row = readShareForm(f, err, false); if (!row) return;
    try {
      bg.querySelector('#sh-ok').disabled = true;
      await PP.share(Object.assign({ patient_id: pid, consent_confirmed: true }, row));
      closeModal(); toast(`Partilhada com ${(NAMES[row.user_id] || {}).name || 'a colega'}`); await refresh('resumo');
    } catch (e) { err.textContent = MGMT.friendly(e); bg.querySelector('#sh-ok').disabled = false; }
  };
}
async function requestShareModal() {
  if (!navigator.onLine) { toast('Sem ligação: o pedido só pode ser enviado com rede.'); return; }
  const cols = Object.values(await colleagueNames());
  const { list, html } = shareFields(cols, 'req');
  const notOwner = S.p.owner_id && S.p.owner_id !== (MGMT.access || {}).uid;
  const bg = openModal(`<h3>🔒 Partilhar precisa de autorização</h3>
    <div class="ro-note" style="margin-bottom:.9rem">${notOwner ? 'Esta ficha não é tua: só a responsável ou a administradora a podem partilhar.' : 'A tua conta não tem permissão para partilhar fichas de pacientes.'}
      Podes <b>enviar um pedido à administradora</b> — ela aprova ou recusa, e vês aqui a resposta.</div>
    ${list.length ? `<form id="shf" class="form-grid">${html}</form>` : '<div class="empty-box">Não há mais ninguém com quem partilhar.</div>'}
    <div class="modal-error" id="sh-err"></div>
    <div class="modal-actions"><button class="btn ghost" id="sh-c">Cancelar</button>${list.length ? '<button class="btn" id="sh-ok">Enviar pedido</button>' : ''}</div>`, { wide: true });
  bg.querySelector('#sh-c').onclick = closeModal;
  if (!list.length) return;
  const f = bg.querySelector('#shf'), err = bg.querySelector('#sh-err');
  bg.querySelector('#sh-ok').onclick = async () => {
    err.textContent = '';
    const row = readShareForm(f, err, true); if (!row) return;
    try {
      bg.querySelector('#sh-ok').disabled = true;
      await PP.request({ patient_id: pid, patient_name: S.p.name, user_id: row.user_id, user_name: (NAMES[row.user_id] || {}).name || null,
        level: row.level, expires_at: row.expires_at, reason: row.note, consent_confirmed: true });
      closeModal(); toast('Pedido enviado à administradora'); await refresh('resumo');
    } catch (e) { err.textContent = MGMT.friendly(e); bg.querySelector('#sh-ok').disabled = false; }
  };
}

/* ================= notas clínicas (nota sobre o paciente para uma colega ou para a receção) ================= */
const PP_ST = { enviado: ['Enviada', 'novo'], lido: ['Lida', 'lido'], respondido: ['Respondida', 'resp'], arquivado: ['Arquivada', 'arq'] };
function ppLine(r) {
  const [l, c] = PP_ST[r.status] || PP_ST.enviado;
  const mine = MGMT.access && r.from_user === MGMT.access.uid;
  return `<div class="pp-it"><div class="pp-h"><b>${r.kind === 'admin' ? '📋 ' : '🩺 '}${mine ? '→ ' + esc(r.to_name || 'colega') : '← ' + esc(r.from_name || 'colega')}</b><span class="pp-st ${c}">${l}</span></div>
    <div class="pp-m">${fmtDate(r.created_at.slice(0, 10))} · ${esc(r.reason.slice(0, 110))}${r.reason.length > 110 ? '…' : ''}</div>
    ${mine && r.reply && 'from_seen_at' in r && !r.from_seen_at ? '<span class="pp-st resp">● nova resposta</span>' : ''}
    ${r.reply ? `<div class="pp-reply">💬 ${esc(r.reply)}<small> — ${fmtDate((r.replied_at || r.updated_at).slice(0, 10))}</small></div>` : ''}</div>`;
}
async function ppModal() {
  if (!navigator.onLine) { toast('Sem ligação: a nota só pode ser enviada com rede.'); return; }
  let cols = [];
  try { cols = await PP.colleagues(); } catch (e) { toast(MGMT.friendly(e)); return; }
  const p = S.p, minor = PX.isMinor(profile()), cs = consentStatus('partilha_profissionais');
  const last = S.sessions.slice().sort((a, b) => (b.session_date || '').localeCompare(a.session_date || ''))[0];
  const lastObs = last ? [last.reason, last.motor_obs].filter(Boolean).join('\n\n') : '';
  const contact = p.guardian_contact || p.phone || '';
  const isRecep = c => /rece[çc]|secretar|administrativ/i.test(c.role || '');
  const bg = openModal(`<h3>📝 Nota clínica</h3>
    <p class="hint">Nota sobre <b>${esc(p.name)}</b> para alguém da plataforma. Quem recebe vê <b>só esta nota</b> e a identificação mínima — não a ficha, o diário nem as fotos — e pode responder-te aqui.</p>
    ${cols.length ? `<form id="ppf" class="form-grid">
      <div class="full pp-kinds" role="radiogroup" aria-label="Tipo de nota">
        <label><input type="radio" name="kind" value="clinica" checked><b>🩺 Encaminhamento clínico</b><small>para uma colega (ex.: terapia da fala)</small></label>
        <label><input type="radio" name="kind" value="admin"><b>📋 Nota administrativa</b><small>para a receção: preço, faturação, marcações</small></label></div>
      <label class="f full">Para *<select name="to" required><option value="">— escolhe —</option>${cols.map(c => `<option value="${esc(c.user_id)}" data-recep="${isRecep(c) ? 1 : 0}">${esc(c.name)}${c.role ? ' — ' + esc(c.role) : ''}</option>`).join('')}</select></label>
      <label class="f full"><span class="pp-lbl-reason">Motivo do encaminhamento *</span><textarea name="reason" rows="3" required></textarea></label>
      <label class="f full pp-cli">O que observei / útil saber${lastObs ? ' <button type="button" class="linkbtn" id="pp-last">usar o motivo e a observação da última sessão</button>' : ''}<textarea name="observations" rows="5" placeholder="Achados relevantes, o que já foi feito, o que os pais referem…"></textarea></label>
      <label class="f full pp-cli">O que gostava de saber de volta <small>(opcional)</small><textarea name="ask" rows="2" placeholder="ex.: Se confirmas freio lingual curto, avisa-me para ajustar o tratamento."></textarea></label>
      <div class="full pp-prev"><b>Quem recebe vê do paciente:</b> ${esc(p.name)}<span class="pp-cli">${p.birth_date ? ` · ${esc(age(p.birth_date, null, ga()))}` : ''}</span>${minor && p.guardian_name ? ` · EE: ${esc(p.guardian_name)}` : ''}
        ${contact ? `<label class="chk" style="margin-top:.35rem"><input type="checkbox" name="contact" checked> Incluir o contacto (${esc(contact)})</label>` : ''}</div>
      <label class="chk full pp-cli"><input type="checkbox" name="consent" ${cs.key === 'ok' ? 'checked' : ''}> ${minor ? 'Os pais autorizaram' : 'O paciente autorizou'} partilhar esta informação com a colega
        <small>${cs.key === 'ok' ? `(consentimento “partilha com profissionais”: ${esc(cs.label.toLowerCase())})` : '(não há consentimento de partilha com profissionais registado na ficha)'}</small></label>
      <p class="full usage-note pp-adm">Só o nome${contact ? ' e o contacto' : ''} — nada clínico. Escreve só o necessário para a receção tratar do assunto.</p>
    </form>` : '<div class="empty-box">Ainda não há colegas na plataforma. A administradora pode criar acessos em Utilizadores.</div>'}
    <div class="modal-error" id="pp-err"></div>
    <div class="modal-actions"><button class="btn ghost" id="pp-c">${cols.length ? 'Cancelar' : 'Fechar'}</button>${cols.length ? '<button class="btn" id="pp-ok">Enviar</button>' : ''}</div>`, { wide: true });
  bg.querySelector('#pp-c').onclick = closeModal;
  if (!cols.length) return;
  const f = bg.querySelector('#ppf'), err = bg.querySelector('#pp-err');
  ['reason', 'observations', 'ask'].forEach(n => MGMT_TPL.attach(f[n], 'sessao'));
  const draft = PU.autosave(f, `nota:${pid}`);
  const kindNow = () => f.kind.value;
  const setKind = () => {
    const adm = kindNow() === 'admin';
    bg.querySelectorAll('.pp-cli').forEach(el => el.classList.toggle('hidden', adm));
    bg.querySelectorAll('.pp-adm').forEach(el => el.classList.toggle('hidden', !adm));
    bg.querySelector('.pp-lbl-reason').textContent = adm ? 'Mensagem *' : 'Motivo do encaminhamento *';
    f.reason.placeholder = adm ? 'ex.: Esta criança vai precisar de muitas consultas — preciso que o valor por consulta seja considerado.' : 'ex.: Sucção fraca e pouca lalação para a idade — peço avaliação de terapia da fala.';
  };
  f.querySelectorAll('[name=kind]').forEach(r => r.onchange = setKind);
  // escolher alguém da receção sugere logo a nota administrativa (e vice-versa)
  f.to.onchange = () => { const o = f.to.selectedOptions[0]; if (o && o.value) { f.kind.value = o.dataset.recep === '1' ? 'admin' : 'clinica'; setKind(); } };
  setKind();
  const lb = bg.querySelector('#pp-last'); if (lb) lb.onclick = () => { f.observations.value = (f.observations.value ? f.observations.value + '\n\n' : '') + lastObs; };
  bg.querySelector('#pp-ok').onclick = async () => {
    err.textContent = '';
    const to = cols.find(c => c.user_id === f.to.value);
    if (!to) { err.textContent = 'Escolhe a colega.'; return; }
    const adm = kindNow() === 'admin';
    if (f.reason.value.trim().length < 3) { err.textContent = adm ? 'Escreve a mensagem.' : 'Escreve o motivo do encaminhamento.'; f.reason.focus(); return; }
    if (!adm && !f.consent.checked) { err.textContent = `Confirma que ${minor ? 'os pais autorizaram' : 'o paciente autorizou'} a partilha.`; return; }
    const ct = f.contact && f.contact.checked ? contact : null;
    const patient = adm ? { name: p.name, guardian_name: minor ? (p.guardian_name || null) : null, contact: ct }
      : { name: p.name, birth_date: p.birth_date || null, profile: profile(), gestation_weeks: ga() || null, guardian_name: minor ? (p.guardian_name || null) : null, contact: ct };
    try {
      bg.querySelector('#pp-ok').disabled = true;
      await PP.send({ kind: adm ? 'admin' : 'clinica', patient_id: p.id, to_user: to.user_id, to_name: to.name, patient, reason: f.reason.value.trim(),
        observations: adm ? null : (f.observations.value.trim() || null), ask: adm ? null : (f.ask.value.trim() || null), consent_confirmed: !adm });
      draft.clear(); closeModal(); toast(`Enviado para ${to.name}`); await refresh(S.tab);
    } catch (e) { err.textContent = MGMT.friendly(e); bg.querySelector('#pp-ok').disabled = false; }
  };
}

/* ================= próxima revisão ================= */
function reviewModal(preset) {
  const cur = preset !== undefined ? preset : S.p.next_review_date;
  const base = todayISO();
  const bg = openModal(`<h3>Próxima revisão</h3>
    <p class="hint">Cria (ou atualiza) um lembrete “Revisão — ${esc(S.p.name)}” no painel, com essa data.</p>
    <div style="display:flex;gap:.4rem;flex-wrap:wrap;margin-bottom:.8rem">
      ${[2, 3, 4, 6, 8, 12].map(w => `<button class="tab" data-w="${w}">${w} semanas</button>`).join('')}
    </div>
    <label class="f">Data<input type="date" id="rv-date" value="${esc(cur || '')}" min="${base}"></label>
    <div class="modal-error" id="rv-err"></div>
    <div class="modal-actions">
      ${S.p.next_review_date ? '<button class="btn danger" id="rv-clear" style="margin-right:auto">Sem revisão</button>' : ''}
      <button class="btn ghost" id="rv-cancel">Cancelar</button><button class="btn" id="rv-save">Guardar</button></div>`);
  bg.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { bg.querySelector('#rv-date').value = addDays(base, b.dataset.w * 7); });
  bg.querySelector('#rv-cancel').onclick = closeModal;
  const save = async date => {
    try { await PD.setReview(S.p, date); closeModal(); toast(date ? 'Revisão marcada — lembrete criado' : 'Revisão removida'); await refresh(); }
    catch (e) { bg.querySelector('#rv-err').textContent = e.message; }
  };
  bg.querySelector('#rv-save').onclick = () => { const d = bg.querySelector('#rv-date').value; if (!d) { bg.querySelector('#rv-err').textContent = 'Escolhe uma data.'; return; } save(d); };
  const cl = bg.querySelector('#rv-clear'); if (cl) cl.onclick = () => save(null);
}

/* ================= dados ================= */
/* ---------- secções recolhíveis (Dados e anamnese) ----------
 * Cada secção é um <details>: o cabeçalho mostra quantos campos estão preenchidos.
 * O estado aberto/fechado fica guardado neste dispositivo. Por omissão só a
 * identificação está aberta. Os campos continuam no formulário mesmo fechados. */
const SEC_KEY = 'mgmt-anam-open';
const secState = () => { try { return JSON.parse(localStorage.getItem(SEC_KEY) || '{}'); } catch (e) { return {}; } };
const secSave = st => { try { localStorage.setItem(SEC_KEY, JSON.stringify(st)); } catch (e) { /* sem armazenamento: fica só nesta visita */ } };
function secOpen(key, title, defOpen) {
  const st = secState(), open = key in st ? st[key] : (defOpen !== undefined ? defOpen : key === 'ident');
  return `<details class="anam-sec" data-sec="${esc(key)}"${open ? ' open' : ''}><summary><span class="sec-t">${esc(title)}</span><span class="sec-n"></span></summary><div class="sec-body">`;
}
function secFilled(d) {
  const els = [...d.querySelectorAll('input[name], select[name], textarea[name]')].filter(el => !el.closest('.hidden'));
  const names = [...new Set(els.map(el => el.name))];
  const has = n => els.filter(el => el.name === n).some(el => (el.type === 'checkbox' || el.type === 'radio') ? el.checked : String(el.value || '').trim() !== '');
  return [names.filter(has).length, names.length];
}
function secCount(root) {
  (root || document).querySelectorAll('details.anam-sec').forEach(d => {
    const [a, b] = secFilled(d), n = d.querySelector('.sec-n');
    if (!n) return;
    n.textContent = !b ? '' : b === 1 ? (a ? 'preenchido' : 'vazio') : `${a} de ${b} preenchidos`;
    n.classList.toggle('done', b > 0 && a === b);
    n.classList.toggle('empty', a === 0);
  });
}
function secWire(root) {
  root.querySelectorAll('details.anam-sec').forEach(d => {
    if (d.dataset.wired) return;
    d.dataset.wired = '1';
    d.addEventListener('toggle', () => { const st = secState(); st[d.dataset.sec] = d.open; secSave(st); });
    d.addEventListener('input', () => secCount(d.parentNode));
    d.addEventListener('change', () => secCount(d.parentNode));
  });
  secCount(root);
}
function secAll(open, root) {
  const st = secState();
  (root || document.querySelector('#tab')).querySelectorAll('details.anam-sec').forEach(d => { d.open = open; st[d.dataset.sec] = open; });
  secSave(st);
}

function tabDados() {
  const p = S.p;
  if (!S.draft) S.draft = Object.assign({}, S.anam);
  const g = (k, v) => esc(v == null ? '' : v);
  $('#tab').innerHTML = `
    <div class="toolbar"><p class="hint" style="margin:0;font-size:.8rem;opacity:.75">Perguntas para o perfil <b id="an-prof">${esc(PX.PROFILES[profile()].label)}</b>. Os campos vazios não aparecem em lado nenhum.</p>
      <div class="sec-tools"><label class="chk" style="margin:0"><input type="checkbox" id="an-all" ${S.showAll ? 'checked' : ''}> Mostrar todas as secções</label>
        <button type="button" class="linkbtn" id="sec-open">Expandir tudo</button><button type="button" class="linkbtn" id="sec-close">Recolher tudo</button></div></div>

    ${secOpen('ident', 'Identificação e contactos')}
      <form id="pd" class="form-grid">
        <label class="f full">Nome *<input name="name" required value="${g('', p.name)}"></label>
        <label class="f">Data de nascimento<input name="birth_date" type="date" value="${g('', p.birth_date)}" max="${todayISO()}"></label>
        <label class="f">Perfil<select name="profile">${Object.entries(PX.PROFILES).map(([k, x]) => `<option value="${k}" ${k === profile() ? 'selected' : ''}>${x.icon} ${esc(x.label)}</option>`).join('')}</select></label>
        <label class="f">Sexo<select name="sex"><option value="">—</option><option value="F" ${p.sex === 'F' ? 'selected' : ''}>Feminino</option><option value="M" ${p.sex === 'M' ? 'selected' : ''}>Masculino</option></select></label>
        <label class="f">Clínica habitual<select name="usual_clinic_id">${clinicOptions(p.usual_clinic_id)}</select></label>
        <label class="f minor">Encarregado(a) de educação<input name="guardian_name" value="${g('', p.guardian_name)}"></label>
        <label class="f minor">Contacto do EE<input name="guardian_contact" value="${g('', p.guardian_contact)}"></label>
        <label class="f">Telefone<input name="phone" type="tel" value="${g('', p.phone)}"></label>
        <label class="f">Email<input name="email" type="email" value="${g('', p.email)}"></label>
        <label class="f">Profissão / escola<input name="occupation" value="${g('', p.occupation)}"></label>
      </form>
    </div></details>

    <form id="an"></form>

    ${secOpen('notas', 'Alertas, notas e acompanhamento')}
      <form id="pe" class="form-grid">
        <label class="f full">Alertas clínicos <small>(aparecem no topo da ficha — ex.: alergias, contraindicações)</small><textarea name="alerts" rows="2">${g('', p.alerts)}</textarea></label>
        <label class="f full">Notas internas <small>(nunca aparecem em relatórios)</small><textarea name="notes" rows="3">${g('', p.notes)}</textarea></label>
        <label class="chk full asym-opt"><input type="checkbox" name="asymmetry_tracking" ${p.asymmetry_tracking ? 'checked' : ''}> Acompanhar assimetria craniana</label>
        <label class="f asym-diag">Tipo de assimetria<select name="diagnosis">${Object.entries(PLG.DIAGNOSIS).map(([k, l]) => `<option value="${k}" ${k === (p.diagnosis || 'plagiocefalia') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="chk full"><input type="checkbox" name="archived" ${p.archived ? 'checked' : ''}> Alta / arquivar (deixa de aparecer em “Em acompanhamento”)</label>
      </form>
    </div></details>

    <div class="save-bar"><span class="st" id="an-st">${S.dirty ? 'Alterações por guardar.' : (Object.keys(S.anam || {}).length ? 'Guardado.' : 'Anamnese ainda não preenchida.')}</span>
      <button class="btn" id="pd-save">Guardar</button></div>
    <div class="modal-error" id="pd-err"></div>
    <div style="text-align:right;margin:1.2rem 0 .4rem"><button class="btn danger sm" id="pd-del">Apagar ficha</button></div>`;

  const f = $('#pd'), fe = $('#pe');
  const curProfile = () => f.profile.value;
  const markDirty = () => { S.dirty = true; $('#an-st').textContent = 'Alterações por guardar.'; };
  const drawAnam = () => {
    const pr = curProfile();
    const secs = PX.ANAMNESIS.filter(x => PX.inProfile(x, pr, S.showAll));
    $('#an').innerHTML = secs.map(x => `${secOpen('a:' + x.title, x.title)}<div class="form-grid">
      ${x.fields.filter(fl => PX.inProfile(fl, pr, S.showAll)).map(fl => field(fl, S.draft[fl.k])).join('')}</div></div></details>`).join('');
    secWire($('#an'));
    $('#an').querySelectorAll('textarea').forEach(t => MGMT_TPL.attach(t, 'sessao'));
    $('#an-prof').textContent = PX.PROFILES[pr].label;
    if (!MGMT.can('pac_anamnese', 'write') || !S.patWrite) $('#an').querySelectorAll('input, select, textarea').forEach(el => el.disabled = true);
  };
  const keepDraft = () => { if ($('#an').children.length) Object.assign(S.draft, collectAnam()); };
  const sync = () => {
    const pr = curProfile(), m = PX.isMinor(pr);
    f.querySelectorAll('.minor').forEach(el => el.classList.toggle('hidden', !m));
    fe.querySelector('.asym-opt').classList.toggle('hidden', !['bebe', 'crianca'].includes(pr) && !fe.asymmetry_tracking.checked);
    fe.querySelector('.asym-diag').classList.toggle('hidden', !fe.asymmetry_tracking.checked);
    secCount();
  };
  drawAnam(); sync();
  const wP = MGMT.can('pacientes', 'write') && S.patWrite, wA = MGMT.can('pac_anamnese', 'write') && S.patWrite;
  if (!MGMT.can('pac_anamnese')) { $('#an').classList.add('hidden'); $('#an-all').closest('label').classList.add('hidden'); }
  if (!wP) [f, fe].forEach(x => x.querySelectorAll('input, select, textarea').forEach(el => el.disabled = true));
  if (!wP && !wA) { $('.save-bar').classList.add('hidden'); $('#tab').insertAdjacentHTML('afterbegin', '<div class="ro-note">👁 Só leitura — a tua conta pode ver estes dados, mas não alterar.</div>'); }
  if (!(MGMT.access && MGMT.access.admin) && MGMT.configured) $('#pd-del').closest('div').classList.add('hidden');
  secWire($('#tab'));
  $('#sec-open').onclick = () => secAll(true);
  $('#sec-close').onclick = () => secAll(false);
  const draft = PU.autosave([f, $('#an'), fe], `dados:${pid}`);
  if (draft.restored) { keepDraft(); sync(); secCount(); S.dirty = true; $('#an-st').textContent = 'Rascunho recuperado — por guardar.'; }
  f.addEventListener('draft:discard', () => { S.dirty = false; S.draft = null; tabDados(); });
  ['#pd', '#an', '#pe'].forEach(sel => { $(sel).addEventListener('input', markDirty); $(sel).addEventListener('change', markDirty); });
  f.profile.onchange = () => { keepDraft(); drawAnam(); sync(); };   // o perfil muda as perguntas na hora
  fe.asymmetry_tracking.onchange = sync;
  f.birth_date.onchange = () => { if (f.profile.value !== 'gravida') { const np = PX.profileFromBirth(f.birth_date.value); if (np !== f.profile.value) { f.profile.value = np; keepDraft(); drawAnam(); } } sync(); };
  $('#an-all').onchange = e => { keepDraft(); S.showAll = e.target.checked; drawAnam(); };

  $('#pd-save').onclick = async () => {
    const err = $('#pd-err'); err.textContent = '';
    const d = Object.assign(readForm(f), readForm(fe));
    if (!d.name) { err.textContent = 'Indica o nome.'; f.closest('details').open = true; f.name.focus(); return; }
    d.id = p.id;
    d.asymmetry_tracking = fe.asymmetry_tracking.checked; d.archived = fe.archived.checked;
    if (!d.asymmetry_tracking) delete d.diagnosis;
    if (d.asymmetry_tracking && !d.birth_date) { err.textContent = 'Para acompanhar a assimetria craniana é precisa a data de nascimento.'; return; }
    if (!PX.isMinor(d.profile)) { d.guardian_name = null; d.guardian_contact = null; }
    d.usual_clinic_name = clinicName(d.usual_clinic_id);
    keepDraft();
    const data = Object.assign({}, S.draft);
    Object.keys(data).forEach(k => { if (data[k] === '' || data[k] == null || (typeof data[k] === 'number' && isNaN(data[k]))) delete data[k]; });
    try {
      $('#pd-save').disabled = true;
      if (wP) await PD.savePatient(d);
      if (wA) await PD.saveAnamnesis(pid, data);
      draft.clear(); S.dirty = false; S.draft = null; toast('Ficha guardada'); await refresh('dados');
    } catch (e) { err.textContent = MGMT.friendly(e); $('#pd-save').disabled = false; }
  };
  $('#pd-del').onclick = () => {
    const bg = openModal(`<h3>Apagar ficha</h3><p class="hint">Apaga definitivamente a ficha, anamnese, sessões, avaliações, medições, fotos e consentimentos de <b>${esc(p.name)}</b>. Isto não se pode desfazer — para dar alta, usa antes “Alta / arquivar”.</p>
      <label class="f">Escreve o nome do paciente para confirmar<input id="del-name" autocomplete="off"></label>
      <div class="modal-error" id="del-err"></div>
      <div class="modal-actions"><button class="btn ghost" id="del-c">Cancelar</button><button class="btn danger" id="del-ok">Apagar definitivamente</button></div>`);
    bg.querySelector('#del-c').onclick = closeModal;
    bg.querySelector('#del-ok').onclick = async () => {
      if (bg.querySelector('#del-name').value.trim().toLowerCase() !== p.name.trim().toLowerCase()) { bg.querySelector('#del-err').textContent = 'O nome não corresponde.'; return; }
      try { S.dirty = false; await PD.deletePatient(p.id); closeModal(); location.replace('./'); } catch (e) { bg.querySelector('#del-err').textContent = e.message; }
    };
  };
}
function collectAnam() {
  const nums = []; PX.ANAMNESIS.forEach(x => x.fields.forEach(fl => { if (fl.type === 'number') nums.push(fl.k); }));
  return readForm($('#an'), nums);
}

/* ================= diário clínico ================= */
const SOAP = [
  ['subjective', 'Subjetivo — o que refere / evolução desde a última sessão'],
  ['objective', 'Objetivo — avaliação e achados'],
  ['treatment', 'Tratamento — técnicas e zonas trabalhadas'],
  ['response', 'Resposta ao tratamento'],
  ['plan', 'Plano e indicações para casa'],
];
function tabDiario() {
  $('#tab').innerHTML = `<div class="toolbar"><h3 style="margin:0">Diário clínico</h3><button class="btn" id="d-new">＋ Nova sessão</button></div>
    ${S.sessions.length ? S.sessions.map(s => `<article class="entry ${esc(s.session_type)}">
      <div class="eh"><div><b>${fmtDate(s.session_date, true)}</b><div class="meta">${esc(PX.SESSION_TYPES[s.session_type] || '')}${s.clinic_name ? ' · ' + esc(s.clinic_name) : ''}${S.p.birth_date ? ' · ' + age(S.p.birth_date, s.session_date, ga()) : ''}</div></div>
        <div style="display:flex;gap:.3rem;align-items:center"><button class="btn ghost sm" data-par="${esc(s.id)}" title="Enviar aos pais um resumo com as indicações para casa">📨 ${PX.isMinor(profile()) ? 'Enviar aos pais' : 'Enviar resumo'}</button><button class="icon-btn" data-ed="${esc(s.id)}" title="Editar">✏️</button><button class="icon-btn" data-dl="${esc(s.id)}" title="Apagar">🗑</button></div></div>
      ${PX.SESSION_REASON.some(f => s[f.k]) ? `<div class="soap reason">${PX.SESSION_REASON.filter(f => s[f.k]).map(f => `<div class="${f.full ? 'full' : ''}"><span>${esc(f.label.split(' — ')[0])}</span><p>${esc(s[f.k])}</p></div>`).join('')}</div>` : ''}
      <div class="soap">${SOAP.filter(([k]) => s[k]).map(([k, l]) => `<div><span>${esc(l.split(' — ')[0])}</span><p>${esc(s[k])}</p></div>`).join('') || (PX.SESSION_REASON.some(f => s[f.k]) ? '' : '<div><p style="opacity:.6">Sem notas.</p></div>')}</div>
      ${sentLine(s)}
    </article>`).join('') : '<div class="empty-box">Sem sessões registadas.</div>'}`;
  $('#d-new').onclick = () => sessionModal();
  document.querySelectorAll('[data-par]').forEach(b => b.onclick = () => parentModal(S.sessions.find(x => x.id === b.dataset.par)));
  document.querySelectorAll('[data-revp]').forEach(b => b.onclick = async () => {
    if (!confirm('Revogar este link? Os pais deixam de conseguir abrir o resumo.')) return;
    try { await PD.revokeParentSummary(b.dataset.revp); toast('Link revogado'); await refresh('diario'); } catch (e) { alert(MGMT.friendly(e)); }
  });
  document.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => sessionModal(S.sessions.find(x => x.id === b.dataset.ed)));
  document.querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => {
    if (!confirm('Apagar este registo de sessão?')) return;
    try { await PD.remove('osteo_sessions', b.dataset.dl); toast('Sessão apagada'); await refresh(); } catch (e) { alert(MGMT.friendly(e)); }
  });
}
/* ================= resumo da consulta para os pais ================= */
function sentLine(s) {
  const list = (S.pshares || []).filter(x => x.session_id === s.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  if (!list.length) return '';
  const now = new Date().toISOString();
  return `<div class="sent">${list.map(x => {
    const state = x.revoked ? 'revogado' : (x.expires_at && x.expires_at < now) ? 'expirado' : x.expires_at ? 'válido até ' + fmtDate(x.expires_at) : 'sem validade';
    const views = x.view_count ? `aberto ${x.view_count}× (último ${fmtDate(x.last_viewed_at)})` : 'ainda não aberto';
    const active = !x.revoked && !(x.expires_at && x.expires_at < now);
    return `<div>📨 Resumo enviado ${fmtDate(x.created_at)} · ${views} · ${state}${active ? ` · <button class="linkbtn" data-copyp="${esc(x.token)}">copiar link</button> · <button class="linkbtn danger" data-revp="${esc(x.token)}">revogar</button>` : ''}</div>`;
  }).join('')}</div>`;
}
function defaultWarnings() {
  const p = profile();
  if (p === 'bebe' || p === 'crianca') return 'Contacte o pediatra ou o SNS 24 (808 24 24 24) se notar febre, vómitos repetidos, recusa em comer, sonolência fora do habitual, choro que não acalma ou dificuldade em respirar. Numa emergência, ligue 112.';
  if (p === 'gravida') return 'Contacte o obstetra ou vá à urgência se tiver perdas de sangue ou de líquido, contrações regulares antes do tempo, dor de cabeça forte, alterações da visão ou se sentir o bebé a mexer-se menos. Numa emergência, ligue 112.';
  return 'Contacte o seu médico se a dor aumentar muito ou não aliviar em repouso, ou se surgir perda de força, formigueiro persistente, febre ou alterações no controlo da urina. Numa emergência, ligue 112.';
}
function hasConsent() { return ['relatorios_pais', 'comunicacoes'].some(k => consentStatus(k).key === 'ok'); }
function parentModal(s) {
  const minor = PX.isMinor(profile());
  const who = minor ? 'os pais' : 'o paciente';
  const consented = hasConsent();
  const today = todayISO();
  const review = S.p.next_review_date && S.p.next_review_date >= today ? S.p.next_review_date : null;
  const bg = openModal(`<h3>📨 Resumo da consulta para ${who}</h3>
    <p class="hint">${esc(S.p.name)} · ${fmtDate(s.session_date, true)}. ${minor ? 'Os pais recebem' : 'O paciente recebe'} um link privado só com o que está abaixo — nada das notas clínicas.</p>
    <form id="pf" class="form-grid">
      <label class="f full">Indicações para casa<textarea name="summary" rows="6" required>${esc(s.parent_summary || s.plan || '')}</textarea></label>
      <label class="f full">Sinais de alerta <small>(texto sugerido — revê antes de enviar)</small><textarea name="warnings" rows="3">${esc(s.parent_warnings || defaultWarnings())}</textarea></label>
      ${review ? `<label class="chk full"><input type="checkbox" name="review" checked> Incluir a próxima consulta: ${fmtDate(review, true)}</label>` : ''}
      <label class="f">Validade do link<select name="days"><option value="30">30 dias</option><option value="90" selected>90 dias</option><option value="180">6 meses</option><option value="365">1 ano</option><option value="0">Sem validade</option></select></label>
      <label class="chk full">${consented ? `<input type="checkbox" name="consent" checked> Autorizado na ficha (envio de relatórios / comunicações)` : `<input type="checkbox" name="consent"> ${minor ? 'Os pais autorizaram' : 'O paciente autorizou'} receber este resumo <small>(não há consentimento registado na ficha)</small>`}</label>
    </form>
    <div class="modal-error" id="pf-err"></div>
    <div id="pf-res"></div>
    <div class="modal-actions" id="pf-acts"><button class="btn ghost" id="pf-c">Cancelar</button><button class="btn" id="pf-ok">Criar link</button></div>`, { wide: true });
  const f = bg.querySelector('#pf');
  MGMT_TPL.attach(f.summary, 'pais'); MGMT_TPL.attach(f.warnings, 'pais');
  const draft = PU.autosave(f, `resumo:${pid}:${s.id}`);
  bg.querySelector('#pf-c').onclick = closeModal;
  bg.querySelector('#pf-ok').onclick = async () => {
    const err = bg.querySelector('#pf-err'); err.textContent = '';
    const summary = f.summary.value.trim();
    if (!summary) { err.textContent = 'Escreve as indicações para casa.'; return; }
    if (!f.consent.checked) { err.textContent = `Confirma que ${who} ${minor ? 'autorizaram' : 'autorizou'} receber o resumo.`; return; }
    try {
      bg.querySelector('#pf-ok').disabled = true;
      const share = await PD.createParentSummary(s, { summary, warnings: f.warnings.value.trim(), consent: true,
        next_review_date: f.review && f.review.checked ? review : null, days: Number(f.days.value) });
      draft.clear();
      showParentResult(bg, share, s);
    } catch (e) { err.textContent = MGMT.friendly(e); bg.querySelector('#pf-ok').disabled = false; }
  };
}
function waNumber(n) { const d = String(n || '').replace(/\D/g, ''); return /^9\d{8}$/.test(d) ? '351' + d : d; }
function showParentResult(bg, share, s) {
  const url = PD.parentLink(share.token), minor = PX.isMinor(profile());
  const first = (minor ? (S.p.guardian_name || '') : S.p.name).trim().split(/\s+/)[0] || '';
  const kid = S.p.name.trim().split(/\s+/)[0];
  const msg = minor
    ? `Olá${first ? ' ' + first : ''}! Aqui fica o resumo da consulta d${S.p.sex === 'F' ? 'a' : S.p.sex === 'M' ? 'o' : 'e'} ${kid} de ${fmtDate(s.session_date, true)}, com as indicações para casa: ${url}`
    : `Olá${first ? ' ' + first : ''}! Aqui fica o resumo da consulta de ${fmtDate(s.session_date, true)}, com as indicações para casa: ${url}`;
  const num = waNumber(minor ? (S.p.guardian_contact || S.p.phone) : S.p.phone);
  const subj = `Resumo da consulta de ${fmtDate(s.session_date, true)}`;
  bg.querySelector('#pf').classList.add('hidden');
  bg.querySelector('#pf-res').innerHTML = `<div class="share-ok"><b>Link criado.</b> Envia-o por onde preferires:
    <input class="linkbox" readonly value="${esc(url)}">
    <div class="row-btns">
      <a class="btn wa sm" target="_blank" rel="noopener" href="https://wa.me/${num}?text=${encodeURIComponent(msg)}">WhatsApp${num ? '' : ' (escolher contacto)'}</a>
      <a class="btn sm" href="mailto:${esc(S.p.email || '')}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(msg)}">✉️ Email</a>
      <button class="btn ghost sm" id="pf-copy" type="button">Copiar link</button>
      <a class="btn ghost sm" target="_blank" rel="noopener" href="${esc(url)}">Pré-visualizar</a>
    </div></div>`;
  bg.querySelector('#pf-acts').innerHTML = '<button class="btn" id="pf-done">Fechar</button>';
  bg.querySelector('#pf-copy').onclick = () => copyText(url);
  bg.querySelector('#pf-done').onclick = async () => { closeModal(); await refresh('diario'); };
}
function copyText(t) {
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Link copiado'))
    .catch(() => { prompt('Copia o link:', t); });
}
document.addEventListener('click', e => { const b = e.target.closest('[data-copyp]'); if (b) copyText(PD.parentLink(b.dataset.copyp)); });

function sessionModal(s, opt) {
  const isNew = !s;
  s = s || { session_date: todayISO(), session_type: S.sessions.length || S.meas.length ? 'seguimento' : 'primeira', clinic_id: S.p.usual_clinic_id || (S.sessions[0] && S.sessions[0].clinic_id) || '' };
  if (isNew && opt && opt.date) s.session_date = opt.date;
  // primeira sessão: propõe o que já estava escrito (anamnese antiga ou ficha do paciente)
  const legacy = Object.keys(PX.LEGACY_REASON).filter(k => S.anam && S.anam[k]);
  if (isNew && !S.sessions.length) {
    Object.entries(PX.LEGACY_REASON).forEach(([old, k]) => { if (S.anam && S.anam[old]) s[k] = S.anam[old]; });
    if (!s.reason && S.p.main_complaint) s.reason = S.p.main_complaint;
    if (!s.referred_by && S.p.referred_by) s.referred_by = S.p.referred_by;
  }
  // "Motivo e subjetivo" é uma só caixa de texto livre. O que a sessão já tinha noutros
  // campos (subjetivo, desde quando, encaminhado por, expectativas) junta-se ao texto
  // ao editar, para nada se perder; ao guardar fica tudo em "reason".
  const merged = [s.reason, s.subjective,
    s.onset ? 'Desde: ' + s.onset : '', s.referred_by ? 'Encaminhado por: ' + s.referred_by : '', s.expectations ? 'Expectativas: ' + s.expectations : '']
    .filter(Boolean).join('\n\n');
  const showMotor = PX.inProfile(PX.SESSION_REASON.find(f => f.k === 'motor_obs'), profile(), false) || s.motor_obs;
  // sessão anterior (a mais recente antes desta)
  const prev = S.sessions.filter(x => x.id !== s.id && (x.session_date || '') <= (s.session_date || todayISO()))
    .sort((a, b) => (b.session_date || '').localeCompare(a.session_date || '') || (b.created_at || '').localeCompare(a.created_at || ''))[0];
  const prevHtml = prev ? (() => {
    const days = daysBetween(prev.session_date, s.session_date || todayISO());
    const items = [['Motivo e subjetivo', [prev.reason, prev.subjective].filter(Boolean).join('\n')], ['Objetivo', prev.objective], ['Desenvolvimento motor', prev.motor_obs],
      ['Tratamento', prev.treatment], ['Resposta', prev.response], ['Plano e indicações para casa', prev.plan]].filter(([, v]) => v);
    return `${secOpen('s:anterior', `Sessão anterior · ${fmtDate(prev.session_date)} (${days === 0 ? 'hoje' : days === 1 ? 'há 1 dia' : 'há ' + days + ' dias'})`, true)}
      <div class="prev-s"><div class="prev-meta">${esc(PX.SESSION_TYPES[prev.session_type] || 'Sessão')}${prev.clinic_name ? ' · ' + esc(prev.clinic_name) : ''}${S.p.next_review_date ? ' · revisão marcada para ' + fmtDate(S.p.next_review_date) : ''}</div>
      ${items.length ? items.map(([l, v]) => `<div class="prev-i"><span>${esc(l)}</span><p>${esc(v)}</p></div>`).join('') : '<p class="usage-note" style="margin:0">Sem notas nessa sessão.</p>'}
      </div></div></details>`;
  })() : '';
  // cada bloco recolhe-se (estado lembrado neste dispositivo; por omissão só o primeiro aberto)
  const SOAP_T = { subjective: 'Subjetivo', objective: 'Objetivo', treatment: 'Tratamento', response: 'Resposta ao tratamento', plan: 'Plano e indicações para casa' };
  const card = (key, title, inner, open) => `${secOpen('s:' + key, title, open)}<div class="form-grid">${inner}</div></div></details>`;
  const bg = openModal(`<h3>${isNew ? 'Nova sessão' : 'Editar sessão'}</h3>
    <p class="hint">${esc(S.p.name)} — notas clínicas internas (não aparecem nos relatórios dos pais).</p>
    <div class="sec-tools" style="justify-content:flex-end;margin:-.3rem 0 .6rem"><button type="button" class="linkbtn" id="sf-open">Expandir tudo</button><button type="button" class="linkbtn" id="sf-close">Recolher tudo</button></div>
    <form id="sf" class="sess-secs">
      ${prevHtml}
      ${card('base', 'Data, tipo e clínica', `
        <label class="f">Data<input type="date" name="session_date" value="${esc(s.session_date)}" required></label>
        <label class="f">Tipo<select name="session_type">${Object.entries(PX.SESSION_TYPES).map(([k, l]) => `<option value="${k}" ${k === s.session_type ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="f full">Clínica<select name="clinic_id">${clinicOptions(s.clinic_id)}</select></label>`, true)}
      ${card('motivo', 'Motivo e subjetivo', `<label class="f full"><small>Porque vem, o que os pais / o paciente referem e como evoluiu desde a última sessão</small><textarea name="reason" rows="5" placeholder="ex.: Mantém preferência rotacional para a direita; os pais notam menos choro e melhor sono desde a última sessão.">${esc(merged)}</textarea></label>`, true)}
      ${SOAP.filter(([k]) => k !== 'subjective').map(([k, l]) => card(k, SOAP_T[k] || l, `<label class="f full"><small>${esc(l)}</small><textarea name="${k}" rows="${k === 'treatment' ? 3 : 2}">${esc(s[k] || '')}</textarea></label>`
        + (k === 'objective' && showMotor ? `<label class="f full"><small>Desenvolvimento motor — o que observo</small><textarea name="motor_obs" rows="2" placeholder="Controlo da cabeça, rolar, sentar, gatinhar, simetria dos movimentos…">${esc(s.motor_obs || '')}</textarea></label>` : ''), true)).join('')}
      ${isNew ? card('revisao', 'Próxima revisão', `<label class="f full">Quando<select name="review"><option value="">Não marcar agora</option>${[1, 2, 3, 4, 6, 8, 12].map(w => `<option value="${w}">Daqui a ${w} semana${w > 1 ? 's' : ''}</option>`).join('')}</select><small>Cria um lembrete automático no painel.</small></label>`, true) : ''}
    </form>
    <div class="modal-error" id="sf-err"></div>
    <div class="modal-actions"><button class="btn ghost" id="sf-c">Cancelar</button><button class="btn" id="sf-ok">Guardar sessão</button></div>`, { wide: true });
  bg.querySelectorAll('textarea').forEach(t => MGMT_TPL.attach(t, 'sessao'));
  secWire(bg.querySelector('#sf'));
  bg.querySelector('#sf-open').onclick = () => secAll(true, bg);
  bg.querySelector('#sf-close').onclick = () => secAll(false, bg);
  const draft = PU.autosave(bg.querySelector('#sf'), `sessao:${pid}:${s.id || 'nova'}`);
  if (draft.restored) secCount(bg);
  bg.querySelector('#sf-c').onclick = closeModal;
  bg.querySelector('#sf-ok').onclick = async () => {
    const f = bg.querySelector('#sf'), d = readForm(f), weeks = d.review; delete d.review;
    if (!d.session_date) { f.session_date.closest('details').open = true; f.session_date.focus(); bg.querySelector('#sf-err').textContent = 'Indica a data.'; return; }
    d.clinic_name = clinicName(d.clinic_id); d.patient_id = pid; if (!isNew) d.id = s.id;
    // tudo o que era motivo/subjetivo fica no texto único
    Object.assign(d, { subjective: null, onset: null, expectations: null, referred_by: null });
    if (!showMotor) delete d.motor_obs;
    try {
      bg.querySelector('#sf-ok').disabled = true;
      await PD.save('osteo_sessions', d);
      // o motivo da sessão mais recente aparece na lista de pacientes; o primeiro encaminhamento fica na ficha
      const latest = S.sessions.every(x => x.id === d.id || x.session_date <= d.session_date);
      const upd = {};
      const mc = d.reason ? d.reason.split(/\n\s*\n/)[0].trim().slice(0, 300) : '';   // 1.º parágrafo = queixa principal
      if (mc && latest && mc !== S.p.main_complaint) upd.main_complaint = mc;
      if (s.referred_by && !S.p.referred_by) upd.referred_by = s.referred_by;   // encaminhamento vindo da anamnese antiga
      if (Object.keys(upd).length) await PD.savePatient(Object.assign({ id: pid }, upd));
      if (isNew && legacy.length) {   // já está na sessão: sai da anamnese
        const rest = Object.assign({}, S.anam); legacy.forEach(k => delete rest[k]);
        await PD.saveAnamnesis(pid, rest);
      }
      if (weeks) await PD.setReview(S.p, addDays(d.session_date, Number(weeks) * 7));
      else if (isNew && S.p.next_review_date && S.p.next_review_date <= d.session_date) await PD.setReview(S.p, null); // a revisão foi feita
      if (d.session_type === 'alta' && !S.p.archived && confirm('Sessão de alta registada. Arquivar a ficha (alta)?')) await PD.savePatient({ id: pid, archived: true });
      draft.clear(); closeModal(); toast(weeks ? 'Sessão guardada — revisão marcada' : 'Sessão guardada'); await refresh('diario');
    } catch (e) { bg.querySelector('#sf-err').textContent = e.message; bg.querySelector('#sf-ok').disabled = false; }
  };
}

/* ================= avaliação ================= */
function assessSecs() { return PX.ASSESSMENT.filter(s => PX.inProfile(s, profile(), false)); }
function tabAvaliacao() {
  const secs = assessSecs();
  const chartFields = secs.flatMap(s => s.fields.filter(f => f.chart));
  const rows = S.assessments.slice().sort((a, b) => a.assessed_on.localeCompare(b.assessed_on));
  const used = chartFields.filter(f => rows.some(r => r.data && r.data[f.k] != null && r.data[f.k] !== ''));
  $('#tab').innerHTML = `<div class="toolbar"><h3 style="margin:0">Avaliação ao longo do tempo</h3><button class="btn" id="a-new">＋ Nova avaliação</button></div>
    ${used.length && rows.length > 1 ? `<div class="panel"><h3>Evolução</h3><div class="chart-box"><canvas id="a-chart"></canvas></div><p class="chart-note">Valores registados em cada avaliação (sem previsões).</p></div>` : ''}
    ${S.assessments.length ? S.assessments.map(a => `<article class="entry">
      <div class="eh"><div><b>${fmtDate(a.assessed_on, true)}</b>${S.p.birth_date ? `<div class="meta">${age(S.p.birth_date, a.assessed_on, ga())}</div>` : ''}</div>
      <div><button class="icon-btn" data-ed="${esc(a.id)}" title="Editar">✏️</button><button class="icon-btn" data-dl="${esc(a.id)}" title="Apagar">🗑</button></div></div>
      <div class="metrics">${PX.ASSESSMENT.flatMap(s => s.fields).filter(f => a.data && a.data[f.k] != null && a.data[f.k] !== '').map(f => `<div class="metric"><span>${esc(f.label)}</span>${esc(a.data[f.k])}</div>`).join('')}</div>
      ${a.notes ? `<p style="font-size:.82rem;margin:.6rem 0 0;white-space:pre-line">${esc(a.notes)}</p>` : ''}
    </article>`).join('') : `<div class="empty-box">Sem avaliações. ${secs.length ? 'Regista a primeira para acompanhar a evolução (' + secs.map(s => s.title.toLowerCase()).join(', ') + ').' : ''}</div>`}`;
  $('#a-new').onclick = () => assessModal();
  document.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => assessModal(S.assessments.find(x => x.id === b.dataset.ed)));
  document.querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => {
    if (!confirm('Apagar esta avaliação?')) return;
    try { await PD.remove('osteo_assessments', b.dataset.dl); await refresh('avaliacao'); } catch (e) { alert(MGMT.friendly(e)); }
  });
  const cv = $('#a-chart');
  if (cv && window.Chart) {
    const colors = ['#5C7A5E', '#E2985F', '#5C7FA6', '#C0604A', '#8A9E3C', '#8a5ca6'];
    chart = new Chart(cv, { type: 'line',
      data: { labels: rows.map(r => fmtDate(r.assessed_on)),
        datasets: used.map((f, i) => ({ label: f.chart, data: rows.map(r => (r.data && r.data[f.k] !== '' && r.data[f.k] != null) ? Number(r.data[f.k]) : null),
          borderColor: colors[i % colors.length], backgroundColor: colors[i % colors.length], tension: .25, spanGaps: true, pointRadius: 4 })) },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
        scales: { y: { beginAtZero: true } } } });
  }
}
function assessModal(a) {
  const isNew = !a; a = a || { assessed_on: todayISO(), data: {} };
  const secs = assessSecs();
  const bg = openModal(`<h3>${isNew ? 'Nova avaliação' : 'Editar avaliação'}</h3>
    <p class="hint">Preenche só o que avaliaste. Os campos numéricos aparecem no gráfico de evolução.</p>
    <form id="af"><div class="form-grid" style="margin-bottom:.8rem"><label class="f">Data<input type="date" name="assessed_on" value="${esc(a.assessed_on)}"></label></div>
      ${secs.map(s => `<fieldset style="margin-bottom:.8rem"><legend>${esc(s.title)}</legend><div class="form-grid">${s.fields.map(f => field(f, a.data[f.k])).join('')}</div></fieldset>`).join('')}
      <label class="f full">Notas<textarea name="notes" rows="2">${esc(a.notes || '')}</textarea></label>
    </form>
    <div class="modal-error" id="af-err"></div>
    <div class="modal-actions"><button class="btn ghost" id="af-c">Cancelar</button><button class="btn" id="af-ok">Guardar</button></div>`, { wide: true });
  const draft = PU.autosave(bg.querySelector('#af'), `avaliacao:${pid}:${a.id || 'nova'}`);
  bg.querySelector('#af-c').onclick = closeModal;
  bg.querySelector('#af-ok').onclick = async () => {
    const nums = secs.flatMap(s => s.fields.filter(f => f.type === 'number').map(f => f.k));
    const raw = readForm(bg.querySelector('#af'), nums);
    const data = Object.assign({}, a.data);
    secs.forEach(s => s.fields.forEach(f => { const v = raw[f.k]; if (v === '' || v == null || (typeof v === 'number' && isNaN(v))) delete data[f.k]; else data[f.k] = v; }));
    try { await PD.save('osteo_assessments', { id: a.id, patient_id: pid, assessed_on: raw.assessed_on || todayISO(), data, notes: raw.notes }); draft.clear(); closeModal(); toast('Avaliação guardada'); await refresh('avaliacao'); }
    catch (e) { bg.querySelector('#af-err').textContent = e.message; }
  };
}

/* ================= assimetria craniana ================= */
function tabAssimetria() {
  const p = S.p;
  if (!p.asymmetry_tracking) {
    $('#tab').innerHTML = `<div class="panel" style="text-align:center"><h3>Assimetria craniana</h3>
      <p style="font-size:.88rem;opacity:.8;max-width:520px;margin:.3rem auto 1rem">Ativa para registar medições cranianas (CVAI e índice cefálico), ver gráficos e partilhar relatórios de evolução com os pais ou com outros profissionais.</p>
      ${p.birth_date ? '' : '<p class="modal-error">É precisa a data de nascimento (separador “Dados”).</p>'}
      <button class="btn" id="as-on" ${p.birth_date ? '' : 'disabled'}>Ativar acompanhamento</button></div>`;
    const b = $('#as-on'); if (b) b.onclick = async () => {
      try { await PD.savePatient({ id: pid, asymmetry_tracking: true, diagnosis: p.diagnosis || 'plagiocefalia' }); toast('Acompanhamento ativado'); await refresh('assimetria'); } catch (e) { alert(MGMT.friendly(e)); }
    };
    return;
  }
  const rows = S.meas.map(m => Object.assign({ date: m.measured_on }, m, PLG.compute(m)));
  const last = rows[rows.length - 1], sm = PLG.summary(rows);
  const badge = c => c ? `<span class="badge" style="background:${c.bg};color:${c.color}">${esc(c.label)}</span>` : '';
  $('#tab').innerHTML = `<div class="panel"><div class="panel-head"><h3>Assimetria craniana · ${esc(PLG.DIAGNOSIS[p.diagnosis] || '')}</h3>
      <a class="btn blue" href="../Assimetrias/#p=${encodeURIComponent(pid)}">Abrir medições, gráficos e relatórios →</a></div>
    ${last ? `<div class="cards" style="margin:.4rem 0 1rem">
      <div class="card center"><div class="num">${PLG.fmt(last.cvai, 2)}<small style="font-size:.9rem">%</small></div><div class="lbl">CVAI atual</div><div class="sub">${badge(last.cvaiClass)}</div></div>
      <div class="card center"><div class="num">${PLG.fmt(last.ci)}</div><div class="lbl">Índice cefálico</div><div class="sub">${badge(last.ciClass)}</div></div>
      <div class="card center"><div class="num">${sm.cvaiTrend ? `<span class="trend ${sm.cvaiTrend.key}" style="font-size:1.4rem">${sm.cvaiTrend.icon} ${PLG.fmtSigned(sm.cvaiDelta, 2)}</span>` : '—'}</div><div class="lbl">CVAI desde a 1.ª medição</div></div>
      <div class="card center"><div class="num">${rows.length}</div><div class="lbl">Medições</div><div class="sub">última ${fmtDate(last.measured_on)}</div></div>
    </div>
    <div class="table-wrap"><table><thead><tr><th>Data</th><th>Idade</th><th>CVAI</th><th>IC</th><th>Clínica</th></tr></thead><tbody>
      ${rows.slice().reverse().map(r => `<tr><td>${fmtDate(r.measured_on)}</td><td>${p.birth_date ? age(p.birth_date, r.measured_on, ga()) : ''}</td><td>${PLG.fmt(r.cvai, 2)}% ${badge(r.cvaiClass)}</td><td>${PLG.fmt(r.ci)} ${badge(r.ciClass)}</td><td>${esc(r.clinic_name || '')}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty-box">Ainda sem medições. Regista a primeira no módulo de Assimetrias Cranianas.</div>'}
  </div>`;
}

/* ================= fotos ================= */
let compareSel = [];
async function tabFotos() {
  const all = S.photos.map(f => ({ id: f.id, src: 'photo', path: f.path, thumb: f.thumb_path || f.path, date: f.taken_on, view: f.view, notes: f.notes, size: f.size_bytes, row: f }))
    .concat(S.meas.filter(m => m.photo_path).map(m => ({ id: 'm-' + m.id, src: 'meas', path: m.photo_path, thumb: m.photo_path, date: m.measured_on, view: 'topo', notes: 'Foto da medição craniana' })))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const total = S.photos.reduce((t, f) => t + (f.size_bytes || 0), 0);
  $('#tab').innerHTML = `<div class="panel"><div class="panel-head"><h3>Fotos</h3><div style="display:flex;gap:.4rem;flex-wrap:wrap">
      <button class="btn ghost" id="f-cmp" ${all.length < 2 ? 'disabled' : ''}>⇆ Comparar lado a lado</button><button class="btn" id="f-up">＋ Adicionar fotos</button></div></div>
    ${consentStatus('fotos').key !== 'ok' ? '<div class="chk consent" style="margin:0 0 .8rem">⚠ Não há consentimento de recolha de fotografias registado para este paciente.</div>' : ''}
    <p class="hint" id="f-hint" style="font-size:.78rem;opacity:.7;margin:0 0 .7rem">${compareSel.length ? '' : 'As fotos são comprimidas antes do envio (≈1280 px) e guardadas no armazenamento privado.'}</p>
    ${all.length ? `<div class="gallery">${all.map(x => `<div class="ph ${compareSel.includes(x.id) ? 'sel' : ''}" data-id="${esc(x.id)}">
      ${compareSel.includes(x.id) ? `<span class="pick">${compareSel.indexOf(x.id) + 1}</span>` : ''}
      <img alt="" loading="lazy" data-path="${esc(x.thumb)}"><div class="cap">${fmtDate(x.date)} · ${esc(PX.PHOTO_VIEWS[x.view] || '')}${x.src === 'meas' ? ' · medição' : ''}</div></div>`).join('')}</div>
      <p class="usage-note">${S.photos.length} foto(s) da ficha · ${(total / 1024 / 1024).toFixed(1)} MB${S.meas.some(m => m.photo_path) ? ' · inclui fotos das medições cranianas' : ''}</p>`
      : '<div class="empty-box">Sem fotos.</div>'}</div>`;
  const urls = await PD.signedUrls(all.map(x => x.thumb)).catch(() => ({}));
  document.querySelectorAll('.ph img').forEach(img => { if (urls[img.dataset.path]) img.src = urls[img.dataset.path]; });
  let comparing = compareSel.length > 0;
  $('#f-up').onclick = photoUpload;
  $('#f-cmp').onclick = () => {
    comparing = !comparing; compareSel = []; tabFotosSelUI(comparing);
  };
  tabFotosSelUI(comparing);
  document.querySelectorAll('.ph').forEach(el => el.onclick = async () => {
    const x = all.find(i => i.id === el.dataset.id);
    if (comparing) {
      compareSel = compareSel.includes(x.id) ? compareSel.filter(i => i !== x.id) : compareSel.concat(x.id).slice(-2);
      document.querySelectorAll('.ph').forEach(p => { p.classList.toggle('sel', compareSel.includes(p.dataset.id)); const k = p.querySelector('.pick'); if (k) k.remove(); if (compareSel.includes(p.dataset.id)) p.insertAdjacentHTML('afterbegin', `<span class="pick">${compareSel.indexOf(p.dataset.id) + 1}</span>`); });
      if (compareSel.length === 2) { const pair = compareSel.map(id => all.find(i => i.id === id)).sort((a, b) => (a.date || '').localeCompare(b.date || '')); compareSel = []; comparing = false; tabFotosSelUI(false); document.querySelectorAll('.ph').forEach(p => { p.classList.remove('sel'); const k = p.querySelector('.pick'); if (k) k.remove(); }); compareModal(pair); }
      return;
    }
    photoModal(x);
  });
}
function tabFotosSelUI(on) {
  const b = $('#f-cmp'); if (!b) return;
  b.textContent = on ? 'Cancelar comparação' : '⇆ Comparar lado a lado';
  $('#f-hint').textContent = on ? 'Escolhe duas fotos para comparar.' : 'As fotos são comprimidas antes do envio (≈1280 px) e guardadas no armazenamento privado.';
}
async function photoModal(x) {
  const urls = await PD.signedUrls([x.path]);
  const bg = openModal(`<h3>${fmtDate(x.date, true)} · ${esc(PX.PHOTO_VIEWS[x.view] || '')}</h3>
    <img src="${esc(urls[x.path] || '')}" alt="" style="width:100%;border-radius:12px;max-height:65vh;object-fit:contain;background:#f4f4f4">
    ${x.notes ? `<p style="font-size:.85rem">${esc(x.notes)}</p>` : ''}
    ${x.size ? `<p class="usage-note">${Math.round(x.size / 1024)} KB (foto + miniatura)</p>` : ''}
    <div class="modal-actions">${x.src === 'photo' ? '<button class="btn danger" id="ph-del" style="margin-right:auto">Apagar</button>' : '<span class="usage-note" style="margin-right:auto">Esta foto pertence a uma medição craniana.</span>'}<button class="btn ghost" id="ph-c">Fechar</button></div>`, { wide: true });
  bg.querySelector('#ph-c').onclick = closeModal;
  const d = bg.querySelector('#ph-del');
  if (d) d.onclick = async () => { if (!confirm('Apagar esta foto?')) return; try { await PD.deletePhoto(x.row); closeModal(); toast('Foto apagada'); await refresh('fotos'); } catch (e) { alert(MGMT.friendly(e)); } };
}
async function compareModal(pair) {
  const urls = await PD.signedUrls(pair.map(x => x.path));
  const bg = openModal(`<h3>Comparação</h3><p class="hint">${daysBetween(pair[0].date, pair[1].date)} dias entre as duas fotos.</p>
    <div class="compare">${pair.map(x => `<figure><img src="${esc(urls[x.path] || '')}" alt=""><figcaption>${fmtDate(x.date, true)}${S.p.birth_date ? ' · ' + age(S.p.birth_date, x.date, ga()) : ''}<br>${esc(PX.PHOTO_VIEWS[x.view] || '')}</figcaption></figure>`).join('')}</div>
    <div class="modal-actions"><button class="btn ghost" id="cm-c">Fechar</button></div>`, { wide: true });
  bg.querySelector('#cm-c').onclick = closeModal;
}
function photoUpload() {
  const bg = openModal(`<h3>Adicionar fotos</h3>
    <p class="hint">As fotos são reduzidas e comprimidas no teu dispositivo antes do envio (normalmente 100–250 KB cada).</p>
    <form id="uf" class="form-grid">
      <label class="f full">Fotos<input type="file" name="files" accept="image/*" multiple></label>
      <label class="f">Data<input type="date" name="taken_on" value="${todayISO()}"></label>
      <label class="f">Vista<select name="view">${Object.entries(PX.PHOTO_VIEWS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="f full">Notas<input name="notes"></label>
    </form>
    <div class="usage-note" id="uf-st"></div>
    <div class="modal-error" id="uf-err"></div>
    <div class="modal-actions"><button class="btn ghost" id="uf-c">Cancelar</button><button class="btn" id="uf-ok">Enviar</button></div>`);
  bg.querySelector('#uf-c').onclick = closeModal;
  bg.querySelector('#uf-ok').onclick = async () => {
    const f = bg.querySelector('#uf'), files = [...f.files.files];
    if (!files.length) { bg.querySelector('#uf-err').textContent = 'Escolhe pelo menos uma foto.'; return; }
    bg.querySelector('#uf-ok').disabled = true;
    let orig = 0, fin = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        bg.querySelector('#uf-st').textContent = `A comprimir e enviar ${i + 1} de ${files.length}…`;
        const row = await PD.uploadPhoto(files[i], pid, { taken_on: f.taken_on.value || todayISO(), view: f.view.value, notes: f.notes.value });
        orig += files[i].size; fin += row.size_bytes || 0;
      }
      closeModal(); toast(`${files.length} foto(s) guardada(s) · ${(orig / 1048576).toFixed(1)} MB → ${(fin / 1048576).toFixed(2)} MB`); await refresh('fotos');
    } catch (e) { bg.querySelector('#uf-err').textContent = e.message; bg.querySelector('#uf-ok').disabled = false; }
  };
}

/* ================= consentimentos ================= */
function tabConsent() {
  const minor = PX.isMinor(profile());
  $('#tab').innerHTML = `<div class="panel"><div class="panel-head"><h3>Consentimentos (RGPD)</h3><button class="btn" id="c-new">＋ Registar consentimento</button></div>
    <p class="hint" style="font-size:.78rem;opacity:.7;margin:-.3rem 0 .8rem">${minor ? 'Paciente menor — o consentimento é dado pelo(a) encarregado(a) de educação.' : 'Consentimento dado pelo próprio paciente.'} Cada registo fica guardado com data e forma de recolha; ao revogar, o histórico mantém-se.</p>
    ${Object.entries(PX.CONSENTS).map(([k, c]) => { const st = consentStatus(k); return `<div class="consent"><div><div class="cl">${esc(c.label)}</div><div class="ch">${esc(c.hint)}</div></div>
      <div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap"><span class="cs ${st.key}">${st.key === 'ok' ? '✔ ' : st.key === 'no' ? '✖ ' : ''}${esc(st.label)}${st.row && st.row.granted_by ? ' · ' + esc(st.row.granted_by) : ''}</span>
      ${st.key === 'ok' ? `<button class="btn danger sm" data-rev="${esc(st.row.id)}">Revogar</button>` : `<button class="btn ghost sm" data-add="${k}">Registar</button>`}</div></div>`; }).join('')}
  </div>
  ${S.consents.length ? `<div class="panel"><h3>Histórico</h3><div class="table-wrap"><table><thead><tr><th>Data</th><th>Consentimento</th><th>Decisão</th><th>Por</th><th>Forma</th><th></th></tr></thead><tbody>
    ${S.consents.map(c => `<tr><td>${fmtDate(c.granted_on)}</td><td>${esc((PX.CONSENTS[c.consent_type] || {}).label || c.consent_type)}</td><td>${c.granted ? (c.revoked_on ? 'Autorizado · revogado ' + fmtDate(c.revoked_on) : 'Autorizado') : 'Recusado'}</td><td>${esc(c.granted_by || '')}${c.relationship ? ` (${esc(c.relationship)})` : ''}</td><td>${esc(c.method || '')}</td><td><button class="icon-btn" data-dl="${esc(c.id)}" title="Apagar registo (engano)">🗑</button></td></tr>`).join('')}
  </tbody></table></div></div>` : ''}`;
  $('#c-new').onclick = () => consentModal();
  document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => consentModal(b.dataset.add));
  document.querySelectorAll('[data-rev]').forEach(b => b.onclick = async () => {
    if (!confirm('Registar a revogação deste consentimento com a data de hoje?')) return;
    try { await PD.save('osteo_consents', { id: b.dataset.rev, revoked_on: todayISO() }); toast('Consentimento revogado'); await refresh('consentimentos'); } catch (e) { alert(MGMT.friendly(e)); }
  });
  document.querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => {
    if (!confirm('Apagar este registo? Usa apenas para corrigir um engano — para retirar uma autorização usa “Revogar”.')) return;
    try { await PD.remove('osteo_consents', b.dataset.dl); await refresh('consentimentos'); } catch (e) { alert(MGMT.friendly(e)); }
  });
}
function consentModal(type) {
  const minor = PX.isMinor(profile());
  const bg = openModal(`<h3>Registar consentimento</h3>
    <form id="cf" class="form-grid">
      <div class="full" style="display:flex;flex-direction:column;gap:.35rem">${Object.entries(PX.CONSENTS).map(([k, c]) => `<label class="chk" style="margin:0"><input type="checkbox" name="t_${k}" ${!type || k === type ? (type || ['dados_saude', 'fotos', 'relatorios_pais'].includes(k) ? 'checked' : '') : ''}> ${esc(c.label)}</label>`).join('')}</div>
      <label class="f">Decisão<select name="granted"><option value="1">Autoriza</option><option value="0">Não autoriza</option></select></label>
      <label class="f">Data<input type="date" name="granted_on" value="${todayISO()}" max="${todayISO()}"></label>
      <label class="f">Dado por<input name="granted_by" value="${esc(minor ? (S.p.guardian_name || '') : S.p.name)}"></label>
      <label class="f">Relação<select name="relationship">${(minor ? ['Mãe', 'Pai', 'Tutor(a) legal', 'Outro'] : ['Próprio(a)', 'Representante legal']).map(o => `<option>${o}</option>`).join('')}</select></label>
      <label class="f full">Forma de recolha<select name="method"><option>Formulário em papel assinado</option><option>Formulário digital</option><option>Verbal, registado em consulta</option><option>Email</option></select></label>
      <label class="f full">Notas<input name="notes"></label>
    </form>
    <div class="modal-error" id="cf-err"></div>
    <div class="modal-actions"><button class="btn ghost" id="cf-c">Cancelar</button><button class="btn" id="cf-ok">Registar</button></div>`);
  bg.querySelector('#cf-c').onclick = closeModal;
  bg.querySelector('#cf-ok').onclick = async () => {
    const f = bg.querySelector('#cf'), d = readForm(f);
    const types = Object.keys(PX.CONSENTS).filter(k => f['t_' + k].checked);
    if (!types.length) { bg.querySelector('#cf-err').textContent = 'Escolhe pelo menos um consentimento.'; return; }
    if (!d.granted_by) { bg.querySelector('#cf-err').textContent = 'Indica quem dá o consentimento.'; return; }
    try {
      for (const t of types) await PD.save('osteo_consents', { patient_id: pid, consent_type: t, granted: d.granted === '1', granted_on: d.granted_on || todayISO(),
        granted_by: d.granted_by, relationship: d.relationship, method: d.method, notes: d.notes });
      closeModal(); toast('Consentimento registado'); await refresh('consentimentos');
    } catch (e) { bg.querySelector('#cf-err').textContent = e.message; }
  };
}
