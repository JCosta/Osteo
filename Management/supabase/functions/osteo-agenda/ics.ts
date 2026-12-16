// Leitura de calendários iCalendar (.ics, RFC 5545) — o suficiente para o Google Calendar:
// linhas dobradas, DTSTART/DTEND com UTC, TZID ou dia inteiro, RRULE (DAILY/WEEKLY/MONTHLY
// com INTERVAL, COUNT, UNTIL, BYDAY), EXDATE, RECURRENCE-ID (ocorrências alteradas) e
// STATUS:CANCELLED. Devolve as ocorrências que tocam num intervalo, em hora local.

export type Ev = {
  uid: string; start: string; end: string; allDay: boolean;
  title: string; description: string; location: string;
};

type Raw = Record<string, { params: Record<string, string>; value: string }[]>;

function unfold(text: string): string[] {
  return text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
}
function unescape(v: string): string {
  return v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
}
function parseLine(line: string) {
  const i = line.indexOf(":"); if (i < 0) return null;
  const head = line.slice(0, i), value = line.slice(i + 1);
  const [name, ...ps] = head.split(";");
  const params: Record<string, string> = {};
  for (const p of ps) { const j = p.indexOf("="); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, ""); }
  return { name: name.toUpperCase(), params, value };
}

/** Diferença (ms) entre a hora local de uma zona e UTC, num instante. */
function tzOffset(ms: number, tz: string): number {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
/** "20261218T100000" numa zona → instante UTC (ms). */
function localToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let ms = guess - tzOffset(guess, tz);
  ms = guess - tzOffset(ms, tz);          // 2.ª passagem: acerta nas mudanças de hora
  return ms;
}
function parseDate(v: string, params: Record<string, string>, defTz: string): { ms: number; allDay: boolean } | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h || params.VALUE === "DATE") return { ms: Date.UTC(+y, +mo - 1, +d), allDay: true };
  if (z) return { ms: Date.UTC(+y, +mo - 1, +d, +h, +mi, +s), allDay: false };
  return { ms: localToUtc(+y, +mo, +d, +h, +mi, +s, params.TZID || defTz), allDay: false };
}
/** Instante → "AAAA-MM-DDTHH:MM" na zona pedida (dia inteiro: só a data). */
function fmtLocal(ms: number, tz: string, allDay: boolean): string {
  if (allDay) return new Date(ms).toISOString().slice(0, 10);
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const DAY = 86400000;
const WD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Datas de início das ocorrências de uma RRULE que podem tocar em [from, to). */
function expand(rule: string, startMs: number, durMs: number, from: number, to: number, tz: string, allDay: boolean): number[] {
  const r: Record<string, string> = Object.fromEntries(rule.split(";").map((x) => x.split("=")).filter((x) => x.length === 2).map(([k, v]) => [k.toUpperCase(), v]));
  const freq = r.FREQ, interval = Math.max(1, +(r.INTERVAL || 1)), count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? (parseDate(r.UNTIL, {}, tz)?.ms ?? Infinity) : Infinity;
  const out: number[] = [];
  // trabalhar em hora "de parede" para não deslizar nas mudanças de hora
  const off0 = allDay ? 0 : tzOffset(startMs, tz), wall0 = startMs + off0;
  const toUtc = (wall: number) => { if (allDay) return wall; const ms = wall - tzOffset(wall - off0, tz); return wall - tzOffset(ms, tz); };
  const byday = r.BYDAY ? r.BYDAY.split(",").map((x) => WD.indexOf(x.replace(/^[+-]?\d+/, ""))).filter((x) => x >= 0) : null;
  let n = 0;
  const push = (wall: number) => {
    const ms = toUtc(wall);
    if (ms > until) return false;
    n++; if (n > count) return false;
    if (ms < to && ms + durMs > from) out.push(ms);
    return ms < to;
  };
  const limit = 3000;
  if (freq === "DAILY") {
    for (let i = 0, w = wall0; i < limit; i++, w += interval * DAY) if (!push(w)) break;
  } else if (freq === "WEEKLY") {
    const days = byday && byday.length ? byday.sort() : [new Date(wall0).getUTCDay()];
    const weekStart = wall0 - new Date(wall0).getUTCDay() * DAY;
    outer: for (let wk = 0; wk < limit; wk++) {
      for (const dd of days) {
        const w = weekStart + (wk * interval * 7 + dd) * DAY;
        if (w < wall0) continue;
        if (!push(w)) break outer;
      }
    }
  } else if (freq === "MONTHLY" || freq === "YEARLY") {
    const d0 = new Date(wall0);
    for (let i = 0; i < limit; i++) {
      const step = freq === "MONTHLY" ? i * interval : i * interval * 12;
      const w = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + step, d0.getUTCDate(), d0.getUTCHours(), d0.getUTCMinutes());
      if (new Date(w).getUTCDate() !== d0.getUTCDate()) continue;   // ex.: dia 31 em meses curtos
      if (!push(w)) break;
    }
  } else {
    push(wall0);
  }
  return out;
}

