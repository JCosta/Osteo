-- =====================================================================
--  PACIENTES POR PROFISSIONAL + "PASSA-PALAVRA" (notas de encaminhamento)
--
--  1) Cada paciente (e cada lembrete) passa a ter um RESPONSÁVEL (owner_id).
--     - Administradora: vê todos.
--     - Utilizadores: veem só os seus, a não ser que tenham
--       "Pacientes visíveis: todos" (ex.: a receção da clínica).
--     Os pacientes que já existem ficam da administradora.
--     Regra aplicada a TODAS as tabelas da ficha e às fotos.
--
--  2) Passa-palavra: nota sobre um paciente para outra pessoa da plataforma.
--     - "clinica": encaminhamento para uma colega (motivo, o que observou);
--       exige confirmação de que os pais autorizaram a partilha.
--     - "admin": recado administrativo para a receção (preço, faturação,
--       marcações) — sem conteúdo clínico.
--     Quem recebe vê só a nota e a identificação mínima do paciente — nunca a
--     ficha — e pode responder.
--
--  Pode correr-se várias vezes. Correr no SQL Editor ANTES de integrar o PR.
-- =====================================================================

-- ---------- Responsável --------------------------------------------------
alter table public.plg_patients add column if not exists owner_id uuid references auth.users(id) on delete set null;
alter table public.plg_patients alter column owner_id set default auth.uid();
alter table public.osteo_tasks  add column if not exists owner_id uuid references auth.users(id) on delete set null;
alter table public.osteo_tasks  alter column owner_id set default auth.uid();
create index if not exists plg_patients_owner_idx on public.plg_patients (owner_id);
create index if not exists osteo_tasks_owner_idx on public.osteo_tasks (owner_id);
-- o que já existe fica da administradora
update public.plg_patients set owner_id = (select user_id from public.osteo_admins order by created_at limit 1) where owner_id is null;
update public.osteo_tasks  set owner_id = (select user_id from public.osteo_admins order by created_at limit 1) where owner_id is null;

alter table public.osteo_members add column if not exists patient_scope text not null default 'proprios';
alter table public.osteo_members drop constraint if exists osteo_members_scope_ok;
alter table public.osteo_members add constraint osteo_members_scope_ok check (patient_scope in ('proprios','todos'));

/** Vê os registos deste responsável? (administradora e "todos" veem tudo) */
create or replace function public.osteo_owner_visible(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.osteo_is_admin()
      or (p_owner is not null and p_owner = auth.uid())
      or exists (select 1 from public.osteo_members where user_id = auth.uid() and active and patient_scope = 'todos');
$$;
/** Vê este paciente? */
create or replace function public.osteo_patient_visible(p_patient uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.plg_patients p where p.id = p_patient and public.osteo_owner_visible(p.owner_id));
$$;
/** O mesmo, a partir do caminho de uma foto ("<id do paciente>/…"); nunca dá erro com caminhos estranhos. */
create or replace function public.osteo_patient_visible_path(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.plg_patients p where p.id::text = split_part(p_path, '/', 1) and public.osteo_owner_visible(p.owner_id));
$$;
revoke all on function public.osteo_owner_visible(uuid), public.osteo_patient_visible(uuid), public.osteo_patient_visible_path(text) from public, anon;
grant execute on function public.osteo_owner_visible(uuid), public.osteo_patient_visible(uuid), public.osteo_patient_visible_path(text) to authenticated;

-- o acesso efetivo devolvido ao browser passa a dizer o âmbito
create or replace function public.osteo_my_access()
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'member', public.osteo_is_member(),
    'admin',  public.osteo_is_admin(),
    'uid',    auth.uid(),
    'name',   (select coalesce(display_name, email) from public.osteo_members where user_id = auth.uid()),
    'role',   (select r.name from public.osteo_members m join public.osteo_roles r on r.id = m.role_id where m.user_id = auth.uid()),
    'scope',  case when public.osteo_is_admin() then 'todos'
                   else coalesce((select patient_scope from public.osteo_members where user_id = auth.uid()), 'proprios') end,
    'perms',  (select json_object_agg(mod, public.osteo_perm(mod)) from unnest(public.osteo_modules()) mod)
  );
$$;

