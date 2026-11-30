-- =====================================================================
--  Plagiocefalias — esquema Supabase
--  Correr uma vez no SQL Editor do projeto Supabase.
--  Todas as tabelas têm prefixo plg_ para poderem viver num projeto
--  Supabase já existente sem colidir com outras apps.
-- =====================================================================

-- ---------- Administradores ------------------------------------------
-- Só utilizadores listados aqui podem ler/escrever dados clínicos.
create table if not exists public.plg_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.plg_admins enable row level security;
-- (sem policies: ninguém lê/escreve esta tabela pela API; gere-se no SQL Editor)

create or replace function public.plg_is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.plg_admins where user_id = auth.uid());
$$;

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
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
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

-- ---------- updated_at automático --------------------------------------
create or replace function public.plg_touch()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end; $$;

drop trigger if exists plg_patients_touch on public.plg_patients;
create trigger plg_patients_touch before update on public.plg_patients
  for each row execute function public.plg_touch();
drop trigger if exists plg_measurements_touch on public.plg_measurements;
create trigger plg_measurements_touch before update on public.plg_measurements
  for each row execute function public.plg_touch();

-- ---------- Row Level Security -----------------------------------------
alter table public.plg_patients     enable row level security;
alter table public.plg_measurements enable row level security;
alter table public.plg_shares       enable row level security;

-- Anónimos não tocam em nenhuma tabela diretamente.
revoke all on public.plg_patients, public.plg_measurements, public.plg_shares, public.plg_admins from anon;

drop policy if exists plg_patients_admin on public.plg_patients;
create policy plg_patients_admin on public.plg_patients
  for all to authenticated using (public.plg_is_admin()) with check (public.plg_is_admin());

drop policy if exists plg_measurements_admin on public.plg_measurements;
create policy plg_measurements_admin on public.plg_measurements
  for all to authenticated using (public.plg_is_admin()) with check (public.plg_is_admin());

drop policy if exists plg_shares_admin on public.plg_shares;
create policy plg_shares_admin on public.plg_shares
  for all to authenticated using (public.plg_is_admin()) with check (public.plg_is_admin());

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
                 'notes_parents', m.notes_parents)
               order by m.measured_on)
          from public.plg_measurements m where m.patient_id = p.id), '[]'::json),
    'expires_at', s.expires_at
  ) into result
  from public.plg_patients p where p.id = s.patient_id;

  return result;
end; $$;

revoke all on function public.plg_get_report(text) from public;
grant execute on function public.plg_get_report(text) to anon, authenticated;
revoke all on function public.plg_is_admin() from public, anon;
grant execute on function public.plg_is_admin() to authenticated;

-- ---------- Fotografias (bucket privado) -------------------------------
insert into storage.buckets (id, name, public)
values ('plg-photos', 'plg-photos', false)
on conflict (id) do nothing;

drop policy if exists plg_photos_admin_select on storage.objects;
create policy plg_photos_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'plg-photos' and public.plg_is_admin());
drop policy if exists plg_photos_admin_insert on storage.objects;
create policy plg_photos_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'plg-photos' and public.plg_is_admin());
drop policy if exists plg_photos_admin_update on storage.objects;
create policy plg_photos_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'plg-photos' and public.plg_is_admin());
drop policy if exists plg_photos_admin_delete on storage.objects;
create policy plg_photos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'plg-photos' and public.plg_is_admin());

-- =====================================================================
--  DEPOIS de correr este script:
--  1) Authentication → Users → "Add user" com o teu email + password
--  2) Authentication → Sign In / Providers → desligar "Allow new users to sign up"
--  3) Tornar-te admin (substitui o email):
--       insert into public.plg_admins (user_id)
--       select id from auth.users where email = 'o-teu-email@exemplo.pt';
-- =====================================================================
