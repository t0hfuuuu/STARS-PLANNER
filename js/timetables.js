// Finds every timetable without clashes, and puts the best ones first.
//
// 1. Indexes of a course with the same class times count as one choice.
// 2. The finder picks one choice per course and skips any that clash.
// 3. Blocked times remove choices before the search starts.
//
// The search functions are generators (function*). They stop every so often with
// 'yield', so the page can stay smooth while a big search runs.

const REGULAR_WEEKS = 3; // a class held in fewer weeks than this is a one-off

const slotsClash = (a, b) => a.d === b.d && a.s < b.e && b.s < a.e && (a.w & b.w) !== 0;
const choicesClash = (x, y) => x.slots.some((a) => y.slots.some((b) => slotsClash(a, b)));
const bitsIn = (n) => {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};
const weeksIn = (bits) => bitsIn(bits & 0x3ffe);

// NTU classes end 10 minutes early, so 8:30 to 9:20 is one hour of class.
const hoursOf = (slot) => Math.ceil((slot.e - slot.s) / 30) / 2;

// Groups a course's indexes by class times. full = index numbers the student marked as full.
function choicesOf(course, full = []) {
  const groups = new Map();
  for (const index of course.idx) {
    if (full.includes(index.no)) continue;
    const key = index.slots
      .map((s) => [s.d, s.s, s.e, s.w, s.c].join())
      .sort()
      .join('|');
    if (groups.has(key)) groups.get(key).nos.push(index.no);
    else {
      const hours = [0, 0, 0, 0, 0, 0, 0];
      let campus = 0;
      for (const s of index.slots) {
        hours[s.d] += (hoursOf(s) * weeksIn(s.w)) / 13;
        if (weeksIn(s.c) >= REGULAR_WEEKS) campus |= 1 << s.d;
      }
      groups.set(key, { code: course.code, nos: [index.no], slots: index.slots, hours, campus });
    }
  }
  return [...groups.values()];
}

// Does this choice stay out of the blocked times?
// skipOneOffs lets a class held in only one or two weeks through.
const keepsFree = (choice, blocked, skipOneOffs) =>
  !choice.slots.some(
    (s) =>
      !(skipOneOffs && weeksIn(s.w) < REGULAR_WEEKS) &&
      blocked.some((b) => b.d === s.d && b.s < s.e && s.s < b.e),
  );

// For every pair of choices, works out once whether they fit together.
// The answers are kept as bits, so checking many choices at once is quick.
function prepare(lists) {
  const sorted = lists.map((choices, i) => ({ choices, i })).sort((a, b) => a.choices.length - b.choices.length);
  const n = sorted.length;
  const words = sorted.map((l) => Math.ceil(l.choices.length / 32));
  const fits = sorted.map((a, i) =>
    a.choices.map((x) =>
      sorted.map((b, j) => {
        if (j <= i) return null;
        const bits = new Uint32Array(words[j]);
        b.choices.forEach((y, k) => {
          if (!choicesClash(x, y)) bits[k >> 5] |= 1 << (k & 31);
        });
        return bits;
      }),
    ),
  );
  const start = sorted.map((l, j) => {
    const bits = new Uint32Array(words[j]);
    l.choices.forEach((_, k) => (bits[k >> 5] |= 1 << (k & 31)));
    return bits;
  });
  return { sorted, n, words, fits, start };
}

const both = (a, b) => {
  const out = new Uint32Array(a.length);
  let any = 0;
  for (let i = 0; i < a.length; i++) any |= out[i] = a[i] & b[i];
  return any ? out : null;
};

