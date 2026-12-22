-- =====================================================================
--  Gestão (Vouchers + Plagiocefalias) — esquema Supabase
--  Correr uma vez no SQL Editor do projeto Supabase (pode voltar a ser
--  corrido sem perder dados).
-- =====================================================================

-- ---------- Administradores (comum a Vouchers e Plagiocefalias) ------
-- Só utilizadores listados aqui podem ler/escrever dados de gestão.
create table if not exists public.osteo_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.osteo_admins enable row level security;
revoke all on public.osteo_admins from anon, authenticated;
-- (sem policies: ninguém lê/escreve esta tabela pela API; gere-se no SQL Editor)

create or replace function public.osteo_is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.osteo_admins where user_id = auth.uid());
$$;

-- ---------- updated_at automático --------------------------------------
create or replace function public.osteo_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end; $$;

-- =====================================================================
--  VOUCHERS
-- =====================================================================

-- Configuração (tipos de consulta, clínicas, terapeutas, validades).
-- Uma linha por chave; a chave 'vouchers' guarda o antigo config.json.
create table if not exists public.osteo_config (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- Registo dos vales emitidos. "data" guarda a entrada completa
-- (para, de, serviço, estado, agendamento, notas...).
create table if not exists public.osteo_vouchers (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  text not null,
  filename   text not null,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, filename)
);
create index if not exists osteo_vouchers_clinic_idx on public.osteo_vouchers (clinic_id);

drop trigger if exists osteo_config_touch on public.osteo_config;
create trigger osteo_config_touch before update on public.osteo_config
  for each row execute function public.osteo_touch_updated_at();
drop trigger if exists osteo_vouchers_touch on public.osteo_vouchers;
create trigger osteo_vouchers_touch before update on public.osteo_vouchers
  for each row execute function public.osteo_touch_updated_at();

alter table public.osteo_config enable row level security;
alter table public.osteo_vouchers   enable row level security;
revoke all on public.osteo_config, public.osteo_vouchers from anon;
-- permissões explícitas (o acesso real é decidido pelas regras RLS abaixo)
grant select, insert, update, delete on public.osteo_config, public.osteo_vouchers to authenticated;

drop policy if exists osteo_config_admin on public.osteo_config;
create policy osteo_config_admin on public.osteo_config
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());
drop policy if exists osteo_vouchers_admin on public.osteo_vouchers;
create policy osteo_vouchers_admin on public.osteo_vouchers
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());

