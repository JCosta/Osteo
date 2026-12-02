-- =====================================================================
--  Migração 2026-12-02 — Lembretes na página inicial
--  Correr UMA vez no SQL Editor. Pode ser corrido de novo sem problema.
-- =====================================================================

-- =====================================================================
--  LEMBRETES (tarefas da página inicial de Gestão)
-- =====================================================================
create table if not exists public.osteo_tasks (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (length(title) between 1 and 300),
  category      text not null default 'outro'
                check (category in ('fatura','relatorio','contactar','remarcar','outro')),
  patient_id    uuid references public.plg_patients(id) on delete set null,
  patient_name  text,                 -- nome livre (ou cópia do nome do paciente ligado)
  planned_date  date,                 -- quando tencionas tratar
  due_date      date,                 -- prazo
  status        text not null default 'aberta' check (status in ('aberta','concluida')),
  done_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists osteo_tasks_status_idx on public.osteo_tasks (status, due_date);

create table if not exists public.osteo_task_notes (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.osteo_tasks(id) on delete cascade,
  body        text not null check (length(body) between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index if not exists osteo_task_notes_task_idx on public.osteo_task_notes (task_id, created_at);

drop trigger if exists osteo_tasks_touch on public.osteo_tasks;
create trigger osteo_tasks_touch before update on public.osteo_tasks
  for each row execute function public.osteo_touch_updated_at();

alter table public.osteo_tasks      enable row level security;
alter table public.osteo_task_notes enable row level security;
revoke all on public.osteo_tasks, public.osteo_task_notes from anon;
grant select, insert, update, delete on public.osteo_tasks, public.osteo_task_notes to authenticated;

drop policy if exists osteo_tasks_admin on public.osteo_tasks;
create policy osteo_tasks_admin on public.osteo_tasks
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());
drop policy if exists osteo_task_notes_admin on public.osteo_task_notes;
create policy osteo_task_notes_admin on public.osteo_task_notes
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());

