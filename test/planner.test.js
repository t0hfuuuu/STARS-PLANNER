// Run with: npm test
// These check the planner's thinking: reading NTU's page, finding timetables, and AU progress.
// ntu-page.html is part of NTU's real Class Schedule page for AY2026 Semester 2.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { readPage, readWeeks, readExams, asFile } = require('../tools/get-classes.js');

// Load the same files the page loads, in the same order.
const FILES = ['rules', 'degrees', 'classes', 'timetables', 'audit', 'sample', 'store', 'progress'];
const NAMES =
  'Classes, courseType, COURSE_TYPES, readCodes, weeksText, ALL_WEEKS, choicesOf, keepsFree, countAll, findBest, whyNone, measure, runNow, weeksIn, ' +
  'readRequirements, readCourseList, SAMPLE_COURSES, blankState, packState, unpackState, progress, estimateRows, canTake, DEGREES, checkEmail, checkPassword';
const code = [...FILES.map((f) => '/../js/' + f + '.js'), '/../data/types.js'].map((f) => fs.readFileSync(__dirname + f, 'utf8')).join('\n');
const P = vm.runInNewContext(code + `\n;({ ${NAMES} })`, { console });
const plain = (x) => JSON.parse(JSON.stringify(x));

const page = readPage(fs.readFileSync(__dirname + '/ntu-page.html', 'latin1'));
P.Classes.read({ ...page, checked: '2026-12-27' });
const courses = page.courses.map((c) => P.Classes.get(c[0]));
const get = (code) => P.Classes.get(code);

// Counts timetables the slow way: marks every 10 minutes of every week and looks for double use.
function countSlowly(list) {
  const lists = list.map((c) => P.choicesOf(c));
  let count = 0;
  (function pick(i, chosen) {
    if (i < lists.length) return lists[i].forEach((c) => pick(i + 1, [...chosen, c]));
    const taken = new Set();
    for (const c of chosen) {
      const mine = new Set();
      for (const s of c.slots)
        for (let w = 1; w < 14; w++)
          if ((s.w >> w) & 1) for (let t = s.s; t < s.e; t += 10) mine.add([w, s.d, t].join());
      for (const k of mine) if (taken.has(k)) return;
      mine.forEach((k) => taken.add(k));
    }
    count++;
  })(0, []);
  return count;
}

test("reads NTU's class schedule page", () => {
  assert.equal(page.semester, 'AY2026 Semester 2');
  assert.deepEqual(plain(courses.map((c) => [c.code, c.name, c.au, c.idx.length])), [
    ['SC2001', 'Algorithm Design & Analysis', 3, 8],
    ['SC2002', 'Object Oriented Design & Programming', 3, 1],
    ['SC2005', 'Operating Systems', 3, 10],
    ['CC0006', 'Sustainability: Society, Economy & Environment', 3, 3],
    ['HW0288', 'Engineering Communication', 2, get('HW0288').idx.length],
    ['MH1403', 'Algorithms & Computing', 3, get('MH1403').idx.length],
    ['AAA18D', 'Life Drawing', 3, get('AAA18D').idx.length],
    ['BS3340', get('BS3340').name, 3, 1],
  ]);
  const first = get('SC2001').idx.find((x) => x.no === '10243');
  assert.deepEqual(plain(first.slots.map((s) => [s.kind, s.d, s.s, s.e, P.weeksText(s.w)])), [
    ['LEC', 1, 750, 800, 'every week'], ['LEC', 3, 870, 920, 'every week'], ['TUT', 3, 690, 740, 'weeks 2-13'], ['LAB', 0, 510, 620, 'odd weeks'],
  ]);
  assert.deepEqual(plain(get('SC2001').need.map((n) => n.map((c) => c.code))), [['MH1812', 'SC1007'], ['SC1007', 'SC1124']]);
  assert.equal(get('BS3340').idx[0].slots.length, 0); // held outside the teaching weeks
});

test('one lecture in ten rooms is one class, and online weeks are not on campus', () => {
  const [lecture, tutorial] = get('CC0006').idx[0].slots;
  assert.equal(get('CC0006').idx[0].slots.length, 2);
  assert.equal(P.weeksText(lecture.w), 'week 12');
  assert.equal(P.weeksText(tutorial.w), 'every week');
  assert.equal(P.weeksText(tutorial.c), 'weeks 1-9, 11-13');
});

