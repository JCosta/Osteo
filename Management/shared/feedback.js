/* Feedback da fase de homologação: botão "💬 Feedback" na barra de topo.
 * Quem usa a plataforma envia erros, melhorias e dúvidas à equipa técnica, que os
 * trata na página Feedback/. Junta automaticamente a página, o browser e o último
 * erro técnico — nunca o conteúdo do ecrã (que pode ter dados de pacientes). */
(function () {
  'use strict';
  if (window.MGMT_FEEDBACK) return;
  const M = () => window.MGMT;
  const PENDING = 'mgmt-fb-pending';
  const errors = [];
  const clean = s => String(s || '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b(?:\+?351\s?)?\d[\d\s]{7,}\d\b/g, '[número]')
    .replace(/\b[0-9a-f]{24,}\b/gi, '[token]').slice(0, 300);
  window.addEventListener('error', e => { errors.push(clean(e.message)); if (errors.length > 3) errors.shift(); });
  window.addEventListener('unhandledrejection', e => { errors.push(clean(e.reason && (e.reason.message || e.reason))); if (errors.length > 3) errors.shift(); });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function where() {
    // página e separador, sem parâmetros (o ?id= de um paciente não sai daqui)
    return location.pathname.replace(/^.*\/Management\//, '/').replace(/index\.html$/, '') + (/^#[a-z]+$/.test(location.hash) ? location.hash : '');
  }
  function context() {
    const a = (M() && M().access) || {};
    return {
      viewport: `${innerWidth}x${innerHeight}`, ecra: `${screen.width}x${screen.height}`, dpr: devicePixelRatio,
      browser: navigator.userAgent.slice(0, 200), online: navigator.onLine,
      perfil: a.admin ? 'administradora' : (a.role || null),
      erros: errors.slice(), pendentes_offline: window.OFF ? window.OFF.pending() : 0,
    };
  }
  async function send(row) {
    const m = M();
    const s = await m.session();
    const a = m.access || {};
    const { error } = await m.sb.from('osteo_feedback').insert(Object.assign({ status: 'novo' }, row, { created_by: s.user.id, author: a.name || s.user.email }));
    if (error) throw error;
  }
  function queue(row) {
    try { const q = JSON.parse(localStorage.getItem(PENDING) || '[]'); q.push(row); localStorage.setItem(PENDING, JSON.stringify(q.slice(-20))); } catch (e) { /* ignora */ }
  }
  async function flush() {
    let q; try { q = JSON.parse(localStorage.getItem(PENDING) || '[]'); } catch (e) { q = []; }
    if (!q.length || !navigator.onLine || !M() || !M().configured) return;
    const left = [];
    for (const row of q) { try { await send(row); } catch (e) { left.push(row); } }
    try { left.length ? localStorage.setItem(PENDING, JSON.stringify(left)) : localStorage.removeItem(PENDING); } catch (e) { /* ignora */ }
  }
  window.addEventListener('online', flush);
  setTimeout(flush, 3000);

  const KINDS = [['bug', '🐞', 'Erro'], ['melhoria', '💡', 'Melhoria'], ['duvida', '❓', 'Dúvida'], ['outro', '💬', 'Outro']];
  function open(kind) {
    const old = document.querySelector('.fb-bg'); if (old) old.remove();
    const hub = M().hubUrl;
    const bg = document.createElement('div');
    bg.className = 'fb-bg';
    bg.innerHTML = `<form class="fb-box" role="dialog" aria-modal="true" aria-labelledby="fb-h" novalidate>
      <h3 id="fb-h">Enviar feedback</h3>
      <p class="fb-sub">Vai diretamente para a equipa técnica. Responde-se aqui mesmo, em “Os meus pedidos”.</p>
      <div class="fb-kinds" role="radiogroup" aria-label="Tipo">${KINDS.map(([k, i, l]) => `<label><input type="radio" name="kind" value="${k}" ${k === (kind || 'bug') ? 'checked' : ''}><span>${i}</span>${l}</label>`).join('')}</div>
      <label class="fb-f">Resumo *<input name="title" maxlength="140" required placeholder="ex.: O botão Guardar da anamnese não responde"></label>
      <label class="fb-f">Detalhes <small id="fb-hint">— o que fizeste, o que esperavas e o que aconteceu</small><textarea name="description" rows="5" maxlength="4000"></textarea></label>
      <label class="fb-f">Impacto<select name="priority"><option value="normal">Normal</option><option value="bloqueia">Bloqueia o meu trabalho</option><option value="baixa">Baixo — quando houver tempo</option></select></label>
      <div class="fb-warn">🔒 Não escrevas nomes, contactos nem dados clínicos de pacientes. Se precisares de indicar um caso, descreve-o (“bebé de 4 meses, separador Diário”).</div>
      <div class="fb-ctx">Junta-se automaticamente: a página (<b>${esc(where())}</b>), o browser e o tamanho do ecrã${errors.length ? ', e o último erro técnico' : ''}.</div>
      <div class="fb-err" aria-live="polite"></div>
      <div class="fb-acts"><a href="${hub}Feedback/">Os meus pedidos</a><button type="button" class="fb-x">Cancelar</button><button type="submit" class="pri">Enviar</button></div>
    </form>`;
    document.body.appendChild(bg);
    const f = bg.querySelector('form'), err = bg.querySelector('.fb-err');
    const hints = { bug: '— o que fizeste, o que esperavas e o que aconteceu', melhoria: '— o que gostavas que fizesse e porque ajudava', duvida: '— o que querias fazer', outro: '' };
    f.querySelectorAll('[name=kind]').forEach(r => r.onchange = () => { bg.querySelector('#fb-hint').textContent = hints[r.value]; f.priority.closest('label').style.display = r.value === 'bug' ? '' : 'none'; });
    const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
    bg.querySelector('.fb-x').onclick = close;
    f.title.focus();
    f.onsubmit = async e => {
      e.preventDefault(); err.textContent = '';
      const title = f.title.value.trim();
      if (title.length < 3) { err.textContent = 'Escreve um resumo curto.'; f.title.focus(); return; }
      const kind = f.kind.value;
      const row = { kind, title, description: f.description.value.trim() || null, priority: kind === 'bug' ? f.priority.value : 'normal', page: where(), context: context() };
      const btn = f.querySelector('.pri'); btn.disabled = true;
      let msg = 'Obrigado! A equipa técnica já recebeu.';
      try { await send(row); }
      catch (ex) {
        if (!navigator.onLine || /fetch|network|abort|timeout/i.test(String(ex && ex.message))) { queue(row); msg = 'Sem ligação: fica guardado neste dispositivo e é enviado quando a rede voltar.'; }
        else { err.textContent = M().friendly(ex); btn.disabled = false; return; }
      }
      f.innerHTML = `<div class="fb-ok"><div style="font-size:2rem">✅</div><b>${esc(msg)}</b><p class="fb-sub">Podes acompanhar o estado em “Os meus pedidos”.</p></div>
        <div class="fb-acts"><a href="${hub}Feedback/">Os meus pedidos</a><button type="button" class="pri fb-x">Fechar</button></div>`;
      f.querySelector('.fb-x').onclick = close;
    };
  }
  window.MGMT_FEEDBACK = { open, flush, where, context };
})();
