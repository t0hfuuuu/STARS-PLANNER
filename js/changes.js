// For the add/drop period: finds the fewest changes from the indexes a student has now to a timetable that works,
// and an order for making them that never clashes along the way.
//
// Each course is { code, now, others, drop, swap }.
//   now     the choice they hold, or null for a course to add
//   others  the choices they would accept instead
//   drop    true when they want to leave the course
//   stay    false when the choice they hold won't do

const fitsWith = (choice, held) => held.every((h) => h.code === choice.code || !choicesClash(h, choice));

// Works out a safe order. At every step the new class must not clash with the classes still held.
// Moves come first, because STARS keeps the old place if the new one is full. Dropping comes last, for the same reason.
// target: { code: choice }. Returns a list of steps, or null when two classes are in each other's way.
function orderSteps(courses, target) {
  const jobs = [
    ...courses.filter((c) => c.now && !c.drop && target[c.code] !== c.now).map((c) => ({ type: c.swap ? 'swap' : 'move', code: c.code, from: c.now, to: target[c.code] })),
    ...courses.filter((c) => !c.now).map((c) => ({ type: 'add', code: c.code, to: target[c.code] })),
    ...courses.filter((c) => c.drop).map((c) => ({ type: 'drop', code: c.code, from: c.now })),
  ];
  const dead = new Set();
  const go = (held, done, steps) => {
    if (steps.length === jobs.length) return steps;
    if (dead.has(done)) return null;
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      if ((done >> i) & 1 || (job.to && !fitsWith(job.to, held))) continue;
      const next = held.filter((h) => h.code !== job.code);
      if (job.to) next.push(job.to);
      const rest = go(next, done | (1 << i), [...steps, job]);
      if (rest) return rest;
    }
    dead.add(done);
    return null;
  };
  return go(courses.filter((c) => c.now).map((c) => c.now), 0, []);
}

// Two classes can each be waiting for the other to move. Moving one of them somewhere else first can free them.
function orderWithStop(courses, target) {
  const moving = courses.filter((c) => c.now && !c.drop && !c.swap && target[c.code] !== c.now),
    held = courses.filter((c) => c.now).map((c) => c.now);
  for (const c of moving)
    for (const stop of c.others) {
      if (stop === target[c.code] || !fitsWith(stop, held)) continue;
      const rest = orderSteps(courses.map((o) => (o === c ? { ...c, now: stop } : o)), target);
      if (rest) return [{ type: 'move', code: c.code, from: c.now, to: stop, stop: true }, ...rest];
    }
  return null;
}

// The last way out: drop a course first and add it back in the new index. The place could be lost, so it is marked as a risk.
function orderWithRisk(courses, target) {
  const moving = courses.filter((c) => c.now && !c.drop && !c.swap && target[c.code] !== c.now);
  for (const c of moving) {
    const rest = orderSteps(courses.map((o) => (o === c ? { ...c, now: null } : o)), target);
    if (rest) return [{ type: 'drop', code: c.code, from: c.now, risk: true }, ...rest];
  }
  return null;
}

// Goes through the timetables that need exactly this many moves. cap is the most class hours allowed in one day.
function* walkMoves(lists, moves, found, budget, cap = 99) {
  const { sorted, n, fits, start } = prepare(lists);
  const picked = new Array(n),
    hours = [0, 0, 0, 0, 0, 0, 0];
  function* go(i, open, left) {
    if (i === n) {
      if (left) return;
      const got = new Array(n);
      for (let j = 0; j < n; j++) got[sorted[j].i] = picked[j];
      return found(got);
    }
    if (left > n - i) return;
    const { choices } = sorted[i];
    for (let k = 0; k < choices.length; k++) {
      if (!((open[i][k >> 5] >>> (k & 31)) & 1) || choices[k].cost > left) continue;
      if (--budget.left < 0) return;
      if (budget.left % 2000 === 0) yield;
      const next = open.slice();
      let ok = true;
      for (let j = i + 1; j < n && ok; j++) ok = Boolean((next[j] = both(open[j], fits[i][k][j])));
      if (!ok) continue;
      picked[i] = choices[k];
      const day = choices[k].hours;
      for (let d = 0; d < 7; d++) hours[d] += day[d];
      if (cap > 98 || hours.every((h) => h < cap)) yield* go(i + 1, next, left - choices[k].cost);
      for (let d = 0; d < 7; d++) hours[d] -= day[d];
      if (budget.left < 0) return;
    }
  }
  if (n) yield* go(0, start, moves);
}