// Rows copied from NTU's exam page. The last one has NTU's own typo in the year.
const examRow = (...cells) => '<tr align="yes" bgcolor=#99CCFF>\n' + cells.map((c) => `<td align=left width=10% valign=top>\n${c}\n</td>\n`).join('') + '</tr>\n';
const examPage =
  '<table><tr><td>The Exam information shown may be subject to changes.</td></tr></table><table>' +
  examRow('Date', 'Day', 'Time', 'Course', 'Course Title', 'Duration') +
  examRow('27 April 2027', 'Tuesday  ', '9.00 am', 'SC2001', 'ALGORITHM DESIGN & ANALYSIS', '2 hr') +
  examRow('27 April 2027', 'Tuesday  ', '1.00 pm', 'SC1004', 'LINEAR ALGEBRA FOR COMPUTING', '2 hr') +
  examRow('27 April 2027', 'Tuesday  ', '2.30 pm', 'SC3000', 'ARTIFICIAL INTELLIGENCE', '2 hr 30 min') +
  examRow('28 April 2027', 'Wednesday  ', '5.00 pm', 'SC4012', 'SOFTWARE SECURITY', '2 hr') +
  examRow('30 April 2027', 'Friday  ', '2.30 pm', 'BF3218+', 'FINANCIAL MODELLING', '1 hr 30 min', 'HALL A') + // how it looks once halls are out
  examRow('6 May 2026', 'Wednesday  ', '1.00 pm', 'AB1211', 'APPLIED BUSINESS MATHEMATICS', '2 hr') +
  '</table>';
const exams = readExams(examPage, 2027);

test("reads NTU's exam timetable, and corrects a wrong year", () => {
  assert.deepEqual(exams, {
    SC2001: ['2027-04-27', 540, 120], SC1004: ['2027-04-27', 780, 120], SC3000: ['2027-04-27', 870, 150],
    SC4012: ['2027-04-28', 1020, 120], BF3218: ['2027-04-30', 870, 90], AB1211: ['2027-05-06', 780, 120, 1],
  });
});

test('finds exams at the same time, on the same day and a day apart', () => {
  P.Classes.read({ ...page, exams, checked: '2026-12-27' });
  const found = plain(P.Classes.examsFor(['AB1211', 'SC4012', 'SC3000', 'SC1004', 'SC2001', 'CC0006']));
  assert.deepEqual(found.map((x) => [x.code, x.clash, x.sameDay, x.dayBefore]), [
    ['SC2001', [], ['SC1004', 'SC3000'], []],
    ['SC1004', ['SC3000'], ['SC2001'], []],
    ['SC3000', ['SC1004'], ['SC2001'], []],
    ['SC4012', [], [], ['SC2001', 'SC1004', 'SC3000']],
    ['AB1211', [], [], []],
  ]);
  P.Classes.read({ ...page, checked: '2026-12-27' }); // a file from before exams were added
  assert.equal(P.Classes.examsFor(['SC2001']).length, 0);
});

test('the saved file gives back what was read', () => {
  const box = {};
  vm.runInNewContext(asFile({ ...page, exams, checked: 'now' }), box);
  assert.deepEqual(plain(box.NTU_CLASSES.exams), exams);
  assert.deepEqual(plain(box.NTU_CLASSES.courses), plain(page.courses));
});

test('course codes can be typed in many ways', () => {
  assert.deepEqual(plain(P.readCodes('sc2001, SC 2005 cc0006/HW0288 sc2001')), ['SC2001', 'SC2005', 'CC0006', 'HW0288']);
  assert.deepEqual(plain(P.readCodes('AAA18D')), ['AAA18D']);
  assert.deepEqual(plain(P.readCodes('operating systems')), []);
  assert.equal(P.Classes.search('sc20')[0].code, 'SC2001');
  assert.equal(P.Classes.search('operating sys')[0].code, 'SC2005');
});

test('indexes with the same times count as one choice', () => {
  const choices = P.choicesOf(get('CC0006'));
  assert.equal(choices.length, 1);
  assert.deepEqual(plain(choices[0].nos), ['84001', '84002', '84003']);
  assert.deepEqual(plain(P.choicesOf(get('CC0006'), ['84001'])[0].nos), ['84002', '84003']);
});

test('finds exactly the timetables a slow count finds', () => {
  for (const list of [
    ['SC2001', 'SC2005'], ['SC2001', 'SC2005', 'CC0006'], ['SC2001', 'SC2002', 'SC2005', 'CC0006'], ['SC2001', 'SC2005', 'HW0288'],
  ].map((codes) => codes.map(get)).concat([P.SAMPLE_COURSES])) {
    const lists = list.map((c) => P.choicesOf(c)),
      total = countSlowly(list);
    assert.equal(P.runNow(P.countAll(lists)).total, total);
    for (const mode of ['pack', 'even']) {
      const best = P.runNow(P.findBest(lists, mode, 1e6));
      assert.equal(best.groups.reduce((n, g) => n + g.seen, 0), total, mode);
    }
  }
});

