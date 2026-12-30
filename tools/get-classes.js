// Gets every course, index and class time from NTU's public Class Schedule page, and every
// exam from its Exam Timetable page. Also gets who can take each course from its Content of
// Courses page. Saves them in data/classes.js for the planner to use.
//
// GitHub runs this once a day (see .github/workflows/classes.yml).
// To run it yourself: node tools/get-classes.js

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ALL_WEEKS, tidyName } = require('../js/classes.js');

const PAGE = 'https://wish.wis.ntu.edu.sg/webexe/owa/';
const FILE = path.join(__dirname, '../data/classes.js');
const PAUSE = 2000; // wait between searches, to go easy on NTU's server
const FEWEST = 300; // fewer courses than this means something went wrong

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

// ---- Reading NTU's page ----

const plainText = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
const cellsOf = (row) => [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => plainText(m[1]));

// 'Teaching Wk1-9,11-13' becomes bits, where bit 3 on means week 3. No weeks mentioned means every week.
function readWeeks(text) {
  const found = text.match(/Wk\s*(\d[\d,\-\s]*)/i);
  if (!found) return ALL_WEEKS;
  let bits = 0;
  for (const part of found[1].replace(/\s+/g, '').split(',')) {
    if (!part) continue;
    const [from, to] = part.split('-').map(Number);
    for (let week = from; week <= (to || from); week++) if (week > 0 && week < 14) bits |= 1 << week;
  }
  return bits || ALL_WEEKS;
}

// 'MH1812 & SC1007 OR SC1007 & SC1124' becomes [[MH1812, SC1007], [SC1007, SC1124]]:
// a list of choices, where every course inside one choice is needed.
function readPrerequisite(text) {
  return text
    .split(/\bOR\b/i)
    .map((choice) =>
      [...choice.matchAll(/\b([A-Z]{2}\d{4}[A-Z]?)\b\s*(\(\s*Co-?requisite\s*\))?/gi)].map((m) => [m[1].toUpperCase(), m[2] ? 1 : 0]),
    )
    .filter((choice) => choice.length);
}

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2));

// NTU lists one lecture once per room, and online weeks separately.
// Rows with the same day, time and kind are joined into one class:
// [kind, day, start, end, weeks, weeks on campus, venue]
function joinClasses(rows) {
  const joined = new Map();
  for (const [, type, , day, time, venue, remark] of rows) {
    const [from, to] = time.split('-').map(minutes);
    const kind = type.replace('LEC/STUDIO', 'LEC'),
      d = DAYS.indexOf(day),
      weeks = readWeeks(remark),
      online = /ONLINE/i.test(venue);
    if (d < 0 || !(from < to)) continue;
    const key = [kind, d, from, to].join();
    if (!joined.has(key)) joined.set(key, { kind, d, from, to, weeks: 0, campus: 0, rooms: new Set() });
    const slot = joined.get(key);
    slot.weeks |= weeks;
    if (!online) {
      slot.campus |= weeks;
      if (venue) slot.rooms.add(venue);
    }
  }
  return [...joined.values()].map((s) => {
    const [room = ''] = s.rooms;
    return [s.kind, s.d, s.from, s.to, s.weeks, s.campus, room + (s.rooms.size > 2 ? ' and other rooms' : '')];
  });
}

