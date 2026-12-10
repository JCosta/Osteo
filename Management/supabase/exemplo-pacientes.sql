-- =====================================================================
--  Pacientes de EXEMPLO (dados fictícios) para mostrar a ficha clínica.
--  Correr DEPOIS de 2026-12-02-pacientes.sql (e, opcionalmente, de
--  exemplo-plagiocefalia.sql, que cria o bebé "Exemplo Teste").
--  Pode correr-se várias vezes. Para apagar: ver o fim do ficheiro.
-- =====================================================================

-- ---------- Bebé com assimetria (completa a ficha do exemplo) ----------
insert into public.osteo_anamnesis (patient_id, data)
select '00000000-0000-4000-8000-00000000e001', jsonb_build_object(
  'gestacao_semanas', 39, 'apresentacao', 'Cefálica',
  'parto_tipo', 'Ventosa', 'peso_nascer', 3420, 'apgar', '9/10', 'alimentacao', 'Materno exclusivo',
  'pref_rotacional', 'Direita', 'torcicolo', 'Não', 'tummy', 'Pouco tempo',
  'rf_febre', 'Ausente', 'rf_neuro', 'Ausente', 'rf_peso', 'Ausente', 'rf_trauma', 'Ausente', 'rf_craneo', 'Ausente')
where exists (select 1 from public.plg_patients where id = '00000000-0000-4000-8000-00000000e001')
on conflict (patient_id) do nothing;

insert into public.osteo_sessions (id, patient_id, session_date, session_type, clinic_name, subjective, objective, treatment, response, plan)
select * from (values
  ('00000000-0000-4000-8000-0000000051a1'::uuid, '00000000-0000-4000-8000-00000000e001'::uuid, current_date - 120, 'primeira', 'Clínica Exemplo',
   'Pais notam achatamento posterior direito. Bebé prefere olhar para a direita.', 'Rotação cervical limitada à esquerda. Tensão no ECM direito.',
   'Técnicas suaves cervicais e cranianas.', 'Bem tolerado, adormeceu no fim.', 'Tummy time 3–4x/dia. Alternar o lado ao deitar.'),
  ('00000000-0000-4000-8000-0000000051a2'::uuid, '00000000-0000-4000-8000-00000000e001'::uuid, current_date - 60, 'seguimento', 'Clínica Exemplo',
   'Já roda melhor a cabeça para a esquerda. Tolera mais tempo de barriga para baixo.', 'Rotação quase simétrica.',
   'Manutenção cervical; trabalho diafragmático.', 'Bem tolerado.', 'Manter indicações. Revisão em 6 semanas.')
) v where exists (select 1 from public.plg_patients where id = '00000000-0000-4000-8000-00000000e001')
on conflict (id) do nothing;

insert into public.osteo_assessments (id, patient_id, assessed_on, data, notes)
select * from (values
  ('00000000-0000-4000-8000-0000000052a1'::uuid, '00000000-0000-4000-8000-00000000e001'::uuid, current_date - 120,
   '{"rot_d":80,"rot_e":55,"incl_d":40,"incl_e":30,"pref":"Direita","tummy_min":2,"controlo_cefalico":"Parcial"}'::jsonb, 'Avaliação inicial'),
  ('00000000-0000-4000-8000-0000000052a2'::uuid, '00000000-0000-4000-8000-00000000e001'::uuid, current_date - 60,
   '{"rot_d":85,"rot_e":75,"incl_d":42,"incl_e":38,"pref":"Direita","tummy_min":8,"controlo_cefalico":"Completo","rola":"Para um lado"}'::jsonb, null),
  ('00000000-0000-4000-8000-0000000052a3'::uuid, '00000000-0000-4000-8000-00000000e001'::uuid, current_date - 20,
   '{"rot_d":85,"rot_e":85,"incl_d":42,"incl_e":42,"pref":"Nenhuma","tummy_min":15,"controlo_cefalico":"Completo","rola":"Para os dois lados","senta":"Com apoio"}'::jsonb, 'Simetria cervical recuperada')
) v where exists (select 1 from public.plg_patients where id = '00000000-0000-4000-8000-00000000e001')
on conflict (id) do nothing;