test('odd and even week labs can share a time', () => {
  const lab = (weeks) => ({ code: 'X' + weeks, idx: [{ no: '1', slots: [{ kind: 'LAB', d: 0, s: 510, e: 620, w: readWeeks(weeks), c: 0, v: '' }] }] });
  const count = (a, b) => P.runNow(P.countAll([P.choicesOf(lab(a)), P.choicesOf(lab(b))])).total;
  assert.equal(count('Wk1,3,5', 'Wk2,4,6'), 1);
  assert.equal(count('Wk1,3,5', 'Wk3'), 0);
});

test('blocked times: 360 sample timetables become 72', () => {
  const blocked = [{ d: 1, s: 900, e: 1080 }, { d: 4, s: 780, e: 840 }];
  const lists = P.SAMPLE_COURSES.map((c) => P.choicesOf(c)),
    free = lists.map((l) => l.filter((c) => P.keepsFree(c, blocked)));
  assert.equal(P.runNow(P.countAll(lists)).total, 360);
  assert.equal(P.runNow(P.countAll(free)).total, 72);
  const pack = P.runNow(P.findBest(free, 'pack')).groups[0].plans[0],
    even = P.runNow(P.findBest(free, 'even')).groups[0].plans[0];
  assert.equal(pack.days, 4);
  assert.equal(Math.round(even.busiest), 5);
  for (const s of pack.slots) assert.ok(!blocked.some((b) => b.d === s.d && b.s < s.e && s.s < b.e));
});

test('a class held once can be allowed inside a blocked time', () => {
  const [choice] = P.choicesOf(get('CC0006')),
    evening = [{ d: 2, s: 1080, e: 1260 }];
  assert.equal(P.keepsFree(choice, evening, false), false);
  assert.equal(P.keepsFree(choice, evening, true), true);
});

test('prerequisites, including "either of these" and "same semester"', () => {
  const taken = (...codes) => ({ ...P.blankState(), about: { degree: 'x', year: 1 }, taken: codes.map((code) => ({ code, name: '', au: 3, cat: 'core' })) });
  assert.equal(P.canTake(get('SC2001'), taken('SC1007', 'MH1812')).ok, true);
  assert.equal(P.canTake(get('SC2001'), taken('SC1007', 'SC1124')).ok, true);
  assert.equal(P.canTake(get('SC2001'), taken('SC1007')).why, 'Pass MH1812 first');
  assert.equal(P.canTake(get('MH1403'), taken('CH2107')).why, 'Take it with CB0494, or after');
  assert.equal(P.canTake(get('MH1403'), taken('CH2107'), ['CB0494']).why, 'Goes with CB0494');
  assert.equal(P.canTake(get('HW0288'), taken('CC0001')).why, 'Needs Year 3');
  assert.equal(P.canTake(get('SC2001'), taken('SC2001')).final, true);
});

test('reads the AU table and spots a row that does not add up', () => {
  const rows = P.readRequirements('Core Courses 64 11 15 0 38\nMajor Prescribed Electives\t18\t0\t0\t0\t18\nICC - Common Core^ 14 4 2 0 9\nTotal 136 23 19 0 94');
  assert.deepEqual(plain(rows.core), { n: 64, e: 11, r: 15, p: 0, sure: true });
  assert.equal(rows.cc.sure, false);
  assert.equal(rows.total.n, 136);
});

test('AU progress, with and without an audit', () => {
  const state = { ...P.blankState(), audit: { mode: 'audit', rows: { core: { n: 64, e: 11, r: 15, p: 0 } } }, now: [{ code: 'MH1812', name: '', au: 3, cat: 'core' }] };
  assert.deepEqual(plain(P.progress(state).total), { n: 64, done: 11, now: 15, left: 38 });
  const guess = { ...P.blankState(), audit: { mode: 'estimate', rows: P.estimateRows('Computer Science') }, exempt: [{ cat: 'bde', name: '', au: 6 }] };
  assert.equal(P.progress(guess).total.n, 135);
  assert.equal(P.progress(guess).total.done, 6);
});

test("every degree's AU adds up to a sensible total", () => {
  for (const d of P.DEGREES) if (d.au) assert.ok(d.au.reduce((a, b) => a + b, 0) >= 100, d.name);
  assert.equal(new Set(P.DEGREES.map((d) => d.name)).size, P.DEGREES.length);
});

