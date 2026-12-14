/* Pacientes — acesso aos dados (Supabase). Requer shared/auth.js (MGMT). */
(function (global) {
  'use strict';
  const sb = () => global.MGMT.sb;
  const BUCKET = 'plg-photos';
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const nn = v => (v === '' || v === undefined ? null : v);

  /* ---------- fotos: compressão no browser ----------
   * Foto: lado maior 1280 px, WebP q≈0.75 (~100–200 KB). Miniatura: 320 px (~10–20 KB).
   * Browsers sem codificação WebP (ex.: Safari) gravam JPEG. */
  async function encode(bitmap, maxSide, quality) {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bitmap.width * scale); c.height = Math.round(bitmap.height * scale);
    c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
    const toBlob = (type, q) => new Promise(res => c.toBlob(res, type, q));
    let blob = await toBlob('image/webp', quality);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', Math.min(0.85, quality + 0.07));
    return blob;
  }
  async function compress(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bmp = await createImageBitmap(file); }
    const [full, thumb] = [await encode(bmp, 1280, 0.75), await encode(bmp, 320, 0.7)];
    bmp.close && bmp.close();
    return { full, thumb };
  }
  const ext = b => (b.type === 'image/webp' ? 'webp' : 'jpg');

  const now = () => new Date().toISOString();
  const byDesc = k => (a, b) => String(b[k] || '').localeCompare(String(a[k] || '')) || String(b.created_at || '').localeCompare(String(a.created_at || ''));
  const clean = row => { const r = {}; Object.keys(row).forEach(k => { r[k] = nn(row[k]); }); return r; };
  const O = () => global.OFF;

  const API = {
    /* ---------- pacientes ---------- */
    async listPatients() {
      const [patients, sessions, meas, anam] = await Promise.all([
        O().sync('plg_patients'), O().sync('osteo_sessions').catch(() => O().all('osteo_sessions')),
        O().sync('plg_measurements').catch(() => O().all('plg_measurements')),
        O().sync('osteo_anamnesis').catch(() => O().all('osteo_anamnesis')),
      ]);
      const gaOf = id => { const a = anam.find(r => r.patient_id === id); return a && a.data ? a.data.gestacao_semanas || null : null; };
      return patients.map(x => {
        const dates = sessions.filter(r => r.patient_id === x.id).map(r => r.session_date)
          .concat(meas.filter(r => r.patient_id === x.id).map(r => r.measured_on)).sort();
        return Object.assign({}, x, { last_visit: dates.length ? dates[dates.length - 1] : null, visits: dates.length, gestation_weeks: gaOf(x.id) });
      }).sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    },
    async getPatient(id) {
      const rows = await O().sync('plg_patients', { id });
      if (!rows.length) throw new Error(navigator.onLine ? 'Ficha não encontrada.' : 'Sem ligação, e esta ficha ainda não foi aberta neste dispositivo.');
      return Object.assign({}, rows[0]);
    },
    async savePatient(row) {
      const keys = ['name', 'birth_date', 'profile', 'sex', 'guardian_name', 'guardian_contact', 'phone', 'email', 'occupation',
        'referred_by', 'main_complaint', 'usual_clinic_id', 'usual_clinic_name', 'alerts', 'notes', 'archived', 'asymmetry_tracking', 'diagnosis'];
      const r = {}; keys.forEach(k => { if (k in row) r[k] = nn(row[k]); });
      if ('archived' in row) r.archived = !!row.archived;
      if ('asymmetry_tracking' in row) r.asymmetry_tracking = !!row.asymmetry_tracking;
      if (row.id) { await O().commit([{ t: 'update', table: 'plg_patients', match: { id: row.id }, patch: r }]); return Object.assign({}, O().get('plg_patients', row.id)); }
      const id = O().uuid();
      if (r.archived == null) r.archived = false;
      if (r.asymmetry_tracking == null) r.asymmetry_tracking = false;
      await O().commit([{ t: 'upsert', table: 'plg_patients', row: Object.assign({ id }, r) }]);
      return Object.assign({}, O().get('plg_patients', id));
    },
    async deletePatient(id) {
      const paths = O().all('osteo_photos').filter(x => x.patient_id === id).flatMap(x => [x.path, x.thumb_path])
        .concat(O().all('plg_measurements').filter(x => x.patient_id === id).map(x => x.photo_path)).filter(Boolean);
      const ops = [];
      if (paths.length) ops.push({ t: 'remove', bucket: BUCKET, paths });
      ops.push({ t: 'delete', table: 'osteo_tasks', match: { patient_id: id, kind: 'revisao', status: 'aberta' } });
      ops.push({ t: 'delete', table: 'plg_patients', match: { id } });
      await O().commit(ops);
    },

    /* ---------- anamnese ---------- */
    async getAnamnesis(pid) {
      const rows = await O().sync('osteo_anamnesis', { patient_id: pid });
      const d = rows[0] ? rows[0].data : {};
      return global.PX ? global.PX.normalizeAnamnesis(d) : (d || {});
    },
    async saveAnamnesis(pid, data) { await O().commit([{ t: 'upsert', table: 'osteo_anamnesis', row: { patient_id: pid, data } }]); },

    /* ---------- sessões / avaliações / consentimentos ---------- */
    async list(table, pid, order) {
      const rows = await O().sync(table, pid ? { patient_id: pid } : null);
      return rows.map(r => Object.assign({}, r)).sort(byDesc(order || 'created_at'));
    },
    async save(table, row) {
      const r = clean(row); delete r.id; delete r.created_at; delete r.updated_at;
      if (row.id) { await O().commit([{ t: 'update', table, match: { id: row.id }, patch: r }]); return Object.assign({}, O().get(table, row.id)); }
      const id = O().uuid();
      await O().commit([{ t: 'upsert', table, row: Object.assign({ id }, r) }]);
      const out = O().get(table, id);
      if (out && !out.created_at) out.created_at = now();     // só para ordenar na cópia local
      return Object.assign({}, out);
    },
    async remove(table, id) { await O().commit([{ t: 'delete', table, match: { id } }]); },
    async measurements(pid) {
      return (await O().sync('plg_measurements', { patient_id: pid })).map(r => Object.assign({}, r))
        .sort((a, b) => String(a.measured_on).localeCompare(String(b.measured_on)));
    },

    /* ---------- próxima revisão → lembrete automático ---------- */
    async setReview(patient, date) {
      const tasks = await O().sync('osteo_tasks', { patient_id: patient.id }).catch(() => O().all('osteo_tasks').filter(t => t.patient_id === patient.id));
      const open = tasks.filter(t => t.kind === 'revisao' && t.status === 'aberta');
      const ops = [{ t: 'update', table: 'plg_patients', match: { id: patient.id }, patch: { next_review_date: date || null } }];
      if (!date) open.forEach(t => ops.push({ t: 'delete', table: 'osteo_tasks', match: { id: t.id } }));
      else {
        const row = { title: `Revisão — ${patient.name}`, category: 'revisao', kind: 'revisao', patient_id: patient.id,
                      patient_name: patient.name, planned_date: date, due_date: date };
        if (open.length) {
          ops.push({ t: 'update', table: 'osteo_tasks', match: { id: open[0].id }, patch: row });
          open.slice(1).forEach(t => ops.push({ t: 'delete', table: 'osteo_tasks', match: { id: t.id } }));
        } else ops.push({ t: 'upsert', table: 'osteo_tasks', row: Object.assign({ id: O().uuid(), status: 'aberta' }, row) });
      }
      await O().commit(ops);
    },

    /* ---------- fotos ---------- */
    async uploadPhoto(file, pid, meta) {
      const { full, thumb } = await compress(file);
      const base = `${pid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const path = `${base}.${ext(full)}`, thumb_path = `${base}_t.${ext(thumb)}`;
      const id = O().uuid();
      await O().commit([
        { t: 'upload', bucket: BUCKET, path, contentType: full.type },
        { t: 'upload', bucket: BUCKET, path: thumb_path, contentType: thumb.type },
        { t: 'upsert', table: 'osteo_photos', row: { id, patient_id: pid, path, thumb_path, size_bytes: full.size + thumb.size,
          taken_on: meta.taken_on, view: meta.view || 'topo', notes: nn(meta.notes) } },
      ], { [path]: full, [thumb_path]: thumb });
      return Object.assign({}, O().get('osteo_photos', id));
    },
    async deletePhoto(ph) {
      await O().commit([
        { t: 'remove', bucket: BUCKET, paths: [ph.path, ph.thumb_path].filter(Boolean) },
        { t: 'delete', table: 'osteo_photos', match: { id: ph.id } },
      ]);
    },
    /** Links temporários; fotos ainda por enviar aparecem a partir do dispositivo. */
    async signedUrls(paths) {
      const list = [...new Set(paths.filter(Boolean))];
      const out = {};
      await Promise.all(list.map(async p => { const u = await O().blobUrl(p); if (u) out[p] = u; }));
      const rest = list.filter(p => !out[p]);
      if (rest.length && navigator.onLine) {
        try {
          const r = await sb().storage.from(BUCKET).createSignedUrls(rest, 900);
          (r.data || []).forEach(x => { if (x.signedUrl) out[x.path] = x.signedUrl; });
        } catch (e) { /* sem ligação: ficam sem pré-visualização */ }
      }
      return out;
    },

    /* ---------- resumo da consulta para os pais ---------- */
    /** Cria o link (precisa de rede: tem de existir no servidor antes de chegar aos pais). */
    async createParentSummary(session, opt) {
      if (!navigator.onLine) throw new Error('Sem ligação: o link para os pais só pode ser criado com rede. O texto fica guardado como rascunho: volta a abrir este formulário quando houver ligação.');
      const row = { session_id: session.id, patient_id: session.patient_id, summary: opt.summary, warnings: nn(opt.warnings),
        next_review_date: opt.next_review_date || null, consent_confirmed: !!opt.consent,
        expires_at: opt.days ? new Date(Date.now() + opt.days * 864e5).toISOString() : null };
      const share = must(await sb().from('osteo_session_shares').insert(row).select().single());
      await O().commit([{ t: 'update', table: 'osteo_sessions', match: { id: session.id },
        patch: { parent_summary: opt.summary, parent_warnings: nn(opt.warnings), parent_sent_at: new Date().toISOString() } }]);
      await O().sync('osteo_session_shares', { patient_id: session.patient_id }).catch(() => {});
      return share;
    },
    async revokeParentSummary(token) { await O().commit([{ t: 'update', table: 'osteo_session_shares', match: { token }, patch: { revoked: true } }]); },
    parentLink(token) { return new URL('resumo.html?t=' + encodeURIComponent(token), global.location.href).href; },

    /* ---------- configuração ---------- */
    async clinics() {
      const rows = await O().sync('osteo_config', { key: 'vouchers' });
      const v = rows[0] && rows[0].value;
      return ((v && v.clinics) || []).map(c => ({ id: c.id, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    },
    async usage() { return must(await sb().rpc('osteo_usage')); },
    compress,
  };

  global.PD = API;
})(window);
