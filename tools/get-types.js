// Keeps data/types.js up to date: which courses each degree can take, and whether they are Core, MPE,
// Professional Series or BDE for that degree. GitHub runs it every morning (.github/workflows/types.yml).
//
// 1. NTU's Class Schedule and Content of Courses pages list the courses for each degree. A new course there is added to that degree.
//    One seventh of the lists are read each day, so every degree is read once a week. On a day when NTU
//    has added new courses, or started a new semester, all of them are read.
// 2. Each school's curriculum pages say what type a course is. When NTU changes a type, the degree's
//    list changes too.
// 3. Anything it can't settle goes in a report, which GitHub opens as an issue. The website isn't touched then.
//
// To run it yourself: node tools/get-types.js     (add "all" to read every degree's list)

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { readPage: readSchedule, readTitles } = require('./get-classes.js');
const { DEGREE_CODES } = require('../js/degrees.js');

const NTU = process.env.NTU || 'https://www.ntu.edu.sg/';
const SCHEDULE = process.env.SCHEDULE || 'https://wish.wis.ntu.edu.sg/webexe/owa/';
const TYPES = path.join(__dirname, '../data/types.js');
const CLASSES = path.join(__dirname, '../data/classes.js');
const SEEN = path.join(__dirname, 'types-seen.json'); // what NTU's pages said last time
const REPORT = process.env.REPORT || path.join(os.tmpdir(), 'types-report.md');
const PAUSE = Number(process.env.PAUSE || 2000); // wait between pages, to go easy on NTU's servers

// ---- Where to look ----

// Each degree's code in the Class Schedule. Several degrees can share one, and a code covers all its streams.
const PROGRAMMES = Object.fromEntries(Object.entries(DEGREE_CODES).map(([name, codes]) => [name, codes.replace(/\([^)]*\)/g, '')]));
// In the same menu, but not a degree of their own.
const NOT_DEGREES = 'MLOAD GLOAD GERP CNY USP TAIS NGLP COMP ENG EP MAEC BSOT BUSS BUSD'.split(' ');

const DEGREE = 'education/undergraduate-programme/',
  DOUBLE = DEGREE + 'bachelor-of-arts-(hons)-in-double-major---',
  CCDS = 'docs/librariesprovider118/ug/',
  CEE = 'media/docs/librariesprovider117/curriculum/',
  CCEB = 'media/docs/cceblibraries/ruying/',
  ASE = 'media/docs/librariesprovider139/ase-ug/curriculum/ay2026-cohort/',
  COHASS = 'media/docs/librariesprovider124/undergraduate-programmes/',
  MAE = 'mae/admissions/current-students/undergraduate/',
  SBS = 'sbs/admissions/undergraduate/curriculum/',
  MATHS = 'spms/about-us/mathematics/undergrad/degree-programmes',
  PHYSICS = 'spms/about-us/physics/undergrad/degree-programmes',
  SOH = 'soh/admissions/undergraduate/',
  BBUS = 'business/admissions/ugadmission/undergraduate-programmes/bachelor-of-business/',
  EARTH = 'Environmental Earth Systems Science';