test('saved data survives, and a damaged copy is refused', () => {
  const state = { ...P.blankState(), setUp: true, plan: { ...P.blankState().plan, courses: courses.map((c) => ({ ...c, cat: 'core', on: true })) } };
  assert.deepEqual(plain(P.unpackState(P.packState(state))), plain(state));
  const old = JSON.parse(P.packState(state)); // copies from before classes were written once each
  old.plan.courses = state.plan.courses.map((c) => ({ ...c, idx: c.idx.map((x) => [x.no, x.slots.map((s) => [s.kind, s.d, s.s, s.e, s.w, s.c, s.v])]) }));
  assert.deepEqual(plain(P.unpackState(old)), plain(state));
  for (const bad of ['', '{', 'null', '{"v":1}', '[]', '{"v":2,"plan":{"courses":[{"code":"X","au":1}]}}']) assert.equal(P.unpackState(bad), null, bad);
});

test('sign-up rules', () => {
  assert.equal(P.checkEmail('john@e.ntu.edu.sg'), '');
  for (const e of ['john@gmail.com', 'john@ntu.edu.sg', 'john@e.ntu.edu.sg.evil.com', 'a@b@e.ntu.edu.sg']) assert.notEqual(P.checkEmail(e), '', e);
  assert.equal(P.checkPassword('Abc12!'), '');
  for (const p of ['Ab1!x', 'abc12!', 'ABC12!', 'Abcde!', 'Abc123']) assert.notEqual(P.checkPassword(p), '', p);
});

test('a tampered profile is cleaned before anyone opens it', () => {
  const state = P.unpackState({
    v: 2,
    about: { degree: 'Physics', college: { a: 1 }, year: 'x', join: 5 },
    taken: [{ code: 'SC1003', name: { a: 1 }, au: 3, cat: 'nope' }, null, { code: 5, au: 3 }],
    audit: { mode: 'odd', rows: { core: null } },
  });
  assert.equal(state.about.college, '');
  assert.equal(state.about.year, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(state.taken)), [{ code: 'SC1003', name: '', au: 3, cat: 'core' }]);
  assert.equal(state.audit.mode, 'none');
  P.progress(state);
});

test('gives each course the type NTU lists for that degree', () => {
  const type = (degree, code) => {
    const { cat, sure } = P.courseType({ code }, { ...P.blankState(), about: { degree } });
    return cat + (sure ? '' : '?');
  };
  // The same course counts differently in different degrees.
  assert.equal(type('Computer Engineering', 'SC3000'), 'mpe');
  assert.equal(type('Data Science and Artificial Intelligence', 'SC3000'), 'core');
  assert.equal(type('Psychology', 'SC3000'), 'bde');
  assert.equal(type('Computer Engineering', 'SC4079'), 'core');
  assert.equal(type('Computer Science', 'SC4079'), 'mpe');
  assert.equal(type('Mechanical Engineering', 'MA2001'), 'core');
  // Double degrees and double majors take the Core of both sides.
  assert.equal(type('Computer Science and Economics', 'HE2001'), 'core');
  assert.equal(type('Computer Science', 'HE2001'), 'bde');
  assert.equal(type('English and History', 'HL1001'), 'core');
  assert.equal(type('English and History', 'HH1001'), 'core');
  assert.equal(type('Business (Finance and Accounting)', 'AC1104'), 'core');
  assert.equal(type('Business (Finance)', 'AC1104'), 'bde');
  // ICC is the same everywhere.
  for (const d of ['Robotics', 'Chinese', 'Accountancy', 'Not a listed degree']) assert.equal(type(d, 'CC0006'), 'cc');
  assert.equal(type('Civil Engineering', 'HW0288'), 'ps');
  assert.equal(type('Computer Engineering', 'LK5001'), 'bde');
  // The student chooses only when NTU's lists don't settle it.
  assert.equal(type('Computer Engineering', 'SC3103'), 'core?');
  assert.equal(type('Computer Engineering', 'SC4999'), 'mpe?');
  assert.equal(type('Not a listed degree', 'SC2001'), 'core?');
});

test('has lists for every degree in the picker, with no course in two of them', () => {
  const names = P.DEGREES.map((d) => d.name);
  assert.deepEqual(plain(names.filter((n) => !P.COURSE_TYPES[n])), ['Computing']); // NTU's schedule has no courses with times for it
  for (const [name, lists] of Object.entries(P.COURSE_TYPES)) {
    assert.ok(names.includes(name), name);
    const all = Object.values(lists).join(' ').split(' ');
    assert.equal(new Set(all).size, all.length, name);
    for (const code of all) assert.match(code, /^[A-Z][A-Z\d]\d{3}[\dA-Z]$/, name);
  }
});
