// Reads a degree audit: the AU Requirements table and the list of courses.
// Works on copied text, and on screenshots with a text reader that runs inside the browser,
// so the picture never leaves the student's device.

const CATEGORIES = [
  { k: 'core', name: 'Core', full: 'Core Courses', color: '#d7143f' },
  { k: 'mpe', name: 'MPE', full: 'Major Prescribed Electives', color: '#12805c' },
  { k: 'cc', name: 'Common Core', full: 'ICC - Common Core', color: '#1d5fb0', icc: true },
  { k: 'csl', name: 'Care, Serve, Learn', full: 'ICC - Care, Serve, Learn', color: '#1d5fb0', icc: true },
  { k: 'ps', name: 'Professional Series', full: 'ICC - Professional Series', color: '#1d5fb0', icc: true },
  { k: 'bde', name: 'BDE', full: 'Broadening and Deepening Electives', color: '#ffb422' },
];
const category = (k) => CATEGORIES.find((c) => c.k === k) || CATEGORIES[0];
const categoryText = (k) => (category(k).icc ? 'ICC, ' : '') + category(k).name;

// Which row of the audit is this? Older intakes use other names for some rows.
const ROW_NAMES = [
  ['letterCore', /letter.?graded\s+core|graded\s+core\s*&/i],
  ['letter', /letter.?graded/i],
  ['csl', /care.{0,3}\s*serve/i],
  ['ps', /professional\s+series|college\s+core/i],
  ['cc', /common\s+core|icc\s+core|ger\b.*core|general education.*core/i],
  ['mpe', /major\s+prescribed|prescribed\s+elective|major\s+pe\b/i],
  ['bde', /broadening|deepening|unrestricted/i],
  ['total', /^\W*total\b/i],
  ['core', /core\s+courses?|^\W*core\b|major\s+core|foundational/i],
];

// Text readers often mix up O and 0, or l and 1.
const asNumber = (word) => {
  const fixed = word.replace(/[OoQ]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss]/g, '5').replace(/[^\d.]/g, '');
  return fixed && Number(fixed) <= 300 ? Number(fixed) : null;
};

// Each row has five numbers: required, earned, registered, pending and balance.
// The balance lets us check that the other four were read correctly.
function readRequirements(text) {
  const rows = {};
  const lines = String(text)
    .replace(/[\u00a0\t ]+/g, ' ')
    .split(/\r?\n/);
  // Join a name that runs over two lines, and tables copied with one cell per line.
  const flat = lines.map((l) => l.trim()).filter(Boolean).join(' ⏎ ');
  const marks = [];
  const label = /(minimum au of letter.?graded core[^\d]{0,40}|minimum au of letter.?graded[^\d]{0,16}|core courses?|major prescribed electives?|icc\W{0,4}common core|common core|(?:icc\W{0,4})?care\W{0,3}serve\W{0,3}learn|(?:icc\W{0,4})?professional series|broadening (?:and|&) deepening electives?|unrestricted electives?|general education requirement\W{0,4}core|\btotal\b(?! au))/gi;
  for (const m of flat.matchAll(label)) marks.push({ at: m.index, end: m.index + m[0].length, text: m[0] });
  marks.forEach((m, i) => {
    const key = (ROW_NAMES.find(([, test]) => test.test(m.text)) || [])[0];
    if (!key || rows[key]) return;
    const cells = flat
      .slice(m.end, i + 1 < marks.length ? marks[i + 1].at : m.end + 80)
      .replace(/major pe courses/i, ' ')
      .split(/[\s⏎]+/)
      .filter((w) => /^\W*[\dOoQIl|]{1,3}(?:\.\d)?\W*$/.test(w) && /[\dOoQIl]/.test(w))
      .map(asNumber)
      .filter((n) => n !== null);
    if (cells.length < 4) return;
    const [n, e, r, p, left] = cells;
    rows[key] = { n, e, r, p, sure: cells.length > 4 && n - e - r - p === left };
  });
  return rows;
}

// Course list rows look like: 2026  2  SC1007 DATA STRUCTURES & ALGORITHMS  3  10090  C  [ICC]
const GROUPS = { ICC: 'cc', PSC: 'ps', PS: 'ps', CSL: 'csl' };
const TYPES = { C: 'core', CORE: 'core', PE: 'mpe', MPE: 'mpe', BDE: 'bde', UE: 'bde' };

// Professional Series courses every degree shares: writing courses, Profession Preparation and internships.
const PS_COURSE = /^(ML0015|HW0[12]\d\d|[A-Z]{2}39[123]0)$/;

