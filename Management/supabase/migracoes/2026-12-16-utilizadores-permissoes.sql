-- =====================================================================
--  UTILIZADORES E PERMISSÕES — cada pessoa vê só os módulos a que tem
--  acesso, e em cada um tem "Leitura" ou "Escrita".
--  As regras ficam NA BASE DE DADOS (RLS): esconder um botão no ecrã não
--  chega, por isso cada tabela verifica a permissão em cada pedido.
--
--  - Administradora (tabela osteo_admins, como até agora): acesso total e
--    é a única que gere utilizadores e perfis. Nada muda para quem já é admin.
--  - Utilizadores (osteo_members): têm um PERFIL (osteo_roles, ex.: "Receção")
--    e, opcionalmente, exceções por módulo só para essa pessoa.
--  - Nível efetivo = exceção da pessoa › nível do perfil › "sem acesso".
--
--  Pode correr-se várias vezes. Correr no SQL Editor ANTES de integrar o PR.
-- =====================================================================

-- ---------- Módulos (a lista vive aqui e em shared/auth.js) -----------
create or replace function public.osteo_modules()
returns text[] language sql immutable as $$
  select array['lembretes','pacientes','pac_anamnese','pac_diario','pac_avaliacao','pac_fotos','pac_consent',
               'assimetrias','vales','definicoes','auditoria','feedback'];
$$;

create or replace function public.osteo_perms_valid(p jsonb)
returns boolean language sql immutable as $$
  select jsonb_typeof(coalesce(p, '{}'::jsonb)) = 'object'
     and not exists (
       select 1 from jsonb_each_text(coalesce(p, '{}'::jsonb)) e
       where e.key <> all (public.osteo_modules()) or e.value not in ('none','read','write'));
$$;

-- ---------- Perfis ------------------------------------------------------
create table if not exists public.osteo_roles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  perms       jsonb not null default '{}'::jsonb,   -- { "pac_anamnese": "write", "vales": "read", … }
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint osteo_roles_perms_ok check (public.osteo_perms_valid(perms))
);

-- ---------- Utilizadores (além da administradora) -----------------------
create table if not exists public.osteo_members (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  email        text not null,
  display_name text,
  role_id      uuid references public.osteo_roles(id) on delete set null,
  overrides    jsonb not null default '{}'::jsonb,  -- exceções só desta pessoa
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint osteo_members_perms_ok check (public.osteo_perms_valid(overrides))
);

do $$
declare t text;
begin
  foreach t in array array['osteo_roles','osteo_members'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.osteo_touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

-- ---------- Funções de verificação -------------------------------------
create or replace function public.osteo_level_rank(l text)
returns int language sql immutable as $$
  select case l when 'write' then 2 when 'read' then 1 else 0 end;
$$;

/** Nível efetivo do utilizador com sessão num módulo: none | read | write. */
create or replace function public.osteo_perm(p_module text)
returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when public.osteo_is_admin() then 'write'
    when p_module = 'auditoria' then   -- a auditoria é sempre só de leitura
      case when coalesce(m.overrides ->> p_module, r.perms ->> p_module, 'none') = 'none' then 'none' else 'read' end
    else coalesce(m.overrides ->> p_module, r.perms ->> p_module, 'none')
  end
  from (select 1) one
  left join public.osteo_members m on m.user_id = auth.uid() and m.active
  left join public.osteo_roles r on r.id = m.role_id;
$$;

create or replace function public.osteo_can(p_module text, p_need text default 'read')
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.osteo_level_rank(public.osteo_perm(p_module)) >= public.osteo_level_rank(p_need);
$$;

/** Pode entrar na área de gestão: administradora ou utilizador ativo. */
create or replace function public.osteo_is_member()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select public.osteo_is_admin()
      or exists (select 1 from public.osteo_members where user_id = auth.uid() and active);
$$;

/** Tudo o que o browser precisa de saber sobre o utilizador com sessão. */
create or replace function public.osteo_my_access()
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'member', public.osteo_is_member(),
    'admin',  public.osteo_is_admin(),
    'name',   (select coalesce(display_name, email) from public.osteo_members where user_id = auth.uid()),
    'role',   (select r.name from public.osteo_members m join public.osteo_roles r on r.id = m.role_id where m.user_id = auth.uid()),
    'perms',  (select json_object_agg(mod, public.osteo_perm(mod)) from unnest(public.osteo_modules()) mod)
  );
