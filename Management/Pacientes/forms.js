/* Pacientes — perfis, anamnese e avaliações (definição dos campos).
 * Os formulários são desenhados a partir destas listas: para acrescentar um
 * campo basta acrescentá-lo aqui (os dados ficam em jsonb, sem migrações).
 */
(function (global) {
  'use strict';

  const PROFILES = {
    bebe:        { label: 'Bebé',                 icon: '👶', hint: '0–12 meses' },
    crianca:     { label: 'Criança',              icon: '🧒', hint: '1–12 anos' },
    adolescente: { label: 'Adolescente',          icon: '🧑', hint: '12–18 anos' },
    gravida:     { label: 'Grávida / pós-parto',  icon: '🤰', hint: 'gravidez ou pós-parto' },
    adulto:      { label: 'Adulto',               icon: '🧑‍💼', hint: '18+ anos' },
  };

  /** Perfil sugerido pela idade (grávida/pós-parto é sempre escolha manual). */
  function profileFromBirth(birth) {
    if (!birth) return 'adulto';
    const d = new Date(birth + 'T12:00:00Z'), now = new Date();
    const months = (now.getUTCFullYear() - d.getUTCFullYear()) * 12 + (now.getUTCMonth() - d.getUTCMonth());
    if (months < 12) return 'bebe';
    if (months < 12 * 12) return 'crianca';
    if (months < 18 * 12) return 'adolescente';
    return 'adulto';
  }
  const isMinor = p => ['bebe', 'crianca', 'adolescente'].includes(p);

  const YN = ['', 'Sim', 'Não'];
  const SIDE = ['', 'Nenhuma', 'Direita', 'Esquerda'];
  const MILK = ['', 'Materno exclusivo', 'Artificial (fórmula)', 'Misto (materno + fórmula)',
    'Fórmula especial (anti-refluxo, hidrolisada, sem lactose…)', 'Leite materno extraído (biberão)', 'Outro'];

  /** Converte respostas gravadas com opções antigas para as atuais. */
  function normalizeAnamnesis(d) {
    d = Object.assign({}, d || {});
    const OLD = { 'Leite materno': 'Materno exclusivo', 'Leite artificial': 'Artificial (fórmula)', 'Misto': 'Misto (materno + fórmula)' };
    if (OLD[d.alimentacao]) d.alimentacao = OLD[d.alimentacao];
    if (d.alimentacao === 'Diversificação iniciada') { delete d.alimentacao; if (!d.diversificacao) d.diversificacao = 'Iniciada'; }
    return d;
  }

  /* ---------------- Anamnese ----------------
   * Cada secção indica os perfis em que aparece ('*' = todos). */
  const ANAMNESIS = [
    { id: 'gestacao_parto', title: 'Gestação e parto', profiles: ['bebe', 'crianca'], fields: [
      { k: 'gestacao_semanas', label: 'Semanas de gestação', type: 'number', min: 20, max: 44 },
      { k: 'gemelar', label: 'Gravidez gemelar', type: 'select', options: YN },
      { k: 'apresentacao', label: 'Apresentação no fim da gravidez', type: 'select', options: ['', 'Cefálica', 'Pélvica', 'Transversa', 'Desconhecida'] },
      { k: 'parto_tipo', label: 'Tipo de parto', type: 'select', options: ['', 'Eutócico (vaginal)', 'Ventosa', 'Fórceps', 'Cesariana programada', 'Cesariana urgente'] },
      { k: 'parto_duracao', label: 'Duração / dificuldades do parto', type: 'text' },
      { k: 'peso_nascer', label: 'Peso ao nascer (g)', type: 'number', min: 300, max: 6500 },
      { k: 'apgar', label: 'Índice de Apgar', type: 'text', ph: 'ex.: 9/10' },
      { k: 'neonatal', label: 'Complicações neonatais / internamento', type: 'textarea', full: true },
    ]},
    { id: 'bebe', title: 'Primeiros meses', profiles: ['bebe'], fields: [
      { k: 'alimentacao', label: 'Tipo de leite', type: 'select', options: MILK },
      { k: 'leite_notas', label: 'Notas sobre o leite', type: 'text', ph: 'ex.: mama + biberão, marca da fórmula, quantidades' },
      { k: 'diversificacao', label: 'Diversificação alimentar', type: 'select', options: ['', 'Ainda não', 'Iniciada', 'Completa'] },
      { k: 'dificuldade_mamar', label: 'Dificuldades a mamar / pega', type: 'text' },
      { k: 'pref_rotacional', label: 'Preferência rotacional da cabeça', type: 'select', options: SIDE },
      { k: 'torcicolo', label: 'Torcicolo diagnosticado', type: 'select', options: YN },
      { k: 'assimetria_notada', label: 'Assimetria notada (quando / quem)', type: 'text' },
      { k: 'colicas', label: 'Cólicas / refluxo / obstipação', type: 'text' },
      { k: 'sono', label: 'Sono (posição, despertares)', type: 'text' },
      { k: 'tummy', label: 'Tolera tummy time?', type: 'select', options: ['', 'Bem', 'Pouco tempo', 'Não tolera'] },
      { k: 'acompanhamentos', label: 'Outros acompanhamentos (fisioterapia, terapia da fala…)', type: 'text', full: true },
    ]},
    { id: 'desenvolvimento', title: 'Desenvolvimento motor', profiles: ['crianca'], fields: [
      { k: 'sentou', label: 'Sentou sem apoio (meses)', type: 'number', min: 0, max: 36 },
      { k: 'gatinhou', label: 'Gatinhou (meses)', type: 'number', min: 0, max: 36 },
      { k: 'andou', label: 'Andou (meses)', type: 'number', min: 0, max: 48 },
      { k: 'marcha', label: 'Marcha / postura', type: 'text' },
      { k: 'quedas', label: 'Quedas / traumatismos', type: 'text' },
      { k: 'atividade', label: 'Atividade física', type: 'text' },
      { k: 'escola', label: 'Escola / aprendizagem / comportamento', type: 'text', full: true },
      { k: 'sono_crianca', label: 'Sono', type: 'text' },
    ]},
    { id: 'adolescente', title: 'Adolescência', profiles: ['adolescente'], fields: [
      { k: 'desporto', label: 'Desporto (qual, horas/semana)', type: 'text' },
      { k: 'postura', label: 'Postura / escoliose', type: 'text' },
      { k: 'crescimento', label: 'Fase de crescimento (estirão)', type: 'text' },
      { k: 'ecras', label: 'Ecrãs, mochila, hábitos de estudo', type: 'text', full: true },
    ]},
    { id: 'gravidez', title: 'Gravidez / pós-parto', profiles: ['gravida'], fields: [
      { k: 'estado', label: 'Situação', type: 'select', options: ['', 'Grávida', 'Pós-parto'] },
      { k: 'semanas', label: 'Semanas de gestação (se grávida)', type: 'number', min: 1, max: 44 },
      { k: 'data_prevista', label: 'Data prevista do parto', type: 'date' },
      { k: 'data_parto', label: 'Data do parto (se pós-parto)', type: 'date' },
      { k: 'gestacoes', label: 'Gestações / partos anteriores', type: 'text', ph: 'ex.: G2 P1' },
      { k: 'parto_anterior', label: 'Tipo de parto(s) anterior(es)', type: 'text' },
      { k: 'dor_pelvica', label: 'Dor pélvica / sacroilíaca / púbica', type: 'text' },
      { k: 'dor_lombar', label: 'Dor lombar / ciática', type: 'text' },
      { k: 'amamentacao', label: 'Amamentação', type: 'text' },
      { k: 'pavimento', label: 'Pavimento pélvico / diástase', type: 'text', full: true },
    ]},
    { id: 'adulto', title: 'Queixa principal', profiles: ['adolescente', 'gravida', 'adulto'], fields: [
      { k: 'regiao', label: 'Região da dor / queixa', type: 'text' },
      { k: 'eva', label: 'Intensidade da dor (0–10)', type: 'number', min: 0, max: 10 },
      { k: 'agravantes', label: 'O que agrava', type: 'text' },
      { k: 'aliviantes', label: 'O que alivia', type: 'text' },
      { k: 'profissao', label: 'Profissão / postura de trabalho', type: 'text', profiles: ['adulto', 'gravida'] },
      { k: 'atividade_adulto', label: 'Atividade física', type: 'text' },
      { k: 'sono_adulto', label: 'Sono', type: 'text' },
      { k: 'stress', label: 'Stress / fatores emocionais', type: 'text' },
    ]},
    { id: 'antecedentes', title: 'Antecedentes e saúde', profiles: '*', fields: [
      { k: 'antecedentes', label: 'Antecedentes pessoais (doenças, cirurgias, fraturas)', type: 'textarea', full: true },
      { k: 'medicacao', label: 'Medicação', type: 'text' },
      { k: 'alergias', label: 'Alergias', type: 'text' },
      { k: 'familiares', label: 'Antecedentes familiares relevantes', type: 'text', full: true },
      { k: 'exames', label: 'Exames / relatórios trazidos', type: 'textarea', full: true },
    ]},
    { id: 'alarme', title: 'Sinais de alarme (red flags) rastreados', profiles: '*', fields: [
      { k: 'rf_febre', label: 'Febre / mal-estar geral', type: 'select', options: ['', 'Ausente', 'Presente'] },
      { k: 'rf_neuro', label: 'Alterações neurológicas (força, sensibilidade, reflexos)', type: 'select', options: ['', 'Ausente', 'Presente'] },
      { k: 'rf_peso', label: 'Perda de peso / não aumenta de peso', type: 'select', options: ['', 'Ausente', 'Presente'] },
      { k: 'rf_trauma', label: 'Traumatismo recente', type: 'select', options: ['', 'Ausente', 'Presente'] },
      { k: 'rf_dor_noturna', label: 'Dor noturna / em repouso persistente', type: 'select', options: ['', 'Ausente', 'Presente'], profiles: ['crianca', 'adolescente', 'gravida', 'adulto'] },
      { k: 'rf_craneo', label: 'Crista óssea / forma craniana atípica', type: 'select', options: ['', 'Ausente', 'Presente'], profiles: ['bebe'] },
      { k: 'rf_notas', label: 'Notas / encaminhamento feito', type: 'text', full: true },
    ]},
  ];

  /* ---------------- Avaliações ----------------
   * Campos numéricos com "chart" aparecem no gráfico de evolução. */
  const ASSESSMENT = [
    { id: 'cervical', title: 'Coluna cervical', profiles: ['bebe', 'crianca'], fields: [
      { k: 'rot_d', label: 'Rotação para a direita (°)', type: 'number', min: 0, max: 100, chart: 'Rotação D' },
      { k: 'rot_e', label: 'Rotação para a esquerda (°)', type: 'number', min: 0, max: 100, chart: 'Rotação E' },
      { k: 'incl_d', label: 'Inclinação para a direita (°)', type: 'number', min: 0, max: 80, chart: 'Inclinação D' },
      { k: 'incl_e', label: 'Inclinação para a esquerda (°)', type: 'number', min: 0, max: 80, chart: 'Inclinação E' },
      { k: 'pref', label: 'Preferência rotacional', type: 'select', options: SIDE },
      { k: 'tonus', label: 'Tónus / tensões palpáveis', type: 'text', full: true },
    ]},
    { id: 'motor', title: 'Marcos motores', profiles: ['bebe'], fields: [
      { k: 'controlo_cefalico', label: 'Controlo cefálico', type: 'select', options: ['', 'Ausente', 'Parcial', 'Completo'] },
      { k: 'tummy_min', label: 'Tolerância ao tummy time (min)', type: 'number', min: 0, max: 120, chart: 'Tummy time (min)' },
      { k: 'rola', label: 'Rola', type: 'select', options: ['', 'Ainda não', 'Para um lado', 'Para os dois lados'] },
      { k: 'senta', label: 'Senta', type: 'select', options: ['', 'Ainda não', 'Com apoio', 'Sem apoio'] },
      { k: 'gatinha', label: 'Gatinha / arrasta-se', type: 'select', options: ['', 'Ainda não', 'Arrasta-se', 'Gatinha'] },
      { k: 'de_pe', label: 'Põe-se de pé / anda', type: 'select', options: ['', 'Ainda não', 'De pé com apoio', 'Anda com apoio', 'Anda sozinho'] },
    ]},
    { id: 'dor', title: 'Dor e mobilidade', profiles: ['crianca', 'adolescente', 'gravida', 'adulto'], fields: [
      { k: 'eva', label: 'Dor (0–10)', type: 'number', min: 0, max: 10, chart: 'Dor (0–10)' },
      { k: 'regiao', label: 'Região', type: 'text' },
      { k: 'mobilidade', label: 'Mobilidade / testes', type: 'textarea', full: true },
      { k: 'funcional', label: 'Limitação funcional (0–10)', type: 'number', min: 0, max: 10, chart: 'Limitação (0–10)' },
    ]},
    { id: 'postura', title: 'Postura', profiles: ['crianca', 'adolescente', 'gravida', 'adulto'], fields: [
      { k: 'postura', label: 'Observação postural', type: 'textarea', full: true },
    ]},
  ];

  /* ---------- Motivo e encaminhamento — registado em CADA sessão ---------- */
  const SESSION_REASON = [
    { k: 'reason', label: 'Motivo da consulta', type: 'textarea', full: true },
    { k: 'onset', label: 'Desde quando?', type: 'text' },
    { k: 'referred_by', label: 'Encaminhado por', type: 'text', ph: 'ex.: pediatra, fisioterapeuta, amigos' },
    { k: 'motor_obs', label: 'Desenvolvimento motor — o que observo', type: 'textarea', full: true, profiles: ['bebe', 'crianca'],
      ph: 'Capacidades do bebé: controlo da cabeça, rolar, sentar, gatinhar, simetria dos movimentos…' },
    { k: 'expectations', label: 'Expectativas / objetivos', type: 'textarea', full: true },
  ];
  /** Chaves antigas da anamnese (antes de o motivo passar para as sessões) → campos da sessão. */
  const LEGACY_REASON = { motivo: 'reason', inicio: 'onset', encaminhado: 'referred_by', desenv_motor: 'motor_obs', expectativas: 'expectations' };

  const inProfile = (item, profile, showAll) =>
    showAll || item.profiles === '*' || !item.profiles || item.profiles.includes(profile);

  const SESSION_TYPES = { primeira: 'Primeira consulta', seguimento: 'Seguimento', revisao: 'Revisão', alta: 'Alta' };

  const CONSENTS = {
    dados_saude:            { label: 'Tratamento de dados de saúde', hint: 'Registo clínico nesta plataforma' },
    fotos:                  { label: 'Recolha de fotografias', hint: 'Fotos clínicas para acompanhamento' },
    partilha_profissionais: { label: 'Partilha com outros profissionais de saúde', hint: 'Ex.: pediatra, fisioterapeuta' },
    relatorios_pais:        { label: 'Envio de relatórios por link / email', hint: 'Relatórios de evolução' },
    comunicacoes:           { label: 'Contacto por WhatsApp / email', hint: 'Lembretes e comunicações' },
  };

  const PHOTO_VIEWS = { topo: 'Vista de topo', frente: 'Frente', costas: 'Costas', perfil_d: 'Perfil direito', perfil_e: 'Perfil esquerdo', outra: 'Outra' };

  global.PX = { SESSION_REASON, LEGACY_REASON, normalizeAnamnesis, PROFILES, profileFromBirth, isMinor, ANAMNESIS, ASSESSMENT, inProfile, SESSION_TYPES, CONSENTS, PHOTO_VIEWS };
})(window);
