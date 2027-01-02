// Keeps everything the student has entered, and saves it after each change.
// Without an account it is saved in this browser. account.js adds saving online.

const SAVE_KEY = 'index-planner-2',
  OLD_KEY = 'index-planner-classes'; // no longer used

const blankState = () => ({
  v: 2,
  about: null, // { degree, college, year, intake, join }
  audit: { mode: 'none', rows: {}, updated: '' }, // mode: 'audit' (real numbers), 'estimate' or 'none'
  taken: [], // courses passed: { code, name, au, cat, term }. calendar.js explains term
  now: [], // courses registered this semester
  exempt: [], // { cat, name, au }
  types: {}, // course types the student confirmed because NTU's pages don't say: { SC4018: 'mpe' }
  setUp: false,
  plan: {
    semester: '',
    sample: false,
    courses: [], // courses in the planner, with a copy of their indexes
    blocked: [], // times to keep free: { d, s, e }
    skipOneOffs: false,
    mode: 'pack',
    full: {}, // index numbers marked as full, by course
    keep: {}, // indexes the student wants to keep, by course: { SC2001: '10249' }
    // For add/drop: the indexes the student has now, what to do with each course, courses to add,
    // the timetable they chose to move to, and the steps already done. aim is 'plan' to get back to the locked plan
    // or 'own' for their own changes, goalFor says which plan the goal was picked for, orig is the plan before it was replaced, and skip has planned courses they left out.
    moves: { semester: '', now: {}, how: {}, add: [], goal: null, goalFor: '', done: [], aim: 'plan', orig: null, skip: [], prefs: null },
    saved: null, // Plan 1: { got: { SC2001: '10211' }, when }
    backups: [null, null], // Plans 2 and 3, in the same form
  },
});

// Class times are saved as short lists to keep the saved copy small. Each class is written once,
// and an index just says which classes it has.
function packCourse(c) {
  const slots = [],
    seen = new Map();
  const idx = c.idx.map((x) => [
    x.no,
    x.slots.map((s) => {
      const short = [s.kind, s.d, s.s, s.e, s.w, s.c, s.v],
        key = short.join('|');
      if (!seen.has(key)) seen.set(key, slots.push(short) - 1);
      return seen.get(key);
    }),
  ]);
  return { ...c, slots, idx };
}
function unpackCourse({ slots, ...c }) {
  const open = ([kind, d, s, e, w, cc, v]) => ({ kind, d, s, e, w, c: cc, v });
  const all = (slots || []).map(open);
  // Copies saved before 27 December 2026 have the classes written out inside each index.
  return { ...c, idx: c.idx.map(([no, which]) => ({ no, slots: which.map((x) => (typeof x === 'number' ? all[x] : open(x))) })) };
}

function packState(state) {
  return JSON.stringify({ ...state, plan: { ...state.plan, courses: state.plan.courses.map(packCourse) } });
}

// { SC2001: '10249' }, with anything that isn't a course and a short text left out
const textMap = (x) =>
  Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(([k, v]) => /^[A-Z0-9]{6,7}$/.test(k) && typeof v === 'string' && v.length < 12).slice(0, 30));
const readMoves = (m) => ({
  semester: String((m && m.semester) || '').slice(0, 40),
  now: textMap(m && m.now),
  how: textMap(m && m.how),
  add: (m && Array.isArray(m.add) ? m.add : []).filter((c) => /^[A-Z0-9]{6,7}$/.test(c)).slice(0, 10),
  goal: m && m.goal ? textMap(m.goal) : null,
  goalFor: String((m && m.goalFor) || '').slice(0, 900),
  aim: m && ['own', 'fit'].includes(m.aim) ? m.aim : 'plan',
  // Blocked times and week type changed on the add/drop page. null means the same as in Plan.
  prefs: m && m.prefs && Array.isArray(m.prefs.blocked) ? { blocked: m.prefs.blocked.filter((b) => b && b.d >= 0 && b.d < 7 && b.s < b.e).slice(0, 30), mode: m.prefs.mode === 'even' ? 'even' : 'pack', skipOneOffs: m.prefs.skipOneOffs === true } : null,
  orig: m && m.orig ? textMap(m.orig) : null,
  skip: (m && Array.isArray(m.skip) ? m.skip : []).filter((c) => /^[A-Z0-9]{6,7}$/.test(c)).slice(0, 20),
  done: (m && Array.isArray(m.done) ? m.done : [])
    .filter((d) => d && ['move', 'swap', 'add', 'drop'].includes(d.type) && /^[A-Z0-9]{6,7}$/.test(d.code))
    .slice(-20)
    .map((d) => ({ type: d.type, code: d.code, from: String(d.from || '').slice(0, 12), to: String(d.to || '').slice(0, 12), how: String(d.how || '').slice(0, 12) })),
});