// Pages and files that say what type each course is, and the degrees they are for.
// "years" is for pages that list Core courses under Year 1, Year 2 and so on, without saying Core.
const TYPED = [
  [CCDS + 'ce/ay2025/curriculum-structure-2025---computer-engineering.pdf', ['Computer Engineering', 'Computer Engineering and Economics']],
  [CCDS + 'ce/ay2025/ccds_ay25-26_ce_exempted_poly.pdf', ['Computer Engineering', 'Computer Engineering and Economics']],
  [CCDS + 'electivefocusarea/ccds_ay21-25_mpes_ce_17apr2026.pdf', ['Computer Engineering', 'Computer Engineering and Economics', 'Business and Computer Engineering']],
  [CCDS + 'cs/ay2025/curriculum-structure-2025---computer-science6a1c9889-51af-4ab8-aa38-fb3f5a08a375.pdf', ['Computer Science', 'Computer Science and Economics']],
  [CCDS + 'electivefocusarea/ccds_ay21-25_mpes_csc_17apr2026.pdf', ['Computer Science', 'Computer Science and Economics', 'Business and Computer Science']],
  [CCDS + 'dsai/ay2025/curriculum-structure--dsai-20259c312db1-607d-4039-bc7d-4166a3f5fc9f.pdf', ['Data Science and Artificial Intelligence']],
  [CCDS + 'electivefocusarea/ccds_ay21-25_mpes_dsai_17apr2026.pdf', ['Data Science and Artificial Intelligence']],
  [CCDS + 'aisc/ay2025/curriculum-structure-aisc-ay2025.pdf', ['Artificial Intelligence and Society']],
  [CCDS + 'ddandecons/ay2025/curriculum-structure---ceec-2025-2026.pdf', ['Computer Engineering and Economics']],
  [CCDS + 'bce/curriculum-structure-bce-2025-2026.pdf', ['Business and Computer Engineering']],
  [CCDS + 'bcg/curriculum-structure---bcg-2025-2026a8aad760-870f-4300-91f9-4498833e04f1.pdf', ['Business and Computer Science']],
  [CEE + 'ce/cee.pdf', ['Civil Engineering']],
  [CEE + 'ce/cvec.pdf', ['Civil Engineering and Economics']],
  [CEE + 'ee/enet.pdf', ['Environmental Engineering']],
  [CEE + 'ee/enec.pdf', ['Environmental Engineering and Economics']],
  [CEE + 'ms/ms.pdf', ['Maritime Studies']],
  [MAE + 'mechanical-engineering/admitted-as-year-1/mainstream/ay2026-27-onwards', ['Mechanical Engineering', 'Mechanical Engineering and Economics']],
  [MAE + 'aerospace-engineering/admitted-as-year-1/ay2026-27-onwards', ['Aerospace Engineering', 'Aerospace Engineering and Economics']],
  [MAE + 'roboticsengineering/ay2026-27-onwards', ['Robotics']],
  [CCEB + 'bie-study-plan/ay26/1-ay26-bie.pdf', ['Bioengineering']],
  [CCEB + 'bie-study-plan/ay26/11-ay26-beec.pdf', ['Bioengineering and Economics']],
  [CCEB + 'cbe-study-plan/ay26/1-ay26-cbe.pdf', ['Chemical and Biomolecular Engineering']],
  [CCEB + 'cbe-study-plan/ay26/10-ay26-cbec.pdf', ['Chemical and Biomolecular Engineering and Economics']],
  [CCEB + 'cbe-study-plan/ay26/ay26-pesc.pdf', ['Process Engineering and Synthetic Chemistry']],
  [CCEB + 'chem-study-plan/u26-chem-study-plan-(240726)---chem.pdf', ['Chemistry and Biological Chemistry']],
  ['mse/admissions/undergraduates/current-students/academic-matters/course-summary', ['Materials Engineering', 'Materials Engineering and Economics']],
  ['honours-college/signature-programmes/renaissance-engineering-programme/curriculum', ['Renaissance Engineering']],
  [MATHS + '/math-(matric-yr-2026', ['Mathematical Sciences'], 'years'],
  [MATHS + '/macs-(matric-yr-2026', ['Mathematical and Computer Sciences'], 'years'],
  [MATHS + '/maeo-(matric-yr-2026', ['Mathematical Sciences and Economics'], 'years'],
  [PHYSICS + '/phms-(matric-yr-2026', ['Physics and Mathematical Sciences'], 'years'],
  [SBS + 'bs/bs-curriculum-ay2026', ['Biological Sciences']],
  [SBS + 'bsp/bspy-curriculum-ay2026-intake', ['Biological Sciences and Psychology']],
  [SBS + 'bmsb/bsb-curriculum-ay2026', ['Biomedical Sciences and Biobusiness']],
  [ASE + 'eess-(ecology)---ay26-curriculum.pdf', [EARTH + ' (Ecology)']],
  [ASE + 'eess-(geosciences)---ay26-curriculum.pdf', [EARTH + ' (Geosciences)']],
  [ASE + 'eess-(society)---ay26-curriculum.pdf', [EARTH + ' (Society and the Earth)']],
  [ASE + 'espp---ay26-curriculum.pdf', [EARTH + ' and Public Policy & Global Affairs']],
  [COHASS + 'bsocsci-(hons)-in-economics/curriculum-suggested-study-plan/curriculum/past-curricula/econ-curriculum_ay2025-and-onwards.pdf', ['Economics']],
  [COHASS + 'psychology/curriculum-and-study-plan/curriculum/psy-curriculum_ay2025-2026.pdf', ['Psychology']],
  [COHASS + 'sociology/sociology-curriculum/soc-curriculum_ay2025-2026.pdf', ['Sociology']],
  [COHASS + 'ppga/curriculum/ppga-curriculum-ay2526.pdf', ['Public Policy and Global Affairs']],
  [COHASS + 'ppe-(philosophy-politics-and-economics)/curriculum/ppe-curriculum_ay2025-26-and-onwards.pdf', ['Philosophy, Politics, and Economics']],
  ['media/docs/librariesprovider143/undergraduate/curriculum/cs-curriculum-ay25-26-(july26).pdf', ['Communication Studies']],
  [SOH + 'history', ['History']],
  [SOH + 'english', ['English']],
  [SOH + 'chinese', ['Chinese']],
  [SOH + 'philosophy', ['Philosophy']],
  [SOH + 'linguistics-and-multilingual-studies', ['Linguistics and Multilingual Studies']],
  ['nie/about-us/academic-departments/physical-education-and-sports-science/programmes/bachelor-of-science-in-sport-science-management/ssm-curriculum-from-ay2025', ['Sport Science and Management']],
];