const dropsFirst = (steps) => {
  const drop = steps.findIndex((s) => s.type === 'drop');
  return Number(drop >= 0 && steps.slice(drop).some((s) => s.type === 'add'));
};

// Is this week worth another change? It should save a day, or an hour of waiting, or make the longest day shorter.
const worthIt = (week, than, mode) =>
  mode === 'pack'
    ? week.days < than.days || (week.days === than.days && week.gap <= than.gap - 60)
    : Math.round(week.busiest) < Math.round(than.busiest) || (Math.round(week.busiest) === Math.round(than.busiest) && week.gap <= than.gap - 60);

// Returns a list of ways, the ones with the fewest changes first: { week, steps, moves, risky }.
// After the fewest changes it also looks at one or two more, in case they give a clearly better week.
function* findChanges(courses, mode, most = 9, extra = 2) {
  if (!courses.length) return [];
  const staying = courses.filter((c) => !c.drop),
    lists = staying.map((c) => [
      ...(c.now && c.stay !== false ? [{ ...c.now, real: c.now, cost: 0 }] : []),
      ...c.others.map((x) => ({ ...x, real: x, cost: c.now ? 1 : 0 })),
    ]);
  if (lists.some((l) => !l.length)) return [];
  if (!lists.length) return [{ week: null, steps: orderSteps(courses, {}), moves: 0, risky: false }];
  const order = mode === 'pack' ? byPack : byEven,
    canMove = staying.filter((c) => c.now && c.others.length).length,
    ways = [];
  let first = -1,
    later = []; // ways that need a stop on the way, so they count as one more change
  const risky = [];
  for (let moves = 0; moves <= canMove + 1; moves++) {
    if (first >= 0 && moves > first + extra) break;
    let batch = [];
    const budget = { left: 120000 };
    if (moves <= canMove)
      yield* walkMoves(lists, moves, (got) => {
        batch.push({ got, week: measure(got) });
        if (batch.length > 900) batch = batch.sort((a, b) => order(a.week, b.week)).slice(0, 300);
      }, budget);
    batch.sort((a, b) => order(a.week, b.week));
    const here = later;
    later = [];
    let tried = 0;
    for (const { got, week } of batch) {
      if (here.length >= most || tried++ > 250) break;
      if (tried % 20 === 0) yield;
      const target = Object.fromEntries(got.map((x) => [x.code, x.real])),
        steps = orderSteps(courses, target);
      if (steps) here.push({ week, steps, moves, risky: false });
      else if (later.length < 3 && tried < 40) {
        const stopped = orderWithStop(courses, target);
        if (stopped) later.push({ week, steps: stopped, moves: moves + 1, risky: false });
        else if (!risky.length) {
          const risk = orderWithRisk(courses, target);
          if (risk) risky.push({ week, steps: risk, moves, risky: true });
        }
      }
    }
    // A way that keeps the old course until the new one is in comes before one that has to drop first.
    here.sort((a, b) => dropsFirst(a.steps) - dropsFirst(b.steps) || order(a.week, b.week));
    if (first < 0 && here.length) {
      first = moves;
      ways.push(...here.slice(0, most));
    } else if (first >= 0) ways.push(...here.filter((w) => worthIt(w.week, ways[0].week, mode)).slice(0, 3));
  }
  return ways.length ? ways : risky;
}

// ---- Getting back to the timetable the student planned ----

const weekHours = (slots) => slots.reduce((sum, s) => sum + ((s.e - s.s) / 60) * (weeksIn(s.w) / 13), 0);
function sharedHours(a, b) {
  let sum = 0;
  for (const x of a)
    for (const y of b) {
      const both = Math.min(x.e, y.e) - Math.max(x.s, y.s);
      if (x.d === y.d && both > 0) sum += (both / 60) * (weeksIn(x.w & y.w) / 13);
    }
  return sum;
}
// How far a choice is from the planned one, in hours a week that moved. The same times count as no difference.
// A course that wasn't planned counts half of the hours it takes from time the plan left free.
function hoursOff(choice, planned, all) {
  if (!planned) return (weekHours(choice.slots) - sharedHours(choice.slots, all)) / 2;
  const off = weekHours(choice.slots) + weekHours(planned.slots) - 2 * sharedHours(choice.slots, planned.slots);
  return off < 0.01 ? 0 : off + 0.05; // the small extra prefers one course far off over two slightly off
}

