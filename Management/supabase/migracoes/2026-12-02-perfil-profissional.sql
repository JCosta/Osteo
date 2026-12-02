-- =====================================================================
--  Migração 2026-12-02 — Perfil profissional (cédula) nos relatórios
--  Correr UMA vez no SQL Editor de um projeto que já tem o schema.sql.
--  Pode ser corrido de novo sem problema.
-- =====================================================================

-- 1) Perfil por omissão (editável depois em Gestão → Definições)
-- Perfil profissional (aparece nos relatórios; editável em Gestão → Definições)
insert into public.osteo_config (key, value) values ('perfil', jsonb_build_object(
  'nome', 'Joana Teixeira', 'titulo', 'Osteopata Pediátrica', 'cedula', '', 'contacto', '', 'email', ''))
on conflict (key) do nothing;

-- 2) O relatório partilhado com os pais passa a incluir o perfil profissional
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
    'expires_at', s.expires_at,
    'perfil', (select c.value from public.osteo_config c where c.key = 'perfil')
  ) into result
  from public.plg_patients p where p.id = s.patient_id;

  return result;
end; $$;

revoke all on function public.plg_get_report(text) from public;
grant execute on function public.plg_get_report(text) to anon, authenticated;
