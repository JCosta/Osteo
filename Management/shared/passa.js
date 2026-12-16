/* Notas Clínicas (antes "passa-palavra"): notas sobre um paciente entre a equipa (tabela osteo_referrals).
 * Quem recebe vê só a nota e a identificação mínima do paciente, nunca a ficha.
 * Precisa de rede (não entra na fila offline): é uma comunicação, deve sair na hora. */
(function (global) {
  'use strict';
  const M = () => global.MGMT;
  const sb = () => M().sb;
  const must = r => { if (r.error) throw r.error; return r.data; };
  const online = () => { if (!navigator.onLine) throw new Error('Sem ligação: a nota só pode ser enviada com rede.'); };
  const myName = () => { const a = M().access || {}; return a.name || (global.MGMT_CONFIG || {}).CLINIC_NAME || 'Administradora'; };
  const uid = () => (M().access || {}).uid;

  global.PP = {
    myName,
    async colleagues() { return must(await sb().rpc('osteo_colleagues')) || []; },
    async forPatient(pid) {
      const r = await sb().from('osteo_referrals').select('*').eq('patient_id', pid).order('created_at', { ascending: false });
      return r.error ? [] : r.data;
    },
    async list() { return must(await sb().from('osteo_referrals').select('*').order('created_at', { ascending: false }).limit(300)); },
    async unread() {
      const me = uid(); if (!me) return 0;
      const [r, s] = await Promise.all([
        sb().from('osteo_referrals').select('id', { count: 'exact', head: true }).eq('to_user', me).is('read_at', null),
        sb().from('osteo_referrals').select('id', { count: 'exact', head: true }).eq('from_user', me).not('reply', 'is', null).is('from_seen_at', null),
      ]);
      return (r.error ? 0 : (r.count || 0)) + (s.error ? 0 : (s.count || 0));
    },
    async send(row) {
      online();
      return must(await sb().from('osteo_referrals').insert(Object.assign({ from_name: myName() }, row)).select().single());
    },
    async update(id, patch) { online(); return must(await sb().from('osteo_referrals').update(patch).eq('id', id).select().single()); },
    async remove(id) { online(); must(await sb().from('osteo_referrals').delete().eq('id', id)); },

    /* ---- partilha de fichas (osteo_patient_shares / osteo_share_requests) ---- */
    async shares(pid) { const r = await sb().from('osteo_patient_shares').select('*').eq('patient_id', pid); return r.error ? [] : r.data; },
    async requests(pid) {
      let q = sb().from('osteo_share_requests').select('*').order('created_at', { ascending: false });
      if (pid) q = q.eq('patient_id', pid);
      const r = await q; return r.error ? [] : r.data;
    },
    async myShares() { const r = await sb().rpc('osteo_my_shares'); return r.error ? [] : (r.data || []); },
    async share(row) { online(); return must(await sb().from('osteo_patient_shares').upsert(Object.assign({ created_by: uid() }, row), { onConflict: 'patient_id,user_id' }).select().single()); },
    async unshare(pid, user) { online(); must(await sb().from('osteo_patient_shares').delete().eq('patient_id', pid).eq('user_id', user)); },
    async request(row) { online(); return must(await sb().from('osteo_share_requests').insert(Object.assign({ requested_by: uid(), requested_by_name: myName(), status: 'pendente' }, row)).select().single()); },
    async updateRequest(id, patch) { online(); return must(await sb().from('osteo_share_requests').update(patch).eq('id', id).select().single()); },
  };
})(window);