-- Configuração inicial (cópia do antigo Vouchers/data/config.json).
insert into public.osteo_config (key, value) values ('vouchers', $cfg$
{
  "services": [
    {
      "id": "pediatric",
      "label": "Osteopatia Pediátrica",
      "title": "Consulta de Osteopatia Pediátrica",
      "description": "Um momento de escuta e cuidado só para o teu pequeno tesouro. Mãos calmas, atenção total, e todo o carinho que um bebé merece.",
      "duration": "45 minutos",
      "recommendedAge": "0–12 anos",
      "active": true,
      "professionalTitle": "Osteopata",
      "accentColor": "#E2985F"
    },
    {
      "id": "adult",
      "label": "Osteopatia para Adultos",
      "title": "Consulta de Osteopatia para Adultos",
      "description": "Um momento só para ti — para aliviar tensões, recuperar mobilidade e devolver equilíbrio ao corpo. Cuidado profissional, com toda a atenção que mereces.",
      "duration": "50 minutos",
      "recommendedAge": "Adultos",
      "active": true,
      "professionalTitle": "Osteopata",
      "accentColor": "#E2985F"
    }
  ],
  "clinics": [
    {
      "name": "Escola Reikizen",
      "address": "R. Amália Rodrigues, 3 4715-213 Braga",
      "mapEmbedUrl": "https://www.google.com/maps?q=Escola+Reikizen+Braga&output=embed",
      "directionsUrl": "https://maps.app.goo.gl/24U3AdtvhUe2Kj1T9",
      "bookingUrl": "https://wa.me/351912426766",
      "id": "reikizen",
      "active": true
    },
    {
      "id": "casulo",
      "name": "Casulo by Vanessa Pinheiro - Centro Materno-infantil e Pilates Clínico",
      "address": "Av. Dr. António Ribeiro Guimarães 835 R/C, 4730-715 Vila Verde",
      "mapEmbedUrl": "https://www.google.com/maps?q=Casulo+by+Vanessa+Pinheiro+Vila+Verde&output=embed",
      "directionsUrl": "https://www.google.com/maps/search/?api=1&query=Casulo+by+Vanessa+Pinheiro+Av.+Dr.+Ant%C3%B3nio+Ribeiro+Guimar%C3%A3es+835+Vila+Verde",
      "bookingUrl": "https://wa.me/351928104022",
      "active": false,
      "logo": ""
    },
    {
      "id": "clibrito",
      "name": "Clibrito - Clínica Médica e Dentária",
      "address": "Rua das Escolas Primárias, Bloco 3 R/C Direito, Guimarães 4580-020",
      "mapEmbedUrl": "https://www.google.com/maps?q=Clibrito+Cl%C3%ADnica+M%C3%A9dica+e+Dent%C3%A1ria+Guimar%C3%A3es&output=embed",
      "directionsUrl": "https://www.google.com/maps/search/?api=1&query=Clibrito+Cl%C3%ADnica+M%C3%A9dica+e+Dent%C3%A1ria+Guimar%C3%A3es",
      "bookingUrl": "https://wa.me/351253725210",
      "active": false,
      "logo": ""
    },
    {
      "id": "clipharma",
      "name": "Clipharma - Espaço De Saúde",
      "address": "Av. dos Bombeiros Voluntários, 4830-550 Póvoa de Lanhoso",
      "mapEmbedUrl": "https://www.google.com/maps?q=Clipharma+Espa%C3%A7o+De+Saude+P%C3%B3voa+de+Lanhoso&output=embed",
      "directionsUrl": "https://www.google.com/maps/search/?api=1&query=Clipharma+Espa%C3%A7o+De+Saude+P%C3%B3voa+de+Lanhoso",
      "bookingUrl": "",
      "active": false,
      "logo": ""
    },
    {
      "id": "marclinic",
      "name": "Mar Clinic",
      "address": "Av. da Praia, Largo Senhora da Guia n° 7 Apúlia, 4740-035 Esposende",
      "mapEmbedUrl": "https://www.google.com/maps?q=Mar+Clinic+Ap%C3%BAlia+Esposende&output=embed",
      "directionsUrl": "https://www.google.com/maps/search/?api=1&query=Mar+Clinic+Ap%C3%BAlia+Esposende",
      "bookingUrl": "https://wa.me/351913811441",
      "active": false,
      "logo": ""
    },
    {
      "id": "saluslive",
      "name": "SalusLive - Centro Pediátrico",
      "address": "R. dos Limoeiros 4, 4700-710 Braga",
      "mapEmbedUrl": "https://www.google.com/maps?q=SalusLive+Centro+Pedi%C3%A1trico+Braga&output=embed",
      "directionsUrl": "https://www.google.com/maps/search/?api=1&query=SalusLive+Centro+Pedi%C3%A1trico+Braga",
      "bookingUrl": "https://wa.me/351253099420",
      "active": false,
      "logo": ""
    }
  ],
  "therapists": [
    {
      "name": "Joana Teixeira",
      "clinics": [
        "reikizen"
      ],
      "specialties": [
        "pediatric",
        "adult"
      ],
      "id": "joana-teixeira",
      "active": true
    }
  ],
  "validityOptions": [
    "3 meses após emissão",
    "6 meses após emissão",
    "12 meses após emissão"
  ]
}
$cfg$::jsonb)
on conflict (key) do update set value = excluded.value
  where coalesce(jsonb_array_length(public.osteo_config.value->'clinics'), 0) = 0;

-- Perfil profissional (aparece nos relatórios; editável em Gestão → Definições)
insert into public.osteo_config (key, value) values ('perfil', jsonb_build_object(
  'nome', 'Joana Teixeira', 'titulo', 'Osteopata Pediátrica', 'cedula', '', 'contacto', '', 'email', ''))
on conflict (key) do nothing;

-- =====================================================================
--  PLAGIOCEFALIAS
-- =====================================================================

