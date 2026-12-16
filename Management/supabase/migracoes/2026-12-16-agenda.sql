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

notify pgrst, 'reload schema';