insert into public.osteo_consents (id, patient_id, consent_type, granted, granted_by, relationship, granted_on, method)
select v.id, '00000000-0000-4000-8000-00000000e001', v.t, true, 'Encarregado Fictício', 'Pai', current_date - 120, 'Formulário em papel assinado'
from (values ('00000000-0000-4000-8000-0000000053a1'::uuid, 'dados_saude'), ('00000000-0000-4000-8000-0000000053a2'::uuid, 'fotos'),
             ('00000000-0000-4000-8000-0000000053a3'::uuid, 'relatorios_pais'), ('00000000-0000-4000-8000-0000000053a4'::uuid, 'partilha_profissionais')) v(id, t)
where exists (select 1 from public.plg_patients where id = '00000000-0000-4000-8000-00000000e001')
on conflict (id) do nothing;

-- ---------- Grávida ----------
insert into public.plg_patients (id, name, birth_date, profile, sex, phone, occupation, referred_by, main_complaint, alerts, notes, next_review_date)
values ('00000000-0000-4000-8000-00000000e002', 'Exemplo Grávida (fictício)', current_date - 365*32, 'gravida', 'F', '910000000',
        'Professora', 'Obstetra', 'Dor lombar e na zona do sacro desde as 24 semanas.', null,
        'Paciente de demonstração com dados inventados. Pode ser apagada.', current_date + 3)
on conflict (id) do nothing;
insert into public.osteo_anamnesis (patient_id, data) values ('00000000-0000-4000-8000-00000000e002', jsonb_build_object(
  'estado', 'Grávida', 'semanas', 30,
  'gestacoes', 'G2 P1', 'parto_anterior', 'Eutócico', 'dor_pelvica', 'Sacroilíaca direita', 'dor_lombar', 'Sim, sem irradiação',
  'regiao', 'Lombar / sacro', 'eva', 6, 'agravantes', 'Estar muito tempo de pé, virar-se na cama', 'aliviantes', 'Repouso de lado',
  'rf_febre', 'Ausente', 'rf_neuro', 'Ausente', 'rf_peso', 'Ausente', 'rf_trauma', 'Ausente', 'rf_dor_noturna', 'Ausente'))
on conflict (patient_id) do nothing;
insert into public.osteo_sessions (id, patient_id, session_date, session_type, clinic_name, subjective, objective, treatment, response, plan) values
  ('00000000-0000-4000-8000-0000000051b1', '00000000-0000-4000-8000-00000000e002', current_date - 25, 'primeira', 'Clínica Exemplo',
   'Dor 6/10 ao fim do dia.', 'Restrição sacroilíaca direita. Tensão lombar baixa.', 'Técnicas adaptadas à gravidez, decúbito lateral.',
   'Alívio imediato referido.', 'Almofada entre os joelhos a dormir. Revisão em 3 semanas.')
on conflict (id) do nothing;
insert into public.osteo_assessments (id, patient_id, assessed_on, data) values
  ('00000000-0000-4000-8000-0000000052b1', '00000000-0000-4000-8000-00000000e002', current_date - 25, '{"eva":6,"funcional":5,"regiao":"Lombar / SI dta"}'),
  ('00000000-0000-4000-8000-0000000052b2', '00000000-0000-4000-8000-00000000e002', current_date - 4, '{"eva":3,"funcional":2,"regiao":"Lombar / SI dta"}')
on conflict (id) do nothing;
insert into public.osteo_consents (id, patient_id, consent_type, granted, granted_by, relationship, granted_on, method) values
  ('00000000-0000-4000-8000-0000000053b1', '00000000-0000-4000-8000-00000000e002', 'dados_saude', true, 'Exemplo Grávida', 'Próprio(a)', current_date - 25, 'Formulário digital')
on conflict (id) do nothing;

-- ---------- Adulto ----------
insert into public.plg_patients (id, name, birth_date, profile, sex, email, occupation, main_complaint, alerts, notes)
values ('00000000-0000-4000-8000-00000000e003', 'Exemplo Adulto (fictício)', current_date - 365*45, 'adulto', 'M', 'adulto@exemplo.pt',
        'Programador (muitas horas sentado)', 'Dor cervical com rigidez de manhã.', 'Hipertensão medicada',
        'Paciente de demonstração com dados inventados. Pode ser apagado.')
