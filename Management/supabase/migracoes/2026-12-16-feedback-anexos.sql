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
