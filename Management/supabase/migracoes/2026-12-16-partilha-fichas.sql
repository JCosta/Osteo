-- =====================================================================
--  PARTILHA DE FICHAS — como "Partilhar" no Jira: a responsável de um paciente
--  dá acesso à ficha a uma pessoa concreta, "só ver" ou "ver e editar",
--  opcionalmente até uma data. Retira-se a qualquer momento.
--
--  - Quem pode partilhar: a administradora; os outros só com a permissão
--    "partilha" (Utilizadores → Perfis / exceções) e só fichas de que são
--    responsáveis.
--  - Exige confirmação de que os pais autorizaram a partilha.
--  - Quem recebe continua limitado pelos módulos do seu perfil (ex.: sem
--    "Fotos" não vê fotos, mesmo numa ficha partilhada).
--
--  Precisa das migrações de 2026-12-16 (utilizadores e passa-palavra).
--  Pode correr-se várias vezes. Correr no SQL Editor ANTES de integrar o PR.
-- =====================================================================

-- novo "módulo" de permissão: partilha (none = não pode, write = pode partilhar)
create or replace function public.osteo_modules()
returns text[] language sql immutable as $$
  select array['lembretes','pacientes','pac_anamnese','pac_diario','pac_avaliacao','pac_fotos','pac_consent',
               'assimetrias','vales','definicoes','auditoria','feedback','partilha'];
$$;

