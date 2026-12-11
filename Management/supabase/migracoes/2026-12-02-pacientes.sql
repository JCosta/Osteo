-- =====================================================================
--  Migração 2026-12-02 — Módulo Pacientes (ficha clínica completa)
--  Correr UMA vez no SQL Editor, depois das migrações anteriores.
--  Pode ser corrido de novo sem problema (não duplica nem apaga nada).
-- =====================================================================

-- ---------- Paciente: dados gerais ------------------------------------
-- (a tabela plg_patients passa a ser a tabela de TODOS os pacientes)
do $$
begin
  -- quem já existia era acompanhado por assimetria craniana: manter esse estado
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'plg_patients' and column_name = 'asymmetry_tracking') then
    alter table public.plg_patients add column asymmetry_tracking boolean not null default false;
    update public.plg_patients set asymmetry_tracking = true;
  end if;
end $$;

alter table public.plg_patients add column if not exists profile           text;          -- bebe | crianca | adolescente | gravida | adulto
alter table public.plg_patients add column if not exists sex               text;          -- F | M
alter table public.plg_patients add column if not exists phone             text;          -- contacto do próprio (adultos)
alter table public.plg_patients add column if not exists email             text;
alter table public.plg_patients add column if not exists occupation        text;
alter table public.plg_patients add column if not exists referred_by       text;          -- encaminhado por
alter table public.plg_patients add column if not exists main_complaint    text;          -- motivo da consulta
alter table public.plg_patients add column if not exists usual_clinic_id   text;
alter table public.plg_patients add column if not exists usual_clinic_name text;
alter table public.plg_patients add column if not exists next_review_date  date;
alter table public.plg_patients add column if not exists alerts            text;          -- alertas clínicos (ex.: alergias)

alter table public.plg_patients drop constraint if exists plg_patients_profile_chk;
alter table public.plg_patients add constraint plg_patients_profile_chk
  check (profile is null or profile in ('bebe','crianca','adolescente','gravida','adulto'));
alter table public.plg_patients drop constraint if exists plg_patients_sex_chk;
alter table public.plg_patients add constraint plg_patients_sex_chk check (sex is null or sex in ('F','M'));
-- o diagnóstico de assimetria passa a ser opcional para quem não é acompanhado por isso
alter table public.plg_patients alter column diagnosis drop not null;
alter table public.plg_patients alter column diagnosis drop default;   -- só se aplica a quem tem assimetria
alter table public.plg_patients alter column birth_date drop not null;   -- adultos: data de nascimento opcional

-- ---------- Anamnese (uma por paciente; campos variam com o perfil) ----
create table if not exists public.osteo_anamnesis (
  patient_id  uuid primary key references public.plg_patients(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Diário clínico (uma entrada por sessão) --------------------
create table if not exists public.osteo_sessions (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.plg_patients(id) on delete cascade,
  session_date  date not null,
  session_type  text not null default 'seguimento'
                check (session_type in ('primeira','seguimento','revisao','alta')),
  clinic_id     text,
  clinic_name   text,
  subjective    text,     -- queixa / relato (S)
  objective     text,     -- avaliação (O)
  treatment     text,     -- tratamento realizado (T)
  response      text,     -- resposta / observações (A)
  plan          text,     -- plano e recomendações (P)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists osteo_sessions_patient_idx on public.osteo_sessions (patient_id, session_date desc);

-- ---------- Avaliações (cervical/motora, dor…) — valores em jsonb ------
create table if not exists public.osteo_assessments (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.plg_patients(id) on delete cascade,
  assessed_on  date not null,
  data         jsonb not null default '{}'::jsonb,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists osteo_assessments_patient_idx on public.osteo_assessments (patient_id, assessed_on);

-- ---------- Consentimentos (RGPD) --------------------------------------
create table if not exists public.osteo_consents (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.plg_patients(id) on delete cascade,
  consent_type  text not null check (consent_type in ('dados_saude','fotos','partilha_profissionais','relatorios_pais','comunicacoes')),
  granted       boolean not null default true,
  granted_by    text,          -- quem autorizou (nome)
  relationship  text,          -- mãe, pai, próprio…
  granted_on    date not null default current_date,
  method        text,          -- presencial (papel) | verbal | email | outro
  notes         text,
  revoked_on    date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists osteo_consents_patient_idx on public.osteo_consents (patient_id, consent_type);

-- ---------- Modelos de texto -------------------------------------------
create table if not exists public.osteo_templates (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 1 and 120),
  category    text not null default 'geral' check (category in ('pais','profissional','sessao','geral')),
  body        text not null check (length(body) between 1 and 8000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Fotografias (ficheiros no bucket privado plg-photos) -------
create table if not exists public.osteo_photos (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.plg_patients(id) on delete cascade,
  taken_on    date not null default current_date,
  view        text not null default 'topo',   -- topo | frente | costas | perfil_d | perfil_e | outra
  path        text not null,
  thumb_path  text,
  size_bytes  integer,
  notes       text,
  created_at  timestamptz not null default now()
);
create index if not exists osteo_photos_patient_idx on public.osteo_photos (patient_id, taken_on);

-- ---------- Lembretes: revisões automáticas ----------------------------
alter table public.osteo_tasks add column if not exists kind text;   -- 'revisao' = criado pela próxima revisão
alter table public.osteo_tasks drop constraint if exists osteo_tasks_category_check;
alter table public.osteo_tasks add constraint osteo_tasks_category_check
  check (category in ('fatura','relatorio','contactar','remarcar','revisao','outro'));

-- ---------- updated_at, RLS e permissões --------------------------------
do $$
declare t text;
begin
  foreach t in array array['osteo_anamnesis','osteo_sessions','osteo_assessments','osteo_consents','osteo_templates'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.osteo_touch_updated_at()', t || '_touch', t);
  end loop;
  foreach t in array array['osteo_anamnesis','osteo_sessions','osteo_assessments','osteo_consents','osteo_templates','osteo_photos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin())', t || '_admin', t);
  end loop;
end $$;

-- ---------- Auditoria: novas tabelas também ficam registadas -----------
do $$
declare t text;
begin
  foreach t in array array['osteo_anamnesis','osteo_sessions','osteo_assessments','osteo_consents','osteo_templates','osteo_photos'] loop
    execute format('drop trigger if exists osteo_audit_trg on public.%I', t);
    execute format('create trigger osteo_audit_trg after insert or update or delete on public.%I
                    for each row execute function public.osteo_audit_trigger()', t);
  end loop;
end $$;

-- ---------- Utilização do Supabase (para o alerta dos 70%) -------------
create or replace function public.osteo_usage()
returns json
language plpgsql stable security definer
set search_path = public, storage
as $$
declare r json;
begin
  if not public.osteo_is_admin() then return null; end if;
  select json_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', coalesce((select sum(coalesce((o.metadata ->> 'size')::bigint, 0)) from storage.objects o), 0),
    'storage_files', (select count(*) from storage.objects),
    'photos_bytes', coalesce((select sum(coalesce((o.metadata ->> 'size')::bigint, 0)) from storage.objects o where o.bucket_id = 'plg-photos'), 0),
    'checked_at', now()
  ) into r;
  return r;
end; $$;
revoke all on function public.osteo_usage() from public, anon;
grant execute on function public.osteo_usage() to authenticated;

-- O Supabase passa a ver logo as colunas novas (evita o erro "Could not find the ... column ... in the schema cache")
notify pgrst, 'reload schema';
