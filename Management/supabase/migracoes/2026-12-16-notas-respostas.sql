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