// Finds the timetable closest to the plan for every number of moves. planned is { code: choice }.
// Returns the closest one first, then ways with fewer changes that don't get as close: { week, steps, moves, off, risky }.
function* findClosest(courses, planned, mode) {
  const staying = courses.filter((c) => !c.drop);
  if (!staying.length) return courses.length ? [{ week: null, steps: orderSteps(courses, {}), moves: 0, off: 0, risky: false }] : [];
  const all = Object.values(planned).flatMap((p) => p.slots),
    lists = staying.map((c) =>
      [...(c.now && c.stay !== false ? [{ ...c.now, real: c.now, cost: 0 }] : []), ...c.others.map((x) => ({ ...x, real: x, cost: c.now ? 1 : 0 }))]
        .map((x) => ({ ...x, off: hoursOff(x, planned[c.code], all) }))
        .sort((a, b) => a.off - b.off || a.cost - b.cost),
    );
  if (lists.some((l) => !l.length)) return [];
  const { sorted, n, fits, start } = prepare(lists),
    least = new Array(n + 1).fill(0),
    KEEP = 24,
    found = Array.from({ length: n + 1 }, () => []); // the closest timetables for each number of moves
  for (let i = n - 1; i >= 0; i--) least[i] = least[i + 1] + sorted[i].choices[0].off;
  const worst = (k) => (found[k].length < KEEP ? Infinity : found[k][found[k].length - 1].off);
  const picked = new Array(n);
  let budget = 400000;
  function* go(i, open, moves, off) {
    if (i === n) {
      const got = new Array(n);
      for (let j = 0; j < n; j++) got[sorted[j].i] = picked[j];
      found[moves].push({ got, off });
      found[moves].sort((a, b) => a.off - b.off);
      found[moves].length = Math.min(found[moves].length, KEEP);
      return;
    }
    const { choices } = sorted[i];
    for (let k = 0; k < choices.length; k++) {
      if (!((open[i][k >> 5] >>> (k & 31)) & 1)) continue;
      const c = choices[k],
        reach = off + c.off + least[i + 1];
      let useful = false;
      for (let m = moves + c.cost; m <= moves + c.cost + n - i - 1 && !useful; m++) useful = reach < worst(m) - 1e-9;
      if (!useful) {
        if (c.cost) break; // the rest are further off still
        continue;
      }
      if (--budget < 0) return;
      if (budget % 2000 === 0) yield;
      const next = open.slice();
      let ok = true;
      for (let j = i + 1; j < n && ok; j++) ok = Boolean((next[j] = both(open[j], fits[i][k][j])));
      if (!ok) continue;
      picked[i] = c;
      yield* go(i + 1, next, moves + c.cost, off + c.off);
    }
  }
  yield* go(0, start, 0, 0);

  const order = mode === 'pack' ? byPack : byEven,
    ways = [];
  let risky = null;
  for (let moves = 0; moves <= n; moves++) {
    const list = found[moves].map((f) => ({ ...f, week: measure(f.got) })).sort((a, b) => Math.round((a.off - b.off) * 20) || order(a.week, b.week));
    let plain = null,
      stop = null;
    for (const { got, week, off } of list) {
      yield;
      const target = Object.fromEntries(got.map((x) => [x.code, x.real])),
        steps = orderSteps(courses, target);
      if (steps) {
        plain = { week, steps, moves, off, risky: false };
        break;
      }
      const stopped = !stop && orderWithStop(courses, target);
      if (stopped) stop = { week, steps: stopped, moves: moves + 1, off, risky: false };
      const risk = !stopped && (!risky || off < risky.off) && orderWithRisk(courses, target);
      if (risk) risky = { week, steps: risk, moves, off, risky: true };
    }
    if (plain) ways.push(plain);
    if (stop && (!plain || stop.off < plain.off - 0.2)) ways.push(stop);
  }
  if (!ways.length) return risky ? [risky] : [];
  // Another change has to bring the student clearly closer to be worth making
  ways.sort((a, b) => a.steps.length - b.steps.length || a.off - b.off);
  const worth = [];
  for (const w of ways) {
    const last = worth[worth.length - 1];
    if (!last || w.off < last.off - 0.2 || (w.off === 0 && last.off > 0)) {
      if (last && last.steps.length === w.steps.length) worth.pop();
      worth.push(w);
    }
  }
  return worth.reverse();
}

// ---- Getting the week the student likes best ----

