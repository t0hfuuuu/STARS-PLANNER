// AU progress, and whether a student can take a course.

const sumAU = (list) => list.reduce((total, c) => total + (Number(c.au) || 0), 0);

// One row per category: n = needed, done, now = this semester, left.
function progress(state) {
  const { audit, taken, now, exempt } = state,
    real = audit.mode === 'audit';
  const rows = CATEGORIES.map((cat) => {
    const row = audit.rows[cat.k] || {},
      inThis = (list) => sumAU(list.filter((c) => c.cat === cat.k));
    const n = Number(row.n) || 0;
    const done = real ? Number(row.e) || 0 : inThis(taken) + inThis(exempt);
    const current = real ? (Number(row.r) || 0) + (Number(row.p) || 0) : inThis(now);
    return { ...cat, n, done, now: current, left: Math.max(0, n - done - current) };
  });
  const add = (list) => ({
    n: sum(list, 'n'),
    done: sum(list, 'done'),
    now: sum(list, 'now'),
    left: sum(list, 'left'),
  });
  return { rows, icc: { k: 'icc', name: 'ICC', color: '#1d5fb0', ...add(rows.filter((r) => r.icc)) }, total: add(rows) };
}
const sum = (list, key) => list.reduce((total, x) => total + x[key], 0);

// AU rows from NTU's website for a degree, used until the student adds an audit.
function estimateRows(degreeName) {
  const degree = DEGREES.find((d) => d.name === degreeName);
  if (!degree || !degree.au) return null;
  const [core, mpe, icc, ps, bde] = degree.au;
  const row = (n) => ({ n, e: 0, r: 0, p: 0 });
  return { core: row(core), mpe: row(mpe), cc: row(icc - 3), csl: row(3), ps: row(ps), bde: row(bde) };
}

// Does this student fall under one of the degrees NTU names, such as 'CSC(2024-onwards), CEE 1, ME(DES)'?
// Brackets hold a stream, an intake or how the student joined, and a number after a space is the year of study.
// Answers 'yes', 'some' (only some streams of the degree, and we don't know the student's) or ''.
function named(text, about) {
  if (!text || !about) return '';
  const mine = (DEGREE_CODES[about.degree] || '').split(' ').map((c) => c.match(/^([A-Z]+)(?:\((.+)\))?$/)).filter(Boolean);
  let some = '';
  for (const entry of String(text).split(/,\s*/)) {
    const [, code, brackets, year] = entry.match(/^([A-Z]+)((?:\([^()]*\))*)(?: (\d))?$/) || [];
    const degree = mine.find((m) => m[1] === code);
    if (!degree || (year && Number(year) !== about.year)) continue;
    const parts = (brackets.match(/[^()]+/g) || []).filter((part) => part !== 'NULL');
    if (!parts.every((part) => isStream(part) || inGroup(part, about))) continue;
    const stream = parts.find(isStream);
    if (stream && degree[2] && stream !== degree[2]) continue;
    if ((!stream || degree[2]) && degree === mine[0]) return 'yes';
    some = 'some';
  }
  return some;
}
const isStream = (part) => !/^\d{4}-|Direct Entry$/.test(part);
// '2011-2020', '2024-onwards', 'Direct Entry' or 'Non Direct Entry'
function inGroup(part, { intake, join }) {
  if (/Direct Entry$/.test(part)) return /^Non/.test(part) !== /^Direct/.test(join || '');
  const [from, to] = part.split('-');
  return intake >= Number(from) && (to === 'onwards' || intake <= Number(to));
}

// 'Yr1, (Admyr 2026-onwards)' closes a course to Year 1 and to those intakes, whatever their degree.
function closedYears(text, about) {
  if (!text || !about) return '';
  for (const entry of String(text).split(/,\s*/)) {
    const year = entry.match(/^Yr(\d)$/),
      intake = entry.match(/^\(Admyr (\d{4}-\w+)\)(?:-(.+))?$/);
    if (year && Number(year[1]) === about.year) return "NTU doesn't open this to Year " + year[1];
    if (intake && inGroup(intake[1], about) && (!intake[2] || inGroup(intake[2], about))) return "NTU doesn't open this to your intake";
  }
  return '';
}

// Why NTU won't let this student take the course, whatever type it is.
function closedTo(course, state) {
  const about = state.about,
    rules = course.rules || {},
    degree = named(rules.no, about);
  if (degree === 'yes') return { why: "NTU doesn't open this to your degree" };
  const years = closedYears(rules.years, about);
  if (years) return { why: years };
  return degree ? { some: true, why: "NTU doesn't open this to every specialisation in your degree" } : null;
}

