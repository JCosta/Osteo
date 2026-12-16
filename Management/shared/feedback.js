/* Feedback da fase de homologação: botão "💬 Feedback" na barra de topo.
 * Quem usa a plataforma envia erros, melhorias e dúvidas à equipa técnica, que os
 * trata na página Feedback/. Junta automaticamente a página, o browser e o último
 * erro técnico. Imagens/capturas de ecrã só se a pessoa as anexar — com ferramenta
 * para TAPAR dados de pacientes antes de enviar — e ficam num bucket privado
 * (osteo-feedback): só quem enviou e a equipa técnica as veem. */
(function () {
  'use strict';
  if (window.MGMT_FEEDBACK) return;
  const M = () => window.MGMT;
  const PENDING = 'mgmt-fb-pending';
  const BUCKET = 'osteo-feedback', MAX_IMG = 3, MAX_SIDE = 1800;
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
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  async function send(row, images) {
    const m = M();
    const s = await m.session();
    const a = m.access || {};
    const id = row.id || uuid(), paths = [];
    for (const [i, blob] of (images || []).entries()) {
      const path = `${s.user.id}/${id}/${i + 1}.jpg`;
      const { error } = await m.sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
      paths.push(path);
    }
    const full = Object.assign({ status: 'novo' }, row, { id, created_by: s.user.id, author: a.name || s.user.email });
    if (paths.length) full.attachments = paths;
    const { error } = await m.sb.from('osteo_feedback').insert(full);
    if (error) throw error;
  }

  /* ---------- imagens: reduzir, colar, capturar, tapar ---------- */
  function loadImg(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Não foi possível ler a imagem.')); im.src = src; }); }
  async function toJpeg(source) {     // Blob/File ou canvas → JPEG com o lado maior ≤ MAX_SIDE
    let w, h, draw;
    if (source instanceof HTMLCanvasElement) { w = source.width; h = source.height; draw = source; }
    else { const url = URL.createObjectURL(source); try { draw = await loadImg(url); w = draw.naturalWidth; h = draw.naturalHeight; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); } }
    const k = Math.min(1, MAX_SIDE / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(draw, 0, 0, c.width, c.height);
    return new Promise(res => c.toBlob(b => res(b), 'image/jpeg', 0.86));
  }
  async function captureScreen(hideEl) {   // uma imagem do separador/janela/ecrã que a pessoa escolher
    hideEl.style.visibility = 'hidden';
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
      const v = document.createElement('video'); v.muted = true; v.srcObject = stream; await v.play();
      await new Promise(r => setTimeout(r, 350));
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
      return await toJpeg(c);
    } finally { if (stream) stream.getTracks().forEach(t => t.stop()); hideEl.style.visibility = ''; }
  }
  /** Editor simples: arrastar para tapar (retângulos pretos). Devolve o novo Blob ou null. */
  function redact(blob) {
    return new Promise(async resolve => {
      const url = URL.createObjectURL(blob), im = await loadImg(url);
      const ov = document.createElement('div'); ov.className = 'fb-bg fb-ed';
      ov.innerHTML = `<div class="fb-box fb-edbox"><h3>Tapar dados</h3><p class="fb-sub">Arrasta sobre nomes, contactos ou qualquer dado de paciente para o tapar. O que fica tapado não pode ser recuperado.</p>
        <div class="fb-cv"><canvas></canvas></div>
        <div class="fb-acts"><button type="button" data-a="undo">↶ Desfazer</button><button type="button" data-a="cancel">Cancelar</button><button type="button" class="pri" data-a="ok">Usar imagem</button></div></div>`;
      document.body.appendChild(ov);
      const cv = ov.querySelector('canvas'), g = cv.getContext('2d'), rects = [];
      cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      const paint = tmp => { g.drawImage(im, 0, 0); g.fillStyle = '#111'; rects.concat(tmp ? [tmp] : []).forEach(r => g.fillRect(r.x, r.y, r.w, r.h)); };
      paint();
      const pt = e => { const b = cv.getBoundingClientRect(), t = e.touches ? e.touches[0] : e; return { x: (t.clientX - b.left) * cv.width / b.width, y: (t.clientY - b.top) * cv.height / b.height }; };
      let start = null, cur = null;
      const norm = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
      const down = e => { e.preventDefault(); start = pt(e); cur = null; };
      const move = e => { if (!start) return; e.preventDefault(); cur = norm(start, pt(e)); paint(cur); };
      const up = () => { if (start && cur && cur.w > 4 && cur.h > 4) rects.push(cur); start = cur = null; paint(); };
      cv.addEventListener('mousedown', down); window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      cv.addEventListener('touchstart', down, { passive: false }); cv.addEventListener('touchmove', move, { passive: false }); cv.addEventListener('touchend', up);
      const done = async val => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); ov.remove(); URL.revokeObjectURL(url); resolve(val); };
      ov.querySelector('[data-a=undo]').onclick = () => { rects.pop(); paint(); };
      ov.querySelector('[data-a=cancel]').onclick = () => done(null);
      ov.querySelector('[data-a=ok]').onclick = async () => { paint(); done(rects.length ? await toJpeg(cv) : blob); };
    });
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
      <div class="fb-f">Imagens <small>— opcional, até ${MAX_IMG}. Também podes colar (Ctrl+V) uma captura de ecrã.</small>
        <div class="fb-imgs"></div>
        <div class="fb-imgbtns"><label class="fb-ib">📎 Anexar imagem<input type="file" accept="image/*" multiple hidden></label>
          ${navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia ? '<button type="button" class="fb-ib" data-cap>📷 Capturar ecrã</button>' : ''}</div></div>
      <label class="fb-f">Impacto<select name="priority"><option value="normal">Normal</option><option value="bloqueia">Bloqueia o meu trabalho</option><option value="baixa">Baixo — quando houver tempo</option></select></label>
      <div class="fb-warn">🔒 Não escrevas nomes, contactos nem dados clínicos de pacientes. Se precisares de indicar um caso, descreve-o (“bebé de 4 meses, separador Diário”). Nas imagens, usa <b>✏️ Tapar</b> para esconder dados de pacientes.</div>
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
    // ---- imagens
    const imgs = [], box = bg.querySelector('.fb-imgs'), fileIn = bg.querySelector('input[type=file]');
    const drawImgs = () => {
      box.innerHTML = imgs.map((b, i) => `<figure><img alt="Imagem ${i + 1}"><figcaption><button type="button" data-ed="${i}">✏️ Tapar</button><button type="button" data-rm="${i}" aria-label="Remover imagem ${i + 1}">✕</button></figcaption></figure>`).join('');
      box.querySelectorAll('img').forEach((im, i) => { const u = URL.createObjectURL(imgs[i]); im.src = u; im.onload = () => URL.revokeObjectURL(u); });
      box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { imgs.splice(+b.dataset.rm, 1); drawImgs(); });
      box.querySelectorAll('[data-ed]').forEach(b => b.onclick = async () => { const r = await redact(imgs[+b.dataset.ed]); if (r) { imgs[+b.dataset.ed] = r; drawImgs(); } });
      bg.querySelector('.fb-imgbtns').classList.toggle('hidden', imgs.length >= MAX_IMG);
    };
    const add = async files => {
      err.textContent = '';
      for (const file of files) {
        if (imgs.length >= MAX_IMG) { err.textContent = `No máximo ${MAX_IMG} imagens.`; break; }
        if (!/^image\//.test(file.type)) continue;
        try { imgs.push(await toJpeg(file)); } catch (e) { err.textContent = e.message; }
      }
      drawImgs();
    };
    fileIn.onchange = () => { add([...fileIn.files]); fileIn.value = ''; };
    bg.addEventListener('paste', e => { const fs = [...(e.clipboardData ? e.clipboardData.files : [])].filter(x => /^image\//.test(x.type)); if (fs.length) { e.preventDefault(); add(fs); } });
    const cap = bg.querySelector('[data-cap]');
    if (cap) cap.onclick = async () => {
      try { const b = await captureScreen(bg); if (b) { imgs.push(b); drawImgs(); const r = await redact(b); if (r) { imgs[imgs.length - 1] = r; drawImgs(); } } }
      catch (e) { if (e && e.name !== 'NotAllowedError' && e.name !== 'AbortError') err.textContent = 'Não foi possível capturar o ecrã: ' + (e.message || e); }
    };
    f.onsubmit = async e => {
      e.preventDefault(); err.textContent = '';
      const title = f.title.value.trim();
      if (title.length < 3) { err.textContent = 'Escreve um resumo curto.'; f.title.focus(); return; }
      const kind = f.kind.value;
      const row = { kind, title, description: f.description.value.trim() || null, priority: kind === 'bug' ? f.priority.value : 'normal', page: where(), context: context() };
      const btn = f.querySelector('.pri'); btn.disabled = true;
      let msg = 'Obrigado! A equipa técnica já recebeu.';
      try { await send(row, imgs); }
      catch (ex) {
        if (!navigator.onLine || /fetch|network|abort|timeout/i.test(String(ex && ex.message))) { queue(row); msg = 'Sem ligação: o texto fica guardado neste dispositivo e é enviado quando a rede voltar' + (imgs.length ? ' (as imagens não — volta a anexá-las depois, se forem precisas).' : '.'); }
        else { err.textContent = M().friendly(ex); btn.disabled = false; return; }
      }
      f.innerHTML = `<div class="fb-ok"><div style="font-size:2rem">✅</div><b>${esc(msg)}</b><p class="fb-sub">Podes acompanhar o estado em “Os meus pedidos”.</p></div>
        <div class="fb-acts"><a href="${hub}Feedback/">Os meus pedidos</a><button type="button" class="pri fb-x">Fechar</button></div>`;
      f.querySelector('.fb-x').onclick = close;
    };
  }
  window.MGMT_FEEDBACK = { open, flush, where, context };
})();