// Counts the timetables. Returns { total, exact }. exact is false if the limit was reached.
function* countAll(lists, limit = 4e6) {
  if (!lists.length || lists.some((l) => !l.length)) return { total: 0, exact: true };
  const { sorted, n, fits, start } = prepare(lists);
  let total = 0,
    steps = 0,
    exact = true;
  function* go(i, open) {
    const bits = open[i];
    if (i === n - 1) {
      for (let w = 0; w < bits.length; w++) total += bitsIn(bits[w]);
      return;
    }
    for (let k = 0; k < sorted[i].choices.length; k++) {
      if (!((bits[k >> 5] >>> (k & 31)) & 1)) continue;
      if (++steps > limit) {
        exact = false;
        return;
      }
      if (steps % 20000 === 0) yield;
      const next = open.slice();
      let ok = true;
      for (let j = i + 1; j < n && ok; j++) ok = Boolean((next[j] = both(open[j], fits[i][k][j])));
      if (ok) yield* go(i + 1, next);
      if (!exact) return;
    }
  }
  yield* go(0, start);
  return { total, exact };
}

// Goes through timetables one by one. No day may have more than maxHours of class.
function* walk(lists, maxHours, found, budget) {
  const { sorted, n, fits, start } = prepare(lists);
  const picked = new Array(n),
    hours = [0, 0, 0, 0, 0, 0, 0];
  // The least each day can still grow by, so hopeless branches stop early.
  const least = Array.from({ length: n + 1 }, () => [0, 0, 0, 0, 0, 0, 0]);
  for (let i = n - 1; i >= 0; i--)
    for (let d = 0; d < 7; d++) least[i][d] = least[i + 1][d] + Math.min(...sorted[i].choices.map((c) => c.hours[d]));
  const roomLeft = (i) => {
    for (let d = 0; d < 7; d++) if (hours[d] + least[i][d] >= maxHours) return false;
    return true;
  };
  function* go(i, open, campus) {
    if (i === n) {
      const got = new Array(n);
      for (let j = 0; j < n; j++) got[sorted[j].i] = picked[j];
      return found(got, campus, hours);
    }
    const { choices } = sorted[i],
      bits = open[i];
    for (let k = 0; k < choices.length; k++) {
      if (!((bits[k >> 5] >>> (k & 31)) & 1)) continue;
      if (--budget.left < 0) return;
      if (budget.left % 2000 === 0) yield;
      const c = choices[k],
        next = open.slice();
      let ok = true;
      for (let j = i + 1; j < n && ok; j++) ok = Boolean((next[j] = both(open[j], fits[i][k][j])));
      if (!ok) continue;
      for (let d = 0; d < 7; d++) hours[d] += c.hours[d];
      if (roomLeft(i + 1)) {
        picked[i] = c;
        yield* go(i + 1, next, campus | c.campus);
      }
      for (let d = 0; d < 7; d++) hours[d] -= c.hours[d];
      if (budget.left < 0) return;
    }
  }
  if (roomLeft(0)) yield* go(0, start, 0);
}

// Everything the page shows about one timetable.
function measure(got) {
  const hours = [0, 0, 0, 0, 0, 0, 0],
    slots = got.flatMap((c) => c.slots.map((s) => ({ ...s, code: c.code, no: c.nos[0] })));
  let campus = 0,
    gap = 0,
    first = 1440,
    last = 0;
  for (const c of got) {
    campus |= c.campus;
    c.hours.forEach((h, d) => (hours[d] += h));
  }
  const usual = slots.filter((s) => weeksIn(s.w) >= REGULAR_WEEKS);
  for (let d = 0; d < 7; d++) {
    const day = usual.filter((s) => s.d === d).sort((a, b) => a.s - b.s);
    let end = 0;
    for (const s of day) {
      first = Math.min(first, s.s);
      last = Math.max(last, s.e);
      if (end && s.s > end) gap += s.s - end;
      end = Math.max(end, s.e);
    }
  }
  const mean = hours.slice(0, 5).reduce((a, b) => a + b, 0) / 5;
  return {
    got: Object.fromEntries(got.map((c) => [c.code, c.nos[0]])),
    same: Object.fromEntries(got.map((c) => [c.code, c.nos])),
    id: got.map((c) => c.nos[0]).join('-'),
    slots,
    hours,
    campus,
    days: bitsIn(campus),
    busiest: Math.max(...hours),
    uneven: hours.slice(0, 5).reduce((t, h) => t + (h - mean) ** 2, 0),
    gap,
    first,
    last,
    oneOffs: slots.filter((s) => weeksIn(s.w) < REGULAR_WEEKS),
  };
}

