-- =====================================================================
--  Paciente de EXEMPLO (dados fictícios) para testar as Plagiocefalias.
--  Pode ser corrido várias vezes: não duplica. Para apagar:
--    delete from public.plg_patients where id = '00000000-0000-4000-8000-00000000e001';
--  (as medições e links de partilha são apagados em cascata)
-- =====================================================================
insert into public.plg_patients (id, name, birth_date, guardian_name, guardian_contact, diagnosis, notes)
values ('00000000-0000-4000-8000-00000000e001', 'Exemplo Teste (fictício)', current_date - 190,
        'Encarregado Fictício', '', 'misto',
        'Paciente de demonstração com dados inventados, para testes. Pode ser apagado.')
on conflict (id) do nothing;
-- (depois da migração 2026-12-02-pacientes.sql) aparece em Pacientes e em Assimetrias Cranianas
update public.plg_patients set asymmetry_tracking = true, profile = 'bebe'
 where id = '00000000-0000-4000-8000-00000000e001';

insert into public.plg_measurements
  (id, patient_id, measured_on, diag_rf_lo, diag_lf_ro, length_mm, width_mm, head_circ_cm, notes_parents, notes_internal)
values
  ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000e001', current_date - 125,
   128.0, 139.0, 122.0, 113.0, 39.5, 'Iniciar tummy time 3–4x/dia e alternar o lado ao deitar.', 'Exemplo: torcicolo ligeiro à direita.'),
  ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000e001', current_date - 90,
   132.0, 141.0, 126.0, 115.0, 40.6, 'Boa evolução. Manter posicionamento.', ''),
  ('00000000-0000-4000-8000-00000000f003', '00000000-0000-4000-8000-00000000e001', current_date - 55,
   136.0, 143.0, 130.0, 117.0, 41.7, '', ''),
  ('00000000-0000-4000-8000-00000000f004', '00000000-0000-4000-8000-00000000e001', current_date - 20,
   140.0, 145.5, 134.0, 119.0, 42.6, 'Continuar o plano em casa. Próxima revisão em 5 semanas.', '')
on conflict (id) do nothing;
