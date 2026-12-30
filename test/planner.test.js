// Run with: npm test
// These check the planner's thinking: reading NTU's page, finding timetables, and AU progress.
// ntu-page.html is part of NTU's real Class Schedule page for AY2026 Semester 2.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { readPage, readWeeks, readExams, readRules, readTitles, asFile, oldFile } = require('../tools/get-classes.js');

// Load the same files the page loads, in the same order.
const FILES = ['rules', 'degrees', 'classes', 'timetables', 'audit', 'sample', 'store', 'progress'];
const NAMES =
  'Classes, courseType, countAnswers, howToSettle, COURSE_TYPES, readCodes, weeksText, ALL_WEEKS, choicesOf, keepsFree, countAll, findBest, whyNone, measure, runNow, weeksIn, ' +
  'readRequirements, readCourseList, SAMPLE_COURSES, blankState, packState, unpackState, progress, estimateRows, canTake, DEGREES, DEGREE_CODES, checkEmail, checkPassword';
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
  assert.equal(type('Computer Engineering', 'SC4999'), 'bde');
  assert.equal(type('Not a listed degree', 'SC2001'), 'core?');
});

test("asks the student when NTU doesn't settle a type, and counts their answers", () => {
  const who = (types, degree = 'Computer Engineering') => ({ ...P.blankState(), about: { degree, year: 3, intake: 2024, join: 'In Year 1' }, types });
  const type = (code, state) => plain(P.courseType({ code }, state));
  assert.deepEqual(type('SC4018', who({})), { cat: 'mpe', sure: false });
  assert.deepEqual(type('SC4018', who({ SC4018: 'bde' })), { cat: 'bde', sure: true, said: true, likely: 'mpe' });
  assert.deepEqual(type('SC2001', who({ SC2001: 'bde' })), { cat: 'core', sure: true }); // NTU's lists win

  // The answers are saved with the profile, and anything odd is dropped.
  assert.deepEqual(plain(P.unpackState(P.packState(who({ SC4018: 'bde', SC3103: 'nonsense', '<b>': 'mpe' }))).types), { SC4018: 'bde' });
  assert.deepEqual(plain(P.unpackState({ v: 2 }).types), {}); // saved before types existed

  const rows = plain(P.countAnswers([who({ SC4018: 'mpe', SC2001: 'bde' }), who({ SC4018: 'mpe' }), who({ SC4018: 'bde' }), who({ SC4018: 'mpe' }, 'A degree of my own')]));
  assert.deepEqual(rows, [{ degree: 'Computer Engineering', code: 'SC4018', answers: { mpe: 2, bde: 1 }, total: 3 }]);
  assert.equal(P.howToSettle('Computer Engineering', 'SC4018', 'bde'), "In data/types.js, under 'Computer Engineering', move SC4018 from maybe to bde. Add a bde line first.");

  // A course settled as a BDE isn't added again by the daily check.
  const T = require('../tools/get-types.js');
  const lists = { core: new Set(['SC1004', 'SC2005', 'SC1006', 'SC2001', 'SC2002']), mpe: new Set(), ps: new Set(), bde: new Set(['SC4018']), ask: new Set(), maybe: new Set() };
  assert.equal(T.placeNew(lists, 'SC4018', {}), '');
});

test('has lists for every degree in the picker, with no course in two of them', () => {
  const names = P.DEGREES.map((d) => d.name);
  assert.deepEqual(plain(names.filter((n) => !P.COURSE_TYPES[n])), []);
  for (const [name, lists] of Object.entries(P.COURSE_TYPES)) {
    assert.ok(names.includes(name), name);
    const all = Object.values(lists).join(' ').split(' ');
    assert.equal(new Set(all).size, all.length, name);
    for (const code of all) assert.match(code, /^[A-Z][A-Z\d]\d{3}[\dA-Z]$/, name);
  }
});