create table if not exists public.osteo_patient_shares (
  patient_id        uuid not null references public.plg_patients(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  level             text not null default 'read' check (level in ('read','write')),
  expires_at        date,                                       -- vazio = sem fim
  consent_confirmed boolean not null check (consent_confirmed),
  note              text check (char_length(note) <= 500),      -- porquê (fica no histórico)
  created_by        uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  primary key (patient_id, user_id)
);
create index if not exists osteo_patient_shares_user_idx on public.osteo_patient_shares (user_id);

/** Nível da partilha deste paciente comigo (null = não partilhado / expirado / conta desativada). */
create or replace function public.osteo_patient_share_level(p_patient uuid)
returns text language sql stable security definer set search_path = public as $$
  select s.level from public.osteo_patient_shares s
  where s.patient_id = p_patient and s.user_id = auth.uid()
    and (s.expires_at is null or s.expires_at >= current_date)
    and public.osteo_is_member();
$$;
/** Vejo este paciente? (responsável/âmbito OU partilha) */
create or replace function public.osteo_patient_visible(p_patient uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.plg_patients p where p.id = p_patient
                 and (public.osteo_owner_visible(p.owner_id) or public.osteo_patient_share_level(p.id) is not null));
$$;
/** Posso alterar este paciente? (responsável/âmbito OU partilha "ver e editar") */
create or replace function public.osteo_patient_writable(p_patient uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.plg_patients p where p.id = p_patient
                 and (public.osteo_owner_visible(p.owner_id) or public.osteo_patient_share_level(p.id) = 'write'));
$$;
create or replace function public.osteo_patient_visible_path(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.plg_patients p where p.id::text = split_part(p_path, '/', 1)
                 and (public.osteo_owner_visible(p.owner_id) or public.osteo_patient_share_level(p.id) is not null));
$$;
create or replace function public.osteo_patient_writable_path(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.plg_patients p where p.id::text = split_part(p_path, '/', 1)
                 and (public.osteo_owner_visible(p.owner_id) or public.osteo_patient_share_level(p.id) = 'write'));
$$;
revoke all on function public.osteo_patient_share_level(uuid), public.osteo_patient_writable(uuid), public.osteo_patient_writable_path(text) from public, anon;
grant execute on function public.osteo_patient_share_level(uuid), public.osteo_patient_writable(uuid), public.osteo_patient_writable_path(text) to authenticated;

-- ---------- RLS da ficha: ver = visível; escrever = alterável ----------
create or replace function public.osteo_set_patient_policies(p_table text, p_module text)
returns void language plpgsql as $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = p_table loop
    execute format('drop policy if exists %I on public.%I', pol.policyname, p_table);
  end loop;
  execute format('alter table public.%I enable row level security', p_table);
  execute format('create policy %I on public.%I for select to authenticated using (public.osteo_can(%L, ''read'') and public.osteo_patient_visible(patient_id))', p_table || '_ler', p_table, p_module);
  execute format('create policy %I on public.%I for insert to authenticated with check (public.osteo_can(%L, ''write'') and public.osteo_patient_writable(patient_id))', p_table || '_criar', p_table, p_module);
  execute format('create policy %I on public.%I for update to authenticated using (public.osteo_can(%L, ''write'') and public.osteo_patient_writable(patient_id)) with check (public.osteo_can(%L, ''write'') and public.osteo_patient_writable(patient_id))', p_table || '_alterar', p_table, p_module, p_module);
  execute format('create policy %I on public.%I for delete to authenticated using (public.osteo_can(%L, ''write'') and public.osteo_patient_writable(patient_id))', p_table || '_apagar', p_table, p_module);
end $$;
do $$
begin
  perform public.osteo_set_patient_policies('osteo_anamnesis',      'pac_anamnese');
  perform public.osteo_set_patient_policies('osteo_sessions',       'pac_diario');
  perform public.osteo_set_patient_policies('osteo_session_shares', 'pac_diario');
  perform public.osteo_set_patient_policies('osteo_assessments',    'pac_avaliacao');
  perform public.osteo_set_patient_policies('osteo_photos',         'pac_fotos');
  perform public.osteo_set_patient_policies('osteo_consents',       'pac_consent');
  perform public.osteo_set_patient_policies('plg_measurements',     'assimetrias');
  perform public.osteo_set_patient_policies('plg_shares',           'assimetrias');
end $$;

drop policy if exists plg_patients_ler on public.plg_patients;
drop policy if exists plg_patients_alterar on public.plg_patients;
create policy plg_patients_ler on public.plg_patients for select to authenticated using (
  (public.osteo_owner_visible(owner_id) or public.osteo_patient_share_level(id) is not null) and (
  public.osteo_can('pacientes') or public.osteo_can('pac_anamnese') or public.osteo_can('pac_diario') or public.osteo_can('pac_avaliacao')
  or public.osteo_can('pac_fotos') or public.osteo_can('pac_consent') or public.osteo_can('assimetrias')));
create policy plg_patients_alterar on public.plg_patients for update to authenticated
  using ((public.osteo_owner_visible(owner_id) or public.osteo_patient_share_level(id) = 'write')
         and (public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write') or public.osteo_can('pac_diario', 'write')))
  with check (public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write') or public.osteo_can('pac_diario', 'write'));

-- lembretes ligados a um paciente partilhado (ex.: revisão marcada por quem recebeu) continuam de quem os cria
drop policy if exists osteo_tasks_criar on public.osteo_tasks;
create policy osteo_tasks_criar on public.osteo_tasks for insert to authenticated
  with check ((owner_id = auth.uid() or public.osteo_is_admin())
              and (public.osteo_can('lembretes', 'write') or (kind = 'revisao' and public.osteo_can('pac_diario', 'write')))
              and (patient_id is null or public.osteo_patient_visible(patient_id)));

drop policy if exists plg_photos_ler on storage.objects;
drop policy if exists plg_photos_criar on storage.objects;
drop policy if exists plg_photos_alterar on storage.objects;
drop policy if exists plg_photos_apagar on storage.objects;
create policy plg_photos_ler on storage.objects for select to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos') or public.osteo_can('assimetrias')) and public.osteo_patient_visible_path(name));
create policy plg_photos_criar on storage.objects for insert to authenticated
  with check (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')) and public.osteo_patient_writable_path(name));
create policy plg_photos_alterar on storage.objects for update to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')) and public.osteo_patient_writable_path(name));
create policy plg_photos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')) and public.osteo_patient_writable_path(name));

-- ---------- quem pode gerir as partilhas de um paciente ----------
/** Administradora, ou a responsável pela ficha com a permissão "partilha". */
create or replace function public.osteo_can_share(p_patient uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.osteo_is_admin()
      or (public.osteo_can('partilha', 'write')
          and exists (select 1 from public.plg_patients p where p.id = p_patient and p.owner_id = auth.uid()));
$$;
revoke all on function public.osteo_can_share(uuid) from public, anon;
grant execute on function public.osteo_can_share(uuid) to authenticated;

alter table public.osteo_patient_shares enable row level security;
revoke all on public.osteo_patient_shares from anon;
grant select, insert, update, delete on public.osteo_patient_shares to authenticated;
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'osteo_patient_shares' loop
    execute format('drop policy if exists %I on public.osteo_patient_shares', pol.policyname);
  end loop;
end $$;
-- vê as partilhas: quem as gere, quem vê a ficha por ser responsável/âmbito, e a própria pessoa que recebeu
create policy osteo_patient_shares_ler on public.osteo_patient_shares for select to authenticated
  using (user_id = auth.uid() or public.osteo_can_share(patient_id)
         or exists (select 1 from public.plg_patients p where p.id = patient_id and public.osteo_owner_visible(p.owner_id)));
create policy osteo_patient_shares_criar on public.osteo_patient_shares for insert to authenticated
  with check (public.osteo_can_share(patient_id) and created_by = auth.uid()
              and exists (select 1 from public.osteo_colleagues() c where c.user_id = user_id)
              and not exists (select 1 from public.plg_patients p where p.id = patient_id and p.owner_id = user_id));
create policy osteo_patient_shares_alterar on public.osteo_patient_shares for update to authenticated
  using (public.osteo_can_share(patient_id)) with check (public.osteo_can_share(patient_id));
-- retira quem gere; quem recebeu também pode "sair" da partilha
create policy osteo_patient_shares_apagar on public.osteo_patient_shares for delete to authenticated
  using (public.osteo_can_share(patient_id) or user_id = auth.uid());

drop trigger if exists osteo_audit_trg on public.osteo_patient_shares;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_patient_shares
  for each row execute function public.osteo_audit_trigger();

-- o acesso devolvido ao browser passa a incluir as fichas partilhadas comigo
create or replace function public.osteo_my_shares()
returns table (patient_id uuid, level text, expires_at date, shared_by text)
language sql stable security definer set search_path = public as $$
  select s.patient_id, s.level, s.expires_at,
         coalesce((select coalesce(m.display_name, m.email) from public.osteo_members m where m.user_id = p.owner_id),
                  case when exists (select 1 from public.osteo_admins a where a.user_id = p.owner_id)
                       then coalesce((select c.value ->> 'name' from public.osteo_config c where c.key = 'perfil'), 'Administradora') end)
  from public.osteo_patient_shares s join public.plg_patients p on p.id = s.patient_id
  where s.user_id = auth.uid() and (s.expires_at is null or s.expires_at >= current_date) and public.osteo_is_member();
$$;
revoke all on function public.osteo_my_shares() from public, anon;
grant execute on function public.osteo_my_shares() to authenticated;

-- ---------- Pedidos de partilha (quem não tem a permissão pede à administradora) ----------
create table if not exists public.osteo_share_requests (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  patient_id        uuid not null references public.plg_patients(id) on delete cascade,
  patient_name      text,
  requested_by      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  requested_by_name text,
  user_id           uuid not null references auth.users(id) on delete cascade,   -- com quem partilhar
  user_name         text,
  level             text not null default 'read' check (level in ('read','write')),
  expires_at        date,
  reason            text not null check (char_length(reason) between 3 and 1000),
  consent_confirmed boolean not null check (consent_confirmed),
  status            text not null default 'pendente' check (status in ('pendente','aprovado','recusado','cancelado')),
  decided_by        uuid references auth.users(id) on delete set null,
  decided_at        timestamptz,
  decision_note     text check (char_length(decision_note) <= 1000)
);
create index if not exists osteo_share_requests_status_idx on public.osteo_share_requests (status, created_at desc);
alter table public.osteo_share_requests enable row level security;
revoke all on public.osteo_share_requests from anon;
grant select, insert, update on public.osteo_share_requests to authenticated;
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'osteo_share_requests' loop
    execute format('drop policy if exists %I on public.osteo_share_requests', pol.policyname);
  end loop;
end $$;
create policy osteo_share_requests_ler on public.osteo_share_requests for select to authenticated
  using (requested_by = auth.uid() or public.osteo_is_admin());
create policy osteo_share_requests_criar on public.osteo_share_requests for insert to authenticated
  with check (public.osteo_is_member() and requested_by = auth.uid() and status = 'pendente' and decided_by is null
              and public.osteo_patient_visible(patient_id)
              and exists (select 1 from public.osteo_colleagues() c where c.user_id = user_id));
-- a administradora decide; quem pediu só pode cancelar enquanto está pendente
create policy osteo_share_requests_alterar on public.osteo_share_requests for update to authenticated
  using (public.osteo_is_admin() or (requested_by = auth.uid() and status = 'pendente'))
  with check (public.osteo_is_admin() or (requested_by = auth.uid() and status = 'cancelado'));
drop trigger if exists osteo_audit_trg on public.osteo_share_requests;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_share_requests
  for each row execute function public.osteo_audit_trigger();

notify pgrst, 'reload schema';
