/* Assimetrias Cranianas — fórmulas, classificação e tendência (partilhado pelas páginas).
 * Não há previsão de recuperação: a evolução depende de muitos fatores fora do
 * controlo da terapeuta, por isso só se mostram valores medidos. */
(function (global) {
  'use strict';

  // Variação mínima (pontos de CVAI / IC) para considerar que houve mudança real.
  // Medições manuais com craniómetro têm ~1–2 mm de erro → ~0,5 pontos de índice.
  const TREND_THRESHOLD = 0.5;

  const CVAI_SCALE = [
    { level: 1, max: 3.5,      label: 'Normal',       color: '#5C7A5E', bg: '#E3EBDF' },
    { level: 2, max: 6.25,     label: 'Leve',         color: '#8A9E3C', bg: '#EEF1D9' },
    { level: 3, max: 8.75,     label: 'Moderada',     color: '#D9932F', bg: '#FAEBD3' },
    { level: 4, max: 11,       label: 'Severa',       color: '#C9663D', bg: '#F6DED2' },
    { level: 5, max: Infinity, label: 'Muito severa', color: '#A8432F', bg: '#F1D3CC' },
  ];

  // Índice Cefálico: 75–85 normal; 85–90 limite; >90 braquicefalia (níveis de gravidade);
  // <75 cabeça alongada (dolicocefalia).
  const CI_SCALE = [
    { min: -Infinity, max: 75,  label: 'Alongada (dolicocefalia)', short: 'Alongada', color: '#5C7FA6', bg: '#DFE7F1' },
    { min: 75,  max: 85,        label: 'Normal',                   short: 'Normal',   color: '#5C7A5E', bg: '#E3EBDF' },
    { min: 85,  max: 90,        label: 'Limite superior',          short: 'Limite',   color: '#8A9E3C', bg: '#EEF1D9' },
    { min: 90,  max: 93,        label: 'Braquicefalia leve',       short: 'Leve',     color: '#D9932F', bg: '#FAEBD3' },
    { min: 93,  max: 97,        label: 'Braquicefalia moderada',   short: 'Moderada', color: '#C9663D', bg: '#F6DED2' },
    { min: 97,  max: Infinity,  label: 'Braquicefalia severa',     short: 'Severa',   color: '#A8432F', bg: '#F1D3CC' },
  ];

  const num = v => (v === null || v === undefined || v === '' ? null : Number(v));
  const round = (v, d = 1) => (v == null || isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

  function parseDate(d) {
    if (d instanceof Date) return d;
    const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, day));
  }
  const DAY = 86400000;
  const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / DAY);
  const ageMonths = (birth, on) => daysBetween(birth, on) / 30.4375;

  /** Idade; num prematuro (< 37 semanas), até aos 2 anos, junta a idade corrigida (contada às 40 semanas). */
  function formatAge(birth, on, gaWeeks) {
    const base = formatAgeRaw(birth, on), ga = Number(gaWeeks);
    if (!ga || ga < 20 || ga >= 37 || daysBetween(birth, on) > 730) return base;
    const cb = new Date(parseDate(birth).getTime() + Math.round((40 - ga) * 7) * 864e5).toISOString().slice(0, 10);
    return daysBetween(cb, on) < 0 ? `${base} · corrigida: antes do termo` : `${base} · corrigida ${formatAgeRaw(cb, on)}`;
  }
  function formatAgeRaw(birth, on) {
    const days = daysBetween(birth, on);
    if (days < 0) return '—';
    if (days < 31) return `${Math.floor(days / 7)} sem.`;
    const m = Math.floor(days / 30.4375);
    if (m < 24) {
      const rest = Math.floor(days - m * 30.4375);
      return rest >= 7 ? `${m} m ${Math.floor(rest / 7)} sem.` : `${m} meses`;
    }
    return `${Math.floor(m / 12)} a ${m % 12} m`;
  }

  function formatDate(d, opts) {
    return parseDate(d).toLocaleDateString('pt-PT', Object.assign({ timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }, opts || {}));
  }

  function classifyCVAI(cvai) {
    if (cvai == null) return null;
    return CVAI_SCALE.find(s => cvai < s.max) || CVAI_SCALE[CVAI_SCALE.length - 1];
  }
  function classifyCI(ci) {
    if (ci == null) return null;
    return CI_SCALE.find(s => ci >= s.min && ci < s.max) || CI_SCALE[CI_SCALE.length - 1];
  }

  /** Calcula todos os índices de uma medição. */
  function compute(m) {
    const d1 = num(m.diag_rf_lo), d2 = num(m.diag_lf_ro);
    const L = num(m.length_mm), W = num(m.width_mm);
    const out = { cva: null, cvai: null, ci: null, flatSide: null, maxDiag: null, minDiag: null };
    if (d1 && d2) {
      out.maxDiag = Math.max(d1, d2);
      out.minDiag = Math.min(d1, d2);
      out.cva = round(Math.abs(d1 - d2), 1);
      out.cvai = round((out.cva / out.maxDiag) * 100, 2);
      // A diagonal mais curta termina no occipital achatado.
      // d1 = frontal dto → occipital esq; d2 = frontal esq → occipital dto
      if (out.cvai >= 3.5) out.flatSide = d1 < d2 ? 'esquerdo' : 'direito';
    }
    if (L && W) out.ci = round((W / L) * 100, 1);
    out.cvaiClass = classifyCVAI(out.cvai);
    out.ciClass = classifyCI(out.ci);
    return out;
  }

  function trendOf(delta, threshold = TREND_THRESHOLD) {
    if (delta == null) return { key: 'na', label: '—', icon: '' };
    if (delta <= -threshold) return { key: 'up', label: 'Melhorou', icon: '▼' };
    if (delta >= threshold) return { key: 'down', label: 'Piorou', icon: '▲' };
    return { key: 'flat', label: 'Estável', icon: '●' };
  }

  // Para o IC, "melhorar" = aproximar-se do intervalo normal (75–85).
  function ciDistance(ci) {
    if (ci == null) return null;
    if (ci > 85) return ci - 85;
    if (ci < 75) return 75 - ci;
    return 0;
  }

  /** Enriquece a série de medições (ordenada por data) com índices, idade e deltas. */
  function series(patient, measurements) {
    const rows = [...measurements]
      .sort((a, b) => String(a.measured_on).localeCompare(String(b.measured_on)))
      .map(m => Object.assign({}, m, compute(m), {
        ageMonths: ageMonths(patient.birth_date, m.measured_on),
        ageLabel: formatAge(patient.birth_date, m.measured_on, patient.gestation_weeks),
      }));
    rows.forEach((r, i) => {
      const prev = rows[i - 1];
      r.dCvai = prev && r.cvai != null && prev.cvai != null ? round(r.cvai - prev.cvai, 2) : null;
      r.dCi = prev && r.ci != null && prev.ci != null ? round(r.ci - prev.ci, 1) : null;
      r.cvaiTrend = trendOf(r.dCvai);
      const dDist = prev && r.ci != null && prev.ci != null ? ciDistance(r.ci) - ciDistance(prev.ci) : null;
      r.ciTrend = dDist == null ? trendOf(null) :
        (ciDistance(r.ci) === 0 && ciDistance(prev.ci) === 0 ? { key: 'flat', label: 'Normal', icon: '●' } : trendOf(dDist));
      r.daysSincePrev = prev ? daysBetween(prev.measured_on, r.measured_on) : null;
    });
    return rows;
  }

  /** Resumo global (primeira vs. última) */
  function summary(rows) {
    const withCvai = rows.filter(r => r.cvai != null);
    const withCi = rows.filter(r => r.ci != null);
    const first = withCvai[0], last = withCvai[withCvai.length - 1];
    const fCi = withCi[0], lCi = withCi[withCi.length - 1];
    const res = { count: rows.length, last: rows[rows.length - 1] || null };
    if (first && last && first !== last) {
      res.cvaiDelta = round(last.cvai - first.cvai, 2);
      res.cvaiPct = first.cvai > 0 ? round(((first.cvai - last.cvai) / first.cvai) * 100, 0) : null;
      res.cvaiTrend = trendOf(res.cvaiDelta);
      res.firstCvai = first.cvai; res.lastCvai = last.cvai;
    }
    if (fCi && lCi && fCi !== lCi) {
      res.ciDelta = round(lCi.ci - fCi.ci, 1);
      res.ciTrend = trendOf(ciDistance(lCi.ci) - ciDistance(fCi.ci));
      res.firstCi = fCi.ci; res.lastCi = lCi.ci;
    }
    return res;
  }

  const fmt = (v, d = 1) => (v == null ? '—' : Number(v).toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const fmtSigned = (v, d = 1) => (v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), d));

  const DIAGNOSIS = { plagiocefalia: 'Plagiocefalia', braquicefalia: 'Braquicefalia', misto: 'Plagiocefalia + braquicefalia', outro: 'Outro' };

  /* ---------- Gráficos (Chart.js) ---------- */
  // Plugin que pinta faixas de gravidade no fundo do gráfico
  const bandsPlugin = {
    id: 'plgBands',
    beforeDatasetsDraw(chart, _args, opts) {
      if (!opts || !opts.bands) return;
      const { ctx, chartArea: a, scales: { y } } = chart;
      ctx.save();
      opts.bands.forEach(b => {
        const top = y.getPixelForValue(Math.min(b.to, y.max));
        const bottom = y.getPixelForValue(Math.max(b.from, y.min));
        if (bottom <= a.top || top >= a.bottom) return;
        ctx.fillStyle = b.color;
        ctx.fillRect(a.left, Math.max(top, a.top), a.right - a.left, Math.min(bottom, a.bottom) - Math.max(top, a.top));
        if (b.label && bottom - top > 12) {
          ctx.fillStyle = 'rgba(51,69,47,.45)';
          ctx.font = '10px Inter, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(b.label, a.right - 6, Math.max(top, a.top) + 12);
        }
      });
      ctx.restore();
    },
  };

  const CVAI_BANDS = [
    { from: 0, to: 3.5, color: 'rgba(92,122,94,.10)', label: 'Normal' },
    { from: 3.5, to: 6.25, color: 'rgba(138,158,60,.12)', label: 'Leve' },
    { from: 6.25, to: 8.75, color: 'rgba(217,147,47,.13)', label: 'Moderada' },
    { from: 8.75, to: 11, color: 'rgba(201,102,61,.13)', label: 'Severa' },
    { from: 11, to: 40, color: 'rgba(168,67,47,.13)', label: 'Muito severa' },
  ];
  const CI_BANDS = [
    { from: 60, to: 75, color: 'rgba(92,127,166,.10)', label: 'Alongada' },
    { from: 75, to: 85, color: 'rgba(92,122,94,.10)', label: 'Normal' },
    { from: 85, to: 90, color: 'rgba(138,158,60,.12)', label: 'Limite' },
    { from: 90, to: 93, color: 'rgba(217,147,47,.13)', label: 'Braqui. leve' },
    { from: 93, to: 97, color: 'rgba(201,102,61,.13)', label: 'Moderada' },
    { from: 97, to: 120, color: 'rgba(168,67,47,.13)', label: 'Severa' },
  ];

  function makeChart(canvas, patient, rows, metric, opts = {}) {
    if (!global.Chart) return null;
    if (!global.Chart.registry.plugins.get('plgBands')) global.Chart.register(bandsPlugin);
    const isCvai = metric === 'cvai';
    const pts = rows.filter(r => r[metric] != null).map(r => ({ x: round(r.ageMonths, 2), y: r[metric], date: r.measured_on }));
    const ys = pts.map(p => p.y);
    let yMin, yMax;
    if (isCvai) { yMin = 0; yMax = Math.max(12, Math.ceil(Math.max(...ys, 0) + 1)); }
    else { yMin = Math.min(72, Math.floor(Math.min(...ys) - 2)); yMax = Math.max(100, Math.ceil(Math.max(...ys) + 2)); }
    const xs = pts.map(p => p.x);
    const xMin = Math.max(0, Math.floor(Math.min(...xs) - 0.5));
    const xMax = Math.ceil(Math.max(...xs) + 0.5);

    const datasets = [{
      label: isCvai ? 'CVAI (%)' : 'Índice Cefálico',
      data: pts,
      borderColor: '#33452F', backgroundColor: '#5C7A5E',
      pointBackgroundColor: pts.map(p => (isCvai ? classifyCVAI(p.y) : classifyCI(p.y)).color),
      pointBorderColor: '#fff', pointBorderWidth: 2, pointRadius: 6, pointHoverRadius: 8,
      borderWidth: 2.5, tension: 0.25,
    }];

    return new global.Chart(canvas, {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true, maintainAspectRatio: false, devicePixelRatio: opts.dpr || undefined, animation: opts.animation === false ? false : { duration: 500 },
        parsing: false,
        scales: {
          x: { type: 'linear', min: xMin, max: xMax, title: { display: true, text: 'Idade (meses)', color: '#33452F', font: { size: 11 } },
               ticks: { stepSize: 1, color: '#33452F', font: { size: 10 } }, grid: { color: 'rgba(51,69,47,.06)' } },
          y: { min: yMin, max: yMax, title: { display: true, text: isCvai ? 'CVAI (%)' : 'IC', color: '#33452F', font: { size: 11 } },
               ticks: { color: '#33452F', font: { size: 10 } }, grid: { color: 'rgba(51,69,47,.06)' } },
        },
        plugins: {
          plgBands: { bands: isCvai ? CVAI_BANDS : CI_BANDS },
          legend: { display: false, position: 'bottom', labels: { boxWidth: 14, font: { size: 11 }, color: '#33452F' } },
          tooltip: {
            callbacks: {
              title: items => { const p = items[0].raw; return `${formatDate(p.date)} · ${formatAge(patient.birth_date, p.date, patient.gestation_weeks)}`; },
              label: item => `${item.dataset.label}: ${fmt(item.raw.y, isCvai ? 2 : 1)}`,
            },
          },
        },
      },
    });
  }


  /* ---------- Silhuetas da cabeça (vista de cima, nariz para cima) ----------
   * Desenhadas por código a partir de índices (sem fotografias nem imagens de
   * terceiros). A forma é ajustada para reproduzir o Índice Cefálico (IC) e o
   * CVAI pedidos, medindo as diagonais a 30º tal como na consulta.
   * A direita do bebé fica à direita da imagem (vista de cima, por trás). */
  const L0 = 41; // meio-comprimento de referência

  // mínimo suave (evita "dentes" ao achatar)
  const smin = (a, b, r) => { const h = Math.max(r - Math.abs(a - b), 0) / r; return Math.min(a, b) - h * h * r / 4; };

  /* q = intensidade da plagiocefalia (0 = simétrica; >0 = achatamento occipital direito).
     Combina: canto occipital achatado, ligeira saliência do lado oposto e inclinação
     em paralelogramo (orelha e testa do lado achatado avançam). */
  function headPoints(ci, q, flat) {
    const n = 2.3, raw = [], side = Math.sign(q) || 1, qa = Math.abs(q);
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      let x = Math.sign(c) * Math.abs(c) ** (2 / n);
      let y = L0 * Math.sign(s) * Math.abs(s) ** (2 / n);
      if (s < 0) x *= 1 - 0.1 * -s;                         // testa ligeiramente mais estreita
      if (s > 0) {
        const corner = Math.max(0, side * c) * s;            // canto posterior do lado achatado
        const opp = Math.max(0, -side * c) * s;              // canto posterior oposto
        y *= 1 - 0.55 * qa * corner ** 1.5 + 0.12 * qa * opp ** 1.5;
        if (flat > 0) y = smin(y, L0 * (1 - flat), 6);       // achatamento posterior simétrico
      }
      raw.push([x, y]);
    }
    const ys = raw.map(p => p[1]), len = Math.max(...ys) - Math.min(...ys);
    const halfW = (ci / 100) * len / 2, cyShift = (Math.max(...ys) + Math.min(...ys)) / 2;
    const k = 0.35 * q;
    return raw.map(([x, y]) => { const X = x * halfW, Y = y - cyShift; return [X, Y - k * X]; });
  }
  // comprimento da corda que passa no centro com direção (dx, dy)
  function chord(pts, dx, dy) {
    let tPos = 0, tNeg = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      const ex = x2 - x1, ey = y2 - y1, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = (x1 * ey - y1 * ex) / den, u = (x1 * dy - y1 * dx) / den;
      if (u >= 0 && u <= 1) { if (t > tPos) tPos = t; if (t < tNeg) tNeg = t; }
    }
    return tPos - tNeg;
  }
  function shapeCvai(pts) {
    const a = Math.PI / 6, d1 = chord(pts, Math.sin(a), Math.cos(a)), d2 = chord(pts, -Math.sin(a), Math.cos(a));
    return Math.abs(d1 - d2) / Math.max(d1, d2) * 100;
  }
  /** Gera a forma para um IC e CVAI; side = 'direito' | 'esquerdo' (lado achatado atrás). */
  function headShape(ci, cvai, side) {
    ci = Math.max(68, Math.min(105, ci || 80));
    cvai = Math.max(0, Math.min(18, cvai || 0));
    const flat = Math.max(0, Math.min(0.16, (ci - 86) / 14 * 0.16));
    let lo = 0, hi = 1;
    for (let it = 0; it < 30; it++) {               // procura a inclinação que dá o CVAI pedido
      const mid = (lo + hi) / 2;
      if (shapeCvai(headPoints(ci, mid, flat)) < cvai) lo = mid; else hi = mid;
    }
    const q = ((lo + hi) / 2) * (side === 'esquerdo' ? -1 : 1);
    return { pts: headPoints(ci, q, flat), k: 0.35 * q, ci, flat };
  }
  const pathOf = (pts, cx, cy) => 'M' + pts.map(p => (cx + p[0]).toFixed(1) + ',' + (cy + p[1]).toFixed(1)).join('L') + 'Z';

  /**
   * SVG da cabeça. opts: { ci, cvai, side, overlay: {ci, cvai, side}, highlight }
   * overlay = contorno tracejado (ex.: 1.ª consulta) por cima da forma atual.
   */
  function headSvg(opts = {}) {
    const sh = headShape(opts.ci, opts.cvai, opts.side);
    const cx = 60, cy = 62;
    const ear = (sx) => { const x = sx * Math.max(...sh.pts.map(p => p[0])) * 0.97, y = -3 - sh.k * x; return `<ellipse cx="${(cx + x).toFixed(1)}" cy="${(cy + y).toFixed(1)}" rx="4.5" ry="8.5" fill="#D4A283"/>`; };
    const id = 'hg' + Math.random().toString(36).slice(2, 8);
    const ov = opts.overlay ? headShape(opts.overlay.ci, opts.overlay.cvai, opts.overlay.side) : null;
    return `<svg viewBox="0 0 120 124" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${opts.label || 'Forma da cabeça'}">
      <defs><radialGradient id="${id}" cx="45%" cy="40%" r="70%"><stop offset="0" stop-color="#F3D9C4"/><stop offset="1" stop-color="#D9A98A"/></radialGradient></defs>
      <ellipse cx="${cx}" cy="${cy - L0 - 1}" rx="5" ry="6" fill="#DDB091"/>
      ${ear(1)}${ear(-1)}
      <path d="${pathOf(sh.pts, cx, cy)}" fill="url(#${id})" stroke="${opts.highlight ? '#33452F' : '#B9876A'}" stroke-width="${opts.highlight ? 1.8 : 1.2}"/>
      ${ov ? `<path d="${pathOf(ov.pts, cx, cy)}" fill="none" stroke="#C0604A" stroke-width="1.4" stroke-dasharray="3 2.5"/>` : ''}
      <line x1="${cx}" y1="${cy - L0 - 6}" x2="${cx}" y2="${cy + L0 + 6}" stroke="#33452F" stroke-opacity=".16" stroke-dasharray="2 3"/>
    </svg>`;
  }

  // Escalas de referência (um exemplo por nível)
  const SHAPE_SCALES = {
    cvai: [
      { label: 'Normal', range: '< 3,5%', cvai: 1.5 }, { label: 'Leve', range: '3,5–6,25%', cvai: 5 },
      { label: 'Moderada', range: '6,25–8,75%', cvai: 7.5 }, { label: 'Severa', range: '8,75–11%', cvai: 10 },
      { label: 'Muito severa', range: '> 11%', cvai: 13 } ],
    ci: [
      { label: 'Normal', range: '75–85', ci: 80 }, { label: 'Limite', range: '85–90', ci: 88 },
      { label: 'Leve', range: '90–93', ci: 91.5 }, { label: 'Moderada', range: '93–97', ci: 95 },
      { label: 'Severa', range: '> 97', ci: 99 } ],
  };

  global.PLG = {
    TREND_THRESHOLD, CVAI_SCALE, CI_SCALE, DIAGNOSIS, SHAPE_SCALES, headSvg, headShape,
    compute, series, summary, classifyCVAI, classifyCI, trendOf,
    ageMonths, formatAge, formatDate, daysBetween, parseDate, fmt, fmtSigned, round, makeChart,
  };
})(typeof window !== 'undefined' ? window : globalThis);