test("updates a degree's course types when NTU does", () => {
  const T = require('../tools/get-types.js');
  const text = fs.readFileSync(__dirname + '/../data/types.js', 'utf8');
  assert.equal(T.saveTypes(text, T.loadTypes(text)), text); // saving changes nothing by itself
  assert.ok(P.DEGREES.every((d) => T.PROGRAMMES[d.name]));

  const page = (rows) => `<nav>SC9999 Core</nav><table>${rows.map((r) => `<tr>${r.split('|').map((c) => `<td><p>${c}</p></td>`).join('')}</tr>`).join('')}</table>`;
  const rows = ['SC1004|Linear Algebra|Core|4', 'SC2005|Operating Systems|Core|3', 'SC1006|Organisation|C|3', 'SC4001|Neural Networks|MPE|3', 'SC4002|Language|MPE|3', 'SC4003|Agents|Major PE|3', 'CC0006|Sustainability|CC|3'];
  const read = (list) => T.typesOn(T.rowsOfPage(page(list)));
  const before = read(rows),
    lists = () => ({ X: { core: new Set(['SC1004', 'SC2005', 'SC1006']), mpe: new Set(['SC4001', 'SC4002', 'SC4003']), ps: new Set(), ask: new Set(), maybe: new Set(['SC4050']) } });
  assert.equal(before.SC4003, 'mpe');
  assert.equal(before.SC9999, undefined);

  let x = lists();
  const after = read([...rows.slice(0, 5), 'SC4003|Agents|Core|3', rows[6], 'SC4060|New course|MPE|3', 'SC4050|Settled|MPE|3']);
  assert.deepEqual(T.applyTypes(before, after, x, ['X']).done, ['X: SC4003 changed from MPE to Core', 'X: SC4050 is MPE', 'X: SC4060 is MPE']);
  assert.ok(x.X.core.has('SC4003') && !x.X.mpe.has('SC4003') && x.X.mpe.has('SC4060') && !x.X.maybe.size);

  // A page that doesn't match the lists is only reported, and so is one where everything moved.
  x = lists();
  x.X.mpe = new Set();
  assert.equal(T.applyTypes(before, { ...before, SC4060: 'mpe' }, x, ['X']).done.length, 0);
  x = lists();
  const shuffled = Object.fromEntries(Object.keys(before).map((c) => [c, before[c] === 'core' ? 'mpe' : 'core']));
  assert.equal(T.applyTypes(before, shuffled, x, ['X']).done.length, 0);

  // NTU's schedule adds a course to a degree
  const big = { core: new Set(['SC1004', 'SC2005', 'SC1006', 'SC2001', 'SC2002']), mpe: new Set(), ps: new Set(), ask: new Set(), maybe: new Set() };
  assert.equal(T.placeNew(big, 'SC4060', {}), 'maybe');
  assert.equal(T.placeNew(big, 'SC2009', { SC2005: 'operating systems', SC2009: 'operating systems' }), 'core');
  for (const code of ['AB1201', 'CC0020', 'SC6001', 'SC2001']) assert.equal(T.placeNew(big, code, {}), '');
});

