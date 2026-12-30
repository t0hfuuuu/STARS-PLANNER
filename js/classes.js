// NTU's classes for the coming semester. data/classes.js holds them all, and
// tools/get-classes.js gets a new copy from NTU's website every day.
//
// A class looks like { kind: 'TUT', d: 0, s: 570, e: 620, w: bits, c: bits, v: 'TR+3' }
//   d is the day (0 = Monday), s and e are minutes after midnight,
//   w holds the teaching weeks as bits (bit 3 on means week 3),
//   c is the same but only for weeks held on campus, so online classes have c = 0.

const ALL_WEEKS = (1 << 14) - 2;

// Week bits as words: 'every week', 'odd weeks', 'week 12', 'weeks 1-9, 11-13'.
function weeksText(bits) {
  if (bits === ALL_WEEKS) return 'every week';
  const list = [];
  for (let week = 1; week < 14; week++) if ((bits >> week) & 1) list.push(week);
  if (!list.length) return 'no weeks';
  if (list.length > 4 && list.every((w) => w % 2 === 1)) return 'odd weeks';
  if (list.length > 4 && list.every((w) => w % 2 === 0)) return 'even weeks';
  const runs = [];
  for (const w of list) {
    const last = runs[runs.length - 1];
    if (last && last[1] === w - 1) last[1] = w;
    else runs.push([w, w]);
  }
  return (list.length === 1 ? 'week ' : 'weeks ') + runs.map(([a, b]) => (a === b ? a : a + '-' + b)).join(', ');
}

// Course names on NTU's page are in capitals. This makes them easier to read.
function tidyName(name) {
  const small = /^(a|an|and|as|at|by|for|from|in|of|on|or|the|to|with)$/i;
  const keep = /^(AI|C|C\+\+|IT|I{1,3}[AB]?|IV|VI|3D|2D|UI|UX|IOT|VLSI|ASEAN|USA|UK|EU|DNA|RNA|NTU|R|SQL|HCI|AR|VR|ESG|GIS|CAD|MRI|NGO)$/;
  return name
    .trim()
    .split(/\s+/)
    .map((word, i) => {
      if (keep.test(word.replace(/[(),:;]/g, ''))) return word;
      if (i && small.test(word)) return word.toLowerCase();
      return word.toLowerCase().replace(/(^|[^a-z'’])([a-z])/g, (_, before, letter) => before + letter.toUpperCase());
    })
    .join(' ');
}

const Classes = {
  semester: '',
  checked: '', // when we last looked at NTU's page
  list: [], // { code, name, au } for every course
  raw: new Map(),
  exams: null, // exam dates by course code, or null if the file has none
  rules: {}, // who can't take a course, by course code
  lists: [], // lists of degrees the rules point to
  state: 'none', // 'none', 'loading', 'ready' or 'failed'

  read(data) {
    this.semester = data.semester;
    this.checked = data.checked;
    this.raw = new Map(data.courses.map((c) => [c[0], c]));
    this.exams = data.exams || null;
    this.rules = data.rules || {}; // who can take each course
    this.lists = data.lists || [];
    this.list = data.courses.map(([code, name, au]) => ({ code, name, au }));
    this.state = 'ready';
  },
  // The file is large, so it is only fetched when a page needs it.
  load(done) {
    if (this.state === 'ready' || this.state === 'loading') return;
    this.state = 'loading';
    const script = document.createElement('script');
    script.src = 'data/classes.js';
    script.onload = () => {
      if (typeof NTU_CLASSES === 'undefined') this.state = 'failed';
      else this.read(NTU_CLASSES);
      done();
    };
    script.onerror = () => {
      this.state = 'failed';
      script.remove();
      done();
    };
    document.head.append(script);
  },
  // One course with all its indexes, ready for the planner.
  get(code) {
    const c = this.raw.get(code);
    if (!c) return null;
    const [, name, au, bde, need, note, classes, idx] = c,
      rule = this.rules[code] || {},
      list = (n) => this.lists[n] || '';
    const slots = classes.map(([kind, d, s, e, w, cc, v]) => ({ kind, d, s, e, w, c: cc, v }));
    return {
      code,
      name,
      au,
      bde: Boolean(bde) && !rule.ue,
      need: need.map((choice) => choice.map(([other, together]) => ({ code: other, together: Boolean(together) }))),
      not: rule.not ? rule.not.split(/,\s*/) : [],
      rules: { no: list(rule.no), years: rule.years || '', bde: list(rule.bde), mpe: list(rule.mpe) },
      note,
      idx: idx.map(([no, which]) => ({ no, slots: which.map((i) => slots[i]) })),
    };
  },
  // The exams for these courses in date order, each with the exams it clashes with or sits close to.
  examsFor(codes) {
    const list = codes
      .filter((code) => this.exams && this.exams[code])
      .map((code) => {
        const [date, s, long, typo] = this.exams[code];
        return { code, date, s, e: s + long, day: Date.parse(date) / 864e5, typo: Boolean(typo) };
      })
      .sort((a, b) => a.day - b.day || a.s - b.s);
    return list.map((x) => {
      const others = list.filter((o) => o !== x),
        today = others.filter((o) => o.day === x.day),
        clash = today.filter((o) => o.s < x.e && x.s < o.e);
      const names = (exams) => exams.map((o) => o.code);
      return {
        ...x,
        clash: names(clash),
        sameDay: names(today.filter((o) => !clash.includes(o))),
        dayBefore: names(others.filter((o) => o.day === x.day - 1)),
      };
    });
  },
  // Codes that start with what was typed come first, then names that contain it.
  search(text, most = 8) {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    const rank = (c) => {
      const code = c.code.toLowerCase(),
        name = c.name.toLowerCase();
      if (code.startsWith(q.replace(/\s/g, ''))) return 0;
      if (name.startsWith(q)) return 1;
      return words.every((w) => name.includes(w) || code.includes(w)) ? 2 : 9;
    };
    return this.list
      .map((c) => [rank(c), c])
      .filter(([r]) => r < 9)
      .sort((a, b) => a[0] - b[0])
      .slice(0, most)
      .map(([, c]) => c);
  },
};

// 'sc2001, SC 2005 cc0006' becomes ['SC2001', 'SC2005', 'CC0006'].
const readCodes = (text) => [...new Set((text.toUpperCase().match(/\b[A-Z]{2}\s?\d{4}[A-Z]?\b|\b[A-Z][A-Z0-9]{5,6}\b/g) || []).map((c) => c.replace(/\s/g, '')).filter((c) => /\d/.test(c)))];

if (typeof module !== 'undefined') module.exports = { ALL_WEEKS, weeksText, tidyName, Classes, readCodes };
