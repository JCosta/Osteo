/* Configuração do módulo Plagiocefalias.
 * A "anon key" do Supabase é pública por natureza: a segurança vem das
 * regras RLS definidas em supabase/schema.sql (só administradores leem/escrevem).
 * Deixar SUPABASE_URL vazio liga o MODO DEMONSTRAÇÃO (dados fictícios, nada é gravado).
 */
window.PLG_CONFIG = {
  SUPABASE_URL: '',        // ex.: 'https://abcdxyz.supabase.co'
  SUPABASE_ANON_KEY: '',   // Project Settings → API → anon public
  CLINIC_NAME: 'Joana Teixeira',
  CLINIC_SUBTITLE: 'Osteopatia Pediátrica',
  CLINIC_CONTACT: '',      // ex.: 'osteojoana.bistrobit.fyi · 912 345 678'
  SHARE_DAYS_DEFAULT: 90,  // validade por omissão dos links para os pais
};
