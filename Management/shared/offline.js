/* Gravação robusta com ligação instável ("offline-first").
 *
 * - Cópia local (IndexedDB) das linhas lidas do Supabase: sem rede, as páginas
 *   continuam a mostrar os dados — incluindo o que ainda não foi enviado.
 * - Fila de envio: cada gravação é aplicada logo à cópia local, guardada na fila
 *   e enviada por ordem assim que houver ligação (também depois de fechar e
 *   reabrir o browser). As inserções levam um id gerado no browser e são
 *   enviadas como "upsert", por isso repetir um envio nunca duplica registos.
 * - Se o servidor recusar uma alteração (ex.: dados inválidos), a fila pára
 *   nessa alteração e o indicador fica vermelho para decidir o que fazer.
 *
 * Requer shared/auth.js (MGMT). Expõe window.OFF.
 */
(function (global) {
  'use strict';
  const DB_NAME = 'osteo-offline', DB_VER = 1;
  const PK = { osteo_anamnesis: 'patient_id', osteo_config: 'key', osteo_session_shares: 'token' };
  const pkOf = t => PK[t] || 'id';
  const CHILD_TABLES = ['osteo_session_shares', 'osteo_anamnesis', 'osteo_sessions', 'osteo_assessments', 'osteo_consents', 'osteo_photos', 'plg_measurements'];
  const sb = () => global.MGMT && global.MGMT.sb;

  /* ---------------- IndexedDB ---------------- */
  let dbp = null;
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('rows')) d.createObjectStore('rows');            // `${table}\u0001${pk}` → linha
        if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');          // caminho no Storage → Blob
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const tx = async (store, mode, fn) => {
    const d = await idb();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store);
      let out; Promise.resolve(fn(s)).then(v => { out = v; });
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  /* ---------------- cópia local em memória ---------------- */
  const mem = {};          // table → Map(pk → row)
  let outbox = [];         // operações por enviar (ordem de seq)
  const tbl = t => (mem[t] || (mem[t] = new Map()));
  const rk = (t, id) => t + '\u0001' + id;

  let readyP = null;
  const ready = () => readyP || (readyP = (async () => {
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      // a cópia local é de UMA pessoa: se outra entrar neste browser, apaga-se o que era da anterior
      // (cada pessoa só pode ver os seus pacientes — ver migração 2026-12-16-passa-palavra.sql)
      let uid = null, prev = null;
      try { uid = (JSON.parse(localStorage.getItem('mgmt-auth') || 'null') || {}).user; uid = uid && uid.id; prev = localStorage.getItem('osteo-offline-uid'); } catch (e) { /* ignora */ }
      if (uid && prev && prev !== uid) {
        await tx('rows', 'readwrite', s => s.clear());
        await tx('blobs', 'readwrite', s => s.clear());
      }
      if (uid) try { localStorage.setItem('osteo-offline-uid', uid); } catch (e) { /* ignora */ }
      await tx('rows', 'readonly', async s => {
        const [keys, vals] = await Promise.all([reqP(s.getAllKeys()), reqP(s.getAll())]);
        keys.forEach((k, i) => { const [t, id] = String(k).split('\u0001'); tbl(t).set(id, vals[i]); });
      });
      outbox = await tx('outbox', 'readonly', s => reqP(s.getAll()));
    } catch (e) { console.warn('[offline] IndexedDB indisponível', e); }
  })());

  async function persistRows(changes) {          // changes: [{t, id, row|null}]
    if (!changes.length) return;
    try {
      await tx('rows', 'readwrite', s => { changes.forEach(c => { c.row ? s.put(c.row, rk(c.t, c.id)) : s.delete(rk(c.t, c.id)); }); });
    } catch (e) { console.warn('[offline] não gravou a cópia local', e); }
  }
  const matches = (row, m) => Object.entries(m || {}).every(([k, v]) => row[k] === v);

  /** Aplica uma operação à cópia local (antes de ser enviada). */
  function applyLocal(op) {
    const ch = [], T = op.table && tbl(op.table), pk = op.table && pkOf(op.table);
    if (op.t === 'upsert') {
      const id = String(op.row[pk]); const row = Object.assign({}, T.get(id) || {}, op.row);
      T.set(id, row); ch.push({ t: op.table, id, row });
    } else if (op.t === 'update') {
      T.forEach((row, id) => { if (matches(row, op.match)) { const n = Object.assign({}, row, op.patch); T.set(id, n); ch.push({ t: op.table, id, row: n }); } });
    } else if (op.t === 'delete') {
      [...T.entries()].forEach(([id, row]) => { if (matches(row, op.match)) { T.delete(id); ch.push({ t: op.table, id, row: null }); } });
      if (op.table === 'plg_patients' && op.match.id) {   // apagar a ficha apaga tudo o que está ligado (como na base de dados)
        CHILD_TABLES.forEach(ct => [...tbl(ct).entries()].forEach(([id, row]) => { if (row.patient_id === op.match.id) { tbl(ct).delete(id); ch.push({ t: ct, id, row: null }); } }));
      }
    }
    return persistRows(ch);
  }

  /** Ids com alterações por enviar (a versão local é a que conta). */
  function pendingKeys() {
    const s = new Set();
    outbox.forEach(op => {
      if (!op.table) return;
      const pk = pkOf(op.table);
      if (op.t === 'upsert') s.add(rk(op.table, op.row[pk]));
      else if (op.match && op.match[pk] != null) s.add(rk(op.table, op.match[pk]));
      else tbl(op.table).forEach((row, id) => { if (matches(row, op.match)) s.add(rk(op.table, id)); });
    });
    return s;
  }

  /* ---------------- rede ---------------- */
  const NET_RE = /failed to fetch|networkerror|load failed|network request failed|fetch failed|err_internet|err_network|aborted|timeout|offline|sem ligação/i;
  const isNetErr = e => !navigator.onLine || !!(e && (NET_RE.test(String(e.message || e)) || e.status === 0 || e.name === 'AbortError'));
  let lastOnline = navigator.onLine;
  const online = () => navigator.onLine && lastOnline;

  /* ---------------- leitura com cópia local ----------------
   * scope: { coluna: valor } (ou null para a tabela toda). Com rede, substitui
   * a cópia local desse âmbito pelo que veio do servidor (menos o que está por
   * enviar). Sem rede, devolve a cópia local. */
  async function sync(table, scope) {
    await ready();
    const local = () => [...tbl(table).values()].filter(r => matches(r, scope));
    if (!sb()) return local();
    try {
      let q = sb().from(table).select('*');
      Object.entries(scope || {}).forEach(([k, v]) => { q = q.eq(k, v); });
      const { data, error } = await q;
      if (error) throw Object.assign(new Error(error.message), { status: error.code === '' ? 0 : undefined });
      noteOnline(true);
      const pend = pendingKeys(), T = tbl(table), pk = pkOf(table), ch = [];
      [...T.entries()].forEach(([id, row]) => { if (matches(row, scope) && !pend.has(rk(table, id))) { T.delete(id); ch.push({ t: table, id, row: null }); } });
      data.forEach(row => { const id = String(row[pk]); if (!pend.has(rk(table, id))) { T.set(id, row); ch.push({ t: table, id, row }); } });
      persistRows(ch);
      return local();
    } catch (e) {
      if (!isNetErr(e)) throw e;
      noteOnline(false); showStale();
      return local();
    }
  }
  const get = (table, id) => tbl(table).get(String(id)) || null;

  /* ---------------- fila de envio ---------------- */
  async function exec(op) {
    const s = sb();
    if (op.t === 'upsert') return s.from(op.table).upsert(op.row, { onConflict: op.onConflict || pkOf(op.table) });
    if (op.t === 'update' || op.t === 'delete') {
      let q = op.t === 'update' ? s.from(op.table).update(op.patch) : s.from(op.table).delete();
      Object.entries(op.match).forEach(([k, v]) => { q = q.eq(k, v); });
      return q;
    }
    if (op.t === 'upload') {
      const blob = await tx('blobs', 'readonly', st => reqP(st.get(op.path)));
      if (!blob) return { error: null };                     // já enviado noutra tentativa
      const r = await s.storage.from(op.bucket).upload(op.path, blob, { contentType: op.contentType || blob.type, upsert: true });
      if (!r.error) await tx('blobs', 'readwrite', st => st.delete(op.path));
      return r;
    }
    if (op.t === 'remove') return s.storage.from(op.bucket).remove(op.paths);
    return { error: { message: 'Operação desconhecida: ' + op.t } };
  }

  let flushing = null;
  /** Envia a fila por ordem. Pára na primeira falha de rede ou recusa do servidor. */
  function flush() {
    if (flushing) return flushing;
    const run = async () => {
      await ready();
      if (!sb() || !outbox.length) { render(); return; }
      if (!navigator.onLine) { noteOnline(false); return; }
      const ses = await global.MGMT.session();            // sem sessão válida não envia (evita recusas falsas)
      if (!ses || ses.offline) { render(); return; }
      render('sending');
      while (outbox.length) {
        const op = outbox[0];
        if (op.error) break;                                  // à espera de decisão
        let r;
        try { r = await exec(op); } catch (e) { r = { error: e }; }
        if (r && r.error) {
          if (isNetErr(r.error)) { noteOnline(false); break; }
          op.error = String(r.error.message || r.error);
          await tx('outbox', 'readwrite', s => s.put(op));
          break;
        }
        noteOnline(true);
        await tx('outbox', 'readwrite', s => s.delete(op.seq));
        outbox.shift();
        if (!outbox.length) flashSynced();
      }
      render();
    };
    const locked = navigator.locks ? () => navigator.locks.request('osteo-offline-flush', run) : run;
    flushing = locked().finally(() => { flushing = null; });
    return flushing;
  }

  /** Grava: aplica à cópia local, põe na fila e tenta enviar.
   *  Devolve 'sent' (já está no Supabase) ou 'queued' (fica no dispositivo).
   *  Se o servidor recusar uma destas operações, retira-as da fila e lança o erro. */
  async function commit(ops, blobs) {
    await ready();
    if (blobs) await tx('blobs', 'readwrite', s => { Object.entries(blobs).forEach(([p, b]) => s.put(b, p)); });
    const added = [];
    for (const op of ops) {
      const rec = Object.assign({ at: new Date().toISOString() }, op);
      rec.seq = await tx('outbox', 'readwrite', s => reqP(s.add(rec)));
      outbox.push(rec); added.push(rec);
      await applyLocal(rec);
    }
    render();
    await flush();
    const failed = added.find(op => op.error);
    if (failed) {
      const msg = failed.error;
      const seqs = new Set(added.map(o => o.seq));
      outbox = outbox.filter(o => !seqs.has(o.seq));
      await tx('outbox', 'readwrite', s => { seqs.forEach(q => s.delete(q)); });
      render(); flush();
      throw new Error(msg);
    }
    const queued = added.some(op => outbox.includes(op));
    return queued ? 'queued' : 'sent';
  }

  async function discard(seq) {
    outbox = outbox.filter(o => o.seq !== seq);
    await tx('outbox', 'readwrite', s => s.delete(seq));
    render(); flush();
  }
  async function retry(seq) {
    const op = outbox.find(o => o.seq === seq); if (!op) return;
    delete op.error; await tx('outbox', 'readwrite', s => s.put(op));
    flush();
  }
  async function blobUrl(path) {
    await ready();
    try { const b = await tx('blobs', 'readonly', s => reqP(s.get(path))); return b ? URL.createObjectURL(b) : null; } catch (e) { return null; }
  }
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));

  /* ---------------- indicador de estado ---------------- */
  const css = `
  .off-pill{ position:fixed; left:12px; bottom:12px; z-index:300; display:flex; align-items:center; gap:.45rem; max-width:calc(100vw - 24px);
    padding:.5rem .85rem; border-radius:999px; font:500 .76rem/1.25 Inter, system-ui, sans-serif; box-shadow:0 10px 24px -12px rgba(0,0,0,.4);
    background:#FFF3E3; color:#7a4a17; border:1px solid #F0D3A6; cursor:pointer; }
  .off-pill.ok{ background:#E7F0E4; color:#33452F; border-color:#BFD3BA; }
  .off-pill.err{ background:#F9E1DA; color:#7E2F1E; border-color:#E5A796; }
  .off-pill.hidden{ display:none; }
  .off-pill .dot{ width:8px; height:8px; border-radius:50%; background:currentColor; flex:none; }
  .off-pill.sending .dot{ animation:offp 1s infinite alternate; }
  @keyframes offp{ to{ opacity:.25; } }
  .off-stale{ position:sticky; top:0; z-index:250; background:#FFF3E3; color:#7a4a17; border-bottom:1px solid #F0D3A6; text-align:center;
    font:500 .76rem/1.4 Inter, system-ui, sans-serif; padding:.4rem .8rem; }
  .off-panel{ position:fixed; left:12px; bottom:58px; z-index:301; width:min(420px, calc(100vw - 24px)); max-height:60vh; overflow:auto;
    background:#FFFDF8; border:1px solid #B9CDCB; border-radius:14px; box-shadow:0 20px 40px -20px rgba(0,0,0,.4); padding:.8rem .9rem;
    font:400 .8rem/1.4 Inter, system-ui, sans-serif; color:#33452F; }
  .off-panel h4{ margin:0 0 .5rem; font-size:.86rem; }
  .off-panel .it{ border-top:1px solid #E3EAE4; padding:.45rem 0; }
  .off-panel .it.err{ color:#7E2F1E; }
  .off-panel button{ font:inherit; font-size:.72rem; border-radius:999px; padding:.2rem .6rem; border:1px solid #B9CDCB; background:#fff; cursor:pointer; margin:.3rem .3rem 0 0; }`;
  let pill, panel, stale, flashT;
  function ui() {
    if (pill || !document.body) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    pill = document.createElement('div'); pill.className = 'off-pill hidden'; pill.setAttribute('role', 'status');
    pill.onclick = togglePanel; document.body.appendChild(pill);
  }
  const LABEL = { plg_patients: 'ficha do paciente', osteo_sessions: 'sessão', osteo_anamnesis: 'anamnese', osteo_assessments: 'avaliação',
    osteo_consents: 'consentimento', osteo_photos: 'foto', plg_measurements: 'medição craniana', osteo_tasks: 'lembrete', osteo_session_shares: 'resumo para os pais' };
  const describe = op => op.t === 'upload' ? 'envio de foto' : op.t === 'remove' ? 'remoção de ficheiro'
    : `${op.t === 'delete' ? 'apagar' : op.t === 'update' ? 'alterar' : 'gravar'} ${LABEL[op.table] || op.table}`;
  function render(state) {
    ui(); if (!pill) return;
    const n = outbox.length, err = outbox.find(o => o.error);
    if (!n && state !== 'synced') { if (!flashT) pill.classList.add('hidden'); if (panel) panel.remove(), panel = null; return; }
    pill.classList.remove('hidden', 'ok', 'err', 'sending');
    if (err) { pill.classList.add('err'); pill.innerHTML = `<span class="dot"></span>Uma alteração foi recusada pelo servidor — toca para ver`; }
    else if (state === 'synced') { pill.classList.add('ok'); pill.innerHTML = '<span class="dot"></span>Tudo guardado no Supabase'; }
    else if (state === 'sending' && online()) { pill.classList.add('sending'); pill.innerHTML = `<span class="dot"></span>A enviar ${n} alteraç${n === 1 ? 'ão' : 'ões'}…`; }
    else pill.innerHTML = `<span class="dot"></span>${online() ? '' : 'Sem ligação · '}${n} alteraç${n === 1 ? 'ão guardada' : 'ões guardadas'} neste dispositivo`;
    if (panel) fillPanel();
  }
  function flashSynced() {
    clearTimeout(flashT); render('synced');
    flashT = setTimeout(() => { flashT = null; render(); }, 2500);
    hideStale();
    global.dispatchEvent(new CustomEvent('osteo:synced'));
  }
  function togglePanel() {
    if (panel) { panel.remove(); panel = null; return; }
    if (!outbox.length) return;
    panel = document.createElement('div'); panel.className = 'off-panel'; document.body.appendChild(panel); fillPanel();
  }
  function fillPanel() {
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    panel.innerHTML = `<h4>Alterações por enviar (${outbox.length})</h4>
      <p style="margin:0 0 .4rem;opacity:.75">Estão guardadas neste dispositivo e são enviadas automaticamente quando houver ligação. Não limpes os dados do browser até estarem enviadas.</p>
      ${outbox.map(op => `<div class="it ${op.error ? 'err' : ''}"><b>${esc(describe(op))}</b> · ${new Date(op.at).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
        ${op.error ? `<br>Recusada: ${esc(op.error)}<br><button data-retry="${op.seq}">Tentar de novo</button><button data-discard="${op.seq}">Descartar esta alteração</button>` : ''}</div>`).join('')}
      <button data-now>Enviar agora</button>`;
    panel.querySelectorAll('[data-retry]').forEach(b => b.onclick = e => { e.stopPropagation(); retry(Number(b.dataset.retry)); });
    panel.querySelectorAll('[data-discard]').forEach(b => b.onclick = e => { e.stopPropagation(); if (confirm('Descartar esta alteração? Não vai ser gravada no Supabase.')) discard(Number(b.dataset.discard)); });
    panel.querySelector('[data-now]').onclick = e => { e.stopPropagation(); flush(); };
  }
  function showStale() {
    if (stale || !document.body) return;
    stale = document.createElement('div'); stale.className = 'off-stale';
    stale.textContent = 'Sem ligação — a mostrar os dados guardados neste dispositivo. O que gravares é enviado quando a ligação voltar.';
    document.body.prepend(stale);
  }
  function hideStale() { if (stale) { stale.remove(); stale = null; } }
  function noteOnline(v) {
    if (v) hideStale();
    if (v === lastOnline) return;
    lastOnline = v; render();
    if (v) flush();
  }

  global.addEventListener('online', () => { lastOnline = true; hideStale(); render(); flush(); });
  global.addEventListener('offline', () => { lastOnline = false; render(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) flush(); });
  setInterval(() => { if (outbox.length) flush(); }, 30000);
  // avisa antes de sair se há alterações a meio do envio (continuam guardadas, mas convém saber)
  // só abre a base local em dispositivos com sessão de gestão (os pais, ao abrir um relatório, não ficam com nada guardado)
  const hasSession = () => { try { return !!localStorage.getItem('mgmt-auth'); } catch (e) { return false; } };
  const boot = () => { if (!hasSession()) return; ui(); ready().then(() => { render(); flush(); }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  global.OFF = {
    ready, sync, get, commit, flush, uuid, blobUrl, isNetErr, discard, retry,
    pending: () => outbox.length,
    all: table => [...tbl(table).values()],
  };
})(window);