// Pages that list the curriculum files, or that give course names without codes. A change here is only reported.
// "names" marks the ones without codes.
const WATCHED = [
  ['Computing degrees, AU for each type', 'computing/discover-ccds/curriculum', 'names'],
  ['Civil Engineering', 'cee/students/undergraduate/programme/cee/course-content'],
  ['Environmental Engineering', 'cee/students/undergraduate/programme/ene/content'],
  ['Maritime Studies', 'cee/students/undergraduate/programme/ms/content'],
  ['Mechanical, Aerospace and Robotics', MAE + 'special-programmes'],
  ['Bioengineering, Chemical Engineering and Chemistry', 'cceb/admissions/undergraduates/curricula'],
  ['Bioengineering, Chemical Engineering and Chemistry, list of courses', 'cceb/admissions/undergraduates/course-information'],
  ['Electrical and Electronic Engineering', 'eee/admissions/programmes/undergraduate-programmes/curriculum-(eee)', 'names'],
  ['Information Engineering and Media', 'eee/admissions/programmes/undergraduate-programmes/curriculum-(iem)', 'names'],
  ['Mathematical Sciences and its double majors', MATHS],
  ['Physics and Applied Physics', PHYSICS],
  ['Physics and Applied Physics, 2026 intake', PHYSICS + '/phy-(matric-yr-2026'],
  ['Environmental Earth Systems Science', 'ase/admissions/undergraduate-programmes/curriculum-at-a-glance---new-curriculum(2022)'],
  ['Environmental Earth Systems Science, list of courses', 'ase/admissions/undergraduate-programmes/undergraduate-course-listing'],
  ['Economics', 'sss/about-us/economics/economics-curriculum/bsocsci-hons-in-economics'],
  ['Psychology', 'sss/about-us/psychology/psychology-curriculum/BSocSci-in-Psychology'],
  ['Sociology', 'sss/about-us/sociology/sociology-curriculum/BSocSci-in-Sociology'],
  ['Public Policy and Global Affairs', 'sss/about-us/public-policy-and-global-affairs/public-policy-and-global-affairs-curriculum/BSocSci-in-PPGA'],
  ['Communication Studies', DEGREE + 'bachelor-of-communication-studies'],
  ['Art, Design & Media', 'adm/programmes/undergraduate-programmes/bachelor-of-fine-arts-programmes/curriculum-aus-distribution'],
  ['Chinese and English', DOUBLE + 'chinese-and-english'],
  ['Chinese and Linguistics & Multilingual Studies', DOUBLE + 'chinese-and-linguistics-and-multilingual-studies'],
  ['English Literature and Art History', DOUBLE + 'english-literature-and-art-history'],
  ['English and History', DOUBLE + 'english-and-history'],
  ['English and Philosophy', DOUBLE + 'english-and-philosophy'],
  ['History and Chinese', DOUBLE + 'history-and-chinese'],
  ['History and Linguistics & Multilingual Studies', DOUBLE + 'history-and-linguistics-and-multilingual-studies'],
  ['Linguistics & Multilingual Studies and English', DOUBLE + 'linguistics-and-multilingual-studies-and-english'],
  ['Linguistics & Multilingual Studies and Philosophy', DOUBLE + 'linguistics-and-multilingual-studies-and-philosophy'],
  ['Philosophy and Chinese', DOUBLE + 'philosophy-and-chinese'],
  ['Economics and Media Analytics', DEGREE + 'bachelor-of-social-sciences-(hons)-in-double-major---economics-and-media-analytics'],
  ['Business (Single Major)', BBUS + 'single-major', 'names'],
  ['Business (Double Major)', BBUS + 'double-major', 'names'],
  ['Accountancy', DEGREE + 'bachelor-of-accountancy', 'names'],
  ['Accountancy and Business', DEGREE + 'double-degree-in-accountancy-business', 'names'],
];

// ---- data/types.js ----

const LISTS = ['core', 'mpe', 'ps', 'bde', 'ask', 'maybe'];
const words = (text) => (text || '').split(' ').filter(Boolean);
const unique = (list) => [...new Set(list)].sort();

function loadTypes(text) {
  const box = { module: {} };
  vm.runInNewContext(text, box);
  const degrees = {};
  for (const [name, lists] of Object.entries(box.module.exports))
    degrees[name] = Object.fromEntries(LISTS.map((l) => [l, new Set(words(lists[l]))]));
  return degrees;
}
function saveTypes(text, degrees) {
  const head = text.slice(0, text.indexOf('const COURSE_TYPES = {')); // the notes at the top
  const quote = (s) => (s.includes("'") ? JSON.stringify(s) : `'${s}'`);
  const body = Object.entries(degrees)
    .map(([name, lists]) => {
      const lines = LISTS.filter((l) => lists[l].size || l === 'core').map((l) => `    ${l}: '${unique(lists[l]).join(' ')}',\n`);
      return `  ${quote(name)}: {\n${lines.join('')}  },\n`;
    })
    .join('');
  return `${head}const COURSE_TYPES = {\n${body}};\nif (typeof module !== 'undefined') module.exports = COURSE_TYPES;\n`;
}

// The same for every degree, so they aren't in the lists: Common Core, Care Serve Learn, writing and internships.
const SAME_FOR_ALL = /^(CC\d{4}|ET0001|HY0001|ML0003|ML0004|ML0015|NH000\d|SP0061|CL\d{4}|HW\d{4}|HB\d{4}|RE0011|[A-Z]{2}39[123]0)$/;

