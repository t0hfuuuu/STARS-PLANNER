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

// Goes through the timetables that need exactly this many moves.
function* walkMoves(lists, moves, found, budget) {
  const { sorted, n, fits, start } = prepare(lists);
  const picked = new Array(n);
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
      yield* go(i + 1, next, left - choices[k].cost);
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

if (typeof module !== 'undefined') module.exports = { findChanges, orderSteps, whyNoChange, readIndexes, matchRows };
