-- =====================================================================
--  CALENDÁRIOS DA AGENDA — a administradora define na gestão (Definições →
--  Calendários da Agenda) os calendários que alimentam a Agenda: nome, link
--  iCal, cor e tipo. Os links são chaves de acesso: só a administradora os vê;
--  a Edge Function osteo-agenda lê-os com a chave de serviço. Quem tem o
--  módulo Agenda vê só o nome, a cor e o tipo.
--  Pode correr-se várias vezes. Correr no SQL Editor ANTES de integrar o PR.
-- =====================================================================
create table if not exists public.osteo_calendars (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(btrim(name)) between 1 and 60),
  color      text not null default '#3F6B5A' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  ics_url    text not null check (ics_url ~* '^(https|webcal)://' and length(ics_url) <= 2000),
  kind       text not null default 'buk' check (kind in ('buk', 'consultas', 'bloqueios')),
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.osteo_calendars.kind is 'buk = marcações da BUK (consultas reconhecidas pelo serviço, o resto são bloqueios); consultas = cada evento é uma consulta; bloqueios = só ocupado';

alter table public.osteo_calendars enable row level security;
drop policy if exists osteo_calendars_admin on public.osteo_calendars;
create policy osteo_calendars_admin on public.osteo_calendars for all to authenticated
  using (public.osteo_is_admin()) with check (public.osteo_is_admin());
grant select, insert, update, delete on public.osteo_calendars to authenticated;
grant select, insert, update, delete on public.osteo_calendars to service_role;

drop trigger if exists osteo_calendars_touch on public.osteo_calendars;
create or replace function public.osteo_calendars_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end; $$;
create trigger osteo_calendars_touch before update on public.osteo_calendars
  for each row execute function public.osteo_calendars_touch();

-- auditoria: sem o link
create or replace function public.osteo_audit_trigger()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  o jsonb; n jsonb; ch text[]; rid text; claims json; ctx jsonb; f jsonb;
begin
  if tg_op in ('UPDATE','DELETE') then o := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then n := to_jsonb(new); end if;

  rid := coalesce(n->>'id', o->>'id', n->>'key', o->>'key', n->>'user_id', o->>'user_id');
  -- contexto identificativo, mesmo quando estes campos não mudaram
  f := coalesce(n, o);
  ctx := jsonb_strip_nulls(jsonb_build_object(
    'patient_id', f->>'patient_id', 'measured_on', f->>'measured_on', 'name', f->>'name', 'title', f->>'title',
    'audience', f->>'audience', 'session_id', f->>'session_id', 'recipient_name', f->>'recipient_name', 'task_id', f->>'task_id',
    'voucherNumber', f#>>'{data,voucherNumber}', 'to', f#>>'{data,to}'));
  if tg_table_name = 'osteo_calendars' then
    -- o link iCal é uma chave de acesso ao calendário: nunca vai para a auditoria (só uma marca de que mudou)
    if o ? 'ics_url' then o := o || jsonb_build_object('ics_url', '…' || right(md5(o->>'ics_url'), 6)); end if;
    if n ? 'ics_url' then n := n || jsonb_build_object('ics_url', '…' || right(md5(n->>'ics_url'), 6)); end if;
  end if;
  if tg_table_name in ('plg_shares', 'osteo_session_shares') then
    -- nunca guardar o código completo do link (é uma chave de acesso)
    rid := left(coalesce(n->>'token', o->>'token'), 8) || '…';
    o := o - 'token'; n := n - 'token';
  end if;

  if tg_op = 'UPDATE' then
    select array_agg(e.key order by e.key) into ch
      from jsonb_each(n) e
     where e.key <> 'updated_at' and (o -> e.key) is distinct from e.value;
    if ch is null then return new; end if;              -- nada mudou de facto
    select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into o, n from unnest(ch) k;
  end if;

  begin
    claims := nullif(current_setting('request.jwt.claims', true), '')::json;
  exception when others then claims := null;
  end;

  insert into public.osteo_audit (actor_id, actor_email, actor_role, table_name, op, row_id, changed, old_data, new_data, context)
  values (auth.uid(), claims ->> 'email', coalesce(claims ->> 'role', current_user),
          tg_table_name, tg_op, rid, ch, o, n, ctx);
  return coalesce(new, old);
end; $$;
revoke all on function public.osteo_audit_trigger() from public, anon, authenticated;
drop trigger if exists osteo_audit_trg on public.osteo_calendars;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_calendars
  for each row execute function public.osteo_audit_trigger();

-- o que a Agenda pode mostrar a quem a vê (sem links)
create or replace function public.osteo_calendar_list()
returns table (id uuid, name text, color text, kind text, sort int)
language sql stable security definer
set search_path = public
as $$
  select c.id, c.name, c.color, c.kind, c.sort from public.osteo_calendars c
   where c.active and public.osteo_can('agenda', 'read')
   order by c.sort, c.name;
$$;
revoke all on function public.osteo_calendar_list() from public, anon;
grant execute on function public.osteo_calendar_list() to authenticated, service_role;

notify pgrst, 'reload schema';
