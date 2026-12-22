/* Agenda: lê as marcações (Edge Function osteo-agenda → Google Calendar sincronizado com a BUK)
   e liga-as às fichas por telefone e nome. Usado pela página Agenda, pelo Painel e por Pacientes. */
(function () {
  'use strict';
  const TZ = 'Europe/Lisbon';
  const pad = n => String(n).padStart(2, '0');
  const partsNow = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  const nowISO = () => partsNow();
  const today = () => partsNow().slice(0, 10);
  const D = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const iso = dt => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const dow = s => D(s).getUTCDay();                              // 0 = domingo
  const monday = s => addDays(s, -((dow(s) + 6) % 7));
  /** n dias úteis a partir de "from" (inclusive), com os sábados pelo meio se withSat */
  function nextWorkdays(from, n, withSat) {
    const out = []; let d = from, wk = 0;
    for (let i = 0; i < 40 && wk < n; i++, d = addDays(d, 1)) {
      const w = dow(d);
      if (w >= 1 && w <= 5) { out.push(d); wk++; } else if (w === 6 && withSat) out.push(d);
    }
    return out;
  }
  const WD = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const MO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const wd = s => WD[dow(s)].slice(0, 3);
  const fmtShort = s => `${+s.slice(8, 10)} ${MO[+s.slice(5, 7) - 1]}`;
  const fmtDay = (s, long) => { const t = today(); const rel = s === t ? 'Hoje · ' : s === addDays(t, 1) ? 'Amanhã · ' : ''; return rel + (long ? WD[dow(s)] : wd(s)) + ', ' + fmtShort(s); };
  const mins = hhmm => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); };

  // ---- reconhecer o que é uma marcação da BUK e de quem é --------------------
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const phones = s => (String(s || '').replace(/[‪-‮]/g, '').match(/(?:\+?351[\s.-]?)?9\d(?:[\s.-]?\d){7}|(?:\+?351[\s.-]?)?2\d(?:[\s.-]?\d){7}/g) || []).map(p => p.replace(/\D/g, '').slice(-9));
  const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'd', 'dr', 'dra', 'sr', 'sra', 'bebe', 'mae', 'pai', 'consulta', 'osteopatia', 'pediatrica', 'adultos', 'adulto']);
  const tokens = s => norm(s).split(' ').filter(w => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
  function parseEvent(e) {
    const text = [e.title, e.description].join('\n');
    const svc = /pedi[aá]tric/i.test(text) ? 'Pediátrica' : /adult/i.test(text) ? 'Adultos' : '';
    // descrição da BUK: linhas "Cliente: …", "Telefone: …", "Serviço: …", "Notas: …" (aceita variações)
    const line = re => { const m = String(e.description || '').match(re); return m ? m[1].trim() : ''; };
    const name = line(/(?:cliente|client|nome)\s*:\s*(.+)/i) || String(e.title || '').replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, '').split(/\s[-–|·]\s|\s\(|,/)[0].replace(/consulta.*$/i, '').trim();
    const notes = line(/(?:notas?|observa[cç][oõ]es|notes)\s*:\s*(.+)/i);
    const ph = phones(text);
    const isBooking = !!svc || /buk\.pt|marca[cç][aã]o|booking/i.test(text);
    return { name, notes, phone: ph[0] || '', phones: ph, service: svc ? (svc === 'Pediátrica' ? '👶 Pediátrica' : '💆 Adultos') : '', ped: svc === 'Pediátrica', isBooking };
  }
  function patientIndex(patients) {
    if (patientIndex._src === patients) return patientIndex._idx;
    const byPhone = new Map(), list = [];
    (patients || []).forEach(p => {
      if (p.archived) return;
      [p.phone, p.guardian_contact].forEach(x => phones(x).forEach(n => byPhone.set(n, p)));
      list.push({ p, t: new Set(tokens(p.name)), g: new Set(tokens(p.guardian_name)) });
    });
    patientIndex._src = patients; patientIndex._idx = { byPhone, list };
    return patientIndex._idx;
  }
  /** ficha correspondente: primeiro pelo telefone; depois pelo nome (todas as palavras do nome da marcação na ficha, e só uma ficha) */
  function matchPatient(info, patients) {
    const ix = patientIndex(patients);
    for (const n of info.phones) { const p = ix.byPhone.get(n); if (p) return p; }
    const t = tokens(info.name); if (!t.length) return null;
    const hits = ix.list.filter(x => t.every(w => x.t.has(w)));
    if (hits.length === 1) return hits[0].p;
    if (t.length >= 2 && !hits.length) { const h2 = ix.list.filter(x => t.every(w => x.g.has(w))); if (h2.length === 1) return h2[0].p; }
    return null;
  }
  function ageOf(p) {
    if (!p.birth_date) return '';
    const b = D(p.birth_date), t = D(today());
    let m = (t.getUTCFullYear() - b.getUTCFullYear()) * 12 + t.getUTCMonth() - b.getUTCMonth() - (t.getUTCDate() < b.getUTCDate() ? 1 : 0);
    return m < 24 ? `${Math.max(0, m)} ${m === 1 ? 'mês' : 'meses'}` : `${Math.floor(m / 12)} anos`;
  }
  /** classifica eventos: marcação vs bloqueio; junta bloqueios que repetem uma marcação (sincronização Google ↔ BUK) */
  /** cals: [{id,name,color,kind}] — kind buk (regras da BUK) | consultas (cada evento é consulta) | bloqueios (só ocupado) */
  function classify(events, patients, cals) {
    const cm = new Map((cals || []).map(c => [String(c.id), c]));
    const out = (events || []).map(e => {
      const c = cm.get(String(e.cal)) || null, ck = c ? c.kind : 'buk';
      const i = parseEvent(e);
      if (ck === 'consultas' && !e.allDay) { i.isBooking = true; if (!i.name) i.name = String(e.title || '').trim(); }
      if (ck === 'bloqueios') i.isBooking = false;
      const p = i.isBooking ? matchPatient(i, patients) : null;
      return { ...e, ...i, date: e.start.slice(0, 10), kind: i.isBooking ? 'booking' : 'block', patient: p ? { id: p.id, name: p.name, age: ageOf(p) } : null, dups: [],
        calId: c ? String(c.id) : '', calName: c ? c.name : '', color: c ? c.color : '' };
    });
    // um bloqueio com o nome de outra clínica (ex.: "Clipharma 9–12" na BUK) que tenha eventos do calendário dessa clínica lá dentro: mostra-se o detalhe, não o bloco
    (cals || []).forEach(c => {
      const ct = tokens(c.name); if (!ct.length) return;
      out.forEach(b => {
        if (b.kind !== 'block' || b.allDay || b.calId === String(c.id) || b.hidden) return;
        const bt = tokens(b.title); if (!ct.every(w => bt.includes(w))) return;
        if (out.some(x => x.calId === String(c.id) && x.date === b.date && x.start < b.end && x.end > b.start)) b.hidden = true;
      });
    });
    const bookings = out.filter(e => e.kind === 'booking');
    const keep = out.filter(e => {
      if (e.hidden) return false;
      if (e.kind !== 'block' || e.allDay) return true;
      const b = bookings.find(x => x.start === e.start && x.end === e.end);
      if (!b) return true;
      const bt = tokens(b.name), et = tokens(e.title);
      const same = (e.phones.length && e.phones.some(n => b.phones.includes(n))) || (bt.length && bt.some(w => et.includes(w)));
      if (same) { b.dups.push(e.title); return false; }
      return true;
    });
    return keep.sort((a, b) => a.start.localeCompare(b.start) || (a.kind === 'booking' ? -1 : 1));
  }

  // ---- pedido à função (com cache curta no browser) ---------------------------
  const cache = new Map();
  async function fetchRange(from, to) {
    const key = from + '|' + to, c = cache.get(key);
    if (c && Date.now() - c.at < 60000) return c.data;
    const { data, error } = await MGMT.sb.functions.invoke('osteo-agenda', { body: { from, to } });
    if (error) {
      let body = null; try { body = error.context && await error.context.json(); } catch (_) { /* sem corpo */ }
      const st = error.context && error.context.status;
      const err = new Error((body && body.error) || (st === 404 || /Failed to send|FunctionsFetchError|FunctionsRelayError/i.test(error.message) ? 'A função "osteo-agenda" não respondeu — confirma que está publicada no Supabase (LEIA-ME → Agenda).' : error.message));
      err.setup = !!(body && body.setup); err.status = st;
      throw err;
    }
    cache.set(key, { at: Date.now(), data });
    return data;
  }
  /** próxima marcação (a partir de agora, até 60 dias) de cada ficha: Map id → evento */
  async function nextByPatient(patients) {
    const t = today(), data = await fetchRange(t, addDays(t, 60)), now = nowISO(), map = new Map();
    classify(data.events, patients, data.calendars).forEach(e => { if (e.kind === 'booking' && e.patient && (e.allDay ? e.date >= t : e.start >= now) && !map.has(e.patient.id)) map.set(e.patient.id, e); });
    return map;
  }
  const whenLabel = e => `${fmtDay(e.date)}${e.allDay ? '' : ', ' + e.start.slice(11)}`;

  window.MGMT_AGENDA = { today, nowISO, addDays, monday, nextWorkdays, wd, fmtShort, fmtDay, mins, classify, matchPatient, parseEvent, fetch: fetchRange, nextByPatient, whenLabel, clearCache: () => cache.clear(), _phones: phones };
})();