// Finds the timetable that suits 'pack' or 'even' best, and the best ones that need fewer changes.
// For each number of days in school (or hours on the busiest day) it looks for the fewest moves that get there.
// Returns the best one first: { week, steps, moves, risky }.
function* findFit(courses, mode) {
  const staying = courses.filter((c) => !c.drop);
  if (!staying.length) return courses.length ? [{ week: null, steps: orderSteps(courses, {}), moves: 0, risky: false }] : [];
  const lists = staying.map((c) => [...(c.now && c.stay !== false ? [{ ...c.now, real: c.now, cost: 0 }] : []), ...c.others.map((x) => ({ ...x, real: x, cost: c.now ? 1 : 0 }))]);
  if (lists.some((l) => !l.length)) return [];
  const order = mode === 'pack' ? byPack : byEven,
    byMoves = new Map(), // moves: the best weeks found with that many
    seen = new Set();
  const note = (week) => {
    if (seen.has(week.id)) return;
    seen.add(week.id);
    const got = staying.map((c, i) => lists[i].find((x) => x.nos[0] === week.got[c.code])),
      moves = got.reduce((sum, x) => sum + x.cost, 0);
    if (!byMoves.has(moves)) byMoves.set(moves, []);
    byMoves.get(moves).push({ got, week, moves });
  };
  // The very best weeks, whatever they take
  const { groups } = yield* findBest(lists, mode);
  if (!groups.length) return [];
  for (const g of groups) for (const week of g.plans) note(week);
  // Then the fewest moves for each level, from the best level to worse ones
  const used = lists.flat().reduce((days, x) => days | x.campus, 0);
  let fewest = staying.filter((c) => c.now && c.others.length).length + 1;
  for (let level = groups[0].level; level < 15 && fewest > 0; level++) {
    if (mode === 'pack' && level > 7) break;
    const limits = [];
    if (mode === 'pack') {
      for (let days = 0; days < 128; days++) {
        if (bitsIn(days) !== level || days & ~used) continue;
        const only = lists.map((l) => l.filter((c) => (c.campus & ~days) === 0));
        if (only.every((l) => l.length)) limits.push([only, 99]);
      }
    } else limits.push([lists, level + 0.5]);
    for (let moves = 0; moves < fewest; moves++) {
      let batch = [];
      const budget = { left: 60000 };
      for (const [only, cap] of limits) {
        yield* walkMoves(only, moves, (got) => {
          batch.push(measure(got));
          if (batch.length > 600) batch = batch.sort(order).slice(0, 60);
        }, budget, cap);
        if (budget.left < 0) break;
      }
      if (!batch.length) continue;
      batch.sort(order).slice(0, 60).forEach(note);
      fewest = moves;
    }
  }
  // And the best week for just a few moves, since less waiting can be worth it too
  const canMove = staying.filter((c) => c.now && c.others.length).length;
  for (let moves = 1; moves <= Math.min(4, canMove); moves++) {
    let batch = [];
    yield* walkMoves(lists, moves, (got) => {
      batch.push(measure(got));
      if (batch.length > 600) batch = batch.sort(order).slice(0, 60);
    }, { left: 60000 });
    batch.sort(order).slice(0, 60).forEach(note);
  }
  const ways = [];
  let risky = null;
  for (const moves of [...byMoves.keys()].sort((a, b) => a - b)) {
    const list = byMoves.get(moves).sort((a, b) => order(a.week, b.week)).slice(0, 80);
    let stop = null;
    for (const { got, week } of list) {
      yield;
      const target = Object.fromEntries(got.map((x) => [x.code, x.real])),
        steps = orderSteps(courses, target);
      if (steps) {
        ways.push({ week, steps, moves, risky: false });
        break;
      }
      const stopped = !stop && orderWithStop(courses, target);
      if (stopped) ways.push((stop = { week, steps: stopped, moves: moves + 1, risky: false }));
      const risk = !stop && (!risky || order(week, risky.week) < 0) && orderWithRisk(courses, target);
      if (risk) risky = { week, steps: risk, moves, risky: true };
    }
  }
  if (!ways.length) return risky ? [risky] : [];
  // Every extra change has to make the week clearly better
  ways.sort((a, b) => a.steps.length - b.steps.length || order(a.week, b.week));
  const worth = [];
  for (const w of ways) if (!worth.length || worthIt(w.week, worth[worth.length - 1].week, mode)) worth.push(w);
  return worth.reverse();
}