// Is this course Core, MPE, BDE or part of ICC for this student? The answer depends on the degree.
// "sure" means it comes from NTU's lists in data/types.js. When it's false, the student can change it.
function courseType(course, state) {
  const type = typeInLists(course, state),
    rules = course.rules || {};
  // NTU can also say that a degree can't count a course as an MPE or a BDE.
  const noMpe = type.cat === 'mpe' && named(rules.mpe, state.about),
    noBde = named(rules.bde, state.about);
  if (noMpe === 'yes' && !noBde) return { cat: 'bde', sure: true };
  if (noMpe || (type.cat === 'bde' && noBde)) return { ...type, sure: false };
  return type;
}
function typeInLists(course, state) {
  const { code } = course,
    degree = state.about && state.about.degree,
    lists = COURSE_TYPES[degree],
    guess = guessCategory(code),
    has = (list) => Boolean(list) && list.split(' ').includes(code);
  if (guess === 'cc' || guess === 'csl') return { cat: guess, sure: true }; // the same for every degree
  if (lists) {
    for (const cat of ['core', 'mpe', 'ps']) if (has(lists[cat])) return { cat, sure: true };
    if (has(lists.ask)) return { cat: 'core', sure: false };
    if (has(lists.maybe)) return { cat: 'mpe', sure: false };
    if (PS_COURSE.test(code)) return { cat: 'ps', sure: true };
    // A new course in a subject this degree takes electives from may be an MPE NTU hasn't listed yet.
    const subject = code.slice(0, 2),
      inSubject = (lists.mpe || '').split(' ').filter((c) => c.startsWith(subject)).length;
    if (/^..[34]/.test(code) && inSubject >= 5) return { cat: 'mpe', sure: false };
    return { cat: 'bde', sure: true };
  }
  const known = (KNOWN_COURSES[code] || [])[2];
  if (!degree && known) return { cat: known, sure: false };
  if (guess === 'ps' || guess === 'bde') return { cat: guess, sure: false };
  // NTU marks courses anyone can take as an elective. One of those is a BDE,
  // unless the student already takes major courses with the same two letters.
  const mine = [...state.taken, ...state.now].some((c) => c.code.slice(0, 2) === code.slice(0, 2) && ['core', 'mpe'].includes(c.cat));
  return { cat: course.bde && !mine ? 'bde' : guess, sure: false };
}

// Can the student take this course next semester?
// Courses being taken now count as passed, because STARS can open before results come out.
function canTake(course, state, chosen = []) {
  const done = new Set([...state.taken, ...state.now].map((c) => c.code));
  if (state.taken.some((c) => c.code === course.code)) return { ok: false, final: true, why: 'You have passed this' };
  if (state.now.some((c) => c.code === course.code)) return { ok: false, final: true, why: 'You are taking this now' };
  const overlap = (course.not || []).find((c) => done.has(c));
  if (overlap) return { ok: false, why: 'Overlaps with ' + overlap + ', which you have taken' };
  const closed = closedTo(course, state);
  if (closed && !closed.some) return { ok: false, why: closed.why };
  const type = courseType(course, state);
  if (type.sure && type.cat === 'bde' && course.bde === false && COURSE_TYPES[state.about && state.about.degree])
    return { ok: false, why: "NTU doesn't offer this as a BDE, so ask your school first" };
  const standing = (course.note || '').match(/Year\s*(\d)\s*(?:standing|and above)/i);
  if (standing && state.about && state.about.year < Number(standing[1])) return { ok: false, why: 'Needs Year ' + standing[1] };
  if (!course.need || !course.need.length) return { ok: true, why: closed ? closed.why : '' };
  // Without any courses entered we can't check, so just say what is needed.
  if (!done.size) return { ok: true, why: 'Needs ' + course.need.map(namesOf).slice(0, 2).join(', or ') };
  let closest = null;
  for (const choice of course.need) {
    const missing = choice.filter((c) => !done.has(c.code));
    if (!missing.length) {
      const pending = choice.filter((c) => state.now.some((n) => n.code === c.code));
      return { ok: true, why: pending.length ? 'You are taking ' + namesOf(pending) + ' now' : 'You have ' + namesOf(choice) };
    }
    if (missing.every((c) => c.together)) {
      const withIt = missing.every((c) => chosen.includes(c.code));
      const why = (withIt ? 'Goes with ' : 'Take it with ') + namesOf(missing) + (withIt ? '' : ', or after');
      if (!closest || !closest.ok || withIt) closest = { ok: true, why };
    } else if (!closest || (!closest.ok && missing.length < closest.count))
      closest = { ok: false, count: missing.length, why: 'Pass ' + namesOf(missing) + ' first' };
  }
  return { ok: closest.ok, why: closest.why };
}
const namesOf = (list) => {
  const codes = list.map((c) => c.code);
  return codes.length < 2 ? codes.join('') : codes.slice(0, -1).join(', ') + ' and ' + codes[codes.length - 1];
};

if (typeof module !== 'undefined') module.exports = { progress, estimateRows, courseType, canTake, sumAU };