test('follows who NTU opens a course to', () => {
  // Laid out like NTU's Content of Courses page, with real rules from AY2026 Semester 2.
  const course = (code, au, lines) =>
    `<TR><TD WIDTH="100"><B><FONT COLOR=#0000FF>${code}</FONT></B></TD><TD>NAME</TD><TD>${au}</TD><TD>CSC(CE)</TD></TR>` +
    lines.map((l) => `<TR>${l.split('|').map((c) => `<TD><B>${c}</B></TD>`).join('')}</TR>`).join('');
  const html = `<table><TR><TD>COURSE CODE</TD><TD>TITLE</TD></TR>${[
    course('AB1201', '3.0', ['Mutually exclusive with:|BU5201, BU8201, HE3013', 'Not available to Programme:|ADM, CE, CEE 1, ME(DES), ME(NULL)', 'This is a first course in finance.']),
    course('SC2079', '4.0 AU', ['Prerequisite:|SC2001 &amp; SC2006', 'Not available to Programme:|BCG(2024-onwards), CSC(2024-onwards)', 'Not available to all Programme with:|Yr1']),
    course('MA4819', '3.0', ['Not available to all Programme with:|Yr1, Yr2', 'Not available as BDE/UE to Programme:|ME(2011-2020)(Non Direct Entry), ME(2011-2021)(Direct Entry)', 'Not available as PE to Programme:|ME(DES), ME(IMS)']),
    course('BC2408', '4.0', ['Mutually exclusive with:|BC2409', 'Not available to all Programme with:|(Admyr 2021-onwards)', 'Not offered as Broadening and Deepening Elective']),
    course('HE5091', '3.0', ['Not available as BDE/UE to Programme:|ECON, MAEC', 'Not available as PE to Programme:|ECON, MAEC']),
    course('BC2409', '3.0', ['Mutually exclusive with:|BC2408', 'Not available to all Programme with:|(Admyr 2011-2020)']),
    course('MA2007', '3.0', ['Not available to Programme:|ME(2015-onwards), ME(DES)(2012-onwards)(Non Direct Entry), ME(IMS), ME(RMS)']),
    course('SC4003', '3.0', ['Not available to Programme:|EEE, ME 1, ME(DES), ME(IDMS), ME(IMS), ME(NULL), ME(RMS)']),
    course('CV2011', '3.0', ['Grade Type:|Pass/Fail', 'Not available as Core to Programme:|ENE(2023-onwards)(Non Direct Entry)']),
    course('SC3000', '3.0', ['Prerequisite:|SC1007 OR', '|AB1202', 'Not offered as Unrestricted Elective', 'Not available to all Programme with:|']),
  ].join('')}</table>`;
  const rules = readRules(html);
  assert.deepEqual(rules.AB1201, { not: 'BU5201, BU8201, HE3013', no: 'ADM, CE, CEE 1, ME(DES), ME(NULL)' });
  assert.equal(rules.BC2408.ue, 1);
  assert.deepEqual(rules.CV2011, { pf: 1, core: 'ENE(2023-onwards)(Non Direct Entry)' });
  assert.deepEqual(readTitles(html).find((c) => c[0] === 'SC2079'), ['SC2079', 'Name', 4]);
  assert.equal(rules.SC3000, undefined); // older intakes only, so there is nothing to say

  const list = Object.keys({ ...rules, SC3000: 1 }).map((code) => [code, 'Name', 3, 1, [], '', [], []]);
  list.push(['MH1810', 'Mathematics 1', 3, 0, [], '', [], []]);
  const noTimes = [['CC0002', 'Navigating the Digital World', 2]];
  const file = asFile({ semester: 'AY2026 Semester 2', checked: '', exams: null, rules, noTimes, courses: list });
  assert.deepEqual(plain(oldFile(file).noTimes), noTimes);
  assert.deepEqual(plain(oldFile(file).rules), rules); // what was saved can be read back
  const { Classes } = P;
  Classes.read(vm.runInNewContext(file + ';NTU_CLASSES'));
  const student = (degree, year = 1, intake = 2026, join = 'In Year 1') => ({ ...P.blankState(), about: { degree, year, intake, join } });
  const why = (code, who) => P.canTake(Classes.get(code), who).why,
    type = (code, who) => plain(P.courseType(Classes.get(code), who));

  assert.equal(why('AB1201', student('Computer Engineering')), "NTU doesn't open this to your degree");
  assert.equal(why('AB1201', student('Accountancy')), '');
  assert.equal(type('AB1201', student('Accountancy')).cat, 'core');
  assert.equal(why('AB1201', student('Civil Engineering', 1)), "NTU doesn't open this to your degree");
  assert.equal(why('AB1201', student('Civil Engineering', 2)), '');
  assert.equal(why('AB1201', student('Mechanical Engineering', 2)), "NTU doesn't open this to every specialisation in your degree");
  assert.equal(why('MA2007', student('Mechanical Engineering', 2)), "NTU doesn't open this to every specialisation in your degree");
  assert.equal(why('SC4003', student('Mechanical Engineering', 2)), "NTU doesn't open this to your degree");
  assert.equal(why('SC2079', student('Computer Science', 3, 2024)), "NTU doesn't open this to your degree");
  assert.equal(why('SC2079', student('Computer Science', 4, 2023)), '');
  assert.equal(why('SC2079', student('Computer Engineering', 1)), "NTU doesn't open this to Year 1");
  assert.equal(why('BC2408', student('Business', 2, 2025)), "NTU doesn't open this to your intake. Take BC2409 instead");
  assert.equal(Classes.get('BC2408').bde, false);
  assert.equal(why('MH1810', student('History', 2)), "NTU doesn't offer this as a BDE, so ask your school first");
  assert.equal(type('MA4819', student('Mechanical Engineering', 4, 2023)).sure, false); // only some streams
  assert.equal(type('HE5091', student('Economics', 3, 2024)).sure, false);
  assert.ok(Classes.noTimes.has('CC0002'));
  assert.equal(P.canTake(Classes.get('AB1201'), { ...student('Accountancy'), taken: [{ code: 'BU5201', au: 3, cat: 'bde' }] }).ok, false);

  // Every degree has its code, and a file saved before the rules existed still works.
  assert.ok(P.DEGREES.every((d) => P.DEGREE_CODES[d.name]));
  Classes.read({ semester: '', checked: '', courses: list });
  assert.equal(why('AB1201', student('Computer Engineering')), '');
  Classes.read({ ...page, checked: '2026-12-27' });
});

