// Gets every course, index and class time from NTU's public Class Schedule page,
// and saves them in data/classes.js for the planner to use.
//
// GitHub runs this once a day (see .github/workflows/classes.yml).
// To run it yourself: node tools/get-classes.js

const fs = require('node:fs');
const path = require('node:path');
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

const asFile = ({ semester, checked, courses }) =>
  '// Made by tools/get-classes.js from NTU\'s Class Schedule. Don\'t edit this by hand.\n' +
  'var NTU_CLASSES = {\n"semester": ' + JSON.stringify(semester) + ',\n"checked": ' + JSON.stringify(checked) + ',\n"courses": [\n' +
  courses.map((c) => JSON.stringify(c)).join(',\n') +
  '\n]};\n';

async function main() {
  const { semester, courses } = await getEverything();
  const before = fs.existsSync(FILE) ? (fs.readFileSync(FILE, 'utf8').match(/^\["/gm) || []).length : 0;
  const sameSemester = before && fs.readFileSync(FILE, 'utf8').includes('"semester": ' + JSON.stringify(semester));
  if (!semester || courses.length < FEWEST || (sameSemester && courses.length < before * 0.7))
    throw Error(`Found only ${courses.length} courses, and there were ${before} before. Keeping the old file.`);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, asFile({ semester, checked: new Date().toISOString(), courses }));
  console.log(`Saved ${courses.length} courses for ${semester}`);
}

module.exports = { readPage, readWeeks, readPrerequisite, asFile };
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