const byPack = (a, b) => a.days - b.days || a.gap - b.gap || a.busiest - b.busiest;
const byEven = (a, b) =>
  Math.round(a.busiest) - Math.round(b.busiest) || a.uneven - b.uneven || a.gap - b.gap;

// The best timetables first, in groups.
//   'pack' tries weeks with one day on campus, then two, and so on.
//   'even' tries weeks whose busiest day has two hours, then three, and so on.
// So the first groups are the best ones, even when a big search has to stop early.
function* findBest(lists, mode, want = 600) {
  if (!lists.length || lists.some((l) => !l.length)) return { groups: [], complete: true };
  const groups = [],
    order = mode === 'pack' ? byPack : byEven;
  let kept = 0,
    complete = true;

  const levels = mode === 'pack' ? [0, 1, 2, 3, 4, 5, 6, 7] : Array.from({ length: 15 }, (_, i) => i);
  for (const level of levels) {
    if (kept >= want) break;
    const budget = { left: 250000 };
    let batch = [],
      seen = 0;
    const keep = (got) => {
      seen++;
      batch.push(measure(got));
      if (batch.length >= want * 3) batch = batch.sort(order).slice(0, want);
    };
    if (mode === 'pack') {
      // Every way to pick this many days out of the week
      for (let days = 0; days < 128 && budget.left > 0; days++) {
        if (bitsIn(days) !== level) continue;
        const only = lists.map((l) => l.filter((c) => (c.campus & ~days) === 0));
        if (only.some((l) => !l.length)) continue;
        yield* walk(only, 99, (got, campus) => campus === days && keep(got), budget);
      }
    } else yield* walk(lists, level + 0.5, (got, _, hours) => Math.round(Math.max(...hours)) === level && keep(got), budget);
    if (budget.left <= 0) complete = false;
    if (!batch.length) continue;
    batch.sort(order);
    groups.push({ level, seen, all: budget.left > 0, plans: batch.slice(0, want - kept) });
    kept += groups[groups.length - 1].plans.length;
  }
  return { groups, complete };
}

// Explains why nothing fits.
function whyNone(courses, lists, freeLists) {
  const empty = courses.filter((_, i) => !lists[i].length);
  if (empty.length)
    return { text: 'Every index of ' + names(empty.map((c) => c.code)) + ' is marked as full.', drop: empty[0].code };
  const blocked = freeLists ? courses.filter((_, i) => !freeLists[i].length) : [];
  if (blocked.length)
    return {
      text: 'Every index of ' + names(blocked.map((c) => c.code)) + ' has a class in a time you blocked.',
      oneOffs: blocked.every((c) => lists[courses.indexOf(c)].some((x) => x.slots.some((s) => weeksIn(s.w) < REGULAR_WEEKS))),
    };
  const use = freeLists || lists;
  for (let i = 0; i < use.length; i++)
    for (let j = i + 1; j < use.length; j++)
      if (use[i].every((x) => use[j].every((y) => choicesClash(x, y))))
        return {
          text: courses[i].code + ' and ' + courses[j].code + ' clash in every index' + (freeLists ? ' that keeps your blocked times free.' : '.'),
          drop: freeLists ? '' : courses[j].code,
        };
  return { text: freeLists ? 'No timetable keeps all of those times free.' : 'These courses clash as a group, though any two of them can fit.' };
}
const names = (list) => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);

// Runs a search to the end at once (tests), or in short turns so the page stays smooth.
function runNow(search) {
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value;
}
function runSmoothly(search, stillWanted) {
  return new Promise((resolve) => {
    const turn = () => {
      if (!stillWanted()) return resolve(null);
      const until = Date.now() + 14;
      let step;
      do step = search.next();
      while (!step.done && Date.now() < until);
      if (step.done) resolve(step.value);
      else setTimeout(turn);
    };
    turn();
  });
}

if (typeof module !== 'undefined')
  module.exports = { choicesOf, keepsFree, countAll, findBest, whyNone, measure, runNow, runSmoothly, choicesClash, weeksIn, hoursOf, names };