// Says what is in the way when nothing fits. keep lists the courses the student won't move.
function whyNoChange(courses, blockedOut) {
  const staying = courses.filter((c) => !c.drop),
    choices = (c) => [...(c.now && c.stay !== false ? [c.now] : []), ...c.others];
  const empty = staying.find((c) => !choices(c).length);
  if (empty)
    return blockedOut.includes(empty.code)
      ? { text: `Every index of ${empty.code} has a class in a time you want free.`, codes: [empty.code] }
      : { text: `${empty.code} has no other index to move to.`, codes: [empty.code] };
  for (let i = 0; i < staying.length; i++)
    for (let j = i + 1; j < staying.length; j++)
      if (choices(staying[i]).every((x) => choices(staying[j]).every((y) => choicesClash(x, y))))
        return { text: `${staying[i].code} and ${staying[j].code} clash in every index you allow.`, codes: [staying[i].code, staying[j].code] };
  return { text: 'These courses clash as a group, though any two of them can fit.', codes: [] };
}

// Is there any timetable at all for these courses?
function* canFit(courses) {
  const lists = courses.filter((c) => !c.drop).map((c) => [...(c.now && c.stay !== false ? [c.now] : []), ...c.others]);
  return !lists.length || (yield* countAll(lists, 40000)).total > 0;
}

// Finds index numbers in pasted text. NTU never uses the same index number for two courses in a semester.
// Course codes without an index come back too, so the student can choose the index.
function readIndexes(text) {
  const course = new Map();
  for (const [code, c] of Classes.raw) for (const [no] of c[7]) course.set(no, code);
  const got = {},
    unknown = [];
  for (const no of text.match(/\b\d{5}\b/g) || []) course.has(no) ? (got[course.get(no)] = no) : unknown.push(no);
  for (const code of readCodes(text)) if (!got[code]) Classes.raw.has(code) ? (got[code] = '') : unknown.push(code);
  return { got, unknown: [...new Set(unknown)] };
}

// ---- Matching what was read from a screenshot ----

// Characters the picture reader mixes up. Swapping one of these costs less than a real difference.
const ALIKE = ['0OQDC', '1IL7T', '5S', '8B3', '2Z', '6G8', '9G', '38', '89', '06', '17'];
const alike = (a, b) => ALIKE.some((set) => set.includes(a) && set.includes(b));
// How far a read text is from the real one. Extra characters at the end hardly count, as they come from the next column.
function textCost(read, real) {
  let row = Array.from({ length: read.length + 1 }, (_, j) => j);
  for (let i = 1; i <= real.length; i++) {
    const next = [i];
    for (let j = 1; j <= read.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + (i === real.length ? 0.15 : 1), row[j - 1] + (read[j - 1] === real[i - 1] ? 0 : alike(read[j - 1], real[i - 1]) ? 0.35 : 1));
    row = next;
  }
  return row[read.length];
}

// rows: [{ numbers: ['10090', '10080'], codes: ['SC10O7'] }], with every reading of the same table row.
// An index only counts when it and the course code next to it fit one of NTU's real pairs clearly better than any other.
// If just the code is clear, the course comes back without an index, so the student chooses it.
function matchRows(rows) {
  const pairs = [];
  for (const [code, c] of Classes.raw) for (const [no] of c[7]) pairs.push([no, code]);
  const average = (list, real) => (list.length ? list.reduce((sum, x) => sum + textCost(x, real), 0) / list.length : 2);
  const got = {};
  let missed = 0;
  for (const { numbers, codes } of rows) {
    const codeCost = new Map(),
      costOf = (code) => {
        if (!codeCost.has(code)) codeCost.set(code, average(codes, code));
        return codeCost.get(code);
      };
    let best = null,
      second = 9;
    for (const [no, code] of pairs) {
      const digits = average(numbers, no);
      if (digits > 2) continue;
      const cost = digits * 1.5 + costOf(code);
      if (!best || cost < best.cost) {
        if (best) second = best.cost;
        best = { no, code, cost, digits };
      } else if (cost < second) second = cost;
    }
    // Another course fitting the code better means the index and the code disagree.
    const clear = [...Classes.raw.keys()].map((code) => [costOf(code), code]).sort((a, b) => a[0] - b[0]);
    if (best && best.digits < 0.7 && costOf(best.code) < 2 && costOf(best.code) - clear[0][0] < 0.5 && second - best.cost >= 0.35) {
      got[best.code] = best.no;
      continue;
    }
    if (codes.length && clear[0][0] < 0.8 && clear[1][0] - clear[0][0] >= 0.3) got[clear[0][1]] = got[clear[0][1]] || '';
    else missed++;
  }
  return { got, missed };
}

if (typeof module !== 'undefined') module.exports = { findChanges, findClosest, findFit, hoursOff, orderSteps, whyNoChange, readIndexes, matchRows };