-- ---------- RLS: módulo E paciente visível --------------------------------
create or replace function public.osteo_set_patient_policies(p_table text, p_module text)
returns void language plpgsql as $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = p_table loop
    execute format('drop policy if exists %I on public.%I', pol.policyname, p_table);
  end loop;
  execute format('alter table public.%I enable row level security', p_table);
  execute format('create policy %I on public.%I for select to authenticated using (public.osteo_can(%L, ''read'') and public.osteo_patient_visible(patient_id))', p_table || '_ler', p_table, p_module);
  execute format('create policy %I on public.%I for insert to authenticated with check (public.osteo_can(%L, ''write'') and public.osteo_patient_visible(patient_id))', p_table || '_criar', p_table, p_module);
  execute format('create policy %I on public.%I for update to authenticated using (public.osteo_can(%L, ''write'') and public.osteo_patient_visible(patient_id)) with check (public.osteo_can(%L, ''write'') and public.osteo_patient_visible(patient_id))', p_table || '_alterar', p_table, p_module, p_module);
  execute format('create policy %I on public.%I for delete to authenticated using (public.osteo_can(%L, ''write'') and public.osteo_patient_visible(patient_id))', p_table || '_apagar', p_table, p_module);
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
drop policy if exists plg_patients_criar on public.plg_patients;
drop policy if exists plg_patients_alterar on public.plg_patients;
drop policy if exists plg_patients_apagar on public.plg_patients;
create policy plg_patients_ler on public.plg_patients for select to authenticated using (
  public.osteo_owner_visible(owner_id) and (
  public.osteo_can('pacientes') or public.osteo_can('pac_anamnese') or public.osteo_can('pac_diario') or public.osteo_can('pac_avaliacao')
  or public.osteo_can('pac_fotos') or public.osteo_can('pac_consent') or public.osteo_can('assimetrias')));