const savedPlan = (p) => (p && p.got && typeof p.got === 'object' ? p : null);
// Checks saved data before using it, so a damaged or edited copy can't break the page.
function unpackState(saved) {
  try {
    const raw = typeof saved === 'string' ? JSON.parse(saved) : saved;
    if (!raw || raw.v !== 2) return null;
    const clean = blankState(),
      isList = Array.isArray;
    const text = (x, most = 200) => (typeof x === 'string' ? x.slice(0, most) : '');
    const course = (c) => c && typeof c.code === 'string' && Number.isFinite(c.au);
    const plain = (c) => ({ code: text(c.code, 12), name: text(c.name), au: c.au, cat: category(c.cat).k });
    const dated = (c) => ({ ...plain(c), term: isTerm(c.term) ? c.term : '' });
    for (const key of ['taken', 'now']) if (isList(raw[key])) clean[key] = raw[key].filter(course).map(dated);
    if (isList(raw.exempt))
      clean.exempt = raw.exempt.filter((c) => c && Number.isFinite(c.au)).map((c) => ({ cat: category(c.cat).k, name: text(c.name), au: c.au }));
    if (raw.about && typeof raw.about.degree === 'string')
      clean.about = {
        degree: text(raw.about.degree, 100),
        college: text(raw.about.college),
        year: Number(raw.about.year) || 1,
        intake: Number(raw.about.intake) || new Date().getFullYear(),
        join: text(raw.about.join),
      };
    if (raw.audit && raw.audit.rows && typeof raw.audit.rows === 'object')
      clean.audit = {
        mode: ['audit', 'estimate'].includes(raw.audit.mode) ? raw.audit.mode : 'none',
        updated: text(raw.audit.updated, 40),
        rows: Object.fromEntries(Object.entries(raw.audit.rows).filter(([, row]) => row && typeof row === 'object')),
      };
    if (raw.types && typeof raw.types === 'object')
      clean.types = Object.fromEntries(
        Object.entries(raw.types).filter(([code, cat]) => /^[A-Z][A-Z0-9]{5,6}$/.test(code) && CATEGORIES.some((c) => c.k === cat)).slice(0, 300),
      );
    clean.setUp = raw.setUp === true;
    if (raw.plan && isList(raw.plan.courses))
      clean.plan = {
        ...clean.plan,
        ...raw.plan,
        blocked: isList(raw.plan.blocked) ? raw.plan.blocked.filter((b) => b.d >= 0 && b.d < 7 && b.s < b.e) : [],
        mode: raw.plan.mode === 'even' ? 'even' : 'pack',
        full: raw.plan.full || {},
        keep: textMap(raw.plan.keep),
        moves: readMoves(raw.plan.moves),
        courses: raw.plan.courses.filter(course).filter((c) => c.on !== false).map((c) => ({ ...unpackCourse(c), ...plain(c), on: true })),
        saved: savedPlan(raw.plan.saved),
        backups: [0, 1].map((i) => savedPlan(isList(raw.plan.backups) && raw.plan.backups[i])),
        semester: text(raw.plan.semester, 40),
      };
    return clean;
  } catch {
    return null;
  }
}

const disk = {
  read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key, text) {
    try {
      localStorage.setItem(key, text);
      return true;
    } catch {
      return false; // private window, or full
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};

const Store = {
  state: blankState(),
  listeners: new Set(),
  changes: 0,
  online: null, // account.js puts its save function here
  canSave: true,

  start() {
    this.state = sortTerms(unpackState(disk.read(SAVE_KEY)) || blankState());
    disk.remove(OLD_KEY);
  },
  tell() {
    this.changes++;
    this.listeners.forEach((f) => f());
  },
  set(change) {
    this.state = { ...this.state, ...(typeof change === 'function' ? change(this.state) : change) };
    if (this.online) this.online();
    else this.canSave = disk.write(SAVE_KEY, packState(this.state));
    this.tell();
  },
  setPlan(change) {
    this.set((s) => ({ plan: { ...s.plan, ...(typeof change === 'function' ? change(s.plan) : change) } }));
  },
  // Swaps in a whole saved copy, for example after logging in.
  open(state) {
    this.state = sortTerms(state || blankState());
    this.tell();
  },
  clearBrowser() {
    disk.remove(SAVE_KEY);
  },
};

if (typeof module !== 'undefined') module.exports = { blankState, packState, unpackState, packCourse, unpackCourse, Store };
