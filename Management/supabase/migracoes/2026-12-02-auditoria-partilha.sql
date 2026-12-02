-- =====================================================================
--  Migração 2026-12-02 — Auditoria + partilha com profissionais de saúde
--  Correr UMA vez no SQL Editor (depois das migrações anteriores).
--  Pode ser corrido de novo sem problema.
-- =====================================================================

-- ---------- Contactos profissionais (pediatras, fisioterapeutas…) -------
create table if not exists public.osteo_contacts (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(name) between 1 and 200),
  specialty    text,            -- ex.: Pediatria
  institution  text,            -- ex.: Hospital / clínica
  email        text,
  phone        text,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.osteo_contacts enable row level security;
revoke all on public.osteo_contacts from anon;
grant select, insert, update, delete on public.osteo_contacts to authenticated;
drop policy if exists osteo_contacts_admin on public.osteo_contacts;
create policy osteo_contacts_admin on public.osteo_contacts
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());
drop trigger if exists osteo_contacts_touch on public.osteo_contacts;
create trigger osteo_contacts_touch before update on public.osteo_contacts
  for each row execute function public.osteo_touch_updated_at();

-- Partilhas: destinatário (pais / profissional), opções e consentimento
-- partilha com profissionais de saúde (projetos criados antes destas colunas)
alter table public.plg_shares add column if not exists audience text not null default 'pais';
alter table public.plg_shares add column if not exists contact_id uuid references public.osteo_contacts(id) on delete set null;
alter table public.plg_shares add column if not exists recipient_name text;
alter table public.plg_shares add column if not exists include_internal_notes boolean not null default false;
alter table public.plg_shares add column if not exists consent_confirmed boolean not null default false;
alter table public.plg_shares add column if not exists created_by uuid default auth.uid();
alter table public.plg_shares drop constraint if exists plg_shares_audience_chk;
alter table public.plg_shares add constraint plg_shares_audience_chk check (audience in ('pais','profissional'));
-- partilhar com um profissional exige confirmação do consentimento dos pais (RGPD)
alter table public.plg_shares drop constraint if exists plg_shares_consent_chk;
alter table public.plg_shares add constraint plg_shares_consent_chk check (audience <> 'profissional' or consent_confirmed);

-- Relatório partilhado: versão para profissionais (destinatário e notas clínicas, se autorizado)
create or replace function public.plg_get_report(p_token text)
returns json
language plpgsql volatile security definer
set search_path = public
as $$
declare
  s public.plg_shares;
  result json;
begin
  if p_token is null or length(p_token) < 32 then
    return null;
  end if;

  select * into s from public.plg_shares
   where token = p_token
     and not revoked
     and (expires_at is null or expires_at > now());
  if not found then
    return null;
  end if;

  update public.plg_shares
     set view_count = view_count + 1, last_viewed_at = now()
   where token = p_token;

  select json_build_object(
    'patient', json_build_object(
        'name', p.name, 'birth_date', p.birth_date, 'diagnosis', p.diagnosis),
    'measurements', coalesce((
        select json_agg(json_build_object(
                 'measured_on', m.measured_on,
                 'diag_rf_lo', m.diag_rf_lo, 'diag_lf_ro', m.diag_lf_ro,
                 'length_mm', m.length_mm, 'width_mm', m.width_mm,
                 'head_circ_cm', m.head_circ_cm,
                 'notes_parents', m.notes_parents,
                 'notes_internal', case when s.include_internal_notes then m.notes_internal end,
                 'clinic_name', m.clinic_name)
               order by m.measured_on)
          from public.plg_measurements m where m.patient_id = p.id), '[]'::json),
    'expires_at', s.expires_at,
    'perfil', (select c.value from public.osteo_config c where c.key = 'perfil'),
    'audience', s.audience,
    'recipient', case when s.audience = 'profissional' then json_build_object(
        'name', coalesce(ct.name, s.recipient_name), 'specialty', ct.specialty, 'institution', ct.institution) end,
    'clinical_notes', case when s.include_internal_notes then p.notes end
  ) into result
  from public.plg_patients p
  left join public.osteo_contacts ct on ct.id = s.contact_id
  where p.id = s.patient_id;

  return result;
end; $$;

revoke all on function public.plg_get_report(text) from public;
grant execute on function public.plg_get_report(text) to anon, authenticated;

-- =====================================================================
--  AUDITORIA — registo automático de tudo o que é criado, alterado ou apagado
--  Só de leitura para administradoras; ninguém o altera pela aplicação.
-- =====================================================================
create table if not exists public.osteo_audit (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  actor_id     uuid,          -- utilizador com sessão (null = sem sessão, ex.: link partilhado)
  actor_email  text,
  actor_role   text,          -- authenticated | anon | postgres (SQL Editor)
  table_name   text not null,
  op           text not null check (op in ('INSERT','UPDATE','DELETE')),
  row_id       text,
  changed      text[],        -- campos alterados (só em UPDATE)
  old_data     jsonb,
  new_data     jsonb,
  context      jsonb          -- campos que identificam o registo (paciente, data, título…)
);
alter table public.osteo_audit add column if not exists context jsonb;
create index if not exists osteo_audit_at_idx on public.osteo_audit (at desc);
create index if not exists osteo_audit_table_idx on public.osteo_audit (table_name, at desc);
create index if not exists osteo_audit_row_idx on public.osteo_audit (row_id);

alter table public.osteo_audit enable row level security;
revoke all on public.osteo_audit from anon, authenticated;
grant select on public.osteo_audit to authenticated;
drop policy if exists osteo_audit_read on public.osteo_audit;
create policy osteo_audit_read on public.osteo_audit for select to authenticated using (public.osteo_is_admin());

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
    'audience', f->>'audience', 'recipient_name', f->>'recipient_name', 'task_id', f->>'task_id',
    'voucherNumber', f#>>'{data,voucherNumber}', 'to', f#>>'{data,to}'));
  if tg_table_name = 'plg_shares' then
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

do $$
declare t text;
begin
  foreach t in array array['osteo_config','osteo_vouchers','osteo_tasks','osteo_task_notes','osteo_contacts',
                           'osteo_admins','plg_patients','plg_measurements','plg_shares'] loop
    execute format('drop trigger if exists osteo_audit_trg on public.%I', t);
    execute format('create trigger osteo_audit_trg after insert or update or delete on public.%I
                    for each row execute function public.osteo_audit_trigger()', t);
  end loop;
end $$;