-- um paciente novo fica de quem o cria (só a administradora pode criar em nome de outra pessoa)
create policy plg_patients_criar on public.plg_patients for insert to authenticated
  with check ((public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write'))
              and (owner_id = auth.uid() or public.osteo_is_admin()));
create policy plg_patients_alterar on public.plg_patients for update to authenticated
  using (public.osteo_owner_visible(owner_id) and (public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write') or public.osteo_can('pac_diario', 'write')))
  with check ((public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write') or public.osteo_can('pac_diario', 'write'))
              and (owner_id = auth.uid() or public.osteo_is_admin() or public.osteo_owner_visible(owner_id)));
create policy plg_patients_apagar on public.plg_patients for delete to authenticated using (public.osteo_is_admin());

-- quem não é administradora não pode passar um paciente para outra pessoa
create or replace function public.osteo_patients_owner_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- (sem sessão = SQL Editor ou função de serviço: permitido)
  if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id and auth.uid() is not null and not public.osteo_is_admin() then
    raise exception 'Só a administradora pode mudar o responsável de um paciente.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists plg_patients_owner_guard on public.plg_patients;
create trigger plg_patients_owner_guard before update on public.plg_patients for each row execute function public.osteo_patients_owner_guard();

-- Lembretes: cada pessoa vê os seus (a administradora e "todos" veem tudo)
drop policy if exists osteo_tasks_ler on public.osteo_tasks;
drop policy if exists osteo_tasks_criar on public.osteo_tasks;
drop policy if exists osteo_tasks_alterar on public.osteo_tasks;
drop policy if exists osteo_tasks_apagar on public.osteo_tasks;
create policy osteo_tasks_ler on public.osteo_tasks for select to authenticated using (public.osteo_can('lembretes') and public.osteo_owner_visible(owner_id));
create policy osteo_tasks_criar on public.osteo_tasks for insert to authenticated
  with check ((owner_id = auth.uid() or public.osteo_is_admin())
              and (public.osteo_can('lembretes', 'write') or (kind = 'revisao' and public.osteo_can('pac_diario', 'write')))
              and (patient_id is null or public.osteo_patient_visible(patient_id)));
create policy osteo_tasks_alterar on public.osteo_tasks for update to authenticated
  using (public.osteo_owner_visible(owner_id) and (public.osteo_can('lembretes', 'write') or (kind = 'revisao' and public.osteo_can('pac_diario', 'write'))))
  with check (public.osteo_owner_visible(owner_id) and (public.osteo_can('lembretes', 'write') or (kind = 'revisao' and public.osteo_can('pac_diario', 'write'))));
create policy osteo_tasks_apagar on public.osteo_tasks for delete to authenticated using (public.osteo_can('lembretes', 'write') and public.osteo_owner_visible(owner_id));

do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'osteo_task_notes' loop
    execute format('drop policy if exists %I on public.osteo_task_notes', pol.policyname);
  end loop;
end $$;
create policy osteo_task_notes_ler on public.osteo_task_notes for select to authenticated
  using (public.osteo_can('lembretes') and exists (select 1 from public.osteo_tasks t where t.id = task_id));
create policy osteo_task_notes_criar on public.osteo_task_notes for insert to authenticated
  with check (public.osteo_can('lembretes', 'write') and exists (select 1 from public.osteo_tasks t where t.id = task_id));
create policy osteo_task_notes_alterar on public.osteo_task_notes for update to authenticated
  using (public.osteo_can('lembretes', 'write') and exists (select 1 from public.osteo_tasks t where t.id = task_id));
create policy osteo_task_notes_apagar on public.osteo_task_notes for delete to authenticated
  using (public.osteo_can('lembretes', 'write') and exists (select 1 from public.osteo_tasks t where t.id = task_id));

-- Fotos: além do módulo, o paciente tem de estar visível
drop policy if exists plg_photos_ler on storage.objects;
drop policy if exists plg_photos_criar on storage.objects;
drop policy if exists plg_photos_alterar on storage.objects;
drop policy if exists plg_photos_apagar on storage.objects;
create policy plg_photos_ler on storage.objects for select to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos') or public.osteo_can('assimetrias')) and public.osteo_patient_visible_path(name));
create policy plg_photos_criar on storage.objects for insert to authenticated
  with check (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')) and public.osteo_patient_visible_path(name));
create policy plg_photos_alterar on storage.objects for update to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')) and public.osteo_patient_visible_path(name));
create policy plg_photos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')) and public.osteo_patient_visible_path(name));

-- ---------- Colegas (para escolher a quem enviar) --------------------------
-- (cascade: a regra de envio do passa-palavra usa esta função e é recriada mais abaixo)
drop function if exists public.osteo_colleagues() cascade;
create or replace function public.osteo_colleagues()
returns table (user_id uuid, name text, is_admin boolean, role text)
language sql stable security definer set search_path = public as $$
  select a.user_id,
         coalesce((select c.value ->> 'name' from public.osteo_config c where c.key = 'perfil'), 'Administradora'),
         true, 'Administradora'::text
  from public.osteo_admins a
  where public.osteo_is_member() and a.user_id <> auth.uid()
  union all
  select m.user_id, coalesce(m.display_name, m.email), false, r.name
  from public.osteo_members m left join public.osteo_roles r on r.id = m.role_id
  where public.osteo_is_member() and m.active and m.user_id <> auth.uid()
    and not exists (select 1 from public.osteo_admins a where a.user_id = m.user_id)
  order by 2;
$$;
revoke all on function public.osteo_colleagues() from public, anon;
grant execute on function public.osteo_colleagues() to authenticated;

-- ---------- Passa-palavra ------------------------------------------------
create table if not exists public.osteo_referrals (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  from_user          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_name          text,
  to_user            uuid not null references auth.users(id) on delete cascade,
  to_name            text,
  patient_id         uuid references public.plg_patients(id) on delete set null,  -- ficha de quem envia (quem recebe não a vê)
  patient            jsonb not null,          -- identificação mínima: nome, nascimento, semanas de gestação, EE e contacto
  reason             text not null check (char_length(reason) between 3 and 2000),   -- motivo do encaminhamento
  observations       text check (char_length(observations) <= 4000),                  -- o que observei / útil saber
  ask                text check (char_length(ask) <= 2000),                           -- o que gostava de saber de volta
  consent_confirmed  boolean not null default false,
  status             text not null default 'enviado' check (status in ('enviado','lido','respondido','arquivado')),
  read_at            timestamptz,
  reply              text check (char_length(reply) <= 4000),
  replied_at         timestamptz,
  recipient_patient_id uuid references public.plg_patients(id) on delete set null    -- ficha criada por quem recebe
);
alter table public.osteo_referrals add column if not exists kind text not null default 'clinica';
alter table public.osteo_referrals drop constraint if exists osteo_referrals_kind_ok;
alter table public.osteo_referrals add constraint osteo_referrals_kind_ok check (kind in ('clinica','admin'));
-- encaminhamento clínico só com autorização dos pais; o recado administrativo não leva dados clínicos
alter table public.osteo_referrals drop constraint if exists osteo_referrals_consent_confirmed_check;
alter table public.osteo_referrals drop constraint if exists osteo_referrals_consent_ok;
alter table public.osteo_referrals add constraint osteo_referrals_consent_ok check (kind = 'admin' or consent_confirmed);
alter table public.osteo_referrals drop constraint if exists osteo_referrals_admin_sem_clinica;
alter table public.osteo_referrals add constraint osteo_referrals_admin_sem_clinica
  check (kind = 'clinica' or (observations is null and ask is null));
create index if not exists osteo_referrals_to_idx on public.osteo_referrals (to_user, created_at desc);
create index if not exists osteo_referrals_from_idx on public.osteo_referrals (from_user, created_at desc);
create index if not exists osteo_referrals_patient_idx on public.osteo_referrals (patient_id);
drop trigger if exists osteo_referrals_touch on public.osteo_referrals;
create trigger osteo_referrals_touch before update on public.osteo_referrals for each row execute function public.osteo_touch_updated_at();

alter table public.osteo_referrals enable row level security;
revoke all on public.osteo_referrals from anon;
grant select, insert, update, delete on public.osteo_referrals to authenticated;
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'osteo_referrals' loop
    execute format('drop policy if exists %I on public.osteo_referrals', pol.policyname);
  end loop;
end $$;
create policy osteo_referrals_ler on public.osteo_referrals for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
create policy osteo_referrals_criar on public.osteo_referrals for insert to authenticated
  with check (public.osteo_is_member() and from_user = auth.uid() and to_user <> auth.uid()
              and patient_id is not null and public.osteo_patient_visible(patient_id)
              and exists (select 1 from public.osteo_colleagues() c where c.user_id = to_user));
create policy osteo_referrals_alterar on public.osteo_referrals for update to authenticated
  using (from_user = auth.uid() or to_user = auth.uid())
  with check (from_user = auth.uid() or to_user = auth.uid());
create policy osteo_referrals_apagar on public.osteo_referrals for delete to authenticated
  using (from_user = auth.uid() and status = 'enviado');   -- só se ainda não foi lido

-- quem recebe só pode marcar como lido, responder, arquivar ou ligar à sua ficha;
-- quem envia não pode mudar o destinatário nem o paciente depois de enviar
create or replace function public.osteo_referrals_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.from_user is distinct from old.from_user or new.to_user is distinct from old.to_user
     or new.patient_id is distinct from old.patient_id or new.created_at is distinct from old.created_at then
    raise exception 'Não é possível mudar o destinatário nem o paciente de uma nota enviada.' using errcode = '42501';
  end if;
  if auth.uid() = old.to_user and auth.uid() <> old.from_user then
    if new.patient is distinct from old.patient or new.reason is distinct from old.reason or new.kind is distinct from old.kind
       or new.observations is distinct from old.observations or new.ask is distinct from old.ask
       or new.consent_confirmed is distinct from old.consent_confirmed or new.from_name is distinct from old.from_name
       or new.to_name is distinct from old.to_name then
      raise exception 'Só quem enviou pode alterar a nota.' using errcode = '42501';
    end if;
    if new.recipient_patient_id is not null and new.recipient_patient_id is distinct from old.recipient_patient_id
       and not exists (select 1 from public.plg_patients p where p.id = new.recipient_patient_id and p.owner_id = auth.uid()) then
      raise exception 'A ficha ligada tem de ser tua.' using errcode = '42501';
    end if;
  elsif auth.uid() = old.from_user then
    if new.reply is distinct from old.reply or new.read_at is distinct from old.read_at or new.recipient_patient_id is distinct from old.recipient_patient_id then
      raise exception 'A resposta é de quem recebeu.' using errcode = '42501';
    end if;
  end if;
  if new.reply is distinct from old.reply and new.reply is not null then new.replied_at := now(); new.status := 'respondido'; end if;
  return new;
end $$;
drop trigger if exists osteo_referrals_guard on public.osteo_referrals;
create trigger osteo_referrals_guard before update on public.osteo_referrals for each row execute function public.osteo_referrals_guard();

drop trigger if exists osteo_audit_trg on public.osteo_referrals;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_referrals
  for each row execute function public.osteo_audit_trigger();

notify pgrst, 'reload schema';
