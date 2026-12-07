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

  const API = {
    /* ---------- pacientes ---------- */
    async listPatients() {
      const [p, s, m, t] = await Promise.all([
        sb().from('plg_patients').select('*').order('name'),
        sb().from('osteo_sessions').select('patient_id,session_date'),
        sb().from('plg_measurements').select('patient_id,measured_on'),
        sb().from('osteo_tasks').select('patient_id,status,kind'),
      ]);
      const patients = must(p), sessions = s.error ? [] : s.data, meas = m.error ? [] : m.data;
      return patients.map(x => {
        const dates = sessions.filter(r => r.patient_id === x.id).map(r => r.session_date)
          .concat(meas.filter(r => r.patient_id === x.id).map(r => r.measured_on)).sort();
        return Object.assign(x, { last_visit: dates.length ? dates[dates.length - 1] : null, visits: dates.length });
      });
    },
    async getPatient(id) { return must(await sb().from('plg_patients').select('*').eq('id', id).single()); },
    async savePatient(row) {
      const keys = ['name', 'birth_date', 'profile', 'sex', 'guardian_name', 'guardian_contact', 'phone', 'email', 'occupation',
        'referred_by', 'main_complaint', 'usual_clinic_id', 'usual_clinic_name', 'alerts', 'notes', 'archived', 'asymmetry_tracking', 'diagnosis'];
      const r = {}; keys.forEach(k => { if (k in row) r[k] = nn(row[k]); });
      if ('archived' in row) r.archived = !!row.archived;
      if ('asymmetry_tracking' in row) r.asymmetry_tracking = !!row.asymmetry_tracking;
      if (row.id) return must(await sb().from('plg_patients').update(r).eq('id', row.id).select().single());
      return must(await sb().from('plg_patients').insert(r).select().single());
    },
    async deletePatient(id) {
      const ph = must(await sb().from('osteo_photos').select('path,thumb_path').eq('patient_id', id));
      const ms = must(await sb().from('plg_measurements').select('photo_path').eq('patient_id', id));
      const paths = ph.flatMap(x => [x.path, x.thumb_path]).concat(ms.map(x => x.photo_path)).filter(Boolean);
      if (paths.length) await sb().storage.from(BUCKET).remove(paths);
      await sb().from('osteo_tasks').delete().eq('patient_id', id).eq('kind', 'revisao').eq('status', 'aberta');
      must(await sb().from('plg_patients').delete().eq('id', id));
    },

    /* ---------- anamnese ---------- */
    async getAnamnesis(pid) {
      const r = must(await sb().from('osteo_anamnesis').select('*').eq('patient_id', pid).maybeSingle());
      return global.PX ? global.PX.normalizeAnamnesis(r ? r.data : {}) : (r ? r.data || {} : {});
    },
    async saveAnamnesis(pid, data) { must(await sb().from('osteo_anamnesis').upsert({ patient_id: pid, data }, { onConflict: 'patient_id' })); },

    /* ---------- sessões / avaliações / consentimentos / modelos ---------- */
    async list(table, pid, order) {
      let q = sb().from(table).select('*');
      if (pid) q = q.eq('patient_id', pid);
      return must(await q.order(order || 'created_at', { ascending: false }));
    },
    async save(table, row) {
      const r = Object.assign({}, row); delete r.id; delete r.created_at; delete r.updated_at;
      Object.keys(r).forEach(k => { r[k] = nn(r[k]); });
      if (row.id) return must(await sb().from(table).update(r).eq('id', row.id).select().single());
      return must(await sb().from(table).insert(r).select().single());
    },
    async remove(table, id) { must(await sb().from(table).delete().eq('id', id)); },
    async measurements(pid) {
      return must(await sb().from('plg_measurements').select('*').eq('patient_id', pid).order('measured_on'));
    },

    /* ---------- próxima revisão → lembrete automático ---------- */
    async setReview(patient, date) {
      must(await sb().from('plg_patients').update({ next_review_date: date || null }).eq('id', patient.id));
      const open = must(await sb().from('osteo_tasks').select('*').eq('patient_id', patient.id).eq('kind', 'revisao').eq('status', 'aberta'));
      if (!date) {   // sem revisão marcada: remove lembretes automáticos em aberto
        for (const t of open) must(await sb().from('osteo_tasks').delete().eq('id', t.id));
        return;
      }
      const row = { title: `Revisão — ${patient.name}`, category: 'revisao', kind: 'revisao', patient_id: patient.id,
                    patient_name: patient.name, planned_date: date, due_date: date };
      if (open.length) must(await sb().from('osteo_tasks').update(row).eq('id', open[0].id));
      else must(await sb().from('osteo_tasks').insert(row));
    },

    /* ---------- fotos ---------- */
    async uploadPhoto(file, pid, meta) {
      const { full, thumb } = await compress(file);
      const base = `${pid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const path = `${base}.${ext(full)}`, thumb_path = `${base}_t.${ext(thumb)}`;
      must(await sb().storage.from(BUCKET).upload(path, full, { contentType: full.type, upsert: false }));
      must(await sb().storage.from(BUCKET).upload(thumb_path, thumb, { contentType: thumb.type, upsert: false }));
      return must(await sb().from('osteo_photos').insert({
        patient_id: pid, path, thumb_path, size_bytes: full.size + thumb.size,
        taken_on: meta.taken_on, view: meta.view || 'topo', notes: nn(meta.notes) }).select().single());
    },
    async deletePhoto(ph) {
      await sb().storage.from(BUCKET).remove([ph.path, ph.thumb_path].filter(Boolean));
      must(await sb().from('osteo_photos').delete().eq('id', ph.id));
    },
    async signedUrls(paths) {
      const list = [...new Set(paths.filter(Boolean))];
      if (!list.length) return {};
      const r = await sb().storage.from(BUCKET).createSignedUrls(list, 900);
      const out = {}; (r.data || []).forEach(x => { if (x.signedUrl) out[x.path] = x.signedUrl; });
      return out;
    },

    /* ---------- configuração ---------- */
    async clinics() {
      const r = await sb().from('osteo_config').select('value').eq('key', 'vouchers').maybeSingle();
      return ((r.data && r.data.value && r.data.value.clinics) || []).map(c => ({ id: c.id, name: c.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    },
    async usage() { return must(await sb().rpc('osteo_usage')); },
    compress,
  };

  global.PD = API;
})(window);