-- ---------- Pacientes --------------------------------------------------
create table if not exists public.plg_patients (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  birth_date       date not null,
  guardian_name    text,
  guardian_contact text,
  diagnosis        text not null default 'plagiocefalia'
                   check (diagnosis in ('plagiocefalia','braquicefalia','misto','outro')),
  notes            text,                       -- notas internas (nunca vão para os pais)
  archived         boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ---------- Medições ---------------------------------------------------
-- Diagonais medidas com craniómetro/paquímetro a ~30º da linha média.
--   diag_rf_lo : frontal DIREITO  → occipital ESQUERDO (mm)
--   diag_lf_ro : frontal ESQUERDO → occipital DIREITO  (mm)
--   length_mm  : comprimento ântero-posterior (glabela → opistocrânio)
--   width_mm   : largura máxima (eurion → eurion)
create table if not exists public.plg_measurements (
  id              uuid primary key default gen_random_uuid(),
  patient_id      uuid not null references public.plg_patients(id) on delete cascade,
  measured_on     date not null,
  diag_rf_lo      numeric(5,1) not null check (diag_rf_lo between 50 and 300),
  diag_lf_ro      numeric(5,1) not null check (diag_lf_ro between 50 and 300),
  length_mm       numeric(5,1) check (length_mm between 50 and 300),
  width_mm        numeric(5,1) check (width_mm  between 50 and 300),
  head_circ_cm    numeric(4,1) check (head_circ_cm between 20 and 70),
  notes_internal  text,   -- só para a osteopata
  notes_parents   text,   -- aparece no relatório dos pais
  photo_path      text,   -- foto de topo (bucket privado plg-photos)
  clinic_id       text,   -- clínica onde foi feita a consulta (id da configuração dos vales)
  clinic_name     text,   -- nome da clínica no momento da consulta
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
-- projetos criados antes destas colunas existirem
alter table public.plg_measurements add column if not exists clinic_id text;
alter table public.plg_measurements add column if not exists clinic_name text;

create index if not exists plg_measurements_patient_idx
  on public.plg_measurements (patient_id, measured_on);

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

-- ---------- Links de partilha (pais ou profissionais de saúde) --------
create table if not exists public.plg_shares (
  token          text primary key
                 default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  patient_id     uuid not null references public.plg_patients(id) on delete cascade,
  expires_at     timestamptz,
  revoked        boolean not null default false,
  view_count     integer not null default 0,
  last_viewed_at timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists plg_shares_patient_idx on public.plg_shares (patient_id);
-- partilha com profissionais de saúde (projetos criados antes destas colunas)
alter table public.plg_shares add column if not exists audience text not null default 'pais';
alter table public.plg_shares add column if not exists contact_id uuid references public.osteo_contacts(id) on delete set null;
alter table public.plg_shares add column if not exists recipient_name text;
alter table public.plg_shares add column if not exists include_internal_notes boolean not null default false;
alter table public.plg_shares add column if not exists consent_confirmed boolean not null default false;
alter table public.plg_shares add column if not exists created_by uuid default auth.uid();
alter table public.plg_shares add column if not exists professional_note text;  -- notas/indicações para o profissional
alter table public.plg_shares drop constraint if exists plg_shares_audience_chk;
alter table public.plg_shares add constraint plg_shares_audience_chk check (audience in ('pais','profissional'));
-- partilhar com um profissional exige confirmação do consentimento dos pais (RGPD)
alter table public.plg_shares drop constraint if exists plg_shares_consent_chk;
alter table public.plg_shares add constraint plg_shares_consent_chk check (audience <> 'profissional' or consent_confirmed);

drop trigger if exists plg_patients_touch on public.plg_patients;
create trigger plg_patients_touch before update on public.plg_patients
  for each row execute function public.osteo_touch_updated_at();
drop trigger if exists plg_measurements_touch on public.plg_measurements;
create trigger plg_measurements_touch before update on public.plg_measurements
  for each row execute function public.osteo_touch_updated_at();

-- ---------- Row Level Security -----------------------------------------
alter table public.plg_patients     enable row level security;
alter table public.plg_measurements enable row level security;
alter table public.plg_shares       enable row level security;

-- Anónimos não tocam em nenhuma tabela diretamente.
alter table public.osteo_contacts enable row level security;
revoke all on public.osteo_contacts from anon;
grant select, insert, update, delete on public.osteo_contacts to authenticated;
drop policy if exists osteo_contacts_admin on public.osteo_contacts;
create policy osteo_contacts_admin on public.osteo_contacts
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());
drop trigger if exists osteo_contacts_touch on public.osteo_contacts;
create trigger osteo_contacts_touch before update on public.osteo_contacts
  for each row execute function public.osteo_touch_updated_at();

revoke all on public.plg_patients, public.plg_measurements, public.plg_shares from anon;
grant select, insert, update, delete on public.plg_patients, public.plg_measurements, public.plg_shares to authenticated;

drop policy if exists plg_patients_admin on public.plg_patients;
create policy plg_patients_admin on public.plg_patients
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());

drop policy if exists plg_measurements_admin on public.plg_measurements;
create policy plg_measurements_admin on public.plg_measurements
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());

