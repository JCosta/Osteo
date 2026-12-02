-- =====================================================================
--  Lembretes de EXEMPLO (dados fictícios) para experimentar a página inicial.
--  Correr DEPOIS de 2026-12-02-lembretes.sql. Pode ser corrido várias vezes:
--  não duplica. As datas são relativas ao dia em que o script corre.
--
--  Para apagar todos os exemplos:
--    delete from public.osteo_tasks where id::text like '00000000-0000-4000-8000-0000000071%';
-- =====================================================================

-- paciente de exemplo (se existir) — ligado aos lembretes que o mencionam
with ex as (select id from public.plg_patients where id = '00000000-0000-4000-8000-00000000e001')
insert into public.osteo_tasks (id, title, category, patient_id, patient_name, planned_date, due_date, status, done_at)
values
  -- em atraso
  ('00000000-0000-4000-8000-000000007101', 'Emitir fatura — Exemplo Teste (fictício)', 'fatura',
   (select id from ex), 'Exemplo Teste (fictício)', current_date - 4, current_date - 2, 'aberta', null),
  -- hoje
  ('00000000-0000-4000-8000-000000007102', 'Questionar estado de Exemplo Teste (fictício) — como correu o tummy time?', 'contactar',
   (select id from ex), 'Exemplo Teste (fictício)', current_date, null, 'aberta', null),
  -- próximos dias
  ('00000000-0000-4000-8000-000000007103', 'Redigir relatório clínico para o pediatra (exemplo)', 'relatorio',
   (select id from ex), 'Exemplo Teste (fictício)', current_date + 2, current_date + 5, 'aberta', null),
  ('00000000-0000-4000-8000-000000007104', 'Remarcar consulta de Bebé Fictício (mãe pediu outro dia)', 'remarcar',
   null, 'Bebé Fictício', null, current_date + 1, 'aberta', null),
  -- mais tarde
  ('00000000-0000-4000-8000-000000007105', 'Reavaliar plano de casa do Exemplo Teste na próxima consulta', 'contactar',
   (select id from ex), 'Exemplo Teste (fictício)', current_date + 21, null, 'aberta', null),
  -- sem data
  ('00000000-0000-4000-8000-000000007106', 'Rever stock de folhetos «Sono seguro» para as clínicas (exemplo)', 'outro',
   null, null, null, null, 'aberta', null),
  -- concluído
  ('00000000-0000-4000-8000-000000007107', 'Emitir fatura — Outro Bebé (fictício)', 'fatura',
   null, 'Outro Bebé (fictício)', current_date - 7, current_date - 5, 'concluida', now() - interval '6 days')
on conflict (id) do nothing;

-- notas de acompanhamento (para mostrar o histórico de uma tarefa em curso)
insert into public.osteo_task_notes (id, task_id, body, created_at)
values
  ('00000000-0000-4000-8000-000000007201', '00000000-0000-4000-8000-000000007101',
   'Pedido o NIF à mãe por WhatsApp.', now() - interval '3 days'),
  ('00000000-0000-4000-8000-000000007202', '00000000-0000-4000-8000-000000007101',
   'Ainda sem resposta — voltar a perguntar na próxima consulta.', now() - interval '1 day'),
  ('00000000-0000-4000-8000-000000007203', '00000000-0000-4000-8000-000000007103',
   'Rascunho iniciado; falta juntar o gráfico de evolução do CVAI.', now() - interval '2 hours')
on conflict (id) do nothing;

-- verificação
select count(*) filter (where status = 'aberta') as em_aberto,
       count(*) filter (where status = 'concluida') as concluidos,
       (select count(*) from public.osteo_task_notes) as notas
from public.osteo_tasks;
