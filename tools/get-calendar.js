// Reads NTU's academic calendars and saves the semester dates and public holidays in data/semesters.js.
// The "Update course types" workflow runs it every morning, so the site follows NTU by itself:
// new years are added when NTU puts them out, and early dates are replaced when NTU confirms them.
// If a calendar doesn't make sense, the old dates stay and an issue asks someone to look.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const PAGE = 'https://www.ntu.edu.sg/admissions/matriculation/academic-calendars';
const FILE = path.join(__dirname, '../data/semesters.js');
const REPORT = (process.env.REPORT || path.join(os.tmpdir(), 'types-report.md')) + '.calendar';
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

const DAY = 864e5;
const at = (year, month, day) => Date.UTC(year, month, day) / DAY;
const iso = (day) => new Date(day * DAY).toISOString().slice(0, 10);

// Every word in the PDF with its place on the page
function wordsOf(file) {
  const html = execFileSync('pdftotext', ['-bbox', file, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return [...html.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(([, x1, y1, x2, y2, text]) => ({
    x: (Number(x1) + Number(x2)) / 2,
    y: (Number(y1) + Number(y2)) / 2,
    text: text.replace(/&amp;/g, '&').replace(/&apos;|&#39;|’/g, "'"),
  }));
}

// The teaching week numbers sit left of each row of dates. This finds the Monday of every teaching week in each semester.
function readSemesters(words) {
  const near = (a, b, gap) => Math.abs(a - b) < gap;
  const title = words.map((w) => w.text).join(' ').match(/CALENDAR \(SEMESTER\): AY(20\d\d)-\d\d/);
  if (!title) throw Error("This isn't a semester calendar");
  const year = Number(title[1]);
  const heads = words.filter((w) => w.text === 'SEMESTER' || (w.text === 'TERM' && words.some((o) => o.text === 'SPECIAL' && near(o.y, w.y, 3))));
  const sections = heads
    .map((w) => ({ y: w.y, n: w.text === 'TERM' ? '3' : (words.find((o) => near(o.y, w.y, 3) && o.x > w.x && /^[12]$/.test(o.text)) || {}).text }))
    .filter((s) => s.n)
    .sort((a, b) => a.y - b.y);
  const found = {};
  for (const m of words.filter((w) => MONTHS.includes(w.text))) {
    const section = sections.filter((s) => s.y < m.y).pop();
    if (!section || section.n === '3') continue;
    // The S M T W T F S under the month's name
    const letters = words.filter((w) => /^[SMTWF]$/.test(w.text) && w.y > m.y && w.y - m.y < 25 && Math.abs(w.x - m.x) < 130);
    const line = Math.min(...letters.map((w) => w.y));
    const row = letters.filter((w) => near(w.y, line, 3)).sort((a, b) => a.x - b.x);
    const starts = row.map((_, i) => row.slice(i, i + 7)).filter((r) => r.map((w) => w.text).join('') === 'SMTWTFS');
    const columns = starts.sort((a, b) => Math.abs(a[5].x - m.x) - Math.abs(b[5].x - m.x))[0];
    if (!columns) continue;
    const wide = (columns[6].x - columns[0].x) / 6,
      month = MONTHS.indexOf(m.text),
      inYear = year + (section.n === '1' ? 0 : 1);
    const below = Math.min(...words.filter((w) => MONTHS.includes(w.text) && w.y > m.y + 30).map((w) => w.y), ...sections.filter((s) => s.y > m.y).map((s) => s.y), Infinity);
    const numbers = words.filter((w) => /^\d{1,2}$/.test(w.text) && w.y > line + 3 && w.y < below - 3);
    for (const week of numbers.filter((w) => columns[0].x - w.x > wide * 0.6 && columns[0].x - w.x < wide * 2)) {
      const date = numbers.filter((w) => near(w.y, week.y, 4)).map((w) => ({ date: Number(w.text), col: Math.round((w.x - columns[0].x) / wide) })).find((d) => d.col >= 0 && d.col < 7);
      if (!date) continue;
      const monday = at(inYear, month, date.date) - date.col + 1,
        id = year + '-' + section.n;
      found[id] = found[id] || {};
      if (found[id][week.text] && found[id][week.text] !== monday) throw Error(`Week ${week.text} of ${id} has two dates`);
      found[id][week.text] = monday;
    }
  }
  const sure = !words.some((w) => /^INDICATIVE$/i.test(w.text));
  return Object.fromEntries(['1', '2'].map((n) => [year + '-' + n, checkSemester(year + '-' + n, found[year + '-' + n] || {}, sure)]));
}

// 7 weeks of classes, a week off, 6 more weeks, then 3 weeks of revision and exams
function checkSemester(id, weeks, sure) {
  const start = weeks[1],
    month = start && new Date(start * DAY).getUTCMonth();
  for (let n = 1; n <= 13; n++) if (weeks[n] !== start + (n - 1) * 7 + (n > 7 ? 7 : 0)) throw Error(`Teaching week ${n} of ${id} isn't where it should be`);
  if (new Date(start * DAY).getUTCDay() !== 1 || !(id.endsWith('1') ? [7] : [0]).includes(month)) throw Error(`${id} starts on ${iso(start)}, which looks wrong`);
  return { start: iso(start), recess: iso(weeks[7] + 7), exams: iso(weeks[13] + 7), end: iso(weeks[13] + 25), sure };
}

// 'Chinese New Year   6 - 7 Feb 2027 (Sat - Sun)'. When one falls on a Sunday, the Monday is off too.
function readHolidays(file) {
  const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).replace(/’/g, "'");
  const days = {};
  for (const line of text.split('\n')) {
    const m = line.match(/(?:^|\s{2,})([A-Z][A-Za-z']+(?: [A-Z][A-Za-z']+)*)\s{2,}(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s+([A-Z][a-z]{2})\s+(20\d\d)\s*\((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/);
    if (!m) continue;
    const month = MONTHS.findIndex((name) => name.slice(0, 3) === m[4].toUpperCase());
    for (let d = Number(m[2]); d <= Number(m[3] || m[2]); d++) {
      const day = at(Number(m[5]), month, d);
      days[iso(day)] = m[1];
      if (new Date(day * DAY).getUTCDay() === 0) days[iso(day + 1)] = m[1];
    }
  }
  if (Object.keys(days).length < 6) throw Error('Found too few public holidays');
  return days;
}

const readCalendar = (file) => ({ terms: readSemesters(wordsOf(file)), holidays: readHolidays(file) });

const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const loadCalendar = (text) => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
const saveCalendar = ({ terms, holidays }) =>
  `// NTU's semester dates and public holidays, from ${PAGE}\n` +
  '// tools/get-calendar.js updates this every morning. "sure" is false until NTU confirms the dates.\n' +
  'var NTU_CALENDAR = ' + JSON.stringify({ terms: sorted(terms), holidays: sorted(holidays) }, null, 1).replace(/\{\n\s+"start"[^}]+\}/g, (x) => x.replace(/\s*\n\s*/g, ' ')) + ';\n';

async function get(address) {
  for (let turn = 1; ; turn++) {
    try {
      const answer = await fetch(address, { headers: { 'User-Agent': 'Index planner (student project, once a day)' }, signal: AbortSignal.timeout(60000) });
      if (!answer.ok) throw Error('NTU answered ' + answer.status + ' for ' + address);
      return Buffer.from(await answer.arrayBuffer());
    } catch (error) {
      if (turn === 3) throw error;
      await new Promise((r) => setTimeout(r, turn * 5000));
    }
  }
}

async function main() {
  const old = fs.existsSync(FILE) ? loadCalendar(fs.readFileSync(FILE, 'utf8')) : { terms: {}, holidays: {} };
  const html = (await get(PAGE)).toString('utf8');
  const links = [...new Set([...html.matchAll(/href="([^"]*academic-calendar[-_]ay20\d\d[^"]*semester[^"]*\.pdf[^"]*)"/gi)].map((m) => new URL(m[1].replace(/&amp;/g, '&'), PAGE).href))];
  if (!links.length) throw Error("Couldn't find the semester calendars on NTU's page");
  const terms = { ...old.terms },
    holidays = { ...old.holidays },
    notes = [];
  for (const link of links) {
    const file = path.join(os.tmpdir(), 'ntu-calendar.pdf');
    try {
      fs.writeFileSync(file, await get(link));
      const now = readCalendar(file);
      for (const [id, term] of Object.entries(now.terms)) {
        const was = old.terms[id];
        if (!was) notes.push(`- Added ${id}: classes start ${term.start}.`);
        else if (was.start !== term.start) notes.push(`- ${id} now starts ${term.start}. It was ${was.start}.`);
        else if (!was.sure && term.sure) notes.push(`- NTU confirmed ${id}.`);
        terms[id] = term;
      }
      // The public holidays in a calendar replace the ones saved for the same months
      const days = Object.keys(now.holidays).sort();
      for (const day of Object.keys(holidays)) if (day >= days[0] && day <= days[days.length - 1]) delete holidays[day];
      Object.assign(holidays, now.holidays);
    } catch (error) {
      notes.push(`- **Please check** ${link}\n  The site couldn't read it, so it still uses the old dates. ${error.message}`);
      console.error(link, error);
    }
  }
  fs.writeFileSync(FILE, saveCalendar({ terms, holidays }));
  tell(notes);
}

// Changes are reported straight away. A calendar that can't be read is only reported on Mondays, so it doesn't make an issue every day.
function tell(notes) {
  const monday = new Date(Date.now() + 288e5).getUTCDay() === 1;
  const lines = notes.filter((note) => monday || !note.startsWith('- **Please check**'));
  console.log(notes.join('\n') || 'The academic calendar is the same as before.');
  if (lines.length) fs.writeFileSync(REPORT, `## NTU's academic calendar\n\n${lines.join('\n')}\n\nNTU's page: ${PAGE}\n`);
}

if (require.main === module)
  main().catch((error) => {
    console.error(error);
    tell([`- **Please check** ${PAGE}\n  The site couldn't read it, so it still uses the old dates. ${error.message}`]); // the rest of the morning's work carries on
  });
module.exports = { readCalendar, loadCalendar, saveCalendar, checkSemester };