const listOf = (lists, code) => LISTS.find((l) => lists[l] && lists[l].has(code)) || 'bde';
function move(lists, code, to) {
  LISTS.forEach((l) => lists[l] && lists[l].delete(code));
  if (to !== 'bde') lists[to].add(code);
}

// ---- 1. NTU's list of courses for each degree ----

// Where a course goes when NTU's schedule lists it for a degree that doesn't have it yet, or '' to leave it out.
// The schedule doesn't say Core or MPE. So a renumbered Core course stays Core, and another course in the degree's
// own subjects is most likely an MPE, which the student can change. Courses from other subjects are BDE already.
// NTU's schedule lists these for the degree, but the school's own page says they are BDEs.
const BDE_THERE = { 'Art, Design & Media': /^D[A-Z]5/ };
function placeNew(lists, code, names, degree) {
  if ((BDE_THERE[degree] && BDE_THERE[degree].test(code)) || (lists.bde && lists.bde.has(code))) return '';
  if (SAME_FOR_ALL.test(code) || /^..[6-9]/.test(code) || listOf(lists, code) !== 'bde') return ''; // 6000 and up are Master's courses
  const name = names[code],
    subject = code.slice(0, 2);
  if (name && [...lists.core].some((c) => names[c] === name && c.slice(0, 2) === subject)) return 'core';
  const own = [...lists.core, ...lists.mpe].filter((c) => c.startsWith(subject)).length;
  return own >= 5 ? 'maybe' : '';
}

