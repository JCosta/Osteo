/* Plagiocefalias — fórmulas, classificação e previsão (partilhado pelas páginas) */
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

  function formatAge(birth, on) {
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
        ageLabel: formatAge(patient.birth_date, m.measured_on),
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

  /** Regressão linear simples y = a + b·x */
  function linreg(points) {
    const n = points.length;
    if (n < 2) return null;
    const sx = points.reduce((s, p) => s + p.x, 0), sy = points.reduce((s, p) => s + p.y, 0);
    const mx = sx / n, my = sy / n;
    let num_ = 0, den = 0;
    points.forEach(p => { num_ += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; });
    if (den === 0) return null;
    const b = num_ / den;
    return { a: my - b * mx, b };
  }

  /**
   * Previsão de quando o índice chega ao alvo, com base nas últimas (até 4) medições.
   * metric: 'cvai' (alvo < 3.5) ou 'ci' (alvo ≤ 85, para braquicefalia).
   */
  function projection(patient, rows, metric = 'cvai') {
    const target = metric === 'cvai' ? 3.5 : 85;
    const valid = rows.filter(r => r[metric] != null);
    if (!valid.length) return { status: 'nodata' };
    const last = valid[valid.length - 1];
    const isOk = metric === 'cvai' ? last.cvai < target : last.ci <= target && last.ci >= 75;
    if (isOk) return { status: 'reached', target, last };
    if (metric === 'ci' && last.ci < 75) return { status: 'na', target, last };
    if (valid.length < 2) return { status: 'insufficient', target, last };

    const recent = valid.slice(-4);
    const pts = recent.map(r => ({ x: r.ageMonths, y: r[metric] }));
    const lr = linreg(pts);
    if (!lr || lr.b >= -0.05) return { status: 'noprogress', target, last, slopePerMonth: lr ? round(lr.b, 2) : null };

    const lastFit = lr.a + lr.b * last.ageMonths;
    const startY = Math.min(last[metric], lastFit);
    const monthsLeft = Math.max(0, (target - startY) / lr.b);
    const targetAge = last.ageMonths + monthsLeft;
    const targetDate = new Date(parseDate(last.measured_on).getTime() + monthsLeft * 30.4375 * DAY);
    return {
      status: 'projected', target, last,
      slopePerMonth: round(lr.b, 2),
      monthsLeft: round(monthsLeft, 1),
      targetAgeMonths: round(targetAge, 1),
      targetDate,
      lateWarning: targetAge > 18,
      line: [{ x: last.ageMonths, y: startY }, { x: targetAge, y: target }],
      basedOn: recent.length,
    };
  }

  function describeProjection(p, metric = 'cvai') {
    const name = metric === 'cvai' ? 'CVAI' : 'Índice Cefálico';
    switch (p.status) {
      case 'nodata': return 'Sem medições.';
      case 'reached': return metric === 'cvai' ? 'Já dentro do intervalo normal (CVAI < 3,5%).' : 'Já dentro do intervalo normal (75–85).';
      case 'na': return 'Cabeça alongada — previsão não aplicável.';
      case 'insufficient': return 'São precisas pelo menos 2 medições para estimar.';
      case 'noprogress': return `Sem tendência de descida do ${name} nas últimas consultas — sem previsão.`;
      case 'projected': {
        const m = p.monthsLeft;
        if (p.targetDate.getTime() < Date.now()) return 'pela tendência, já deverá estar perto do normal — confirmar na próxima consulta';
        const when = m < 1 ? 'menos de 1 mês' : `~${String(m).replace('.', ',')} ${m < 2 ? 'mês' : 'meses'}`;
        return `${when} (≈ ${formatDate(p.targetDate, { day: undefined, month: 'long', year: 'numeric' })}, aos ${Math.round(p.targetAgeMonths)} meses de idade)`;
      }
    }
    return '';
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
    const proj = opts.projection && opts.projection.status === 'projected' ? opts.projection : null;
    const ys = pts.map(p => p.y).concat(proj ? [proj.target] : []);
    let yMin, yMax;
    if (isCvai) { yMin = 0; yMax = Math.max(12, Math.ceil(Math.max(...ys, 0) + 1)); }
    else { yMin = Math.min(72, Math.floor(Math.min(...ys) - 2)); yMax = Math.max(100, Math.ceil(Math.max(...ys) + 2)); }
    const xs = pts.map(p => p.x).concat(proj ? [proj.line[1].x] : []);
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
    if (proj) datasets.push({
      label: 'Previsão', data: proj.line, borderColor: '#E2985F', borderDash: [6, 5],
      borderWidth: 2, pointRadius: [0, 5], pointBackgroundColor: '#E2985F', pointStyle: 'star', fill: false,
    });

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
          legend: { display: !!proj, position: 'bottom', labels: { boxWidth: 14, font: { size: 11 }, color: '#33452F' } },
          tooltip: {
            callbacks: {
              title: items => {
                const p = items[0].raw;
                return p.date ? `${formatDate(p.date)} · ${formatAge(patient.birth_date, p.date)}` : `Previsão · ${fmt(p.x, 1)} meses`;
              },
              label: item => `${item.dataset.label}: ${fmt(item.raw.y, isCvai ? 2 : 1)}`,
            },
          },
        },
      },
    });
  }

  global.PLG = {
    TREND_THRESHOLD, CVAI_SCALE, CI_SCALE, DIAGNOSIS,
    compute, series, summary, projection, describeProjection, classifyCVAI, classifyCI, trendOf,
    ageMonths, formatAge, formatDate, daysBetween, parseDate, fmt, fmtSigned, round, makeChart,
  };
})(typeof window !== 'undefined' ? window : globalThis);
