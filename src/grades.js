// How grades are computed. Each teacher sets the parts, weights, passing mark and transmutation table per class.

export const DEFAULT_TRANS = [[97, "1.00"], [94, "1.25"], [91, "1.50"], [88, "1.75"], [85, "2.00"], [82, "2.25"], [79, "2.50"], [76, "2.75"], [75, "3.00"], [0, "5.00"]];
export const TERMS = ["Midterm", "Finals"];
// Grading periods a class can use. Older classes without a choice use Midterm and Finals.
export const PERIOD_SETS = [["Midterm", "Finals"], ["Prelim", "Midterm", "Finals"], ["Prelim", "Midterm", "Semi-final", "Finals"]];
export const termsOf = (cls) => (cls?.periods?.length ? cls.periods : TERMS);
export const lastTerm = (cls) => termsOf(cls)[termsOf(cls).length - 1];
/** How much each period counts in the final grade, in percent. */
export function periodWeights(cls) {
  const ts = termsOf(cls);
  if (cls?.pw && ts.every((t) => cls.pw[t] !== undefined && cls.pw[t] !== null)) return cls.pw;
  if (ts.length === 2) return { [ts[0]]: cls?.midW ?? 50, [ts[1]]: 100 - (cls?.midW ?? 50) };
  const eq = Math.round((100 / ts.length) * 100) / 100;
  return Object.fromEntries(ts.map((t) => [t, eq]));
}

export function defaultComps(uid) {
  return [
    { id: uid(), name: "Quizzes", w: 30, items: [] },
    { id: uid(), name: "Activities & recitation", w: 30, items: [] },
    { id: uid(), name: "Major exam", w: 40, items: [] },
  ];
}

const has = (v) => v !== null && v !== undefined && v !== "";

/** Percentage for one part (quizzes, exams …), from the items that have a score. */
export function compPct(comp, sc) {
  let got = 0, max = 0;
  for (const it of comp.items) {
    const v = sc?.[it.id];
    if (has(v)) { got += +v; max += +it.max; }
  }
  return max ? (got / max) * 100 : null;
}

/** Weighted percentage for a term, over the parts that have scores. */
export function termPct(cls, term, sc) {
  const comps = cls.terms?.[term]?.comps || [];
  let sum = 0, w = 0;
  for (const cp of comps) {
    const p = compPct(cp, sc);
    if (p !== null) { sum += p * cp.w; w += +cp.w; }
  }
  return w ? sum / w : null;
}

export function transmute(cls, pct) {
  if (pct === null || pct === undefined || isNaN(pct)) return "—";
  const table = cls.trans?.length ? cls.trans : DEFAULT_TRANS;
  const p = Math.round(pct * 100) / 100;
  const row = [...table].sort((a, b) => b[0] - a[0]).find((t) => p >= t[0]);
  return row ? row[1] : table[table.length - 1][1];
}

/** Final grade: every period's percentage weighted together, then transmuted. Empty until all periods have scores. */
export function finalPct(cls, sc) {
  const w = periodWeights(cls);
  let sum = 0, tw = 0;
  for (const t of termsOf(cls)) {
    const p = termPct(cls, t, sc);
    if (p === null) return null;
    sum += p * (+w[t] || 0); tw += +w[t] || 0;
  }
  return tw ? sum / tw : null;
}

export const passing = (cls, pct) => pct !== null && pct >= (cls.pass ?? 75);

export function missingCount(cls, term, sc) {
  let n = 0;
  for (const cp of cls.terms?.[term]?.comps || []) for (const it of cp.items) if (!has(sc?.[it.id])) n++;
  return n;
}

export function attendanceOf(att, studentId) {
  const marks = att?.m?.[studentId] || {};
  const dates = att?.dates || [];
  const c = { P: 0, L: 0, A: 0, E: 0 };
  for (const d of dates) c[marks[d] || "P"]++;
  return { ...c, total: dates.length, absentPct: dates.length ? (c.A / dates.length) * 100 : 0 };
}

export function atRisk(cls, term, sc, attSummary) {
  const p = termPct(cls, term, sc);
  return (p !== null && !passing(cls, p)) || attSummary.absentPct > (cls.absLimit ?? 20);
}

/** What a student sees after the teacher publishes: their own scores, part percentages, grade and attendance. */
export function snapshot(cls, term, sc, att) {
  const comps = (cls.terms?.[term]?.comps || []).map((cp) => ({
    name: cp.name, w: cp.w, pct: compPct(cp, sc),
    items: cp.items.map((it) => ({ name: it.name, max: it.max, score: has(sc?.[it.id]) ? +sc[it.id] : null })),
  }));
  const pct = termPct(cls, term, sc);
  const out = { term, pct, grade: transmute(cls, pct), pass: cls.pass ?? 75, comps, attendance: att };
  if (term === lastTerm(cls)) {
    const fp = finalPct(cls, sc);
    out.final = { pct: fp, grade: transmute(cls, fp), weights: periodWeights(cls) };
  }
  return out;
}
