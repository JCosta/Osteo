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

-- ---------- Links de partilha para os pais ----------------------------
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
                 'clinic_name', m.clinic_name)
               order by m.measured_on)
          from public.plg_measurements m where m.patient_id = p.id), '[]'::json),
    'expires_at', s.expires_at,
    'perfil', (select c.value from public.osteo_config c where c.key = 'perfil')
  ) into result
  from public.plg_patients p where p.id = s.patient_id;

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

revoke all on function public.osteo_is_admin() from public, anon;
grant execute on function public.osteo_is_admin() to authenticated;

-- =====================================================================
--  DEPOIS de correr este script:
--  1) Authentication → Users → "Add user" com o teu email + password
--  2) Se a outra app do projeto não precisar de registos públicos:
--     Authentication → Sign In / Providers → desligar "Allow new users to sign up"
--  3) Tornar-te admin (substitui o email):
--       insert into public.osteo_admins (user_id)
--       select id from auth.users where email = 'o-teu-email@exemplo.pt';
--  4) Edge Function "osteo-publish-voucher" (publica o ficheiro HTML do vale no
--     GitHub Pages sem o token sair do servidor) — ver LEIA-ME.md.
-- =====================================================================