// One course, saved as short lists to keep the file small:
// [code, name, AU, open to everyone as BDE, prerequisites, note, classes, [[index, which classes], ...]]
function readCourse(html) {
  const [head, ...tables] = html.split(/<table\s+border\s*>/i);
  const rows = [...head.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)].map((m) => cellsOf(m[1]));
  const [code, title, au] = rows[0] || [];
  if (!/^[A-Z][A-Z0-9]{5,6}$/.test(code || '')) return null;
  const notes = {};
  let label = '';
  for (const [name, value = ''] of rows.slice(1)) {
    if (name) label = name.replace(/:$/, '').toLowerCase();
    if (value) notes[label] = [notes[label], value].filter(Boolean).join(' ');
  }
  const indexes = [];
  for (const m of tables.join('').matchAll(/<tr\s+bgcolor[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = cellsOf(m[1]);
    if (cells[0]) indexes.push({ no: cells[0], rows: [] });
    if (cells.length === 7 && indexes.length) indexes[indexes.length - 1].rows.push(cells);
  }
  const classes = [],
    seen = new Map();
  const list = indexes.map(({ no, rows: lines }) => [
    no,
    joinClasses(lines).map((slot) => {
      const key = slot.join('|');
      if (!seen.has(key)) seen.set(key, classes.push(slot) - 1);
      return seen.get(key);
    }),
  ]);
  return [
    code,
    tidyName(title.replace(/[*~#^]+$/, '')),
    parseFloat(au) || 0,
    /[*~]#?$/.test(title) ? 1 : 0, // NTU marks electives anyone can take with ~ or *
    readPrerequisite(notes.prerequisite || ''),
    (notes.remark || '').slice(0, 200),
    classes,
    list,
  ];
}

function readPage(html) {
  const semester = html.match(/Class Schedule\s+(\d{4})\s*,?\s*(Semester\s*\d|Special Term[^<]*)/i);
  const courses = html
    .split(/(?=<TD WIDTH="100"><B><FONT COLOR=#0000FF>)/i)
    .slice(1)
    .map((part) => readCourse('<tr>' + part))
    .filter(Boolean);
  return { semester: semester ? 'AY' + semester[1] + ' ' + semester[2].replace(/\s+/g, ' ').trim() : '', courses };
}

// ---- Reading who can take a course ----

// NTU's Content of Courses page says which degrees, years and intakes can't take a course,
// and which can't count it as a BDE or an MPE. Saved by course code, with only the lines NTU gives:
// no (degrees it's closed to), years (years and intakes it's closed to), bde and mpe (degrees that
// can't count it as one), core (the same for Core), not (courses it overlaps with), pf (1 if it's Pass/Fail),
// ue (1 if it's an elective for older intakes only)
const RULE_LINES = [
  [/^Mutually exclusive with/i, 'not'],
  [/^Not available to Programme/i, 'no'],
  [/^Not available to all Programme/i, 'years'],
  [/^Not available as BDE/i, 'bde'],
  [/^Not available as PE/i, 'mpe'],
  [/^Not available as Core/i, 'core'],
];
function readRules(html) {
  const rules = {};
  let now = null,
    line = '';
  for (const row of html.split(/<tr\b[^>]*>/i).slice(1)) {
    const cells = row.split(/<td\b[^>]*>/i).slice(1).map((cell) => plainText(cell.split(/<\/tr>/i)[0]));
    const [label = '', value = ''] = cells;
    if (/^[A-Z][A-Z0-9]{5,6}$/.test(label) && cells.slice(1).some((c) => /^\d*\.\d( AU)?$/.test(c))) {
      now = rules[label] = rules[label] || {};
      line = '';
      continue;
    }
    if (!now) continue;
    if (/^Not offered as Broadening/i.test(label)) now.ue = 1;
    if (/^Grade Type/i.test(label) && /^Pass/i.test(value)) now.pf = 1;
    if (label) line = (cells.length > 1 && RULE_LINES.find(([pattern]) => pattern.test(label)) || [])[1] || '';
    if (line && value) now[line] = now[line] && now[line] !== value ? now[line] + ', ' + value : value;
  }
  for (const code of Object.keys(rules)) if (!Object.keys(rules[code]).length) delete rules[code];
  return rules;
}

// The same page also has courses that aren't in the Class Schedule because NTU gives no class times
// for them, such as CC0002. Saved as [code, name, AU].
function readTitles(html) {
  const found = [];
  for (const row of html.split(/<tr\b[^>]*>/i).slice(1)) {
    const [code = '', title = '', au = ''] = cellsOf(row);
    if (/^[A-Z][A-Z0-9]{5,6}$/.test(code) && /^\d*\.\d( AU)?$/.test(au)) found.push([code, tidyName(title.replace(/[*~#^]+$/, '')), parseFloat(au) || 0]);
  }
  return found;
}

// ---- Reading NTU's exam timetable ----

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// Each exam is a row: '27 April 2027', 'Tuesday', '9.00 am', 'SC2001', its title, '2 hr 30 min'.
// They are saved by course code: { SC2001: ['2027-04-27', 540, 120] }, with times in minutes.
// NTU sometimes types the wrong year. We use the year the exams are held, and add a 1 so
// the planner can tell students to check that date.
function readExams(html, year) {
  const cells = cellsOf(html),
    exams = {};
  cells.forEach((cell, i) => {
    const date = cell.match(/^(\d{1,2}) ([A-Za-z]+) (\d{4})$/),
      time = (cells[i + 2] || '').match(/^(\d{1,2})[.:](\d\d) ?([ap])m$/i),
      code = (cells[i + 3] || '').replace(/[*+\s]+$/, ''), // * is open book and + is restricted open book
      long = (cells[i + 5] || '').match(/^(?:(\d+) hr)? ?(?:(\d+) min)?$/i);
    const month = date ? MONTHS.indexOf(date[2].toLowerCase()) + 1 : 0;
    if (!month || !time || !long || !/^[A-Z][A-Z0-9]{5,6}$/.test(code)) return;
    const two = (n) => String(n).padStart(2, '0');
    const start = ((time[1] % 12) + (/p/i.test(time[3]) ? 12 : 0)) * 60 + Number(time[2]);
    exams[code] = [`${year}-${two(month)}-${two(date[1])}`, start, (long[1] || 0) * 60 + Number(long[2] || 0)];
    if (Number(date[3]) !== year) exams[code].push(1);
  });
  return exams;
}

// ---- Getting it ----

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function ask(address, form) {
  for (let tries = 1; ; tries++) {
    try {
      const answer = await fetch(PAGE + address, {
        method: form ? 'POST' : 'GET',
        body: form && new URLSearchParams(form),
        headers: { 'User-Agent': 'Index planner (student project, once a day)' },
        signal: AbortSignal.timeout(60000),
      });
      if (!answer.ok) throw Error('NTU answered ' + answer.status);
      return new TextDecoder('windows-1252').decode(await answer.arrayBuffer());
    } catch (error) {
      if (tries === 3) throw error;
      await wait(PAUSE * 5);
    }
  }
}

async function getEverything() {
  const front = await ask('aus_schedule.main');
  const select = (front.match(/<select[^>]*name="?acadsem[\s\S]*?<\/select>/i) || [''])[0];
  const options = [...select.matchAll(/<option([^>]*)value="?([^">]+)"?([^>]*)>/gi)];
  const now = options.find((o) => /selected/i.test(o[1] + o[3])) || options[0];
  if (!now) throw Error("Couldn't find the semester on NTU's page");
  const all = new Map();
  let semester = '';
  // Every course code has a number in it, so searching 0 to 9 finds them all.
  for (let digit = 0; digit < 10; digit++) {
    await wait(PAUSE);
    const page = readPage(
      await ask('AUS_SCHEDULE.main_display1', [
        ['acadsem', now[2]],
        ['r_course_yr', ''],
        ['r_subj_code', String(digit)],
        ['r_search_type', 'F'],
        ['boption', 'Search'],
        ['acadsem', now[2]],
        ['staff_access', 'false'],
      ]),
    );
    semester = semester || page.semester;
    page.courses.forEach((c) => all.set(c[0], c));
    console.log('Searched ' + digit + ': ' + all.size + ' courses so far');
  }
  return { semester, courses: [...all.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}

// Every exam in the same semester, or nothing if NTU hasn't put the timetable out yet.
async function getExams(semester) {
  const [, year, term] = semester.match(/^AY(\d{4}) Semester (\d)$/) || [];
  if (!year) return {};
  await wait(PAUSE);
  const front = await ask('exam_timetable_und.MainSubmit', [['p_opt', '1'], ['p_type', 'UE'], ['bOption', 'Next']]);
  const plans = [...front.matchAll(/name="p_plan_no"\s+value="(\d+)"[^>]*>\s*AY(\d{4})-\d+\s+SEM\s+(\d)/gi)];
  if (!plans.length) throw Error("Couldn't find the semesters on NTU's exam page");
  const plan = plans.find((p) => p[2] === year && p[3] === term);
  if (!plan) return {};
  await wait(PAUSE);
  const page = await ask('exam_timetable_und.Get_detail', [
    ['p_exam_dt', ''],
    ['p_start_time', ''],
    ['p_dept', ''],
    ['p_subj', ''],
    ['p_venue', ''],
    ['p_matric', ''],
    ['academic_session', `Semester ${term} Academic Year ${year}-${Number(year) + 1}`],
    ['p_plan_no', plan[1]],
    ['p_exam_yr', year],
    ['p_semester', term],
    ['p_type', 'UE'],
    ['bOption', 'Next'],
  ]);
  return readExams(page, Number(year) + (term === '1' ? 0 : 1)); // Semester 2 exams are in the next year
}

// The same ten searches as the Class Schedule, on the Content of Courses page.
async function getRules(semester, courses) {
  const [, year, term] = semester.match(/^AY(\d{4}) Semester (\d)$/) || [];
  const all = {},
    noTimes = new Map(),
    has = new Set(courses.map((c) => c[0]));
  if (!year) return { rules: all, noTimes: [] };
  for (let digit = 0; digit < 10; digit++) {
    await wait(PAUSE);
    const search = { acadsem: year + '_' + term, r_course_yr: '', r_subj_code: digit, boption: 'Search', acad: year, semester: term };
    const page = await ask('AUS_SUBJ_CONT.main_display1?' + new URLSearchParams(search));
    Object.assign(all, readRules(page));
    for (const course of readTitles(page)) if (!has.has(course[0])) noTimes.set(course[0], course);
  }
  return { rules: all, noTimes: [...noTimes.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}

// Yesterday's file, in case one of NTU's other pages is down today.
function oldFile(text) {
  const box = {};
  vm.runInNewContext(text, box);
  const { exams, rules, lists, noTimes } = box.NTU_CLASSES;
  return { exams: exams || null, rules: rules ? fullRules(rules, lists) : null, noTimes: noTimes || [] };
}

// Many courses share the same long list of degrees, so each list is saved once and used by its number.
const LONG = ['no', 'bde', 'mpe'];
function shortRules(rules) {
  const lists = [];
  const number = (text) => (lists.includes(text) ? lists.indexOf(text) : lists.push(text) - 1);
  const short = Object.fromEntries(
    Object.keys(rules).sort().map((code) => [code, Object.fromEntries(Object.entries(rules[code]).map(([k, v]) => [k, LONG.includes(k) ? number(v) : v]))]),
  );
  return { lists, rules: short };
}
const fullRules = (rules, lists) =>
  Object.fromEntries(Object.entries(rules).map(([code, r]) => [code, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, LONG.includes(k) ? lists[v] : v]))]));

const rulesText = ({ lists, rules }) =>
  ',\n"lists": [\n ' + lists.map((x) => JSON.stringify(x)).join(',\n ') +
  '\n],\n"rules": {\n' + Object.keys(rules).map((code) => JSON.stringify(code) + ':' + JSON.stringify(rules[code])).join(',\n') + '\n}';

const asFile = ({ semester, checked, exams = null, rules = null, noTimes = [], courses }) =>
  '// Made by tools/get-classes.js from NTU\'s Class Schedule. Don\'t edit this by hand.\n' +
  'var NTU_CLASSES = {\n"semester": ' + JSON.stringify(semester) + ',\n"checked": ' + JSON.stringify(checked) +
  ',\n"exams": ' +
  (exams ? '{\n' + Object.keys(exams).sort().map((code) => JSON.stringify(code) + ':' + JSON.stringify(exams[code])).join(',\n') + '\n}' : 'null') +
  (rules ? rulesText(shortRules(rules)) : '') +
  ',\n"noTimes": ' + JSON.stringify(noTimes) +
  ',\n"courses": [\n' +
  courses.map((c) => JSON.stringify(c)).join(',\n') +
  '\n]};\n';

async function main() {
  const { semester, courses } = await getEverything();
  const old = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : '';
  const before = (old.match(/^\["/gm) || []).length;
  const sameSemester = before && old.includes('"semester": ' + JSON.stringify(semester));
  if (!semester || courses.length < FEWEST || (sameSemester && courses.length < before * 0.7))
    throw Error(`Found only ${courses.length} courses, and there were ${before} before. Keeping the old file.`);
  // A problem with the exam page or the rules page never stops the classes from updating.
  const last = sameSemester ? oldFile(old) : { exams: null, rules: null, noTimes: [] },
    kept = last.exams;
  let exams = kept,
    { rules, noTimes } = last;
  try {
    const found = await getExams(semester);
    if (Object.keys(found).length >= Object.keys(kept || {}).length * 0.7) exams = found;
    else console.log(`Found only ${Object.keys(found).length} exams. Keeping the ones from last time.`);
  } catch (error) {
    console.log('Exams: ' + error.message + '. Keeping the ones from last time.');
  }
  try {
    const found = await getRules(semester, courses),
      count = Object.keys(found.rules).length;
    if (count >= Math.max(FEWEST, Object.keys(rules || {}).length * 0.7)) ({ rules, noTimes } = found);
    else console.log(`Found rules for only ${count} courses. Keeping the ones from last time.`);
  } catch (error) {
    console.log('Rules: ' + error.message + '. Keeping the ones from last time.');
  }
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, asFile({ semester, checked: new Date().toISOString(), exams, rules, noTimes, courses }));
  console.log(`Saved ${courses.length} courses and ${Object.keys(exams || {}).length} exams and rules for ${Object.keys(rules || {}).length} courses, for ${semester}`);
}

module.exports = { readPage, readWeeks, readPrerequisite, readExams, readRules, readTitles, asFile, oldFile };
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