on conflict (id) do nothing;
insert into public.osteo_anamnesis (patient_id, data) values ('00000000-0000-4000-8000-00000000e003', jsonb_build_object(
  'regiao', 'Cervical / dorsal alta',
  'eva', 5, 'agravantes', 'Trabalho ao computador', 'aliviantes', 'Calor, alongamentos', 'profissao', 'Programador, 8–10 h sentado',
  'medicacao', 'Anti-hipertensor', 'rf_febre', 'Ausente', 'rf_neuro', 'Ausente', 'rf_peso', 'Ausente', 'rf_trauma', 'Ausente', 'rf_dor_noturna', 'Ausente'))
on conflict (patient_id) do nothing;
insert into public.osteo_sessions (id, patient_id, session_date, session_type, clinic_name, subjective, objective, treatment, response, plan) values
  ('00000000-0000-4000-8000-0000000051c1', '00000000-0000-4000-8000-00000000e003', current_date - 40, 'primeira', 'Clínica Exemplo',
   'Dor 5/10, pior ao fim do dia.', 'Rotação cervical limitada à esquerda; tensão no trapézio superior.', 'Mobilização cervical e dorsal.',
   'Melhoria da mobilidade no fim da sessão.', 'Pausas de 50 em 50 minutos; ajustar o ecrã à altura dos olhos.'),
  ('00000000-0000-4000-8000-0000000051c2', '00000000-0000-4000-8000-00000000e003', current_date - 12, 'seguimento', 'Clínica Exemplo',
   'Menos rigidez de manhã.', 'Mobilidade quase completa.', 'Manutenção.', 'Bem tolerado.', 'Manter pausas.')
on conflict (id) do nothing;
insert into public.osteo_assessments (id, patient_id, assessed_on, data) values
  ('00000000-0000-4000-8000-0000000052c1', '00000000-0000-4000-8000-00000000e003', current_date - 40, '{"eva":5,"funcional":4}'),
  ('00000000-0000-4000-8000-0000000052c2', '00000000-0000-4000-8000-00000000e003', current_date - 12, '{"eva":2,"funcional":1}')
on conflict (id) do nothing;

-- Lembrete automático da revisão da grávida
insert into public.osteo_tasks (title, category, kind, patient_id, patient_name, planned_date, due_date)
select 'Revisão — Exemplo Grávida (fictício)', 'revisao', 'revisao', '00000000-0000-4000-8000-00000000e002', 'Exemplo Grávida (fictício)', current_date + 3, current_date + 3
where not exists (select 1 from public.osteo_tasks where patient_id = '00000000-0000-4000-8000-00000000e002' and kind = 'revisao');

-- Motivo e encaminhamento de cada sessão
update public.osteo_sessions set reason = 'Cabeça achatada atrás, mais do lado direito, notada pelos pais desde o 2.º mês.',
  onset = '2.º mês', referred_by = 'Pediatra assistente',
  motor_obs = 'Bom controlo cefálico. Roda preferencialmente para a direita; rola só para um lado.'
 where id = '00000000-0000-4000-8000-0000000051a1' and reason is null;
update public.osteo_sessions set reason = 'Revisão da assimetria e da rotação cervical.',
  motor_obs = 'Já roda bem para os dois lados; tolera 8 min de barriga para baixo; começa a rolar.'
 where id = '00000000-0000-4000-8000-0000000051a2' and reason is null;
update public.osteo_sessions set reason = 'Dor lombar e sacroilíaca à direita, pior ao fim do dia e ao virar-se na cama.',
  onset = '24 semanas de gestação', referred_by = 'Obstetra'
 where id = '00000000-0000-4000-8000-0000000051b1' and reason is null;
update public.osteo_sessions set reason = 'Dor cervical e entre as omoplatas, com rigidez matinal.', onset = 'Há 3 meses'
 where id = '00000000-0000-4000-8000-0000000051c1' and reason is null;
update public.osteo_sessions set reason = 'Seguimento da dor cervical.'
 where id = '00000000-0000-4000-8000-0000000051c2' and reason is null;

-- Para apagar os exemplos (tudo o resto é apagado em cascata):
-- delete from public.plg_patients where id in ('00000000-0000-4000-8000-00000000e002','00000000-0000-4000-8000-00000000e003');