drop policy if exists plg_shares_admin on public.plg_shares;
create policy plg_shares_admin on public.plg_shares
  for all to authenticated using (public.osteo_is_admin()) with check (public.osteo_is_admin());

-- ---------- Relatório público por token (só leitura) -------------------
-- Devolve APENAS o necessário para o relatório dos pais:
-- sem notas internas, sem contactos.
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
    'clinical_notes', case when s.include_internal_notes then p.notes end,
    'professional_note', case when s.audience = 'profissional' then s.professional_note end
  ) into result
  from public.plg_patients p
  left join public.osteo_contacts ct on ct.id = s.contact_id
  where p.id = s.patient_id;

  return result;
end; $$;

revoke all on function public.plg_get_report(text) from public;
grant execute on function public.plg_get_report(text) to anon, authenticated;


-- ---------- Fotografias (bucket privado) -------------------------------
insert into storage.buckets (id, name, public)
values ('plg-photos', 'plg-photos', false)
on conflict (id) do nothing;

drop policy if exists plg_photos_admin_select on storage.objects;
create policy plg_photos_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'plg-photos' and public.osteo_is_admin());
drop policy if exists plg_photos_admin_insert on storage.objects;
create policy plg_photos_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'plg-photos' and public.osteo_is_admin());
drop policy if exists plg_photos_admin_update on storage.objects;
create policy plg_photos_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'plg-photos' and public.osteo_is_admin());
drop policy if exists plg_photos_admin_delete on storage.objects;
create policy plg_photos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'plg-photos' and public.osteo_is_admin());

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

-- =====================================================================
--  PACIENTES — ficha clínica completa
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

-- =====================================================================
--  MOTIVO POR SESSÃO — Motivo e encaminhamento passam a ser registados POR SESSÃO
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

-- =====================================================================
--  RESUMO PARA OS PAIS — Resumo da consulta para os pais (link seguro, só leitura)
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

drop trigger if exists osteo_audit_trg on public.osteo_session_shares;
create trigger osteo_audit_trg after insert or update or delete on public.osteo_session_shares
  for each row execute function public.osteo_audit_trigger();

revoke all on function public.osteo_is_admin() from public, anon;
grant execute on function public.osteo_is_admin() to authenticated;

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

-- =====================================================================
--  FEEDBACK — imagens e capturas de ecrã anexadas aos pedidos.
--  Ficam num bucket PRIVADO (osteo-feedback), numa pasta por pessoa:
--  quem enviou vê as suas; a equipa técnica (módulo "feedback") vê todas.
--  Pode correr-se várias vezes. Correr no SQL Editor ANTES de integrar o PR.
-- =====================================================================
alter table public.osteo_feedback add column if not exists attachments jsonb not null default '[]'::jsonb;
alter table public.osteo_feedback drop constraint if exists osteo_feedback_attachments_ok;
alter table public.osteo_feedback add constraint osteo_feedback_attachments_ok
  check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 5);

insert into storage.buckets (id, name, public) values ('osteo-feedback', 'osteo-feedback', false)
on conflict (id) do nothing;

drop policy if exists osteo_feedback_files_ler on storage.objects;
drop policy if exists osteo_feedback_files_criar on storage.objects;
drop policy if exists osteo_feedback_files_apagar on storage.objects;
-- caminho: <id do utilizador>/<id do pedido>/<n>.jpg
create policy osteo_feedback_files_ler on storage.objects for select to authenticated
  using (bucket_id = 'osteo-feedback' and (split_part(name, '/', 1) = auth.uid()::text or public.osteo_can('feedback')));
create policy osteo_feedback_files_criar on storage.objects for insert to authenticated
  with check (bucket_id = 'osteo-feedback' and public.osteo_is_member() and split_part(name, '/', 1) = auth.uid()::text);
create policy osteo_feedback_files_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'osteo-feedback' and (split_part(name, '/', 1) = auth.uid()::text or public.osteo_can('feedback', 'write')));

notify pgrst, 'reload schema';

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