// Puts what NTU lists for each programme into the degrees' lists. "listed" is { EEE: { EE4001: [3, 4] } }, the years
// it's listed for, with a stream in brackets, such as PHY(APHY). A course from another subject counts only when every list was read ("all"), from Year 2 up, and
// for a few degrees. Listed for many, it's a shared foundation or second major course, so it stays a BDE.
const A_FEW = 9;
function addListed(listed, degrees, names, all) {
  const added = [],
    programmes = {};
  for (const [p, courses] of Object.entries(listed)) for (const code of Object.keys(courses)) (programmes[code] = programmes[code] || new Set()).add(p.replace(/\(.*/, ''));
  for (const [degree, codes] of Object.entries(DEGREE_CODES)) {
    const years = {};
    for (const [p, courses] of Object.entries(listed)) {
      if (!words(codes).some((own) => own === p || own === p.replace(/\(.*/, '') || own.replace(/\(.*/, '') === p)) continue;
      for (const [code, list] of Object.entries(courses)) years[code] = [...(years[code] || []), ...list];
    }
    for (const code of Object.keys(years).sort()) {
      if ((BDE_THERE[degree] && BDE_THERE[degree].test(code)) || (degrees[degree].bde && degrees[degree].bde.has(code))) continue;
      const lists = degrees[degree],
        many = all && programmes[code].size > A_FEW;
      const other = all && !many && years[code].some((y) => y > 1) && !LEAVE_OUT.includes(code) && !SAME_FOR_ALL.test(code) && /^[A-Z]{2}[1-5]\d{3}$/.test(code) && listOf(lists, code) === 'bde';
      if ((many || !all) && ![...lists.core].some((c) => c.startsWith(code.slice(0, 2)))) continue;
      const to = placeNew(lists, code, names, degree) || (other ? 'maybe' : '');
      if (!to) continue;
      move(degrees[degree], code, to);
      added.push([degree, code, to]);
    }
  }
  return added;
}

// ---- 2. Reading a curriculum page ----

const unescape = (text) =>
  text
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const tidy = (text) => unescape(text).replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();

const mainPart = (html) =>
  html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|header|footer|nav|noscript)\b[\s\S]*?<\/\1>/gi, ' ');

// A page or PDF as rows of cells.
function rowsOfPage(html) {
  return mainPart(html)
    .replace(/\s+/g, ' ')
    .replace(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, tag, inside) => inside.replace(/<[^>]+>/g, ' ') + '\t') // a cell stays on one line
    .replace(/<\/(p|li|tr|h[1-6]|div|option)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .split('\n')
    .map((row) => row.split('\t').map(tidy).filter(Boolean))
    .filter((row) => row.length);
}
const rowsOfPdf = (text) =>
  text
    .split(/[\n\f]/)
    .map((row) => row.split(/\s{2,}|\t/).map(tidy).filter(Boolean))
    .filter((row) => row.length);

const CODE = /(?<![A-Z])(?!AY)[A-Z]{2}\d{4}(?!\d)/g; // AY2026 is a year, not a course

// What one cell says: 'Core', 'C', 'Major PE', 'PS'... Every school writes it its own way.
function typeOfCell(cell) {
  const s = cell.replace(/[*^#+†˄]+$/, '').trim();
  if (/^(CC|[CU]-?Core|Common[- ]Core|ICC ?[-(]? ?(CC|Common Core)\)?)$/i.test(s)) return 'cc';
  if (/^(PS|FC|F-?Core|P-?Series|Professional Series|Foundational Core|ICC ?[-(]? ?(PS|Professional Series)\)?)$/i.test(s)) return 'ps';
  if (/^(CSL|ICC \(Care.*\))$/i.test(s)) return 'csl';
  if (/^(BDE|UE)s?$/i.test(s)) return 'bde';
  if (/^(MPE.*|PEs?|Major PE.*|T-?MPE|\w+[- ]?(MPE|PE)|Major Prescribed Electives?)$/i.test(s)) return 'mpe';
  if (/^(C|(Major|BioM|Bio-?Biz|Bio|Econ|Biz|T|CNY|[A-Z]{1,5})[- ]?Core|Core([- ]?\(?(Econ|Biz|[A-Z]{1,5})\)?)?)$/.test(s)) return 'core';
  return '';
}
// What a heading says about the courses under it.
function typeOfHeading(text) {
  if (/common[- ]core|interdisciplinary collaborative|\bICC\b/i.test(text)) return 'cc';
  if (/professional series|foundational core|college core/i.test(text)) return 'ps';
  if (/care, ?serve/i.test(text)) return 'csl';
  if (/broadening|unrestricted elective|\bBDEs?\b/i.test(text)) return 'bde';
  if (/prescribed elective|major PE|\bMPEs?\b|elective courses|list of .*electives|basket/i.test(text)) return 'mpe';
  if (/\bcore\b/i.test(text) && !/core (and|&|or|\+)/i.test(text)) return 'core';
  return null;
}

// { SC2001: 'core', SC4001: 'mpe', … } for the courses whose type the page gives.
function typesOn(rows, years) {
  const votes = {};
  let section = '';
  const add = (code, type) => {
    if (type) (votes[code] = votes[code] || {})[type] = (votes[code][type] || 0) + 1;
  };
  for (const cells of rows) {
    const text = cells.join(' '),
      codes = text.match(CODE) || [];
    if (!codes.length) {
      if (text.length < 150 && cells.length < 4) {
        if (/\b(year|yr)\s*(\d|one|two|three|four)\b|semester\s*\d|special (semester|term)/i.test(text)) section = years ? 'core' : '';
        else section = typeOfHeading(text) || section;
      }
      continue;
    }
    // One cell such as 'Core: HH1001 …, HH2001 …'
    let done = false;
    for (const cell of cells) {
      const inside = cell.match(CODE) || [];
      if (inside.length < 2 || cell.indexOf(inside[0]) < 3) continue;
      const type = typeOfHeading(cell.slice(0, cell.indexOf(inside[0])));
      if (type) {
        inside.forEach((code) => add(code, type));
        done = true;
      }
    }
    if (done) continue;
    const types = cells.map(typeOfCell).filter(Boolean),
      codeFirst = /^[^A-Z]*[A-Z]{2}\d{4}(?!\d)/.test(text);
    if (codes.length === 1 || types.length === 1 || codeFirst) {
      const inline = text.match(/\s(Core|C|MPE|PE|CC|PS|FC|CSL|BDE)\s+\d+(\.\d)?\b/);
      add(codes[0], types[0] || (inline && typeOfCell(inline[1])) || section);
    } else if (types.length === codes.length) codes.forEach((code, i) => add(code, types[i]));
  }
  const rank = { core: 4, ps: 3, cc: 3, csl: 3, mpe: 2, bde: 1 };
  return Object.fromEntries(
    Object.keys(votes)
      .sort()
      .map((code) => [code, Object.entries(votes[code]).sort((a, b) => b[1] - a[1] || rank[b[0]] - rank[a[0]])[0][0]]),
  );
}

// For the pages that are only watched: codes, AU totals, and links to curriculum files. A new banner isn't reported.
function watch(html, byName) {
  const main = mainPart(html);
  const decode = (link) => {
    try {
      return decodeURIComponent(link);
    } catch {
      return link;
    }
  };
  const lines = rowsOfPage(html).map((row) => row.join(' '));
  const links = [...main.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)]
    .map((m) => decode(unescape(m[1])).replace(/^https?:\/\/(www\.)?ntu\.edu\.sg/i, ''))
    .filter((link) =>
      /\/docs\//.test(link)
        ? /curricul|study-?plan|structure|mpe|elective|course-list|classification|requirement|ay-?\d\d|u\d\d-/i.test(link) &&
          !/[a-z]{2}\d{4}/i.test(link.split('/').pop().split('?')[0].slice(0, 16)) // one course's outline
        : /curriculum|matric-yr|programme-ay|ay-?20\d\d/i.test(link) && /20\d\d/.test(link),
    );
  return {
    courses: unique(lines.join('\n').match(CODE) || []),
    files: unique(links),
    lines: unique(lines.filter((l) => l.length <= 160 && ((/\bAUs?\b/.test(l) && /\d/.test(l)) || (byName && l.length > 3 && l.length <= 90)))),
  };
}

// ---- What changed ----

const LABEL = { core: 'Core', mpe: 'MPE', ps: 'Professional Series', cc: 'Common Core', csl: 'Care, Serve, Learn', bde: 'BDE' };
const minus = (a = [], b = []) => a.filter((x) => !b.includes(x));

// Some pages are laid out too loosely to read well. A page is trusted about Core courses, say, only when
// at least 9 in 10 of the courses it called Core last time are Core in the degree's list as well.
function trusts(before, lists, type) {
  const said = Object.keys(before).filter((code) => before[code] === type && !SAME_FOR_ALL.test(code));
  return said.length >= 3 && said.filter((code) => listOf(lists, code) === type).length >= said.length * 0.9;
}

// Compares the types a page gave last time with today's, and updates the degrees it is for.
// If much of the page is different, it was probably laid out another way, so a person has to look.
function applyTypes(before, now, degrees, names) {
  const changed = Object.keys(now).filter((code) => before[code] !== now[code] && !SAME_FOR_ALL.test(code)),
    moved = changed.filter((code) => before[code]),
    gone = Object.keys(before).filter((code) => !now[code] && !SAME_FOR_ALL.test(code));
  const total = Object.keys(before).length;
  if (moved.length > Math.max(5, total * 0.15) || changed.length > Math.max(15, total * 0.4) || gone.length > Math.max(8, total * 0.3))
    return { done: [], look: [`Much of this page changed at once: ${moved.length} types, ${changed.length - moved.length} new courses, ${gone.length} courses gone.`] };
  const done = [],
    look = [];
  for (const name of names) {
    const lists = degrees[name],
      sure = Object.fromEntries(['core', 'mpe', 'ps', 'bde'].map((type) => [type, trusts(before, lists, type)]));
    for (const code of changed) {
      const to = now[code],
        from = listOf(lists, code),
        was = before[code];
      if (to === 'cc' || to === 'csl' || from === to) continue;
      if (!was && !['bde', 'ask', 'maybe'].includes(from)) continue; // new on the page, but the list has it already
      const line = was ? `${name}: ${code} changed from ${LABEL[was]} to ${LABEL[to]}` : `${name}: ${code} is ${LABEL[to]}`;
      if (sure[to]) {
        move(lists, code, to);
        done.push(line);
      } else look.push(was ? line + '?' : `${name}: ${code} is new on the page. It may be ${LABEL[to]}`);
    }
  }
  if (gone.length) look.push('No longer on the page: ' + gone.join(', ') + '. Students from earlier years may still need them, so they stay in the lists.');
  return { done, look };
}

// A page can also name courses that a degree's list is missing, or has only as "maybe". This adds them, but only
// when the list and the page already agree on at least 9 in 10 of the courses they both have for that type.
const NOT_ONE_COURSE = /^..[1-4]000$/; // "any HY4000 course", unless NTU has a course with that code
// 0 AU, an attachment that can be taken in two ways, and the Digital Literacy 2 courses, which are
// Professional Series in Humanities, Arts and Social Sciences and can also be an MPE in their own school.
const LEAVE_OUT = 'HW0001 MH4913 CS0102 CS0888 DD0003 HD0103 HG2052 HH2017 HS0101 HY0101'.split(' ');
function fillGaps(types, degrees, names, titles = {}) {
  const done = [];
  for (const name of names) {
    const lists = degrees[name];
    for (const type of ['core', 'mpe', 'ps']) {
      const said = Object.keys(types).filter((code) => types[code] === type && !SAME_FOR_ALL.test(code)),
        both = said.filter((code) => ['core', 'mpe', 'ps'].includes(listOf(lists, code))),
        right = both.filter((code) => listOf(lists, code) === type);
      if (both.length < 3 || right.length < both.length * 0.9) continue;
      for (const code of said) {
        if (!['bde', 'maybe'].includes(listOf(lists, code)) || LEAVE_OUT.includes(code)) continue;
        if (NOT_ONE_COURSE.test(code) && !titles[code]) continue;
        move(lists, code, type);
        done.push(`${name}: added ${code} as ${LABEL[type]}`);
      }
    }
  }
  return done;
}

function compareWatched(before, now) {
  const out = [];
  const add = (label, list) => list.length && out.push(`${label}: ${list.slice(0, 25).join(', ')}${list.length > 25 ? `, and ${list.length - 25} more` : ''}`);
  add('Courses added', minus(now.courses, before.courses));
  add('Courses removed', minus(before.courses, now.courses));
  add('New files or pages', minus(now.files, before.files).map((f) => (f.startsWith('/') ? 'https://www.ntu.edu.sg' + encodeURI(f) : f)));
  add('Files or pages taken off', minus(before.files, now.files).map((f) => f.split('/').pop()));
  add('New text', minus(now.lines, before.lines).map((x) => `"${x}"`));
  add('Text taken off', minus(before.lines, now.lines).map((x) => `"${x}"`));
  return out;
}

// ---- Getting pages ----

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function get(address, form) {
  const answer = await fetch(address, {
    method: form ? 'POST' : 'GET',
    body: form && new URLSearchParams(form),
    headers: { 'User-Agent': 'Index planner (student project, once a day)' },
    signal: AbortSignal.timeout(60000),
  });
  if (!answer.ok) throw Error('NTU answered ' + answer.status);
  return Buffer.from(await answer.arrayBuffer());
}

function pdfText(bytes) {
  const file = path.join(os.tmpdir(), 'ntu-curriculum.pdf');
  fs.writeFileSync(file, bytes);
  return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
}

async function getTypes(address, years, before) {
  const bytes = await get(NTU + encodeURI(address));
  if (!/\.pdf$/.test(address)) {
    const types = typesOn(rowsOfPage(bytes.toString('utf8')), years);
    if (Object.keys(types).length < 4) throw Error('no course types on it');
    return { types };
  }
  if (bytes.subarray(0, 4).toString('latin1') !== '%PDF') throw Error('not a PDF any more');
  const version = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  if (before && before.version === version) return before; // the same file as last time
  const types = typesOn(rowsOfPdf(pdfText(bytes)), years);
  if (Object.keys(types).length < 4) throw Error("couldn't read the types in it");
  return { version, types };
}

async function getWatched(address, byName) {
  const page = watch((await get(NTU + encodeURI(address))).toString('utf8'), byName);
  if (!page.courses.length && !page.files.length && !page.lines.length) throw Error('nothing about courses on it');
  return page;
}

// Reads today's share of the degree lists in NTU's Class Schedule.
async function checkSchedule(degrees, seen, next, everything) {
  const latin = (bytes) => new TextDecoder('windows-1252').decode(bytes);
  const front = latin(await get(SCHEDULE + 'aus_schedule.main'));
  const menu = (name) => {
    const select = (front.match(new RegExp(`<select[^>]*name="?${name}[\\s\\S]*?</select>`, 'i')) || [''])[0];
    return [...select.matchAll(/<option([^>]*)value="?([^">]+)"?([^>]*)>([^<]*)/gi)].map((m) => ({ on: /selected/i.test(m[1] + m[3]), value: m[2], text: tidy(m[4]) }));
  };
  const semesters = menu('acadsem'),
    semester = (semesters.find((s) => s.on) || semesters[0] || {}).value,
    full = menu('r_course_yr').filter((o) => /^[^;]+;[^;]*;[^;]*;F$/.test(o.value));
  if (!semester || full.length < 100) throw Error("couldn't read the list of degrees");

  // Degrees NTU has added to the menu
  const look = [];
  const known = new Set([...NOT_DEGREES, ...Object.values(PROGRAMMES).flatMap(words), ...(seen.reported || [])]);
  const added = new Map();
  for (const o of full) if (!known.has(o.value.split(';')[0])) added.set(o.value.split(';')[0], o.text);
  if (added.size) look.push('NTU has degrees the planner has no lists for: ' + [...added].map(([code, text]) => `${text} (${code})`).join('; '));
  next.reported = unique([...(seen.reported || []), ...added.keys()]);

  const box = {};
  if (fs.existsSync(CLASSES)) vm.runInNewContext(fs.readFileSync(CLASSES, 'utf8'), box);
  const courses = (box.NTU_CLASSES || { courses: [] }).courses,
    titles = Object.fromEntries(courses.map((c) => [c[0], c[1]])),
    names = Object.fromEntries(courses.map((c) => [c[0], c[1].toLowerCase()])); // to spot a course that was only renumbered
  const fresh = seen.courses ? courses.filter((c) => !words(seen.courses).includes(c[0])).map((c) => c[0]) : [];
  const readAll = everything || !seen.semester || seen.semester !== semester || fresh.length > 0;
  const day = Math.floor(Date.now() / 86400000) % 7;
  const wanted = full.filter((o, i) => Object.values(PROGRAMMES).some((p) => words(p).includes(o.value.split(';')[0])) && (readAll || i % 7 === day));

  const listed = {}; // programme -> course -> the years it's listed for
  let missed = 0;
  for (const o of wanted) {
    await wait(PAUSE / 2);
    try {
      const page = readSchedule(
        latin(await get(SCHEDULE + 'AUS_SCHEDULE.main_display1', [['acadsem', semester], ['r_course_yr', o.value], ['r_subj_code', 'Enter Keywords or Course Code'], ['r_search_type', 'F'], ['boption', 'CLoad'], ['acadsem', semester], ['staff_access', 'false']])),
      );
      const [programme, stream, year] = o.value.split(';'),
        code = programme + (stream ? `(${stream})` : '');
      const [y, term] = semester.split(';');
      await wait(PAUSE / 2);
      const content = readTitles(
        latin(await get(SCHEDULE + 'AUS_SUBJ_CONT.main_display1?' + new URLSearchParams({ acadsem: y + '_' + term, r_course_yr: o.value, r_subj_code: '', boption: 'CLoad', acad: y, semester: term }))),
      );
      listed[code] = listed[code] || {};
      [...page.courses, ...content].forEach((c) => {
        (listed[code][c[0]] = listed[code][c[0]] || []).push(Number(year));
        titles[c[0]] = titles[c[0]] || c[1];
        names[c[0]] = names[c[0]] || c[1].toLowerCase();
      });
    } catch (error) {
      missed++;
      if (missed > 10 && missed > wanted.length / 2) throw Error('the lists of courses did not open: ' + error.message);
    }
  }
  const done = addListed(listed, degrees, names, readAll && !missed).map(
    ([degree, code, to]) =>
      `${degree}: new course ${code} ${titles[code] ? `(${titles[code]}) ` : ''}${to === 'core' ? 'is Core, the same as the course it replaces' : 'is most likely an MPE'}`,
  );
  next.semester = missed ? seen.semester || '' : semester; // try them all again tomorrow if some were missed
  next.courses = missed && fresh.length ? seen.courses : courses.map((c) => c[0]).join(' ');
  console.log(`Read ${wanted.length - missed} of ${wanted.length} course lists${readAll ? '' : ", today's share"}. ${done.length} new courses.`);
  return { done, look };
}

// ---- Every morning ----

async function main({ typed = TYPED, watched = WATCHED, everything = process.argv.includes('all') } = {}) {
  const text = fs.readFileSync(TYPES, 'utf8'),
    degrees = loadTypes(text),
    seen = fs.existsSync(SEEN) ? JSON.parse(fs.readFileSync(SEEN, 'utf8')) : {},
    next = { pages: {} },
    done = [],
    look = [];
  const old = seen.pages || {};
  let failed = 0;

  // Opens one page and compares it. If something is different it looks again, in case the page only loaded halfway.
  const visit = async (address, label, read, compare) => {
    const { failed: days = 0, ...before } = old[address] || {};
    const had = Object.keys(before).length > 0;
    try {
      let now = await read(had && before);
      if (had && JSON.stringify(now) !== JSON.stringify(before)) {
        await wait(PAUSE * 5);
        const again = await read(had && before);
        if (JSON.stringify(again) !== JSON.stringify(now)) throw Error('it keeps changing'); // try tomorrow
        compare(before, now);
      }
      next.pages[address] = now;
    } catch (error) {
      failed++;
      next.pages[address] = { ...before, failed: Math.min(days + 1, 4) };
      console.log(`${label}: ${error.message}`);
      if (days + 1 === 3) look.push([label, address, [`This page hasn't opened for 3 days (${error.message}). NTU may have moved it.`]]);
    }
    await wait(PAUSE);
  };

  for (const [address, names, years] of typed)
    await visit(address, names[0], (before) => getTypes(address, years, before), (before, now) => {
      const result = applyTypes(before.types, now.types, degrees, names);
      done.push(...result.done.map((line) => [line, address]));
      if (result.look.length) look.push([names.join(', '), address, result.look]);
    });
  for (const [label, address, byName] of watched)
    await visit(address, label, () => getWatched(address, byName), (before, now) => {
      const lines = compareWatched(before, now);
      if (lines.length) look.push([label, address, lines]);
    });
  const pages = typed.length + watched.length;
  if (failed > pages / 2) throw Error(`${failed} of ${pages} curriculum pages didn't open. Nothing was changed.`);

  try {
    const result = await checkSchedule(degrees, seen, next, everything);
    done.push(...result.done.map((line) => [line]));
    if (result.look.length) look.push(['New degrees', '', result.look]);
  } catch (error) {
    Object.assign(next, { semester: seen.semester, courses: seen.courses, reported: seen.reported });
    console.log('Class Schedule: ' + error.message + '. Trying again tomorrow.');
  }

  // Then add what the pages name and the lists are missing.
  const box = {};
  if (fs.existsSync(CLASSES)) vm.runInNewContext(fs.readFileSync(CLASSES, 'utf8'), box);
  const titles = Object.fromEntries((box.NTU_CLASSES || { courses: [] }).courses.map((c) => [c[0], c[1]]));
  for (const [address, names] of typed)
    done.push(...fillGaps((next.pages[address] || {}).types || {}, degrees, names, titles).map((line) => [line, address]));

  if (done.length) {
    const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Singapore' });
    const updated = saveTypes(text, degrees).replace(/^\/\/ (Checked|Last changed) .*$/m, `// Last changed on ${today} by tools/get-types.js, which checks NTU's pages every morning.`);
    fs.writeFileSync(TYPES, updated);
  }
  fs.writeFileSync(SEEN, JSON.stringify(next, null, 1) + '\n');
  if (done.length || look.length)
    fs.writeFileSync(
      REPORT,
      [
        done.length && `## Updated on the website\n\n${done.map(([line, page]) => `- ${line}${page ? ` ([NTU's page](${encodeURI('https://www.ntu.edu.sg/' + page)}))` : ''}`).join('\n')}`,
        look.length &&
          `## Needs a look\n\nThe website hasn't changed for these. Check them, then edit \`data/types.js\` (courses) or \`js/degrees.js\` (AU) if needed.\n\n` +
            look.map(([label, page, lines]) => `### ${label}\n${page ? encodeURI('https://www.ntu.edu.sg/' + page) + '\n' : ''}\n${lines.map((l) => '- ' + l).join('\n')}`).join('\n\n'),
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 60000) + '\n',
    );
  console.log(`Opened ${pages - failed} of ${pages} curriculum pages. ${done.length} changes made, ${look.length} to look at.`);
}

module.exports = { PROGRAMMES, TYPED, WATCHED, loadTypes, saveTypes, placeNew, addListed, typesOn, rowsOfPage, rowsOfPdf, applyTypes, fillGaps, watch, compareWatched, main };
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
