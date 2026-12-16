/* Passa-palavra: notas de encaminhamento entre profissionais (tabela osteo_referrals).
 * Quem recebe vê só a nota e a identificação mínima do paciente, nunca a ficha.
 * Precisa de rede (não entra na fila offline): é uma comunicação, deve sair na hora. */
(function (global) {
  'use strict';
  const M = () => global.MGMT;
  const sb = () => M().sb;
  const must = r => { if (r.error) throw r.error; return r.data; };
  const online = () => { if (!navigator.onLine) throw new Error('Sem ligação: o passa-palavra só pode ser enviado com rede.'); };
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
      const r = await sb().from('osteo_referrals').select('id', { count: 'exact', head: true }).eq('to_user', me).is('read_at', null);
      return r.error ? 0 : (r.count || 0);
    },
    async send(row) {
      online();
      return must(await sb().from('osteo_referrals').insert(Object.assign({ from_name: myName() }, row)).select().single());
    },
    async update(id, patch) { online(); return must(await sb().from('osteo_referrals').update(patch).eq('id', id).select().single()); },
    async remove(id) { online(); must(await sb().from('osteo_referrals').delete().eq('id', id)); },
  };
})(window);