$$;

revoke all on function public.osteo_perm(text), public.osteo_can(text, text), public.osteo_is_member(), public.osteo_my_access() from public, anon;
grant execute on function public.osteo_perm(text), public.osteo_can(text, text), public.osteo_is_member(), public.osteo_my_access() to authenticated;

-- ---------- RLS: utilizadores e perfis só a administradora gere ----------
alter table public.osteo_roles enable row level security;
alter table public.osteo_members enable row level security;
revoke all on public.osteo_roles, public.osteo_members from anon;
grant select, insert, update, delete on public.osteo_roles, public.osteo_members to authenticated;
drop policy if exists osteo_roles_admin on public.osteo_roles;
create policy osteo_roles_admin on public.osteo_roles for all to authenticated
  using (public.osteo_is_admin()) with check (public.osteo_is_admin());
drop policy if exists osteo_members_admin on public.osteo_members;
create policy osteo_members_admin on public.osteo_members for all to authenticated
  using (public.osteo_is_admin()) with check (public.osteo_is_admin());

-- ---------- RLS por módulo ----------------------------------------------
-- Ajudante: apaga as regras antigas (só administradora) e cria leitura + escrita.
create or replace function public.osteo_set_module_policies(p_table text, p_module text)
returns void language plpgsql as $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = p_table loop
    execute format('drop policy if exists %I on public.%I', pol.policyname, p_table);
  end loop;
  execute format('alter table public.%I enable row level security', p_table);
  execute format('create policy %I on public.%I for select to authenticated using (public.osteo_can(%L, ''read''))', p_table || '_ler', p_table, p_module);
  execute format('create policy %I on public.%I for insert to authenticated with check (public.osteo_can(%L, ''write''))', p_table || '_criar', p_table, p_module);
  execute format('create policy %I on public.%I for update to authenticated using (public.osteo_can(%L, ''write'')) with check (public.osteo_can(%L, ''write''))', p_table || '_alterar', p_table, p_module, p_module);
  execute format('create policy %I on public.%I for delete to authenticated using (public.osteo_can(%L, ''write''))', p_table || '_apagar', p_table, p_module);
end $$;

do $$
begin
  perform public.osteo_set_module_policies('osteo_anamnesis', 'pac_anamnese');
  perform public.osteo_set_module_policies('osteo_sessions', 'pac_diario');
  perform public.osteo_set_module_policies('osteo_session_shares', 'pac_diario');
  perform public.osteo_set_module_policies('osteo_assessments', 'pac_avaliacao');
  perform public.osteo_set_module_policies('osteo_photos', 'pac_fotos');
  perform public.osteo_set_module_policies('osteo_consents', 'pac_consent');
  perform public.osteo_set_module_policies('plg_measurements', 'assimetrias');
  perform public.osteo_set_module_policies('plg_shares', 'assimetrias');
  perform public.osteo_set_module_policies('osteo_vouchers', 'vales');
  perform public.osteo_set_module_policies('osteo_task_notes', 'lembretes');
end $$;

-- Pacientes (identificação, contactos, alertas e notas da ficha): quem tem qualquer
-- separador da ficha (ou as assimetrias) vê a lista; criar/alterar = Pacientes
-- (ou Assimetrias, que também cria pacientes); apagar a ficha
-- inteira (apaga tudo o que está ligado) fica só para a administradora.
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'plg_patients' loop
    execute format('drop policy if exists %I on public.plg_patients', pol.policyname);
  end loop;
end $$;
create policy plg_patients_ler on public.plg_patients for select to authenticated using (
  public.osteo_can('pacientes') or public.osteo_can('pac_anamnese') or public.osteo_can('pac_diario') or public.osteo_can('pac_avaliacao')
  or public.osteo_can('pac_fotos') or public.osteo_can('pac_consent') or public.osteo_can('assimetrias'));