test("adds what NTU lists for each degree, but not the courses it lists for everyone", () => {
  const T = require('../tools/get-types.js');
  const degrees = T.loadTypes(fs.readFileSync(__dirname + '/../data/types.js', 'utf8'));
  const programmes = 'CHIN ELH HIST PHIL LMS ECON PSY SOC PPGA CS SPPE'.split(' ');
  const listed = Object.fromEntries(programmes.map((p) => [p, { HR9: [2], HZ3014: [2, 3] }]));
  listed['EESS(ECO)'] = { XY4001: [3], XY1001: [1], XY6001: [4] };
  const added = T.addListed(listed, degrees, {}, true).map((x) => x.join(' '));
  assert.deepEqual(added, [
    'Environmental Earth Systems Science XY4001 maybe',
    'Environmental Earth Systems Science (Ecology) XY4001 maybe',
  ]);
  assert.deepEqual(T.addListed({ CE: { XY4001: [3] } }, degrees, {}, false), []); // only when every list was read
});

test('fills gaps from a page only when the list already agrees with it, and tidies names', () => {
  const T = require('../tools/get-types.js');
  const lists = () => ({ Philosophy: { core: new Set(['HY1001', 'HY2002', 'HY2003']), mpe: new Set(['HY3004', 'HY3022', 'HY4038']), ps: new Set(), ask: new Set(), maybe: new Set(['HL2024']) } });
  const page = { HY1001: 'core', HY2002: 'core', HY2003: 'core', HY3004: 'mpe', HY3022: 'mpe', HY4038: 'mpe', HY4007: 'mpe', HL2024: 'mpe', HY4000: 'mpe', HY2028: 'bde', CC0001: 'core' };
  let now = lists();
  assert.equal(T.fillGaps(page, now, ['Philosophy']).length, 2);
  assert.deepEqual([...now.Philosophy.mpe].sort(), ['HL2024', 'HY3004', 'HY3022', 'HY4007', 'HY4038']);
  assert.equal(T.fillGaps(page, now, ['Philosophy']).length, 0); // nothing more the next day
  now = lists();
  assert.equal(T.fillGaps({ ...page, HY3004: 'core', HY3022: 'core' }, now, ['Philosophy']).length, 0); // the page was misread

  const names = {
    'INTRODUCTION TO EEE DESIGN & PROJECT': 'Introduction to EEE Design & Project',
    'NATURAL LANGUAGE PROCESSING, LLMS, & APPLICATIONS': 'Natural Language Processing, LLMs, & Applications',
    'AI/ML TO ENGINEERING APPLICATIONS': 'AI/ML to Engineering Applications',
    'LEADERSHIP IN THE 21ST CENTURY': 'Leadership in the 21st Century',
    'WORLD WAR III: A HISTORY?': 'World War III: A History?',
    'BIOENGINEERING LAB 2B': 'Bioengineering Lab 2B',
    'SPECIALISED JOURNALISM:BUSINESS & ECONOMICS': 'Specialised Journalism: Business & Economics',
    "WOMEN'S HEALTH IN THE ARTS": "Women's Health in the Arts",
  };
  for (const [ntu, ours] of Object.entries(names)) assert.equal(require('../js/classes.js').tidyName(ntu), ours);
});