export function eventsBetween(ics: string, fromISO: string, toISO: string, tz = "Europe/Lisbon"): Ev[] {
  const lines = unfold(ics);
  const comps: Raw[] = [];
  let cur: Raw | null = null, depth = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = {}; depth = 0; continue; }
    if (!cur) continue;
    if (line.startsWith("BEGIN:")) { depth++; continue; }       // VALARM, etc.
    if (line.startsWith("END:") && depth > 0) { depth--; continue; }
    if (line === "END:VEVENT") { comps.push(cur); cur = null; continue; }
    if (depth > 0) continue;
    const p = parseLine(line); if (!p) continue;
    (cur[p.name] ||= []).push({ params: p.params, value: p.value });
  }
  const from = localToUtc(+fromISO.slice(0, 4), +fromISO.slice(5, 7), +fromISO.slice(8, 10), 0, 0, 0, tz);
  const to = localToUtc(+toISO.slice(0, 4), +toISO.slice(5, 7), +toISO.slice(8, 10), 0, 0, 0, tz) + DAY;
  const g = (c: Raw, k: string) => (c[k] && c[k][0]) || null;

  // ocorrências alteradas (RECURRENCE-ID) substituem a ocorrência original
  const overrides = new Map<string, Set<number>>();
  for (const c of comps) {
    const rid = g(c, "RECURRENCE-ID"); if (!rid) continue;
    const d = parseDate(rid.value, rid.params, tz); if (!d) continue;
    const uid = g(c, "UID")?.value || "";
    if (!overrides.has(uid)) overrides.set(uid, new Set());
    overrides.get(uid)!.add(d.ms);
  }

  const out: Ev[] = [];
  for (const c of comps) {
    if ((g(c, "STATUS")?.value || "").toUpperCase() === "CANCELLED") continue;
    const ds = g(c, "DTSTART"); if (!ds) continue;
    const s = parseDate(ds.value, ds.params, tz); if (!s) continue;
    const de = g(c, "DTEND");
    const e = de ? parseDate(de.value, de.params, tz) : null;
    let dur = e ? e.ms - s.ms : (s.allDay ? DAY : 0);
    const durP = g(c, "DURATION");
    if (!e && durP) { const m = durP.value.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/); if (m) dur = ((+(m[1] || 0) * 24 + +(m[2] || 0)) * 60 + +(m[3] || 0)) * 60000; }
    const uid = g(c, "UID")?.value || "";
    const rule = g(c, "RRULE"), isOverride = !!g(c, "RECURRENCE-ID");
    let starts: number[];
    if (rule && !isOverride) {
      const ex = new Set<number>();
      for (const x of c.EXDATE || []) for (const v of x.value.split(",")) { const d = parseDate(v, x.params, tz); if (d) ex.add(d.ms); }
      const ov = overrides.get(uid) || new Set<number>();
      starts = expand(rule.value, s.ms, dur, from, to, tz, s.allDay).filter((ms) => !ex.has(ms) && !ov.has(ms));
    } else {
      starts = s.ms < to && s.ms + Math.max(dur, 1) > from ? [s.ms] : [];
    }
    for (const ms of starts) {
      out.push({
        uid: starts.length > 1 || rule ? `${uid}@${ms}` : uid,
        start: fmtLocal(ms, tz, s.allDay), end: fmtLocal(ms + dur, tz, s.allDay), allDay: s.allDay,
        title: unescape(g(c, "SUMMARY")?.value || ""), description: unescape(g(c, "DESCRIPTION")?.value || ""),
        location: unescape(g(c, "LOCATION")?.value || ""),
      });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
