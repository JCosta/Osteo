/* Configuração comum da área de Gestão (Pacientes, Vouchers e Assimetrias Cranianas).
 * A "anon key" do Supabase é pública por natureza: a segurança vem das
 * regras RLS em supabase/schema.sql (só administradoras leem/escrevem).
 * Com SUPABASE_URL vazio, as Assimetrias Cranianas abrem em MODO DEMONSTRAÇÃO
 * e os Vouchers ficam indisponíveis.
 */
window.MGMT_CONFIG = {
  SUPABASE_URL: 'https://tiyemqpbvcnrnnkhjtlq.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_q0OMnXnzt7hJ3SD70RNaYQ_-ofYh3Yg', // chave pública (publishable)

  // Endereço público onde os vales publicados ficam acessíveis
  PAGES_BASE: 'https://osteojoana.bistrobit.fyi',

  CLINIC_NAME: 'Joana Teixeira',
  CLINIC_SUBTITLE: 'Osteopata Pediátrica',
  CLINIC_CONTACT: '',      // ex.: 'osteojoana.bistrobit.fyi · 912 345 678'
  SHARE_DAYS_DEFAULT: 90,  // validade por omissão dos links de relatório para os pais

  // Limites do plano do Supabase (gratuito: 500 MB de base de dados, 1 GB de ficheiros).
  // O painel mostra um alerta a partir de USAGE_WARN_PCT % de utilização.
  DB_LIMIT_MB: 500,
  STORAGE_LIMIT_MB: 1024,
  USAGE_WARN_PCT: 70,

  // Monitorização de erros (opcional). Vazio = desligada. Ver "Monitorização" no LEIA-ME.
  // Cria a organização na região UE (sentry.io → Data Storage Location: EU) e cola aqui o DSN
  // do projeto (Browser JavaScript). O DSN é público por natureza, como a chave acima.
  SENTRY_DSN: '',
  SENTRY_ENV: 'producao',
};
window.PLG_CONFIG = window.MGMT_CONFIG;
