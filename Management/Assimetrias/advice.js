/* Assimetrias Cranianas — sugestões de recomendações para casa (rascunho para a terapeuta editar).
 *
 * Baseado em:
 *  - CNS/AANS, subscrito pela AAP (2016): "Guidelines for the Management of Patients With
 *    Positional Plagiocephaly" (reposicionamento, fisioterapia, capacete). Neurosurgery 79(5).
 *  - AAP (2022): "Sleep-Related Infant Deaths: Updated 2022 Recommendations" (sono de costas,
 *    superfície firme e plana, sem almofadas/posicionadores; tummy time acordado e vigiado).
 *  - Escala de gravidade CVAI da Children's Healthcare of Atlanta (Holowka et al., 2017).
 *
 * NÃO faz previsões de evolução. As sugestões são um ponto de partida: a terapeuta escolhe,
 * edita e decide o que vai para a nota dos pais.
 */
(function (global) {
  'use strict';

  const OPP = { direito: 'esquerdo', esquerdo: 'direito' };

  /**
   * @param {object} o  { cvai, ci, ageMonths, flatSide ('direito'|'esquerdo'|null), trendKey ('up'|'down'|'flat'|'na') }
   * @returns {{ home: Array<{id,text,on}>, clinical: Array<{text,level}> }}
   */
  function suggest(o) {
    const cvai = o.cvai == null ? null : Number(o.cvai);
    const ci = o.ci == null ? null : Number(o.ci);
    const age = o.ageMonths == null ? null : Number(o.ageMonths);
    const asym = cvai != null && cvai >= 3.5;              // plagiocefalia leve ou mais
    const asymMod = cvai != null && cvai >= 6.25;          // moderada ou mais
    const asymSev = cvai != null && cvai >= 8.75;          // severa ou mais
    const brachy = ci != null && ci > 90;                  // braquicefalia
    const brachyMod = ci != null && ci > 93;
    const brachySev = ci != null && ci > 97;
    const opp = OPP[o.flatSide] || null;
    const toSide = opp ? `para o lado ${opp}` : 'para o lado menos achatado';

    const home = [];
    const add = (id, text, on = true) => home.push({ id, text, on });

    // Sempre — sono seguro e tummy time (AAP 2022)
    add('sono', 'Dormir sempre de barriga para cima, num colchão firme e plano, sem almofadas, rolos, cunhas ou almofadas «para a cabeça plana».');
    add('tummy', 'Tempo de barriga para baixo (tummy time) só com o bebé acordado e vigiado, várias vezes ao dia — começar com poucos minutos e ir aumentando.');

    // Reposicionamento (CNS 2016)
    if (asym) {
      add('berco', `No berço, alternar a posição (cabeça para a cabeceira ou para os pés) para que o bebé tenha de virar a cabeça ${toSide} para ver a porta ou os pais.`);
      add('estimulos', `Colocar brinquedos, luz e a voz dos pais ${toSide}, para incentivar o bebé a olhar mais para esse lado.`);
      add('colo', 'Alternar o braço com que se pega ao colo e o lado ao dar de mamar ou o biberão.');
      if (opp) add('lado', `Brincar deitado de lado (acordado e vigiado), apoiado sobre o lado ${opp}.`, false);
    }
    if (brachy) {
      add('variar', 'Variar as posições ao longo do dia: mais tempo de barriga para baixo, ao colo e de lado (acordado), e menos tempo deitado de costas quando está acordado.');
      add('portabebes', 'Em parte do tempo ao colo, usar um porta-bebés ergonómico em posição vertical.', false);
    }
    if (asym || brachy) {
      add('equipamentos', 'Reduzir o tempo em espreguiçadeiras, ovo e cadeirinhas fora do carro; preferir o colo e o tapete no chão.');
    }
    add('exercicios', 'Fazer os exercícios de pescoço ensinados na consulta, várias vezes por dia, de forma suave.', false);

    // Notas clínicas — só para a terapeuta
    const clinical = [];
    const tip = (text, level = 'info') => clinical.push({ text, level });
    if (asymSev || brachySev) {
      tip('Gravidade severa: nas diretrizes CNS/AAP 2016, o capacete é o tratamento preferido para deformidades severas. Considera articular com o pediatra para avaliação.', 'warn');
    } else if (asymMod || brachyMod) {
      tip('Gravidade moderada: segundo as diretrizes CNS/AAP 2016, a fisioterapia é superior ao reposicionamento isolado, e o capacete é recomendado em casos moderados a severos que persistem após tratamento conservador ou que chegam numa idade mais avançada.', 'warn');
    }
    if ((asymMod || brachyMod) && age != null && age >= 6) {
      tip('A partir de ~6 meses, casos significativos que não respondem ao tratamento conservador costumam ser encaminhados para avaliação de capacete.', 'warn');
    }
    if (o.trendKey === 'down') {
      tip('Piorou face à consulta anterior: confirma as medições (mesmo craniómetro, mesmos pontos) e pondera referenciar.', 'warn');
    }
    if (asym || brachy) {
      tip('Se houver preferência rotacional ou torcicolo, a fisioterapia está indicada (CNS/AAP 2016).');
    }
    tip('Referenciar ao pediatra perante sinais de alarme: crista óssea palpável numa sutura, forma atípica (ex.: testa em quilha, cabeça muito estreita) ou piora apesar do tratamento — excluir craniossinostose.');

    return { home, clinical };
  }

  const SOURCES = 'Diretrizes CNS/AANS/AAP 2016 (plagiocefalia posicional) e AAP 2022 (sono seguro). Sugestões para editar — não substituem o teu juízo clínico.';

  global.PLG_ADVICE = { suggest, SOURCES };
})(typeof window !== 'undefined' ? window : globalThis);
