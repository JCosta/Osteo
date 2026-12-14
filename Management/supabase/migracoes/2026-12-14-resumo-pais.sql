-- =====================================================================
--  Resumo da consulta para os pais (link seguro, só leitura)
--  Pode correr-se várias vezes.
-- =====================================================================

-- Último texto preparado para os pais em cada sessão (para reenviar ou corrigir)
alter table public.osteo_sessions add column if not exists parent_summary  text;
alter table public.osteo_sessions add column if not exists parent_warnings text;
alter table public.osteo_sessions add column if not exists parent_sent_at  timestamptz;

-- Cada envio guarda uma CÓPIA do que foi enviado: os pais veem sempre exatamente
-- o texto que receberam, mesmo que a sessão seja editada depois.
create table if not exists public.osteo_session_shares (
  token             text primary key
                    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  session_id        uuid not null references public.osteo_sessions(id) on delete cascade,
  patient_id        uuid not null references public.plg_patients(id) on delete cascade,
  summary           text not null,
  warnings          text,
  next_review_date  date,
  consent_confirmed boolean not null default false,
  expires_at        timestamptz,
  revoked           boolean not null default false,
  view_count        integer not null default 0,
  last_viewed_at    timestamptz,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  constraint osteo_session_shares_consent_chk check (consent_confirmed)
);
create index if not exists osteo_session_shares_patient_idx on public.osteo_session_shares (patient_id);

alter table public.osteo_session_shares enable row level security;
revoke all on public.osteo_session_shares from anon;
grant select, insert, update, delete on public.osteo_session_shares to authenticated;
drop policy if exists osteo_session_shares_admin on public.osteo_session_shares;
create policy osteo_session_shares_admin on public.osteo_session_shares
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());

-- Página pública dos pais: devolve APENAS o resumo enviado (nada da ficha clínica)
create or replace function public.osteo_get_session_summary(p_token text)
returns json
language plpgsql volatile security definer
set search_path = public
as $$
declare
  s public.osteo_session_shares;
  result json;
begin
  if p_token is null or length(p_token) < 32 then
    return null;
  end if;
  select * into s from public.osteo_session_shares
   where token = p_token
     and not revoked
     and (expires_at is null or expires_at > now());
  if not found then
    return null;
  end if;

  update public.osteo_session_shares
     set view_count = view_count + 1, last_viewed_at = now()
   where token = p_token;

  select json_build_object(
    'first_name', split_part(trim(p.name), ' ', 1),
    'session_date', ss.session_date,
    'clinic_name', ss.clinic_name,
    'summary', s.summary,
    'warnings', s.warnings,
    'next_review_date', s.next_review_date,
    'expires_at', s.expires_at,
    'perfil', (select c.value from public.osteo_config c where c.key = 'perfil')
  ) into result
  from public.osteo_sessions ss
  join public.plg_patients p on p.id = ss.patient_id
  where ss.id = s.session_id;
  return result;
end; $$;
revoke all on function public.osteo_get_session_summary(text) from public;
grant execute on function public.osteo_get_session_summary(text) to anon, authenticated;

-- Auditoria: nunca guardar o código completo do link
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
drop trigger if exists osteo_audit_trg on public.osteo_session_shares;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_session_shares
  for each row execute function public.osteo_audit_trigger();

-- O Supabase passa a ver logo as colunas e tabelas novas
notify pgrst, 'reload schema';
