-- =====================================================================
--  Migração 2026-12-02 — Notas / indicações clínicas na partilha com profissionais
--  Correr UMA vez no SQL Editor. Pode ser corrido de novo sem problema.
-- =====================================================================

alter table public.plg_shares add column if not exists professional_note text;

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

-- O Supabase passa a ver logo as colunas novas (evita o erro "Could not find the ... column ... in the schema cache")
notify pgrst, 'reload schema';
