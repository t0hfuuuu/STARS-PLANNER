// NTU's semesters, so the site knows which one it is, which week it is, and which courses are finished.
// A semester is written as academic year and number: '2026-2' is AY2026-27 Semester 2, and 3 is the Special Term.

// The dates are in data/semesters.js. tools/get-calendar.js gets them from NTU every morning.
const CALENDAR = typeof NTU_CALENDAR === 'undefined' ? { terms: {}, holidays: {} } : NTU_CALENDAR;
const TERMS = CALENDAR.terms;

// Days are counted as whole numbers, in Singapore time.
const dayOf = (date) => Math.floor(Date.parse(date) / 864e5);
const today = () => Math.floor((Date.now() + 288e5) / 864e5);
const dayText = (day) => new Date(day * 864e5).toLocaleDateString('en-SG', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');

const iso = (day) => new Date(day * 864e5).toISOString().slice(0, 10);

const isTerm = (id) => /^20\d\d-[123]$/.test(id);
const yearText = (year) => 'AY' + year + '-' + String((Number(year) + 1) % 100).padStart(2, '0');
const shortTerm = (id) => (id.slice(5) === '3' ? 'Special Term' : 'Semester ' + id.slice(5));
const termText = (id) => yearText(id.slice(0, 4)) + ' ' + shortTerm(id);
// NTU's class list says 'AY2026 Semester 2'
const ntuTermText = (text) => String(text || '').replace(/^AY(\d{4}) /, (_, year) => yearText(year) + ' ');

const datesOf = (id) => TERMS[id] && { start: dayOf(TERMS[id].start), recess: dayOf(TERMS[id].recess), exams: dayOf(TERMS[id].exams), end: dayOf(TERMS[id].end) };

// The semester it is today. The holidays count as the semester they lead to.
function currentTerm(day = today()) {
  const next = Object.keys(TERMS).sort().find((id) => day <= datesOf(id).end);
  if (next && day > datesOf(next).start - 120) return next;
  const date = new Date(day * 864e5), // outside the dates NTU has put out
    year = date.getUTCFullYear(),
    md = (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  return md > 1207 ? year + '-2' : md > 510 ? year + '-1' : year - 1 + '-2';
}

// 'Starts Mon 11 Jan, in 10 days', 'Week 5', 'Recess week' and so on. Empty when there are no dates for it.
function termStatus(id, day = today()) {
  if (id < currentTerm(day)) return 'Finished';
  const t = datesOf(id);
  if (!t) return '';
  if (day < t.start) return 'Starts ' + dayText(t.start);
  if (day >= t.exams) return 'Revision and exams until ' + dayText(t.end);
  if (day >= t.recess && day < t.recess + 7) return 'Recess week';
  return 'Week ' + (Math.floor((day - t.start) / 7) + (day < t.recess ? 1 : 0));
}

// What is happening at NTU today, for the top of the home page.
function todayAtNTU(day = today()) {
  const id = currentTerm(day),
    t = datesOf(id);
  if (!t) return termText(id);
  if (day < t.start) return `${id.endsWith('1') ? 'Summer' : 'Winter'} break, ${t.start - day} ${t.start - day === 1 ? 'day' : 'days'} left`;
  const status = termStatus(id, day),
    now = status === 'Recess week' ? 'Recess week, back ' + dayText(t.recess + 7) : /^Week/.test(status) ? `${shortTerm(id)}, ${status}` : status;
  // A public holiday today, or later this week
  const week = [0, 1, 2, 3, 4, 5, 6].map((n) => day + n).filter((d) => CALENDAR.holidays[iso(d)] && !/^(Sat|Sun)/.test(dayText(d)))[0];
  if (!week) return now;
  const name = CALENDAR.holidays[iso(week)];
  return week === day ? `${name} today. ${now}` : `${now}. ${name} on ${dayText(week)}`;
}

// Add/drop opens on the last working day before classes start and closes on the Friday of Week 2.
// NTU's schools list these dates for each semester, and they have followed this since 2024.
function addDrop(id, day = today()) {
  const t = datesOf(id);
  if (!t) return null;
  let open = t.start - 1;
  while (/^(Sat|Sun)/.test(dayText(open)) || CALENDAR.holidays[iso(open)]) open--;
  const close = t.start + 11,
    left = close - day + 1;
  const text =
    day < open
      ? `Add/drop opens ${dayText(open)}`
      : day > close
        ? 'Add/drop is over'
        : left === 1
          ? 'Last day of add/drop'
          : `Add/drop, ${left} days left`;
  return { open, close, text, over: day > close, near: day >= open - 14 && day <= close };
}

// Every semester from the student's first one until now
function termsFor(about, day = today()) {
  const last = currentTerm(day),
    list = [];
  for (let year = (about && about.intake) || Number(last.slice(0, 4)) - 4; year <= Number(last.slice(0, 4)); year++)
    for (const n of [1, 2, 3]) if (year + '-' + n <= last) list.push(year + '-' + n);
  return list;
}
const studyYear = (about, id) => (about ? Number(id.slice(0, 4)) - about.intake + (/^Direct/.test(about.join || '') ? 2 : 1) : 0);
const yearAndTerm = (about, id) => (studyYear(about, id) > 0 ? `Year ${studyYear(about, id)} ${shortTerm(id)}` : shortTerm(id));

// Gives a semester to courses saved before the site kept track of them, when there's only one it could be.
function sortTerms(state, day = today()) {
  const now = currentTerm(day),
    past = state.about ? termsFor(state.about, day).filter((id) => id < now && !id.endsWith('-3')) : [];
  const give = (list, term) => (term && list.some((c) => !c.term) ? list.map((c) => (c.term ? c : { ...c, term })) : list);
  return { ...state, now: give(state.now, now), taken: give(state.taken, past.length === 1 ? past[0] : '') };
}

// Courses marked as being taken, from a semester that is over
const finishedCourses = (state, day = today()) => state.now.filter((c) => c.term && c.term < currentTerm(day));

// The student says they passed those, so they count as done. A new academic year also moves them up a year.
function passFinished(state, day = today()) {
  const over = finishedCourses(state, day),
    codes = new Set(over.map((c) => c.code)),
    term = over.map((c) => c.term).sort().pop();
  if (!term) return {};
  const change = { taken: [...state.taken.filter((c) => !codes.has(c.code)), ...over], now: state.now.filter((c) => !codes.has(c.code)) };
  const { audit, about } = state,
    ended = TERMS[term] ? datesOf(term).end : 0;
  // A degree audit from before the results still shows these AU as registered. A newer one is left alone.
  if (audit.mode === 'audit' && !(audit.updated && dayOf(audit.updated) > ended))
    change.audit = {
      ...audit,
      rows: Object.fromEntries(
        Object.entries(audit.rows).map(([k, row]) => {
          const au = sumAU(over.filter((c) => k === 'total' || c.cat === k)),
            fromR = Math.min(au, Number(row.r) || 0),
            fromP = Math.min(au - fromR, Number(row.p) || 0);
          return [k, au ? { ...row, r: (Number(row.r) || 0) - fromR, p: (Number(row.p) || 0) - fromP, e: (Number(row.e) || 0) + fromR + fromP } : row];
        }),
      ),
    };
  const year = about && Math.min(5, studyYear(about, currentTerm(day)));
  if (about && currentTerm(day).slice(0, 4) > term.slice(0, 4) && year > about.year) change.about = { ...about, year };
  return change;
}

if (typeof module !== 'undefined') module.exports = { addDrop, currentTerm, termStatus, termText };
