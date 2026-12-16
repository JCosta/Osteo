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