function guessCategory(code, year = 0) {
  if (/^(CC\d{4}|ML0004|NH0003|NH0007|SP0061|ET0001|HY0001|ML0003|RE0011)$/.test(code)) return 'cc'; // RE0011 is for REP. ET0001, HY0001 and ML0003 are GER Core, for older intakes
  if (/^(CL\d{4}|NH0001)$/.test(code)) return 'csl';
  if (/^(ML0015|HW0188|HW0288|SC100[123]|[A-Z]{2}39[12]0)$/.test(code)) return 'ps'; // 3910 and 3920 are internships
  if (/^L[A-Z]\d/.test(code)) return 'bde';
  return year >= 4 || /^[A-Z]{2}4/.test(code) ? 'mpe' : 'core';
}

function readCourseList(text) {
  const flat = String(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[|[\]{}_—]+/g, ' ')
    .replace(/\s+/g, ' ');
  // A zero is sometimes read as O0, so five characters starting with O are allowed too.
  const codes = [...flat.matchAll(/\b([A-Z]{2})([\dOoQIl]{4}|O[\dOoQIl]{4})([A-Z]?)\b/g)].filter(
    (m) => /\d{2}/.test(m[2]) && m[1] !== 'AY',
  );
  const courses = [];
  codes.forEach((m, i) => {
    const code = m[1] + m[2].slice(-4).replace(/[OoQ]/g, '0').replace(/[Il]/g, '1') + m[3];
    if (courses.some((c) => c.code === code)) return;
    const before = flat.slice(Math.max(0, m.index - 16), m.index);
    const after = flat.slice(m.index + m[0].length, i + 1 < codes.length ? codes[i + 1].index : m.index + 160);
    const when = before.match(/(20\d\d)\s+(\d)\s*$/);
    const cells = after.match(/^\s*(.*?)\s+(\d(?:\.\d)?)\s*(?:AU)?\s+(\d{5})\b\s*(C|CORE|PE|MPE|BDE|UE)?\b\s*(ICC|PSC|PS|CSL)?\b/i);
    let rest = '',
      name = cells ? cells[1] : (after.match(/^\s*([A-Z][A-Z&+,:'’()\- ]{3,90}?)(?=\s+\d|\s*$)/) || [])[1] || '';
    if (cells) rest = after.slice(cells[0].length); // a long name can run on after the numbers
    const extra = rest.replace(/20\d\d\s+\d\s*$/, '').match(/^\s*([A-Z][A-Z&+,:'’()\- ]{2,60})\s*$/);
    if (extra) name += ' ' + extra[1];
    const type = cells && cells[4] ? cells[4].toUpperCase() : '',
      group = cells && cells[5] ? cells[5].toUpperCase() : '';
    courses.push({
      code,
      name: (KNOWN_COURSES[code] || [])[0] || tidyName(name.replace(/[^A-Za-z&+,:'’()\- ]/g, ' ')),
      au: cells ? Number(cells[2]) : 0,
      cat: GROUPS[group] || TYPES[type] || guessCategory(code),
      read: Boolean(GROUPS[group] || TYPES[type]), // the type came from the audit, not from a guess
      term: when ? when[1] + '-' + when[2] : '',
    });
  });
  // The latest semester on the list is the one being taken now.
  const latest = courses.map((c) => c.term).sort().pop() || '';
  return courses.map((c) => ({ ...c, latest: Boolean(latest) && c.term === latest }));
}

// ---- Screenshots ----

// Table lines confuse the text reader, and so do cells that are centred next to a name
// with two lines. So this wipes out the lines, lifts every cell to the top of its row,
// and makes the picture bigger.
function cleanPicture(image) {
  const width = image.naturalWidth || image.width,
    height = image.naturalHeight || image.height;
  const flat = makeCanvas(width, height),
    f = flat.getContext('2d', { willReadFrequently: true });
  f.drawImage(image, 0, 0, width, height);
  const picture = f.getImageData(0, 0, width, height),
    px = picture.data,
    grey = new Uint8Array(width * height);
  let sum = 0;
  for (let i = 0; i < grey.length; i++)
    sum += grey[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
  if (sum / grey.length < 110) for (let i = 0; i < grey.length; i++) grey[i] = 255 - grey[i]; // dark mode

  // Long dark runs are table lines, not letters.
  const DARK = 150,
    wipe = new Uint8Array(grey.length),
    acrossAt = new Uint32Array(height),
    downAt = new Uint32Array(width);
  const findLines = (step, count, starts, need, tally) => {
    starts.forEach((start, line) => {
      let run = 0;
      for (let i = 0; i <= count; i++) {
        const at = start + i * step;
        if (i < count && grey[at] < DARK) run++;
        else {
          if (run >= need) {
            tally[line] += run;
            for (let k = 1; k <= run; k++) wipe[at - k * step] = 1;
          }
          run = 0;
        }
      }
    });
  };
  findLines(1, width, Array.from({ length: height }, (_, y) => y * width), Math.max(40, width * 0.03), acrossAt);
  findLines(width, height, Array.from({ length: width }, (_, x) => x), Math.max(17, height * 0.02), downAt);
  for (let i = 0; i < grey.length; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = wipe[i] || grey[i] > 175 ? 255 : grey[i];
    px[i * 4 + 3] = 255;
  }
  f.putImageData(picture, 0, 0);

  const ink = (x, y) => px[(y * width + x) * 4] < DARK;
  const rows = spacesBetween(acrossAt, width * 0.45),
    columns = spacesBetween(downAt, height * 0.45);
  if (columns.length < 4 || rows.length < 3) return enlarge(flat);

  const out = makeCanvas(width + columns.length * 14, height + rows.length * 14),
    o = out.getContext('2d');
  let y = 10;
  for (const [top, bottom] of rows) {
    let tallest = 0;
    columns.forEach(([left, right], c) => {
      let y0 = -1,
        y1 = -1;
      for (let yy = top; yy < bottom; yy++)
        for (let xx = left; xx < right; xx++)
          if (ink(xx, yy)) {
            if (y0 < 0) y0 = yy;
            y1 = yy;
            break;
          }
      if (y0 < 0) return;
      const h = y1 - y0 + 3;
      o.drawImage(flat, left, y0 - 1, right - left, h, left + c * 14, y, right - left, h);
      tallest = Math.max(tallest, h);
    });
    if (tallest) y += tallest + 12;
  }
  const cut = makeCanvas(out.width, y + 10);
  cut.getContext('2d').drawImage(out, 0, 0);
  return enlarge(cut);
}
function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}
function enlarge(canvas) {
  const scale = Math.max(1, Math.min(4, 2600 / canvas.width, Math.sqrt(9e6 / (canvas.width * canvas.height))));
  const big = makeCanvas(canvas.width * scale, canvas.height * scale),
    b = big.getContext('2d');
  b.imageSmoothingQuality = 'high';
  b.drawImage(canvas, 0, 0, big.width, big.height);
  return big;
}
// The gaps between table lines are the rows or columns.
function spacesBetween(tally, need) {
  const gaps = [];
  let last = -1;
  tally.forEach((n, i) => {
    if (n < need) return;
    if (last >= 0 && i - last > 9) gaps.push([last + 1, i]);
    last = i;
  });
  return gaps;
}

let reader;
function loadReader() {
  if (!reader)
    reader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'lib/tesseract/tesseract.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('reader'));
      document.head.append(script);
    }).then(async () => {
      const at = new URL('lib/tesseract/', document.baseURI).href;
      const worker = await Tesseract.createWorker('eng', 1, {
        workerPath: at + 'worker.min.js',
        corePath: at,
        langPath: at,
        workerBlobURL: false,
      });
      await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      return worker;
    });
  reader.catch(() => (reader = null));
  return reader;
}

async function readPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const worker = await loadReader();
    const { data } = await worker.recognize(cleanPicture(image));
    return data.text;
  } finally {
    URL.revokeObjectURL(url);
  }
}

if (typeof module !== 'undefined')
  module.exports = { CATEGORIES, category, categoryText, readRequirements, readCourseList, guessCategory, PS_COURSE };// Reads a degree audit: the AU Requirements table and the list of courses.
// Works on copied text, and on screenshots with a text reader that runs inside the browser,
// so the picture never leaves the student's device.

const CATEGORIES = [
  { k: 'core', name: 'Core', full: 'Core Courses', color: '#d7143f' },
  { k: 'mpe', name: 'MPE', full: 'Major Prescribed Electives', color: '#12805c' },
  { k: 'cc', name: 'Common Core', full: 'ICC - Common Core', color: '#1d5fb0', icc: true },
  { k: 'csl', name: 'Care, Serve, Learn', full: 'ICC - Care, Serve, Learn', color: '#1d5fb0', icc: true },
  { k: 'ps', name: 'Professional Series', full: 'ICC - Professional Series', color: '#1d5fb0', icc: true },
  { k: 'bde', name: 'BDE', full: 'Broadening and Deepening Electives', color: '#ffb422' },
];
const category = (k) => CATEGORIES.find((c) => c.k === k) || CATEGORIES[0];
const categoryText = (k) => (category(k).icc ? 'ICC, ' : '') + category(k).name;

// Which row of the audit is this? Older intakes use other names for some rows.
const ROW_NAMES = [
  ['letterCore', /letter.?graded\s+core|graded\s+core\s*&/i],
  ['letter', /letter.?graded/i],
  ['csl', /care.{0,3}\s*serve/i],
  ['ps', /professional\s+series|college\s+core/i],
  ['cc', /common\s+core|icc\s+core|ger\b.*core|general education.*core/i],
  ['mpe', /major\s+prescribed|prescribed\s+elective|major\s+pe\b/i],
  ['bde', /broadening|deepening|unrestricted/i],
  ['total', /^\W*total\b/i],
  ['core', /core\s+courses?|^\W*core\b|major\s+core|foundational/i],
];

// Text readers often mix up O and 0, or l and 1.
const asNumber = (word) => {
  const fixed = word.replace(/[OoQ]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss]/g, '5').replace(/[^\d.]/g, '');
  return fixed && Number(fixed) <= 300 ? Number(fixed) : null;
};

// Each row has five numbers: required, earned, registered, pending and balance.
// The balance lets us check that the other four were read correctly.
function readRequirements(text) {
  const rows = {};
  const lines = String(text)
    .replace(/[\u00a0\t ]+/g, ' ')
    .split(/\r?\n/);
  // Join a name that runs over two lines, and tables copied with one cell per line.
  const flat = lines.map((l) => l.trim()).filter(Boolean).join(' ⏎ ');
  const marks = [];
  const label = /(minimum au of letter.?graded core[^\d]{0,40}|minimum au of letter.?graded[^\d]{0,16}|core courses?|major prescribed electives?|icc\W{0,4}common core|common core|(?:icc\W{0,4})?care\W{0,3}serve\W{0,3}learn|(?:icc\W{0,4})?professional series|broadening (?:and|&) deepening electives?|unrestricted electives?|general education requirement\W{0,4}core|\btotal\b(?! au))/gi;
  for (const m of flat.matchAll(label)) marks.push({ at: m.index, end: m.index + m[0].length, text: m[0] });
  marks.forEach((m, i) => {
    const key = (ROW_NAMES.find(([, test]) => test.test(m.text)) || [])[0];
    if (!key || rows[key]) return;
    const cells = flat
      .slice(m.end, i + 1 < marks.length ? marks[i + 1].at : m.end + 80)
      .replace(/major pe courses/i, ' ')
      .split(/[\s⏎]+/)
      .filter((w) => /^\W*[\dOoQIl|]{1,3}(?:\.\d)?\W*$/.test(w) && /[\dOoQIl]/.test(w))
      .map(asNumber)
      .filter((n) => n !== null);
    if (cells.length < 4) return;
    const [n, e, r, p, left] = cells;
    rows[key] = { n, e, r, p, sure: cells.length > 4 && n - e - r - p === left };
  });
  return rows;
}

// Course list rows look like: 2026  2  SC1007 DATA STRUCTURES & ALGORITHMS  3  10090  C  [ICC]
const GROUPS = { ICC: 'cc', PSC: 'ps', PS: 'ps', CSL: 'csl' };
const TYPES = { C: 'core', CORE: 'core', PE: 'mpe', MPE: 'mpe', BDE: 'bde', UE: 'bde' };

// Professional Series courses every degree shares: writing courses, Profession Preparation and internships.
const PS_COURSE = /^(ML0015|HW0[12]\d\d|[A-Z]{2}39[123]0)$/;

function guessCategory(code, year = 0) {
  if (/^(CC\d{4}|ML0004|NH0003|NH0007|SP0061|ET0001|HY0001|ML0003|RE0011)$/.test(code)) return 'cc'; // RE0011 is for REP. ET0001, HY0001 and ML0003 are GER Core, for older intakes
  if (/^(CL\d{4}|NH0001)$/.test(code)) return 'csl';
  if (/^(ML0015|HW0188|HW0288|SC100[123]|[A-Z]{2}39[12]0)$/.test(code)) return 'ps'; // 3910 and 3920 are internships
  if (/^L[A-Z]\d/.test(code)) return 'bde';
  return year >= 4 || /^[A-Z]{2}4/.test(code) ? 'mpe' : 'core';
}

function readCourseList(text) {
  const flat = String(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[|[\]{}_—]+/g, ' ')
    .replace(/\s+/g, ' ');
  // A zero is sometimes read as O0, so five characters starting with O are allowed too.
  const codes = [...flat.matchAll(/\b([A-Z]{2})([\dOoQIl]{4}|O[\dOoQIl]{4})([A-Z]?)\b/g)].filter(
    (m) => /\d{2}/.test(m[2]) && m[1] !== 'AY',
  );
  const courses = [];
  codes.forEach((m, i) => {
    const code = m[1] + m[2].slice(-4).replace(/[OoQ]/g, '0').replace(/[Il]/g, '1') + m[3];
    if (courses.some((c) => c.code === code)) return;
    const before = flat.slice(Math.max(0, m.index - 16), m.index);
    const after = flat.slice(m.index + m[0].length, i + 1 < codes.length ? codes[i + 1].index : m.index + 160);
    const when = before.match(/(20\d\d)\s+(\d)\s*$/);
    const cells = after.match(/^\s*(.*?)\s+(\d(?:\.\d)?)\s*(?:AU)?\s+(\d{5})\b\s*(C|CORE|PE|MPE|BDE|UE)?\b\s*(ICC|PSC|PS|CSL)?\b/i);
    let rest = '',
      name = cells ? cells[1] : (after.match(/^\s*([A-Z][A-Z&+,:'’()\- ]{3,90}?)(?=\s+\d|\s*$)/) || [])[1] || '';
    if (cells) rest = after.slice(cells[0].length); // a long name can run on after the numbers
    const extra = rest.replace(/20\d\d\s+\d\s*$/, '').match(/^\s*([A-Z][A-Z&+,:'’()\- ]{2,60})\s*$/);
    if (extra) name += ' ' + extra[1];
    const type = cells && cells[4] ? cells[4].toUpperCase() : '',
      group = cells && cells[5] ? cells[5].toUpperCase() : '';
    courses.push({
      code,
      name: (KNOWN_COURSES[code] || [])[0] || tidyName(name.replace(/[^A-Za-z&+,:'’()\- ]/g, ' ')),
      au: cells ? Number(cells[2]) : 0,
      cat: GROUPS[group] || TYPES[type] || guessCategory(code),
      read: Boolean(GROUPS[group] || TYPES[type]), // the type came from the audit, not from a guess
      term: when ? when[1] + '-' + when[2] : '',
    });
  });
  // The latest semester on the list is the one being taken now.
  const latest = courses.map((c) => c.term).sort().pop() || '';
  return courses.map((c) => ({ ...c, latest: Boolean(latest) && c.term === latest }));
}

// ---- Screenshots ----

// Table lines confuse the text reader, and so do cells that are centred next to a name
// with two lines. So this wipes out the lines, lifts every cell to the top of its row,
// and makes the picture bigger.
function cleanPicture(image) {
  const width = image.naturalWidth || image.width,
    height = image.naturalHeight || image.height;
  const flat = makeCanvas(width, height),
    f = flat.getContext('2d', { willReadFrequently: true });
  f.drawImage(image, 0, 0, width, height);
  const picture = f.getImageData(0, 0, width, height),
    px = picture.data,
    grey = new Uint8Array(width * height);
  let sum = 0;
  for (let i = 0; i < grey.length; i++)
    sum += grey[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
  if (sum / grey.length < 110) for (let i = 0; i < grey.length; i++) grey[i] = 255 - grey[i]; // dark mode

  // Long dark runs are table lines, not letters.
  const DARK = 150,
    wipe = new Uint8Array(grey.length),
    acrossAt = new Uint32Array(height),
    downAt = new Uint32Array(width);
  const findLines = (step, count, starts, need, tally) => {
    starts.forEach((start, line) => {
      let run = 0;
      for (let i = 0; i <= count; i++) {
        const at = start + i * step;
        if (i < count && grey[at] < DARK) run++;
        else {
          if (run >= need) {
            tally[line] += run;
            for (let k = 1; k <= run; k++) wipe[at - k * step] = 1;
          }
          run = 0;
        }
      }
    });
  };
  findLines(1, width, Array.from({ length: height }, (_, y) => y * width), Math.max(40, width * 0.03), acrossAt);
  findLines(width, height, Array.from({ length: width }, (_, x) => x), Math.max(17, height * 0.02), downAt);
  for (let i = 0; i < grey.length; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = wipe[i] || grey[i] > 175 ? 255 : grey[i];
    px[i * 4 + 3] = 255;
  }
  f.putImageData(picture, 0, 0);

  const ink = (x, y) => px[(y * width + x) * 4] < DARK;
  const rows = spacesBetween(acrossAt, width * 0.45),
    columns = spacesBetween(downAt, height * 0.45);
  if (columns.length < 4 || rows.length < 3) return enlarge(flat);

  const out = makeCanvas(width + columns.length * 14, height + rows.length * 14),
    o = out.getContext('2d');
  let y = 10;
  for (const [top, bottom] of rows) {
    let tallest = 0;
    columns.forEach(([left, right], c) => {
      let y0 = -1,
        y1 = -1;
      for (let yy = top; yy < bottom; yy++)
        for (let xx = left; xx < right; xx++)
          if (ink(xx, yy)) {
            if (y0 < 0) y0 = yy;
            y1 = yy;
            break;
          }
      if (y0 < 0) return;
      const h = y1 - y0 + 3;
      o.drawImage(flat, left, y0 - 1, right - left, h, left + c * 14, y, right - left, h);
      tallest = Math.max(tallest, h);
    });
    if (tallest) y += tallest + 12;
  }
  const cut = makeCanvas(out.width, y + 10);
  cut.getContext('2d').drawImage(out, 0, 0);
  return enlarge(cut);
}
function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}
function enlarge(canvas) {
  const scale = Math.max(1, Math.min(4, 2600 / canvas.width, Math.sqrt(9e6 / (canvas.width * canvas.height))));
  const big = makeCanvas(canvas.width * scale, canvas.height * scale),
    b = big.getContext('2d');
  b.imageSmoothingQuality = 'high';
  b.drawImage(canvas, 0, 0, big.width, big.height);
  return big;
}
// The gaps between table lines are the rows or columns.
function spacesBetween(tally, need) {
  const gaps = [];
  let last = -1;
  tally.forEach((n, i) => {
    if (n < need) return;
    if (last >= 0 && i - last > 9) gaps.push([last + 1, i]);
    last = i;
  });
  return gaps;
}

let reader;
function loadReader() {
  if (!reader)
    reader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'lib/tesseract/tesseract.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('reader'));
      document.head.append(script);
    }).then(async () => {
      const at = new URL('lib/tesseract/', document.baseURI).href;
      const worker = await Tesseract.createWorker('eng', 1, {
        workerPath: at + 'worker.min.js',
        corePath: at,
        langPath: at,
        workerBlobURL: false,
      });
      await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      return worker;
    });
  reader.catch(() => (reader = null));
  return reader;
}

async function readPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const worker = await loadReader();
    const { data } = await worker.recognize(cleanPicture(image));
    return data.text;
  } finally {
    URL.revokeObjectURL(url);
  }
}

if (typeof module !== 'undefined')
  module.exports = { CATEGORIES, category, categoryText, readRequirements, readCourseList, guessCategory, PS_COURSE };// Reads a degree audit: the AU Requirements table and the list of courses.
// Works on copied text, and on screenshots with a text reader that runs inside the browser,
// so the picture never leaves the student's device.

const CATEGORIES = [
  { k: 'core', name: 'Core', full: 'Core Courses', color: '#d7143f' },
  { k: 'mpe', name: 'MPE', full: 'Major Prescribed Electives', color: '#12805c' },
  { k: 'cc', name: 'Common Core', full: 'ICC - Common Core', color: '#1d5fb0', icc: true },
  { k: 'csl', name: 'Care, Serve, Learn', full: 'ICC - Care, Serve, Learn', color: '#1d5fb0', icc: true },
  { k: 'ps', name: 'Professional Series', full: 'ICC - Professional Series', color: '#1d5fb0', icc: true },
  { k: 'bde', name: 'BDE', full: 'Broadening and Deepening Electives', color: '#ffb422' },
];
const category = (k) => CATEGORIES.find((c) => c.k === k) || CATEGORIES[0];
const categoryText = (k) => (category(k).icc ? 'ICC, ' : '') + category(k).name;

// Which row of the audit is this? Older intakes use other names for some rows.
const ROW_NAMES = [
  ['letterCore', /letter.?graded\s+core|graded\s+core\s*&/i],
  ['letter', /letter.?graded/i],
  ['csl', /care.{0,3}\s*serve/i],
  ['ps', /professional\s+series|college\s+core/i],
  ['cc', /common\s+core|icc\s+core|ger\b.*core|general education.*core/i],
  ['mpe', /major\s+prescribed|prescribed\s+elective|major\s+pe\b/i],
  ['bde', /broadening|deepening|unrestricted/i],
  ['total', /^\W*total\b/i],
  ['core', /core\s+courses?|^\W*core\b|major\s+core|foundational/i],
];

// Text readers often mix up O and 0, or l and 1.
const asNumber = (word) => {
  const fixed = word.replace(/[OoQ]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss]/g, '5').replace(/[^\d.]/g, '');
  return fixed && Number(fixed) <= 300 ? Number(fixed) : null;
};

// Each row has five numbers: required, earned, registered, pending and balance.
// The balance lets us check that the other four were read correctly.
function readRequirements(text) {
  const rows = {};
  const lines = String(text)
    .replace(/[\u00a0\t ]+/g, ' ')
    .split(/\r?\n/);
  // Join a name that runs over two lines, and tables copied with one cell per line.
  const flat = lines.map((l) => l.trim()).filter(Boolean).join(' ⏎ ');
  const marks = [];
  const label = /(minimum au of letter.?graded core[^\d]{0,40}|minimum au of letter.?graded[^\d]{0,16}|core courses?|major prescribed electives?|icc\W{0,4}common core|common core|(?:icc\W{0,4})?care\W{0,3}serve\W{0,3}learn|(?:icc\W{0,4})?professional series|broadening (?:and|&) deepening electives?|unrestricted electives?|general education requirement\W{0,4}core|\btotal\b(?! au))/gi;
  for (const m of flat.matchAll(label)) marks.push({ at: m.index, end: m.index + m[0].length, text: m[0] });
  marks.forEach((m, i) => {
    const key = (ROW_NAMES.find(([, test]) => test.test(m.text)) || [])[0];
    if (!key || rows[key]) return;
    const cells = flat
      .slice(m.end, i + 1 < marks.length ? marks[i + 1].at : m.end + 80)
      .replace(/major pe courses/i, ' ')
      .split(/[\s⏎]+/)
      .filter((w) => /^\W*[\dOoQIl|]{1,3}(?:\.\d)?\W*$/.test(w) && /[\dOoQIl]/.test(w))
      .map(asNumber)
      .filter((n) => n !== null);
    if (cells.length < 4) return;
    const [n, e, r, p, left] = cells;
    rows[key] = { n, e, r, p, sure: cells.length > 4 && n - e - r - p === left };
  });
  return rows;
}

// Course list rows look like: 2026  2  SC1007 DATA STRUCTURES & ALGORITHMS  3  10090  C  [ICC]
const GROUPS = { ICC: 'cc', PSC: 'ps', PS: 'ps', CSL: 'csl' };
const TYPES = { C: 'core', CORE: 'core', PE: 'mpe', MPE: 'mpe', BDE: 'bde', UE: 'bde' };

// Professional Series courses every degree shares: writing courses, Profession Preparation and internships.
const PS_COURSE = /^(ML0015|HW0[12]\d\d|[A-Z]{2}39[123]0)$/;

function guessCategory(code, year = 0) {
  if (/^(CC\d{4}|ML0004|NH0003|NH0007|SP0061|ET0001|HY0001|ML0003|RE0011)$/.test(code)) return 'cc'; // RE0011 is for REP. ET0001, HY0001 and ML0003 are GER Core, for older intakes
  if (/^(CL\d{4}|NH0001)$/.test(code)) return 'csl';
  if (/^(ML0015|HW0188|HW0288|SC100[123]|[A-Z]{2}39[12]0)$/.test(code)) return 'ps'; // 3910 and 3920 are internships
  if (/^L[A-Z]\d/.test(code)) return 'bde';
  return year >= 4 || /^[A-Z]{2}4/.test(code) ? 'mpe' : 'core';
}

function readCourseList(text) {
  const flat = String(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[|[\]{}_—]+/g, ' ')
    .replace(/\s+/g, ' ');
  // A zero is sometimes read as O0, so five characters starting with O are allowed too.
  const codes = [...flat.matchAll(/\b([A-Z]{2})([\dOoQIl]{4}|O[\dOoQIl]{4})([A-Z]?)\b/g)].filter(
    (m) => /\d{2}/.test(m[2]) && m[1] !== 'AY',
  );
  const courses = [];
  codes.forEach((m, i) => {
    const code = m[1] + m[2].slice(-4).replace(/[OoQ]/g, '0').replace(/[Il]/g, '1') + m[3];
    if (courses.some((c) => c.code === code)) return;
    const before = flat.slice(Math.max(0, m.index - 16), m.index);
    const after = flat.slice(m.index + m[0].length, i + 1 < codes.length ? codes[i + 1].index : m.index + 160);
    const when = before.match(/(20\d\d)\s+(\d)\s*$/);
    const cells = after.match(/^\s*(.*?)\s+(\d(?:\.\d)?)\s*(?:AU)?\s+(\d{5})\b\s*(C|CORE|PE|MPE|BDE|UE)?\b\s*(ICC|PSC|PS|CSL)?\b/i);
    let rest = '',
      name = cells ? cells[1] : (after.match(/^\s*([A-Z][A-Z&+,:'’()\- ]{3,90}?)(?=\s+\d|\s*$)/) || [])[1] || '';
    if (cells) rest = after.slice(cells[0].length); // a long name can run on after the numbers
    const extra = rest.replace(/20\d\d\s+\d\s*$/, '').match(/^\s*([A-Z][A-Z&+,:'’()\- ]{2,60})\s*$/);
    if (extra) name += ' ' + extra[1];
    const type = cells && cells[4] ? cells[4].toUpperCase() : '',
      group = cells && cells[5] ? cells[5].toUpperCase() : '';
    courses.push({
      code,
      name: (KNOWN_COURSES[code] || [])[0] || tidyName(name.replace(/[^A-Za-z&+,:'’()\- ]/g, ' ')),
      au: cells ? Number(cells[2]) : 0,
      cat: GROUPS[group] || TYPES[type] || guessCategory(code),
      read: Boolean(GROUPS[group] || TYPES[type]), // the type came from the audit, not from a guess
      term: when ? when[1] + '-' + when[2] : '',
    });
  });
  // The latest semester on the list is the one being taken now.
  const latest = courses.map((c) => c.term).sort().pop() || '';
  return courses.map((c) => ({ ...c, latest: Boolean(latest) && c.term === latest }));
}

// ---- Screenshots ----

// Table lines confuse the text reader, and so do cells that are centred next to a name
// with two lines. So this wipes out the lines, lifts every cell to the top of its row,
// and makes the picture bigger.
function cleanPicture(image) {
  const width = image.naturalWidth || image.width,
    height = image.naturalHeight || image.height;
  const flat = makeCanvas(width, height),
    f = flat.getContext('2d', { willReadFrequently: true });
  f.drawImage(image, 0, 0, width, height);
  const picture = f.getImageData(0, 0, width, height),
    px = picture.data,
    grey = new Uint8Array(width * height);
  let sum = 0;
  for (let i = 0; i < grey.length; i++)
    sum += grey[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
  if (sum / grey.length < 110) for (let i = 0; i < grey.length; i++) grey[i] = 255 - grey[i]; // dark mode

  // Long dark runs are table lines, not letters.
  const DARK = 150,
    wipe = new Uint8Array(grey.length),
    acrossAt = new Uint32Array(height),
    downAt = new Uint32Array(width);
  const findLines = (step, count, starts, need, tally) => {
    starts.forEach((start, line) => {
      let run = 0;
      for (let i = 0; i <= count; i++) {
        const at = start + i * step;
        if (i < count && grey[at] < DARK) run++;
        else {
          if (run >= need) {
            tally[line] += run;
            for (let k = 1; k <= run; k++) wipe[at - k * step] = 1;
          }
          run = 0;
        }
      }
    });
  };
  findLines(1, width, Array.from({ length: height }, (_, y) => y * width), Math.max(40, width * 0.03), acrossAt);
  findLines(width, height, Array.from({ length: width }, (_, x) => x), Math.max(17, height * 0.02), downAt);
  for (let i = 0; i < grey.length; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = wipe[i] || grey[i] > 175 ? 255 : grey[i];
    px[i * 4 + 3] = 255;
  }
  f.putImageData(picture, 0, 0);

  const ink = (x, y) => px[(y * width + x) * 4] < DARK;
  const rows = spacesBetween(acrossAt, width * 0.45),
    columns = spacesBetween(downAt, height * 0.45);
  if (columns.length < 4 || rows.length < 3) return enlarge(flat);

  const out = makeCanvas(width + columns.length * 14, height + rows.length * 14),
    o = out.getContext('2d');
  let y = 10;
  for (const [top, bottom] of rows) {
    let tallest = 0;
    columns.forEach(([left, right], c) => {
      let y0 = -1,
        y1 = -1;
      for (let yy = top; yy < bottom; yy++)
        for (let xx = left; xx < right; xx++)
          if (ink(xx, yy)) {
            if (y0 < 0) y0 = yy;
            y1 = yy;
            break;
          }
      if (y0 < 0) return;
      const h = y1 - y0 + 3;
      o.drawImage(flat, left, y0 - 1, right - left, h, left + c * 14, y, right - left, h);
      tallest = Math.max(tallest, h);
    });
    if (tallest) y += tallest + 12;
  }
  const cut = makeCanvas(out.width, y + 10);
  cut.getContext('2d').drawImage(out, 0, 0);
  return enlarge(cut);
}
function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}
function enlarge(canvas) {
  const scale = Math.max(1, Math.min(4, 2600 / canvas.width, Math.sqrt(9e6 / (canvas.width * canvas.height))));
  const big = makeCanvas(canvas.width * scale, canvas.height * scale),
    b = big.getContext('2d');
  b.imageSmoothingQuality = 'high';
  b.drawImage(canvas, 0, 0, big.width, big.height);
  return big;
}
// The gaps between table lines are the rows or columns.
function spacesBetween(tally, need) {
  const gaps = [];
  let last = -1;
  tally.forEach((n, i) => {
    if (n < need) return;
    if (last >= 0 && i - last > 9) gaps.push([last + 1, i]);
    last = i;
  });
  return gaps;
}

let reader;
function loadReader() {
  if (!reader)
    reader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'lib/tesseract/tesseract.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('reader'));
      document.head.append(script);
    }).then(async () => {
      const at = new URL('lib/tesseract/', document.baseURI).href;
      const worker = await Tesseract.createWorker('eng', 1, {
        workerPath: at + 'worker.min.js',
        corePath: at,
        langPath: at,
        workerBlobURL: false,
      });
      await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      return worker;
    });
  reader.catch(() => (reader = null));
  return reader;
}

async function readPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const worker = await loadReader();
    const { data } = await worker.recognize(cleanPicture(image));
    return data.text;
  } finally {
    URL.revokeObjectURL(url);
  }
}

if (typeof module !== 'undefined')
  module.exports = { CATEGORIES, category, categoryText, readRequirements, readCourseList, guessCategory, PS_COURSE };