create policy plg_patients_criar on public.plg_patients for insert to authenticated
  with check (public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write'));
-- (o Diário também altera a ficha: marca a próxima revisão)
create policy plg_patients_alterar on public.plg_patients for update to authenticated
  using (public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write') or public.osteo_can('pac_diario', 'write'))
  with check (public.osteo_can('pacientes', 'write') or public.osteo_can('assimetrias', 'write') or public.osteo_can('pac_diario', 'write'));
create policy plg_patients_apagar on public.plg_patients for delete to authenticated using (public.osteo_is_admin());

-- Lembretes: as revisões marcadas a partir do diário criam um lembrete automático.
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'osteo_tasks' loop
    execute format('drop policy if exists %I on public.osteo_tasks', pol.policyname);
  end loop;
end $$;
create policy osteo_tasks_ler on public.osteo_tasks for select to authenticated using (public.osteo_can('lembretes'));
create policy osteo_tasks_criar on public.osteo_tasks for insert to authenticated
  with check (public.osteo_can('lembretes', 'write') or (kind = 'revisao' and public.osteo_can('pac_diario', 'write')));
create policy osteo_tasks_alterar on public.osteo_tasks for update to authenticated
  using (public.osteo_can('lembretes', 'write') or (kind = 'revisao' and public.osteo_can('pac_diario', 'write')))
  with check (public.osteo_can('lembretes', 'write') or (kind = 'revisao' and public.osteo_can('pac_diario', 'write')));
create policy osteo_tasks_apagar on public.osteo_tasks for delete to authenticated using (public.osteo_can('lembretes', 'write'));

-- Contactos profissionais e modelos de texto: todos os utilizadores leem
-- (para partilhar relatórios e usar modelos); alterar = Definições.
do $$
declare t text; pol record;
begin
  foreach t in array array['osteo_contacts','osteo_templates'] loop
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
    execute format('create policy %I on public.%I for select to authenticated using (public.osteo_is_member())', t || '_ler', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.osteo_can(''definicoes'', ''write''))', t || '_criar', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.osteo_can(''definicoes'', ''write'')) with check (public.osteo_can(''definicoes'', ''write''))', t || '_alterar', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.osteo_can(''definicoes'', ''write''))', t || '_apagar', t);
  end loop;
end $$;

-- Configuração: 'vouchers' pertence aos Vales; 'perfil' (cabeçalho dos relatórios)
-- todos leem e só Definições altera; outras chaves, só a administradora.
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'osteo_config' loop
    execute format('drop policy if exists %I on public.osteo_config', pol.policyname);
  end loop;
end $$;
create or replace function public.osteo_config_can(p_key text, p_need text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_key
    when 'vouchers' then public.osteo_can('vales', p_need)
    when 'perfil'   then (p_need = 'read' and public.osteo_is_member()) or public.osteo_can('definicoes', p_need)
    else public.osteo_is_admin() end;
$$;
revoke all on function public.osteo_config_can(text, text) from public, anon;
grant execute on function public.osteo_config_can(text, text) to authenticated;
create policy osteo_config_ler on public.osteo_config for select to authenticated using (public.osteo_config_can(key, 'read'));
create policy osteo_config_criar on public.osteo_config for insert to authenticated with check (public.osteo_config_can(key, 'write'));
create policy osteo_config_alterar on public.osteo_config for update to authenticated
  using (public.osteo_config_can(key, 'write')) with check (public.osteo_config_can(key, 'write'));
create policy osteo_config_apagar on public.osteo_config for delete to authenticated using (public.osteo_is_admin());

-- Auditoria: só leitura, para quem tiver o módulo.
drop policy if exists osteo_audit_read on public.osteo_audit;
create policy osteo_audit_read on public.osteo_audit for select to authenticated using (public.osteo_can('auditoria'));

-- Fotografias (bucket privado): Fotos da ficha ou Assimetrias.
drop policy if exists plg_photos_admin_select on storage.objects;
drop policy if exists plg_photos_admin_insert on storage.objects;
drop policy if exists plg_photos_admin_update on storage.objects;
drop policy if exists plg_photos_admin_delete on storage.objects;
drop policy if exists plg_photos_ler on storage.objects;
drop policy if exists plg_photos_criar on storage.objects;
drop policy if exists plg_photos_alterar on storage.objects;
drop policy if exists plg_photos_apagar on storage.objects;
create policy plg_photos_ler on storage.objects for select to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos') or public.osteo_can('assimetrias')));
create policy plg_photos_criar on storage.objects for insert to authenticated
  with check (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')));
create policy plg_photos_alterar on storage.objects for update to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')));
create policy plg_photos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'plg-photos' and (public.osteo_can('pac_fotos', 'write') or public.osteo_can('assimetrias', 'write')));

-- ---------- Auditoria das alterações de acessos --------------------------
drop trigger if exists osteo_audit_trg on public.osteo_roles;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_roles
  for each row execute function public.osteo_audit_trigger();
drop trigger if exists osteo_audit_trg on public.osteo_members;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_members
  for each row execute function public.osteo_audit_trigger();

-- ---------- Feedback da fase de homologação ------------------------------
-- Qualquer utilizador envia erros, melhorias e dúvidas e vê os seus pedidos;
-- quem tem o módulo "feedback" (a equipa técnica) vê e trata todos.
create table if not exists public.osteo_feedback (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid not null default auth.uid() references auth.users(id) on delete set null,
  author       text,                                  -- nome ou email de quem enviou
  kind         text not null default 'bug' check (kind in ('bug','melhoria','duvida','outro')),
  priority     text not null default 'normal' check (priority in ('baixa','normal','bloqueia')),
  title        text not null check (char_length(title) between 3 and 140),
  description  text check (char_length(description) <= 4000),
  page         text,                                  -- página onde estava (sem parâmetros)
  context      jsonb,                                 -- browser, ecrã, versão, último erro técnico
  status       text not null default 'novo' check (status in ('novo','em_analise','planeado','resolvido','recusado')),
  reply        text,                                  -- resposta visível a quem enviou
  tech_notes   text,                                  -- notas internas da equipa técnica
  resolved_at  timestamptz
);
alter table public.osteo_feedback alter column created_by drop not null;
create index if not exists osteo_feedback_status_idx on public.osteo_feedback (status, created_at desc);
drop trigger if exists osteo_feedback_touch on public.osteo_feedback;
create trigger osteo_feedback_touch before update on public.osteo_feedback for each row execute function public.osteo_touch_updated_at();
alter table public.osteo_feedback enable row level security;
revoke all on public.osteo_feedback from anon;
grant select, insert, update, delete on public.osteo_feedback to authenticated;
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'osteo_feedback' loop
    execute format('drop policy if exists %I on public.osteo_feedback', pol.policyname);
  end loop;
end $$;
create policy osteo_feedback_ler on public.osteo_feedback for select to authenticated
  using (created_by = auth.uid() or public.osteo_can('feedback'));
create policy osteo_feedback_criar on public.osteo_feedback for insert to authenticated
  with check (public.osteo_is_member() and created_by = auth.uid() and status = 'novo' and reply is null and tech_notes is null);
create policy osteo_feedback_alterar on public.osteo_feedback for update to authenticated
  using (public.osteo_can('feedback', 'write')) with check (public.osteo_can('feedback', 'write'));
create policy osteo_feedback_apagar on public.osteo_feedback for delete to authenticated using (public.osteo_is_admin());
drop trigger if exists osteo_audit_trg on public.osteo_feedback;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_feedback
  for each row execute function public.osteo_audit_trigger();

-- ---------- Perfis de partida (editáveis no ecrã Utilizadores) ----------
insert into public.osteo_roles (name, description, perms) values
  ('Osteopata colaboradora', 'Trabalho clínico completo; vê os vales mas não os altera.',
   '{"lembretes":"write","pacientes":"write","pac_anamnese":"write","pac_diario":"write","pac_avaliacao":"write","pac_fotos":"write","pac_consent":"write","assimetrias":"write","vales":"read"}'),
  ('Receção / secretariado', 'Identificação e contactos, consentimentos, lembretes e vales. Não vê anamnese, diário, avaliações nem fotos.',
   '{"lembretes":"write","pacientes":"write","pac_consent":"write","vales":"write"}'),
  ('Só consulta', 'Pode ver tudo o que é clínico, sem alterar nada.',
   '{"lembretes":"read","pacientes":"read","pac_anamnese":"read","pac_diario":"read","pac_avaliacao":"read","pac_fotos":"read","pac_consent":"read","assimetrias":"read","vales":"read"}')
on conflict (name) do nothing;

notify pgrst, 'reload schema';