-- =====================================================================
--  NOTAS CLÍNICAS — aviso de respostas e atualizações.
--  from_seen_at: quando quem ENVIOU viu a última resposta. Uma resposta nova
--  (ou alterada) volta a pôr from_seen_at a vazio → aparece o número no menu
--  de quem enviou. Se quem enviou alterar o texto da nota depois de lida, a
--  nota volta a contar como "por ler" para quem a recebeu.
--  Pode correr-se várias vezes. Correr no SQL Editor ANTES de integrar o PR.
-- =====================================================================
alter table public.osteo_referrals add column if not exists from_seen_at timestamptz;
-- respostas que já existiam contam como vistas (não aparecem todas como novas)
update public.osteo_referrals set from_seen_at = coalesce(replied_at, now()) where reply is not null and from_seen_at is null;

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
       or new.to_name is distinct from old.to_name or new.from_seen_at is distinct from old.from_seen_at then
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
    -- quem enviou alterou o conteúdo: volta a ficar por ler para quem recebeu
    if new.reason is distinct from old.reason or new.observations is distinct from old.observations or new.ask is distinct from old.ask then
      new.read_at := null;
      if new.status = 'lido' then new.status := 'enviado'; end if;
    end if;
  end if;
  if new.reply is distinct from old.reply and new.reply is not null then
    new.replied_at := now(); new.status := 'respondido'; new.from_seen_at := null;   -- aviso para quem enviou
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';

-- =====================================================================
--  Permissões do "service_role" (a chave de serviço usada pelas Edge Functions,
--  ex.: osteo-users para criar contas). Projetos Supabase recentes já não dão
--  permissões automáticas às tabelas novas; os scripts deram-nas só a
--  "authenticated", e a função recebia "permission denied for table …".
--  O service_role nunca é usado no browser. Pode correr-se várias vezes.
-- =====================================================================
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
-- e para as tabelas que vierem a ser criadas por estes scripts
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

notify pgrst, 'reload schema';

-- ---- Agenda (2026-12-16) ----
-- =====================================================================
--  AGENDA — novo módulo de permissão "agenda" (ver as marcações da BUK,
--  lidas do Google Calendar pela Edge Function osteo-agenda).
--  Só leitura: as marcações continuam a ser geridas na BUK.
--  Pode correr-se várias vezes. Correr no SQL Editor ANTES de integrar o PR.
-- =====================================================================
create or replace function public.osteo_modules()
returns text[] language sql immutable as $$
  select array['lembretes','pacientes','pac_anamnese','pac_diario','pac_avaliacao','pac_fotos','pac_consent',
               'assimetrias','vales','definicoes','auditoria','feedback','partilha','agenda'];
$$;

-- a agenda é só de leitura (como a auditoria)
create or replace function public.osteo_perm(p_module text)
returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when public.osteo_is_admin() then case when p_module in ('auditoria','agenda') then 'read' else 'write' end
    when p_module in ('auditoria','agenda') then
      case when coalesce(m.overrides ->> p_module, r.perms ->> p_module, 'none') = 'none' then 'none' else 'read' end
    else coalesce(m.overrides ->> p_module, r.perms ->> p_module, 'none')
  end
  from (select 1) one
  left join public.osteo_members m on m.user_id = auth.uid() and m.active
  left join public.osteo_roles r on r.id = m.role_id;
$$;

-- perfis de partida: a colaboradora clínica e a receção veem a agenda
update public.osteo_roles set perms = perms || '{"agenda":"read"}'::jsonb
 where name in ('Osteopata colaboradora', 'Receção / secretariado') and not (perms ? 'agenda');

-- ---- Calendários da Agenda (2026-12-22) ----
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


-- =====================================================================
--  DEPOIS de correr este script:
--  1) Authentication → Users → "Add user" com o teu email + password
--  2) Se a outra app do projeto não precisar de registos públicos:
--     Authentication → Sign In / Providers → desligar "Allow new users to sign up"
--  3) Tornar-te admin (substitui o email) — a administradora tem acesso total e gere
--     os outros utilizadores no ecrã Utilizadores:
--       insert into public.osteo_admins (user_id)
--       select id from auth.users where email = 'o-teu-email@exemplo.pt';
--  5) Edge Function "osteo-users" (criar contas de outros utilizadores) — ver LEIA-ME.md.
--  4) Edge Function "osteo-publish-voucher" (publica o ficheiro HTML do vale no
--     GitHub Pages sem o token sair do servidor) — ver LEIA-ME.md.
-- =====================================================================

-- O Supabase passa a ver logo as colunas e tabelas novas
notify pgrst, 'reload schema';
