-- =====================================================================
--  Motivo e encaminhamento passam a ser registados POR SESSÃO
--  (antes estavam na anamnese). Pode correr-se várias vezes.
-- =====================================================================
alter table public.osteo_sessions add column if not exists reason       text;  -- motivo da consulta
alter table public.osteo_sessions add column if not exists onset        text;  -- desde quando
alter table public.osteo_sessions add column if not exists referred_by  text;  -- encaminhado por
alter table public.osteo_sessions add column if not exists motor_obs    text;  -- desenvolvimento motor observado
alter table public.osteo_sessions add column if not exists expectations text;  -- expectativas / objetivos

-- O que já estava escrito na anamnese passa para a PRIMEIRA sessão de cada paciente
-- (sem apagar o que a sessão já tenha). Fichas sem sessões mantêm os dados na
-- anamnese: são propostos automaticamente quando se regista a primeira sessão.
with primeira as (
  select distinct on (s.patient_id) s.id, s.patient_id
  from public.osteo_sessions s
  order by s.patient_id, s.session_date, s.created_at
), mov as (
  update public.osteo_sessions s set
    reason       = coalesce(s.reason,       nullif(a.data->>'motivo', '')),
    onset        = coalesce(s.onset,        nullif(a.data->>'inicio', '')),
    referred_by  = coalesce(s.referred_by,  nullif(a.data->>'encaminhado', '')),
    motor_obs    = coalesce(s.motor_obs,    nullif(a.data->>'desenv_motor', '')),
    expectations = coalesce(s.expectations, nullif(a.data->>'expectativas', ''))
  from primeira p join public.osteo_anamnesis a on a.patient_id = p.patient_id
  where s.id = p.id and a.data ?| array['motivo','inicio','encaminhado','desenv_motor','expectativas']
  returning s.patient_id
)
update public.osteo_anamnesis a
   set data = a.data - 'motivo' - 'inicio' - 'encaminhado' - 'desenv_motor' - 'expectativas'
 where a.patient_id in (select patient_id from mov);

-- O Supabase passa a ver logo as colunas novas (evita o erro "Could not find the ... column ... in the schema cache")
notify pgrst, 'reload schema';
