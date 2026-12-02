/* Camada de dados: Supabase (produção) ou memória (modo demonstração). */
(function (global) {
  'use strict';
  const isDemo = !(global.MGMT && global.MGMT.configured);
  const BUCKET = 'plg-photos';

  /* ---------- Compressão de fotos (máx. 1600 px, JPEG) ---------- */
  async function compressImage(file, maxSide = 1600, quality = 0.85) {
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) return file;
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(res => c.toBlob(b => res(b || file), 'image/jpeg', quality));
  }

  /* =================== SUPABASE =================== */
  function supabaseDb() {
    const sb = global.MGMT.sb;
    const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

    return {
      isDemo: false,
      async getSession() { return global.MGMT.session(); },
      async requireAdmin() { return global.MGMT.requireAdmin(); },
      async signOut() { return global.MGMT.signOut(); },

      async listPatients() {
        // só pacientes com acompanhamento de assimetria craniana ativo (os restantes vivem só em Pacientes)
        const patients = must(await sb.from('plg_patients').select('*').eq('asymmetry_tracking', true).order('name'));
        const ms = must(await sb.from('plg_measurements')
          .select('id,patient_id,measured_on,diag_rf_lo,diag_lf_ro,length_mm,width_mm,clinic_id,clinic_name').order('measured_on'));
        return patients.map(p => Object.assign(p, { measurements: ms.filter(m => m.patient_id === p.id) }));
      },
      async getPatient(id) {
        const p = must(await sb.from('plg_patients').select('*').eq('id', id).single());
        p.measurements = must(await sb.from('plg_measurements').select('*').eq('patient_id', id).order('measured_on'));
        return p;
      },
      async savePatient(p) {
        const row = { name: p.name, birth_date: p.birth_date, guardian_name: p.guardian_name || null,
          guardian_contact: p.guardian_contact || null, diagnosis: p.diagnosis, notes: p.notes || null, archived: !!p.archived };
        if (!p.id) {   // nova ficha criada a partir deste módulo
          row.asymmetry_tracking = true;
          const months = (Date.now() - new Date(p.birth_date + 'T12:00:00Z')) / 2629800000;
          row.profile = months < 12 ? 'bebe' : 'crianca';
        }
        if (p.id) return must(await sb.from('plg_patients').update(row).eq('id', p.id).select().single());
        return must(await sb.from('plg_patients').insert(row).select().single());
      },
      async deletePatient(id) {
        const ms = must(await sb.from('plg_measurements').select('photo_path').eq('patient_id', id));
        const ph = await sb.from('osteo_photos').select('path,thumb_path').eq('patient_id', id);
        const paths = ms.map(m => m.photo_path).concat(ph.error ? [] : ph.data.flatMap(x => [x.path, x.thumb_path])).filter(Boolean);
        if (paths.length) await sb.storage.from(BUCKET).remove(paths);
        must(await sb.from('plg_patients').delete().eq('id', id));
      },
      async saveMeasurement(m) {
        const row = {};
        ['patient_id', 'measured_on', 'diag_rf_lo', 'diag_lf_ro', 'length_mm', 'width_mm', 'head_circ_cm',
          'notes_internal', 'notes_parents', 'photo_path', 'clinic_id', 'clinic_name'].forEach(k => { row[k] = m[k] === '' || m[k] === undefined ? null : m[k]; });
        if (m.id) return must(await sb.from('plg_measurements').update(row).eq('id', m.id).select().single());
        return must(await sb.from('plg_measurements').insert(row).select().single());
      },
      async deleteMeasurement(m) {
        if (m.photo_path) await sb.storage.from(BUCKET).remove([m.photo_path]);
        must(await sb.from('plg_measurements').delete().eq('id', m.id));
      },
      async uploadPhoto(file, patientId) {
        const blob = await compressImage(file);
        const path = `${patientId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        must(await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false }));
        return path;
      },
      async removePhoto(path) { if (path) await sb.storage.from(BUCKET).remove([path]); },
      async photoUrl(path) {
        if (!path) return null;
        const r = await sb.storage.from(BUCKET).createSignedUrl(path, 600);
        return r.error ? null : r.data.signedUrl;
      },
      async listShares(patientId) {
        return must(await sb.from('plg_shares').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }));
      },
      async createShare(patientId, days, opts = {}) {
        const expires_at = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
        const row = { patient_id: patientId, expires_at };
        if (opts.audience === 'profissional') Object.assign(row, {
          audience: 'profissional', contact_id: opts.contact_id || null, recipient_name: opts.recipient_name || null,
          include_internal_notes: !!opts.include_internal_notes, consent_confirmed: !!opts.consent_confirmed,
          professional_note: opts.professional_note || null });
        return must(await sb.from('plg_shares').insert(row).select().single());
      },
      async listContacts() {
        const r = await sb.from('osteo_contacts').select('*').order('name');
        if (r.error) throw new Error(r.error.message);
        return r.data || [];
      },
      async revokeShare(token) { must(await sb.from('plg_shares').update({ revoked: true }).eq('token', token)); },
      async getReportByToken(token) { return must(await sb.rpc('plg_get_report', { p_token: token })); },
      async getClinics() {
        const r = must(await sb.from('osteo_config').select('value').eq('key', 'vouchers').maybeSingle());
        return ((r && r.value && r.value.clinics) || []).map(c => ({ id: c.id, name: c.name, active: c.active !== false }));
      },
      async hasShareConsent(patientId) {
        const r = await sb.from('osteo_consents').select('granted,revoked_on,granted_on,created_at')
          .eq('patient_id', patientId).eq('consent_type', 'partilha_profissionais').order('granted_on', { ascending: false });
        if (r.error || !r.data || !r.data.length) return false;
        const c = r.data[0]; return !!c.granted && !c.revoked_on;
      },
      async getProfile() {
        const r = must(await sb.from('osteo_config').select('value').eq('key', 'perfil').maybeSingle());
        return r ? r.value : null;
      },
    };
  }

  /* =================== DEMONSTRAÇÃO =================== */
  function demoDb() {
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
    const iso = d => d.toISOString().slice(0, 10);
    const today = new Date();
    const ago = days => iso(new Date(today.getTime() - days * 86400000));
    const photos = {};

    const p1 = 'demo-matilde', p2 = 'demo-tomas', p3 = 'demo-leonor';
    const state = {
      patients: [
        { id: p1, name: 'Matilde Ferreira', birth_date: ago(190), guardian_name: 'Ana Ferreira', guardian_contact: '912 000 001',
          diagnosis: 'misto', notes: 'Torcicolo ligeiro à direita na 1.ª consulta.', archived: false },
        { id: p2, name: 'Tomás Oliveira', birth_date: ago(150), guardian_name: 'Rui Oliveira', guardian_contact: '913 000 002',
          diagnosis: 'plagiocefalia', notes: '', archived: false },
        { id: p3, name: 'Leonor Santos', birth_date: ago(240), guardian_name: 'Marta Santos', guardian_contact: '',
          diagnosis: 'braquicefalia', notes: '', archived: false },
      ],
      measurements: [
        { patient_id: p1, measured_on: ago(125), diag_rf_lo: 128, diag_lf_ro: 139, length_mm: 122, width_mm: 113, head_circ_cm: 39.5, notes_parents: 'Iniciar tummy time 3–4x/dia e alternar o lado ao deitar.' },
        { patient_id: p1, measured_on: ago(90), diag_rf_lo: 132, diag_lf_ro: 141, length_mm: 126, width_mm: 115, head_circ_cm: 40.6, notes_parents: 'Boa evolução. Manter posicionamento.' },
        { patient_id: p1, measured_on: ago(55), diag_rf_lo: 136, diag_lf_ro: 143, length_mm: 130, width_mm: 117, head_circ_cm: 41.7 },
        { patient_id: p1, measured_on: ago(20), diag_rf_lo: 140, diag_lf_ro: 145.5, length_mm: 134, width_mm: 119, head_circ_cm: 42.6, notes_parents: 'Quase dentro do normal! Próxima revisão em 5 semanas.' },
        { patient_id: p2, measured_on: ago(60), diag_rf_lo: 138, diag_lf_ro: 126, length_mm: 125, width_mm: 108, head_circ_cm: 40.1 },
        { patient_id: p2, measured_on: ago(30), diag_rf_lo: 140, diag_lf_ro: 127.5, length_mm: 128, width_mm: 110, head_circ_cm: 40.9, notes_parents: 'Evolução mais lenta — reforçar posicionamento.' },
        { patient_id: p2, measured_on: ago(5), diag_rf_lo: 142, diag_lf_ro: 130.5, length_mm: 131, width_mm: 112, head_circ_cm: 41.6 },
        { patient_id: p3, measured_on: ago(100), diag_rf_lo: 133, diag_lf_ro: 131, length_mm: 120, width_mm: 116, head_circ_cm: 41.0 },
        { patient_id: p3, measured_on: ago(45), diag_rf_lo: 137, diag_lf_ro: 135.5, length_mm: 126, width_mm: 118, head_circ_cm: 42.4 },
      ].map((m, i) => Object.assign({ id: uid(), notes_internal: '', notes_parents: '', photo_path: null,
        clinic_id: i % 3 === 1 ? 'saluslive' : 'reikizen', clinic_name: i % 3 === 1 ? 'SalusLive - Centro Pediátrico' : 'Escola Reikizen' }, m)),
      shares: [],
    };
    let session = null;
    const clone = o => JSON.parse(JSON.stringify(o));
    const wait = (v) => new Promise(r => setTimeout(() => r(v), 120));

    return {
      isDemo: true,
      async getSession() { return session; },
      async requireAdmin() { session = session || { user: { email: 'demonstração' } }; return session; },
      async signOut() { location.reload(); },
      async listPatients() {
        return wait(clone(state.patients).sort((a, b) => a.name.localeCompare(b.name))
          .map(p => Object.assign(p, { measurements: clone(state.measurements.filter(m => m.patient_id === p.id)) })));
      },
      async getPatient(id) {
        const p = clone(state.patients.find(x => x.id === id));
        if (!p) throw new Error('Paciente não encontrado');
        p.measurements = clone(state.measurements.filter(m => m.patient_id === id));
        return wait(p);
      },
      async savePatient(p) {
        if (p.id) { const i = state.patients.findIndex(x => x.id === p.id); state.patients[i] = Object.assign(state.patients[i], p); return wait(clone(state.patients[i])); }
        const n = Object.assign({ id: uid(), archived: false }, p); state.patients.push(n); return wait(clone(n));
      },
      async deletePatient(id) {
        state.patients = state.patients.filter(p => p.id !== id);
        state.measurements = state.measurements.filter(m => m.patient_id !== id);
      },
      async saveMeasurement(m) {
        const row = clone(m);
        ['diag_rf_lo', 'diag_lf_ro', 'length_mm', 'width_mm', 'head_circ_cm'].forEach(k => { row[k] = row[k] === '' || row[k] == null ? null : Number(row[k]); });
        if (row.id) { const i = state.measurements.findIndex(x => x.id === row.id); state.measurements[i] = row; return wait(clone(row)); }
        row.id = uid(); state.measurements.push(row); return wait(clone(row));
      },
      async deleteMeasurement(m) { state.measurements = state.measurements.filter(x => x.id !== m.id); },
      async uploadPhoto(file, patientId) {
        const blob = await compressImage(file); const path = `${patientId}/${uid()}.jpg`;
        photos[path] = URL.createObjectURL(blob); return path;
      },
      async removePhoto(path) { delete photos[path]; },
      async photoUrl(path) { return photos[path] || null; },
      async listShares(pid) { return clone(state.shares.filter(s => s.patient_id === pid)); },
      async createShare(pid, days, opts = {}) {
        const s = Object.assign({ token: 'demo' + uid().replace(/-/g, ''), patient_id: pid, revoked: false, view_count: 0, audience: 'pais',
          expires_at: days ? new Date(Date.now() + days * 86400000).toISOString() : null, created_at: new Date().toISOString() },
          opts.audience === 'profissional' ? { audience: 'profissional', contact_id: opts.contact_id || null, recipient_name: opts.recipient_name || null,
            include_internal_notes: !!opts.include_internal_notes, consent_confirmed: !!opts.consent_confirmed, professional_note: opts.professional_note || null } : {});
        state.shares.unshift(s); return clone(s);
      },
      async listContacts() { return [{ id: 'demo-c1', name: 'Dra. Ana Exemplo', specialty: 'Pediatria', institution: 'Hospital Fictício', email: 'pediatra@exemplo.pt', phone: '912000111' }]; },
      async revokeShare(token) { const s = state.shares.find(x => x.token === token); if (s) s.revoked = true; },
      async getClinics() { return [{ id: 'reikizen', name: 'Escola Reikizen', active: true }, { id: 'saluslive', name: 'SalusLive - Centro Pediátrico', active: true }, { id: 'marclinic', name: 'Mar Clinic', active: false }]; },
      async hasShareConsent() { return false; },
      async getProfile() { return { nome: 'Joana Teixeira', titulo: 'Osteopata Pediátrica', cedula: '00000 (exemplo)', contacto: '', email: '' }; },
      async getReportByToken() {
        // Em demo, o relatório por link mostra sempre a primeira paciente de exemplo.
        const p = state.patients[0];
        return { patient: { name: p.name, birth_date: p.birth_date, diagnosis: p.diagnosis },
          measurements: clone(state.measurements.filter(m => m.patient_id === p.id)).map(m => { delete m.notes_internal; return m; }),
          perfil: { nome: 'Joana Teixeira', titulo: 'Osteopata Pediátrica', cedula: '00000 (exemplo)' } };
      },
    };
  }

  global.PLG_DB = isDemo ? demoDb() : supabaseDb();
})(window);
