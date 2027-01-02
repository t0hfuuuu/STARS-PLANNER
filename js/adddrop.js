// The add/drop page: the student enters the indexes they have and what they want to change.
// It shows the fewest changes that get them there, in an order that keeps their places. changes.js does the thinking.

// NTU registers students for these. They can't be added, dropped or moved, only swapped with another student.
const SWAP_ONLY = /^(CC\d|ML0004)/;
// NTUMods shows the places left in each index. This site can't, because it only reads NTU's pages once a day.
const TOO_MANY = 30; // AU. More than this in one semester means something was entered twice or by mistake.
const PLACES_PAGE = 'https://ntumods.com/mods/';
const blankMoves = () => ({ ...blankState().plan.moves, semester: Classes.semester });
const movesOf = (plan) => (plan.moves && plan.moves.semester === Classes.semester ? plan.moves : blankMoves());
const setMoves = (change) =>
  Store.setPlan((p) => {
    const m = movesOf(p);
    return { moves: { ...m, ...(typeof change === 'function' ? change(m) : change) } };
  });
// Anything that changes what the student wants also clears the timetable they had picked
const wantMoves = (change) => setMoves((m) => ({ goal: null, ...change(m) }));
const without = (map, code) => Object.fromEntries(Object.entries(map).filter(([k]) => k !== code));

// 'AY2026 Semester 2' becomes '2026-2'
const termOf = (text) => ((text || '').match(/^AY(\d{4}) Semester (\d)/) || []).slice(1).join('-');
const addDropText = () => {
  const dates = addDrop(termOf(Classes.semester));
  return dates ? dates.text : '';
};
function AddDropNotice() {
  const dates = addDrop(currentTerm());
  if (!dates || !dates.near) return null;
  return html`<p class="notice adn"><span>${dates.text}</span><a class="u" href="#/planner/change">Plan your changes</a></p>`;
}

// ---- The timetable they planned ----

// The locked plan, as { code: index }. If this page has replaced the locked plan since, the one from before counts.
const plannedGot = (plan) => movesOf(plan).orig || (plan.semester === Classes.semester && lockedPlan(plan) ? plan.saved.got : null);
const pickIndex = (code, no) => {
  const course = Classes.get(code);
  return course && course.idx.some((x) => x.no === no) ? { ...choicesOf(onlyIndex(course, no))[0], nos: [no] } : null;
};
// The same plan as { code: choice }. Indexes NTU no longer has are left out.
const plannedChoices = (plan) => Object.fromEntries(Object.entries(plannedGot(plan) || {}).map(([code, no]) => [code, pickIndex(code, no)]).filter(([, x]) => x));
const aimsAtPlan = (plan) => movesOf(plan).aim === 'plan' && Object.keys(plannedChoices(plan)).length > 0;
// 'plan' gets them back to their plan, 'fit' finds the week that suits them best, 'own' makes just the changes they ask for
const aimOf = (plan) => (movesOf(plan).aim === 'plan' ? (aimsAtPlan(plan) ? 'plan' : 'own') : movesOf(plan).aim);
// Times to keep free and the kind of week they like: the same as in Plan, until they change it on this page
const planPrefs = (plan) => ({ blocked: plan.blocked, mode: plan.mode, skipOneOffs: plan.skipOneOffs });
const prefsOf = (plan) => (aimOf(plan) !== 'plan' && movesOf(plan).prefs) || planPrefs(plan);
const sameTimes = (a, b) => Boolean(a && b) && hoursOff(a, b, []) === 0;

// What the page is aiming for right now. A timetable picked for another plan doesn't count any more.
const aimKey = (plan) => (aimsAtPlan(plan) ? 'plan:' + Object.entries(plannedGot(plan)).flat().join() : aimOf(plan) + JSON.stringify(prefsOf(plan)));
const goalOf = (plan) => (movesOf(plan).goalFor === aimKey(plan) ? movesOf(plan).goal : null);

// Courses to add: the ones the student typed, and the planned ones they didn't get
function addsOf(plan) {
  const m = movesOf(plan),
    missing = aimsAtPlan(plan) && Object.keys(m.now).length ? Object.keys(plannedChoices(plan)).filter((c) => !(c in m.now) && !m.skip.includes(c) && !SWAP_ONLY.test(c)) : [];
  return [...new Set([...m.add, ...missing])].filter((c) => !(c in m.now));
}
const leaveOut = (codes) => wantMoves((x) => ({ add: x.add.filter((c) => !codes.includes(c)), skip: [...new Set([...x.skip, ...codes])] }));

// ---- Working it out ----

// Only the days and times, so an index that just uses other weeks counts as the same
const dayTimes = (choice) => choice.slots.map((s) => [s.kind, s.d, s.s].join()).sort().join('|');

// Turns what the student entered into the form changes.js needs.
function moveCourses(plan) {
  const m = movesOf(plan),
    prefs = prefsOf(plan),
    strict = aimOf(plan) === 'fit', // then even a course that can't move has to stay out of the times to keep free
    free = (x) => keepsFree(x, prefs.blocked, prefs.skipOneOffs),
    missing = [],
    blockedOut = [];
  const courses = Object.entries(m.now).map(([code, no]) => {
    const course = Classes.get(code),
      has = course && course.idx.some((x) => x.no === no);
    if (!has) return void missing.push(code);
    const how = m.how[code] || (SWAP_ONLY.test(code) ? 'keep' : ''),
      now = choicesOf(onlyIndex(course, no))[0],
      all = how === 'keep' || how === 'drop' ? [] : choicesOf(course, plan.full[code] || []).filter((x) => !x.nos.includes(no)),
      wants = how.startsWith('to:') ? all.filter((x) => x.nos.includes(how.slice(3))).map((x) => ({ ...x, nos: [how.slice(3), ...x.nos.filter((n) => n !== how.slice(3))] })) : all.filter(free),
      moving = how === 'move' || how.startsWith('to:'),
      elsewhere = how === 'move' ? wants.filter((x) => dayTimes(x) !== dayTimes(now)) : [],
      others = elsewhere.length ? elsewhere : wants,
      stay = (how === 'keep' && !strict) || (!moving && free(now)) || how === 'drop';
    if (!stay && all.length && !others.length) blockedOut.push(code);
    return { code, now, others, stay, drop: how === 'drop', swap: SWAP_ONLY.test(code), fixed: how === 'keep' };
  });
  for (const code of addsOf(plan)) {
    const course = Classes.get(code);
    if (!course || m.now[code] || !course.idx.length) continue;
    const all = choicesOf(course, plan.full[code] || []),
      others = all.filter(free);
    if (all.length && !others.length) blockedOut.push(code);
    courses.push({ code, now: null, others, drop: false, swap: false });
  }
  return { courses: courses.filter(Boolean), missing, blockedOut };
}

// The way to the timetable the student picked earlier, from wherever they are now
function wayTo(courses, goal) {
  const staying = courses.filter((c) => !c.drop),
    target = {};
  if (Object.keys(goal).length !== staying.length) return null;
  for (const c of staying) {
    const to = [c.now, ...c.others].find((x) => x && x.nos.includes(goal[c.code]));
    if (!to) return null;
    target[c.code] = to;
  }
  const safe = orderSteps(courses, target) || orderWithStop(courses, target),
    steps = safe || orderWithRisk(courses, target);
  return steps && { week: staying.length ? measure(staying.map((c) => target[c.code])) : null, steps, risky: !safe };
}

// When nothing fits, this tries small changes to what the student asked for, and returns the ones that work.
// Each one is { text, plan }, where plan holds what to save when the student picks it.
function* findFixes(plan) {
  const m = movesOf(plan),
    adds = addsOf(plan),
    tries = [];
  const moves = (change) => ({ moves: { ...m, goal: null, ...change } });
  const release = (code) => moves({ how: { ...m.how, [code]: SWAP_ONLY.test(code) ? 'any' : '' } }),
    leave = (codes, from = m) => ({ add: from.add.filter((c) => !codes.includes(c)), skip: [...from.skip, ...codes], how: { ...from.how, ...Object.fromEntries(codes.filter((c) => c in m.now).map((c) => [c, 'drop'])) } });
  const kept = Object.keys(m.now).filter((c) => (m.how[c] || (SWAP_ONLY.test(c) ? 'keep' : '')) === 'keep' && (Classes.get(c) || { idx: [] }).idx.length > 1);
  for (const c of kept) tries.push({ text: `Let ${c} ${SWAP_ONLY.test(c) ? 'swap' : 'move'}`, plan: release(c) });
  for (const c of [...Object.keys(m.now), ...adds]) if ((plan.full[c] || []).length) tries.push({ text: `Use the full indexes of ${c} again`, plan: { ...moves({}), full: { ...plan.full, [c]: [] } } });
  const prefs = prefsOf(plan),
    keepFree = (blocked) => (aimOf(plan) === 'plan' ? { ...moves({}), blocked } : moves({ prefs: { ...prefs, blocked } }));
  if (prefs.blocked.length > 1) for (const b of prefs.blocked) tries.push({ text: `Allow classes ${blockText(b)}`, plan: keepFree(prefs.blocked.filter((x) => x !== b)) });
  if (prefs.blocked.length) tries.push({ text: prefs.blocked.length > 1 ? 'Allow classes at any time' : `Allow classes ${blockText(prefs.blocked[0])}`, plan: keepFree([]) });
  // In a search for better times, a swap comes last, as it needs another student
  if (aimOf(plan) === 'fit') tries.sort((a, b) => a.text.endsWith(' swap') - b.text.endsWith(' swap'));
  const canLeave = [...adds, ...Object.keys(m.now).filter((c) => !SWAP_ONLY.test(c) && m.how[c] !== 'drop')],
    words = (c) => (adds.includes(c) ? 'Leave out ' : 'Drop ') + c;
  for (const c of canLeave) tries.push({ text: words(c), plan: moves(leave([c])) });
  const works = function* (list, most = 6) {
    const good = [];
    for (const t of list) {
      if (yield* canFit(moveCourses({ ...plan, ...t.plan }).courses)) good.push(t);
      if (good.length === most) break;
      yield;
    }
    return good;
  };
  const one = yield* works(tries),
    inPairs = (codes) => codes.flatMap((a, i) => codes.slice(i + 1).map((b) => ({ text: words(a).slice(0, -a.length) === words(b).slice(0, -b.length) ? `${words(a)} and ${b}` : `${words(a)} and ${words(b).toLowerCase().replace(b.toLowerCase(), b)}`, plan: moves(leave([a, b])) })));
  // If the only ways are to give up a new course, also look for a way to keep it
  if (one.length && one.every((t) => t.text.startsWith('Leave out'))) return [...one, ...(yield* works(inPairs(canLeave.filter((c) => !adds.includes(c))), 2))];
  return one.length ? one : yield* works(inPairs(canLeave));
}

// Why no timetable fits, with the times they want free in mind
function whyNoFit(plan, courses, blockedOut) {
  const { blocked } = prefsOf(plan),
    stuck = aimOf(plan) === 'fit' && courses.find((c) => c.fixed && c.now && !c.stay);
  if (stuck)
    return {
      text: `${stuck.code} ${stuck.now.nos[0]} is in a time you want free, and ${stuck.swap ? 'you can only change it by swapping with another student' : 'you chose to keep it'}.`,
      codes: [stuck.code],
    };
  const why = whyNoChange(courses, blockedOut);
  return why.codes.length || !blocked.length ? why : { ...why, text: `No mix of indexes keeps ${joinWords(blocked.map(blockText))} free.` };
}

function useChanges(plan) {
  const m = movesOf(plan),
    [answer, setAnswer] = useState({ busy: true });
  const toPlan = aimsAtPlan(plan);
  const goal = goalOf(plan),
    key = JSON.stringify([m.now, m.how, addsOf(plan), goal, toPlan && plannedGot(plan), plan.full, prefsOf(plan), aimOf(plan), Classes.state]);
  useEffect(() => {
    if (Classes.state !== 'ready') return;
    let wanted = true;
    const { courses, missing, blockedOut } = moveCourses(plan);
    setAnswer((a) => ({ ...a, busy: true }));
    const { mode } = prefsOf(plan);
    runSmoothly(toPlan ? findClosest(courses, plannedChoices(plan), mode) : aimOf(plan) === 'fit' ? findFit(courses, mode) : findChanges(courses, mode), () => wanted).then((ways) => {
      if (!ways) return;
      const picked = goal && wayTo(courses, goal);
      const way = picked || ways[0] || null,
        why = !way && courses.length ? whyNoFit(plan, courses, blockedOut) : null;
      setAnswer({ busy: false, courses, missing, ways, way, why, fixes: null });
      if (why && !missing.length) runSmoothly(findFixes(plan), () => wanted).then((fixes) => fixes && setAnswer((a) => ({ ...a, fixes })));
    });
    return () => (wanted = false);
  }, [key]);
  return answer;
}

// Makes course codes and index numbers bold, so they stand out in a sentence
const boldCodes = (text) => String(text).split(/\b([A-Z]{2}\d{4}[A-Z]?|\d{5})\b/).map((part, i) => (i % 2 ? html`<b class="cdx">${part}</b>` : part));

// ---- What the student has now ----

function NowBox({ plan }) {
  const [text, setText] = useState(''),
    [problem, setProblem] = useState(''),
    [picture, setPicture] = useState({ step: '' }),
    [open, setOpen] = useState(false);
  const m = movesOf(plan),
    some = Object.keys(m.now).length > 0,
    plans = savedPlans(plan).map((p, i) => [p && savedWeek({ ...plan, saved: p }) && p.got, i]).filter(([got]) => got);
  const add = (got) => wantMoves((now) => ({ now: { ...now.now, ...got }, add: now.add.filter((c) => !(c in got)) }));
  // A whole list replaces the one before it, since STARS always shows every course. Returns what was there before.
  const take = (got) => {
    const now = movesOf(Store.state.plan),
      earlier = Object.keys(now.now).some((c) => !(c in got)) ? now.now : null;
    if (Object.keys(got).length) setMoves({ ...blankMoves(), aim: now.aim, prefs: now.prefs, orig: now.orig, now: got, add: now.add.filter((c) => !(c in got)) });
    return earlier;
  };
  const readFile = async (file) => {
    setProblem('');
    setPicture({ step: 'reading' });
    try {
      const { rows, count } = await readIndexPicture(file),
        { got } = matchRows(rows),
        codes = Object.keys(got),
        left = count > codes.length && count < 13 ? count - codes.length : 0;
      const earlier = take(got);
      setPicture(
        codes.length
          ? { step: 'done', text: `Added ${plural(codes.length, 'course')}. ${left ? `STARS shows ${count}, so add the other ${left > 1 ? left : 'one'} yourself. ` : ''}Check each index against STARS.`, short: left > 0, earlier, got }
          : { step: 'none', text: "We couldn't find your indexes in that picture. Crop it to the table in STARS, or type them." },
      );
    } catch (error) {
      console.error(error);
      setPicture({ step: 'none', text: "We couldn't open that picture. Try another one, or type your indexes." });
    }
  };
  // Lets students paste a screenshot straight into the box
  const paste = (e) => {
    const file = [...((e.clipboardData && e.clipboardData.files) || [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    readFile(file);
  };
  const submit = (e) => {
    e.preventDefault();
    setPicture({ step: '' });
    const { got, unknown } = readIndexes(text);
    if (Object.keys(got).length > 2) {
      const earlier = take(got);
      if (earlier) setPicture({ step: 'done', text: `Added ${plural(Object.keys(got).length, 'course')}.`, earlier, got });
    } else if (Object.keys(got).length) {
      const now = { ...m.now, ...got },
        pair = Object.keys(got).flatMap((a) => Object.keys(now).filter((b) => b !== a && now[a] && now[b] && choicesClash(pickIndex(a, now[a]), pickIndex(b, now[b]))).map((b) => [a, b]))[0];
      if (pair) return setProblem(`${pair[0]} ${now[pair[0]]} clashes with ${pair[1]} ${now[pair[1]]}, so you can't have both. Check the number in STARS.`);
      add(got);
    }
    setProblem(
      unknown.length
        ? `NTU has no undergraduate class for ${joinWords(unknown)} in ${ntuTermText(Classes.semester)}. Check the number.`
        : Object.keys(got).length || !text.trim()
          ? ''
          : 'Type a course code such as SC2001, or a 5-digit index.',
    );
    if (Object.keys(got).length) setText('');
  };
  const note =
    picture.step &&
    (some || picture.step !== 'done') &&
    html`<p class=${'sht ' + (picture.step === 'none' || picture.short ? 'no-go' : '')} role="status">
      ${picture.step === 'reading' ? 'Reading your screenshot. The first time takes a little longer.' : picture.text}
      ${picture.earlier &&
      html`${' '}This replaced your earlier list.${' '}
        <button type="button" class="u" onClick=${() => (add({ ...picture.earlier, ...picture.got }), setPicture({ step: '' }))}>Keep both instead</button>`}
    </p>`;
  if (some && !open)
    return html`<div class="find">
      ${note}
      <button type="button" class="u" onClick=${() => setOpen(true)}>Add more, or use a new screenshot</button>
    </div>`;
  return html`<form class="find" onSubmit=${submit}>
    <div class="shot"><${PictureButton} onPicture=${readFile} go>Add a STARS screenshot<//></div>
    ${note}
    <label for="have">Or type your index numbers</label>
    <div class="ty1">
      <input
        id="have"
        type="text"
        autocomplete="off"
        spellcheck="false"
        placeholder="10249"
        aria-describedby="have-note"
        value=${text}
        onInput=${(e) => (setText(e.target.value), setProblem(''))}
        onPaste=${paste}
      />
      <button type="submit" class="b" disabled=${Classes.state !== 'ready'}>Add</button>
    </div>
    <p id="have-note" class=${problem ? 'bad' : 'hint'} role="status">${problem || 'You can paste your list or a screenshot here too.'}</p>
    ${some && html`<button type="button" class="u" onClick=${() => setOpen(false)}>Close</button>`}
    ${!some &&
    plans.length > 0 &&
    html`<div class="lk use">
      ${plans.map(([got, i]) => html`<button type="button" class="b" key=${i} onClick=${() => (setPicture({ step: '' }), add(got))}>${i ? `I got Plan ${i + 1}` : 'I got everything I planned'}</button>`)}
    </div>`}
  </form>`;
}

const timesText = (slots) => {
  const own = slots.filter((s) => s.kind !== 'LEC');
  return (own.length ? own : slots).map((s) => `${KIND_NAMES[s.kind] || 'Class'} ${DAY_SHORT[s.d]} ${clock(s.s)}${weeksIn(s.w) < 9 ? `, ${weeksText(s.w)}` : ''}`).join('. ');
};

// Indexes the student marked as full, with a way to use them again
function FullNote({ plan, code }) {
  const full = plan.full[code] || [];
  if (!full.length) return null;
  return html`<small>
    Skipping ${joinWords(full)}, marked as full.${' '}
    <button type="button" class="u" onClick=${() => Store.setPlan((p) => ({ moves: { ...movesOf(p), goal: null }, full: { ...p.full, [code]: [] } }))}>Use ${full.length > 1 ? 'them' : 'it'} again</button>
  </small>`;
}

// The indexes a student can move a course to. Every one of them ends in a timetable without clashes.
// also lists the other courses that have to move for it, because they clash with it now.
// Returns { free: [no], swap: [{ no, also }], left: how many can't fit }
function* openIndexes(plan, code) {
  const m = movesOf(plan),
    course = Classes.get(code),
    { courses } = moveCourses({ ...plan, moves: { ...m, how: without(m.how, code), aim: 'own', prefs: { ...prefsOf(plan), blocked: [] } } }),
    mine = courses.find((c) => c.code === code),
    rest = courses.filter((c) => c.now && c.code !== code),
    held = rest.filter((c) => !c.drop).map((c) => c.now),
    out = { free: [], swap: [], left: 0 };
  for (const x of choicesOf(course, plan.full[code] || [])) {
    yield;
    const nos = x.nos.filter((no) => no !== m.now[code]);
    if (!nos.length) continue;
    if (fitsWith(x, held)) {
      out.free.push(...nos);
      continue;
    }
    const ways = yield* findChanges([...rest, { ...mine, others: [x], stay: false }], prefsOf(plan).mode, 1, 0);
    const also = ways[0] && !ways[0].risky && [...new Set(ways[0].steps.filter((s) => s.code !== code && s.type !== 'drop').map((s) => s.code))];
    if (also) out.swap.push(...nos.map((no) => ({ no, also })));
    else out.left += nos.length;
  }
  return out;
}

// Chooses what happens to one course. Indexes that can't fit aren't offered.
function PickIndex({ plan, code, how, first, swap }) {
  const [list, setList] = useState(null);
  const m = movesOf(plan),
    course = Classes.get(code),
    key = JSON.stringify([m.now, without(m.how, code), plan.full[code]]);
  useEffect(() => {
    let wanted = true;
    setList(null);
    runSmoothly(openIndexes(plan, code), () => wanted).then((got) => got && setList(got));
    return () => (wanted = false);
  }, [key]);
  const label = (no) => `${no}: ${timesText(course.idx.find((x) => x.no === no).slots)}`,
    picked = how.startsWith('to:') ? how.slice(3) : '',
    known = list && (list.free.includes(picked) || list.swap.some((x) => x.no === picked)),
    chosen = list && list.swap.find((x) => x.no === picked);
  return html`<label class="ixs">Change to
      <select value=${how} onChange=${(e) => wantMoves((x) => ({ how: e.target.value ? { ...x.how, [code]: e.target.value } : without(x.how, code) }))}>
        ${first.map(([value, name]) => html`<option key=${value} value=${value}>${name}</option>`)}
        ${picked && !known && html`<option value=${how}>${label(picked)}</option>`}
        ${!list && html`<option disabled>Checking which indexes fit</option>`}
        ${list && list.free.length > 0 && html`<optgroup label="Fits your timetable">${list.free.map((no) => html`<option key=${no} value=${'to:' + no}>${label(no)}</option>`)}</optgroup>`}
        ${list && list.swap.length > 0 && html`<optgroup label="Fits if another course moves too">${list.swap.map(({ no, also }) => html`<option key=${no} value=${'to:' + no}>${no}, and move ${joinWords(also)}: ${timesText(course.idx.find((x) => x.no === no).slots)}</option>`)}</optgroup>`}
      </select>
    </label>
    ${chosen && html`<small class="mvt">${boldCodes(`${picked} clashes with what you have now, so ${joinWords(chosen.also)} ${chosen.also.length > 1 ? 'move' : 'moves'} too. Both are in your steps.`)}</small>`}
    ${list && !list.free.length && !list.swap.length && html`<small>No other index of this course fits.</small>`}
    ${list && list.left > 0 && (list.free.length > 0 || list.swap.length > 0) && html`<small>Indexes that can't fit are left out.</small>`}`;
}

// Each course is one line, so the whole list fits beside the timetable. Edit or Change opens the choices.
function NowList({ plan, state, next }) {
  const [open, setOpen] = useState('');
  const m = movesOf(plan),
    toPlan = aimsAtPlan(plan),
    brief = aimOf(plan) !== 'own';
  return Object.entries(m.now).map(([code, no]) => {
    const course = Classes.get(code);
    if (!course) return null;
    const index = course.idx.find((x) => x.no === no),
      swap = SWAP_ONLY.test(code),
      one = course.idx.length < 2,
      how = m.how[code] || (swap ? 'keep' : ''),
      planned = aimsAtPlan(plan) ? plannedChoices(plan)[code] : null,
      mine = index && pickIndex(code, no);
    const first = swap
      ? [['keep', `Keep ${no}`], ['any', 'Swap only if needed'], ['move', 'Any other time']]
      : one
        ? [['', `Keep ${no}`], ['drop', 'Drop this course']]
        : [['', { plan: 'Match my plan', fit: 'Best fit for my times', own: 'Move only if needed' }[aimOf(plan)]], ['keep', `Keep ${no}`], ['move', 'Any other time'], ['drop', 'Drop this course']];
    // An index that clashes with the others can't be the one STARS gave them
    const clashing = (x) => Object.entries(m.now).find(([c, n]) => c !== code && pickIndex(c, n) && choicesClash(pickIndex(c, n), pickIndex(code, x)));
    const moving = how === 'move' || how.startsWith('to:');
    if (index && open !== code) {
      const asked = how === 'drop' ? '' : moving ? (swap ? 'Swap is in your steps' : how === 'move' ? 'You want another time' : `You chose ${how.slice(3)}`) : how === 'keep' && !swap ? 'You want to keep this index' : '';
      const to = next ? next[code] || '' : no,
        stays = to === no;
      return html`<div class="crs one" key=${code} data-course=${code}>
        <div class="crt">
          <h4>${code}</h4>
          <button type="button" class="u" aria-label=${(brief ? 'Edit ' : 'Change ') + code} onClick=${() => setOpen(code)}>${brief ? 'Edit' : 'Change'}</button>
        </div>
        <div class="ixp">
          <span class=${'ix ' + (stays ? 'eq' : 'was')} data-week="got" data-no=${no}>${m.done.some((d) => d.code === code) ? 'Now' : 'Got'} <b>${no}</b></span>
          ${!stays && (to ? html`<span class="ix new" data-week="new" data-no=${to}>Change to <b>${to}</b></span>` : html`<small>Drop</small>`)}
          ${stays && brief && next && (toPlan && sameTimes(planned, mine) ? html`<small class="asp"><${Icon} name="check" size=${15} />As planned</small>` : html`<small>No change</small>`)}
        </div>
        ${!brief && html`<small>${timesText(index.slots)}</small>`}
        ${asked && html`<small>${asked}</small>`}
        <${FullNote} ...${{ plan, code }} />
      </div>`;
    }
    return html`<div class=${'crs mov' + (how === 'drop' ? ' dropd' : '')} key=${code} data-course=${code}>
      <div class="crt">
        <h4><${Swatch} color=${category(courseType(course, state).cat).color} />${code}</h4>
        <span>${course.au} AU</span>
        <button type="button" class="rm" aria-label=${`Take ${code} off this list`} onClick=${() => wantMoves((x) => ({ now: without(x.now, code), how: without(x.how, code) }))}><${Icon} name="cross" /></button>
      </div>
      <p>${course.name}</p>
      <label class="ixs">Index you have now
        <select value=${index ? no : ''} onChange=${(e) => wantMoves((x) => ({ now: { ...x.now, [code]: e.target.value } }))}>
          ${!index && html`<option value="">Choose</option>`}
          ${course.idx.map((x) => {
            const other = index && x.no !== no && clashing(x.no);
            return html`<option key=${x.no} value=${x.no} disabled=${Boolean(other)}>${x.no}${other ? `, clashes with ${other[0]}` : ''}</option>`;
          })}
        </select>
      </label>
      ${index ? html`<small>${timesText(index.slots)}</small>` : html`<small class="no-go">Choose your index to go on</small>`}
      ${index && html`<${PickIndex} ...${{ plan, code, how, first, swap }} />`}
      <${FullNote} ...${{ plan, code }} />
      ${swap && html`<small>NTU places you in this course. You can only swap it with another student.</small>`}
      ${index && html`<button type="button" class="u" onClick=${() => setOpen('')}>Close</button>`}
    </div>`;
  });
}

function AddList({ plan, state, next }) {
  const m = movesOf(plan),
    adds = addsOf(plan),
    codes = [...Object.keys(m.now), ...adds];
  return adds.map((code, i) => {
    const course = Classes.get(code);
    if (!course) return null;
    const check = canTake(course, state, codes);
    return html`<div class="crs" key=${code} data-course=${code}>
      <div class="crt">
        <h4><${Swatch} color=${category(courseType(course, state).cat).color} />${code}</h4>
        <span>${course.au} AU</span>
        <button type="button" class="rm" aria-label=${'Remove ' + code} onClick=${() => leaveOut([code])}><${Icon} name="cross" /></button>
      </div>
      <p>${course.name}</p>
      ${next && next[code] && html`<div class="ixp"><span class="ix new" data-week="new" data-no=${next[code]}>Add <b>${next[code]}</b></span></div>`}
      ${!m.add.includes(code) && html`<small class="off1">In your plan, but you didn't get it</small>`}
      ${adds.length > 1 &&
      html`<small>Choice ${i + 1} on your waitlist.${' '}${i > 0 && html`<button type="button" class="u" aria-label=${`Move ${code} up`} onClick=${() => setMoves({ add: adds.map((c, n) => (n === i - 1 ? adds[i] : n === i ? adds[i - 1] : c)) })}>Move up</button>`}</small>`}
      <${FullNote} ...${{ plan, code }} />
      ${!course.idx.length && html`<small>No class times, so it fits any timetable</small>`}
      ${SWAP_ONLY.test(code) && html`<small class="no-go"><${Icon} name="alert" size="16" />NTU places students in this course, so you can't add it yourself</small>`}
      ${check.why && html`<small class=${check.ok ? '' : 'no-go'}>${!check.ok && html`<${Icon} name="alert" size="16" />`}${check.why}</small>`}
    </div>`;
  });
}

// ---- The steps ----

function CopyNumber({ text }) {
  const [done, setDone] = useState(false);
  const copy = () => copyText(text).then((ok) => ok && (setDone(true), setTimeout(() => setDone(false), 2000)));
  return html`<button type="button" class="cpy" aria-label=${done ? text + ' copied' : 'Copy ' + text} onClick=${copy}>${text}<${Icon} name=${done ? 'check' : 'copy'} size=${15} /></button>`;
}

// Marks a step as done: what the student has now changes, and the rest of the steps stay the same.
function finish(step, way) {
  setMoves((m) => {
    const from = step.from ? step.from.nos[0] : '',
      to = step.to ? step.to.nos[0] : '';
    return {
      goal: way.week ? way.week.got : {},
      goalFor: aimKey(Store.state.plan),
      now: to ? { ...m.now, [step.code]: to } : without(m.now, step.code),
      how: without(m.how, step.code),
      skip: step.type === 'drop' && !step.risk ? [...m.skip, step.code] : m.skip, // so a planned course they dropped doesn't come back
      add: step.risk ? [step.code, ...m.add] : m.add.filter((c) => c !== step.code),
      done: [...m.done, { type: step.type, code: step.code, from, to, how: m.how[step.code] || '' }],
    };
  });
}
function undo() {
  setMoves((m) => {
    const last = m.done[m.done.length - 1];
    return {
      now: last.from ? { ...m.now, [last.code]: last.from } : without(m.now, last.code),
      how: last.how ? { ...m.how, [last.code]: last.how } : without(m.how, last.code),
      skip: m.skip.filter((c) => c !== last.code),
      add: last.type === 'add' ? [...m.add, last.code] : m.add.filter((c) => c !== last.code),
      done: m.done.slice(0, -1),
    };
  });
}
const madeText = (d) =>
  d.type === 'add' ? `Added ${d.code} ${d.to}` : d.type === 'drop' ? `Dropped ${d.code} ${d.from}` : `${d.type === 'swap' ? 'Swapped' : 'Moved'} ${d.code} from ${d.from} to ${d.to}`;

function Step({ step, n, steps, rank, ready, open, weeks, frame, onOpen, onDone, onFull }) {
  const to = step.to && step.to.nos[0],
    same = step.to ? step.to.nos.slice(1, 5) : [],
    later = steps.slice(n).find((s) => s.to && step.from && choicesClash(s.to, step.from)),
    risk = step.risk || (step.type === 'drop' && later),
    number = open ? html`<${CopyNumber} text=${to} />` : html`<b>${to}</b>`;
  const title = {
    move: html`Change <b>${step.code}</b> from ${step.from && step.from.nos[0]} to ${number}${step.stop && ' for now'}`,
    swap: html`Swap <b>${step.code}</b> to ${number}`,
    add: html`Add <b>${step.code}</b> ${number}`,
    drop: html`Drop <b>${step.code}</b>`,
  }[step.type];
  const note = {
    move: step.stop
      ? `This makes room for step ${n + 1}. You move it again later.`
      : `In STARS, use Change Index Number. If it's full, you keep ${step.from && step.from.nos[0]}.`,
    swap: html`Find a student with this index who wants yours. <a class="u" href="https://ntumods.com/index-marketplace" target="_blank" rel="noopener noreferrer">NTUMods has a swap page</a>. Never send anyone your password.`,
    add: `It goes on the waitlist${rank ? ` as choice ${rank}` : ''}, and NTU gives out places daily. Wait until you get it.`,
    drop: step.risk
      ? `The old and new index block each other's way, so you have to drop it first. You could lose your place.`
      : later
        ? `It clashes with ${later.code}, so it has to go first. You may not get this place back.`
        : steps.length > 1
          ? 'Do this last, so you keep your place until the rest is done.'
          : 'You may not get this place back.',
  }[step.type];
  return html`<li class=${(risk ? 'rk' : '') + (open ? '' : ' shut')}>
    <span class="no" aria-hidden="true">${n}</span>
    <div>
      <h3>${title}${!open && html`<button type="button" class="u" aria-label=${`See step ${n}`} onClick=${onOpen}>See timetable</button>`}</h3>
      ${(open || risk || step.stop) && html`<p>${typeof note === 'string' ? boldCodes(note) : note}</p>`}
      ${step.to && html`<p class="t2 sm">${timesText(step.to.slots)}${open && same.length > 0 ? `. Same times: ${same.join(', ')}` : ''}</p>`}
      ${open &&
      html`<div class="lk">
        <button type="button" class=${'b' + (ready ? ' go' : '')} disabled=${!ready} onClick=${onDone}>I've done this</button>
        ${step.to && step.type !== 'swap' && html`<button type="button" class="b" onClick=${onFull}>${to} is full</button>
          <a class="u" href=${PLACES_PAGE + step.code} target="_blank" rel="noopener noreferrer" aria-label=${`See places left in ${step.code} on NTUMods`}>See places left</a>`}
      </div>
      ${!ready && html`<p class="t2 sm">Do the steps above first.</p>`}
      ${steps.length > 1 && html`<${StepWeeks} step=${step} ...${weeks} frame=${frame} />`}`}
    </div>
  </li>`;
}

// Says where they stand against their plan, and where the steps take them
function Standing({ n, like, all, done }) {
  if (n)
    return html`<p class="cnt" aria-live="polite"><strong>${n}</strong><span>${n === 1 ? 'change' : 'changes'} ${done ? 'left' : 'to make in STARS'}</span></p>
      <p class="std">${n === 1 ? 'This change gets' : 'These changes get'} <b>${like === all ? 'all ' + all : `${like} of ${all}`}</b> courses back to your plan.</p>`;
  return html`<div class="onp" aria-live="polite">
    <h2>${like === all ? "You're on your plan" : 'This is as close as you can get'}</h2>
    <p>${like === all ? `All ${all} courses are at the times you planned. Nothing to change.` : `${like} of ${all} courses are as you planned.`}</p>
  </div>`;
}

// What the student wants from this page
function Aim({ plan, hasPlan }) {
  const aim = aimOf(plan),
    button = (id, text) => html`<button type="button" aria-pressed=${String(aim === id)} onClick=${() => wantMoves(() => ({ aim: id }))}>${text}</button>`;
  return html`<div class="aim" role="group" aria-label="What do you want to do?">${hasPlan && button('plan', 'Back to my plan')}${button('fit', 'Fit my times')}${button('own', 'My own changes')}</div>`;
}

// The times to keep free and the kind of week they like, as in Plan. They start the same, and changes here stay on this page.
function Prefs({ plan }) {
  const prefs = prefsOf(plan),
    changed = JSON.stringify(prefs) !== JSON.stringify(planPrefs(plan));
  return html`<div class="prf" id="prefs">
    <${Filters} plan=${prefs} costs=${[]} oneOffs change=${(c) => wantMoves(() => ({ prefs: { ...prefs, ...c } }))} />
    <p class="t2 sm">${changed ? html`Changed for add/drop only. <button type="button" class="u" onClick=${() => wantMoves(() => ({ prefs: null }))}>Use my Plan settings again</button>` : 'Same as your settings in Plan. Changes here only affect add/drop.'}</p>
  </div>`;
}
// On a phone the settings are further up the page, so this says what they are and leads there
function PrefsNow({ prefs }) {
  return html`<p class="prn"><span>${prefs.mode === 'even' ? 'Spread it out' : 'Pack it in'}${prefs.blocked.length ? `, with ${joinWords(prefs.blocked.map(blockText))} free` : ''}</span>
    <button type="button" class="u" onClick=${() => document.getElementById('prefs').scrollIntoView({ behavior: 'smooth' })}>Change</button></p>`;
}

const waitText = (minutes) => plural(Math.round(minutes / 60), 'hour');
// What the changes do for the kind of week they like
function fitText(prefs, was, week) {
  const free = prefs.blocked.length ? ` You keep ${joinWords(prefs.blocked.map(blockText))} free.` : '';
  if (!week) return '';
  const pack = prefs.mode === 'pack',
    now = pack ? week.days : Math.round(week.busiest),
    before = was && (pack ? was.days : Math.round(was.busiest)),
    less = was && was.gap - week.gap >= 60 ? `, with ${waitText(was.gap - week.gap)} less waiting between classes` : '';
  const text = pack
    ? before > now ? `You go to school ${plural(now, 'day')} a week instead of ${before}` : `You go to school ${plural(now, 'day')} a week`
    : before > now ? `Your busiest day is ${plural(now, 'hour')} instead of ${before}` : `Your busiest day is ${plural(now, 'hour')}`;
  return text + less + '.' + free;
}

// Short classes that share a slot in different weeks go one above the other, as their names don't fit side by side
const stacked = (s, frame, lane, lanes) => {
  const box = place(s, frame),
    high = parseFloat(box.height) / lanes;
  return { ...box, top: parseFloat(box.top) + lane * high + '%', height: high + '%' };
};
// One small timetable. Classes that leave their time, or are new, stand out. The rest are grey.
function CompareWeek({ title, slots, others, frame, lost, week, picks = {}, legend, blocked = [] }) {
  const match = (s) => others.some((o) => o.code === s.code && o.kind === s.kind && o.d === s.d && o.s === s.s && o.e === s.e && o.w === s.w);
  const usual = slots.filter((s) => weeksIn(s.w) >= 3);
  return html`<figure data-week=${week} data-picks=${week && Object.entries(picks).map(([c, no]) => c + ':' + no).join(' ')}>
    <figcaption>${title}</figcaption>
    <div class="days" style=${dayGrid(frame)} aria-hidden="true">${DAY_SHORT.slice(0, frame.days).map((d) => html`<span>${d}</span>`)}</div>
    <div class="cwr">
    <div class="chr" aria-hidden="true">${Array.from({ length: rowsIn(frame) }, (_, i) => html`<span>${clock(frame.from + i * 60)}</span>`)}</div>
    <div class="cw" style=${{ ...columnLines(frame), '--rows': rowsIn(frame) }}>
      ${blocked.filter((b) => b.d < frame.days).map((b) => html`<i class="hatch" title=${blockText(b) + ', kept free'} style=${place(b, frame)}></i>`)}
      ${withLanes(usual).map(({ slot: s, lane, lanes }) => {
        const same = match(s);
        return html`<span data-slot=${s.code} class=${'s ' + (same ? 'eq' : lost ? 'was' : 'new') + (lanes > 1 ? (s.e - s.s < 80 ? ' flat' : ' half') : '')} style=${lanes > 1 && s.e - s.s < 80 ? stacked(s, frame, lane, lanes) : place(s, frame, lane, lanes)} title=${`${s.code} ${slotText(s)}${same ? '' : lost ? '. Goes' : '. New'}`}><b>${s.code}</b>${lanes > 1 && s.e - s.s >= 80 && html`<small>${weeksText(s.w).replace(/ weeks$/, '').replace(/^weeks? /, 'wk ')}</small>`}</span>`;
      })}
    </div>
    </div>
    <ul class="ckey">${[...legend, ...(blocked.length ? [['hatch', 'Keep free']] : [])].map(([look, text]) => html`<li key=${look}><i class=${look}></i>${text}</li>`)}</ul>
  </figure>`;
}
// What one step does: the week before it and the week after it
function StepWeeks({ step, before, after, frame }) {
  const slots = (list) => list.flatMap((x) => x.slots.map((s) => ({ ...s, code: x.code })));
  const gone = slots(before),
    come = slots(after);
  return html`<div class="cmp one">
    <div class="cm2">
      <${CompareWeek} title=${`Before${step.from ? `: ${step.code} ${step.from.nos[0]}` : ''}`} slots=${gone} others=${come} frame=${frame} legend=${[...(step.from ? [['was', step.to ? 'Moves' : 'Goes']] : []), ['eq', 'Stays the same']]} lost />
      <${CompareWeek} title=${`After${step.to ? `: ${step.code} ${step.to.nos[0]}` : ''}`} slots=${come} others=${gone} frame=${frame} legend=${[...(step.to ? [['new', 'New time']] : []), ['eq', 'Stays the same']]} />
    </div>
  </div>`;
}
// The week they have now beside the week after every change: moved, dropped and added classes stand out
function Compare({ now, after, steps, started, blocked }) {
  const moved = steps.some((s) => s.type === 'move' || s.type === 'swap'),
    dropped = steps.some((s) => s.type === 'drop'),
    added = steps.some((s) => s.type === 'add'),
    slots = now ? now.slots : [],
    later = after ? after.slots : [],
    frame = frameOf([...slots, ...later].filter((s) => weeksIn(s.w) >= 3), blocked.filter((b) => b.d < 5));
  const shared = [slots, later].some((list) => withLanes(list.filter((s) => weeksIn(s.w) >= 3)).some((x) => x.lanes > 1));
  return html`<section class="cmp" aria-labelledby="h-cmp">
    <h2 id="h-cmp">Before and after</h2>
    <div class="cm2">
      <${CompareWeek} title=${started ? 'Your timetable now' : 'What you got'} slots=${slots} others=${later} frame=${frame} week="got" blocked=${blocked} picks=${now ? now.got : {}} legend=${[['was', moved && dropped ? 'Moves or dropped' : dropped ? 'Dropped' : 'Moves'], ['eq', 'Stays the same']].slice(moved || dropped ? 0 : 1)} lost />
      <${CompareWeek} title=${`After ${plural(steps.length, 'change')}`} slots=${later} others=${slots} frame=${frame} week="new" blocked=${blocked} picks=${after ? after.got : {}} legend=${[['new', moved && added ? 'New time or added' : added ? 'Added' : 'New time'], ['eq', 'Stays the same']].slice(moved || added ? 0 : 1)} />
    </div>
    ${shared && html`<p class="t2 sm wks">Two classes in one slot run in different weeks, such as odd and even, so they don't clash.</p>`}
  </section>`;
}

function Changes({ plan, state, answer }) {
  const m = movesOf(plan),
    { way, ways, why, courses } = answer;
  const top = useRef(),
    [openStep, setOpenStep] = useState('');
  // A new list or a finished step opens the first step again
  useEffect(() => setOpenStep(''), [Object.values(movesOf(plan).now).join()]);
  if (answer.missing && answer.missing.length)
    return html`<div class="res none"><h2>Choose your index for ${joinWords(answer.missing)}</h2><p class="t2">You can see your index number in STARS, under Check/Print Courses Registered.</p></div>`;
  const adds = addsOf(plan),
    toPlan = aimsAtPlan(plan),
    fit = aimOf(plan) === 'fit',
    prefs = prefsOf(plan),
    planned = plannedChoices(plan),
    hasPlan = Object.keys(planned).length > 0;
  if (!Object.keys(m.now).length && !m.add.length)
    return html`<div class="res none gst">
      ${hasPlan
        ? html`<h2>Get back to the timetable you planned</h2>
            <ol>
              <li><b>Add what STARS gave you.</b> In STARS, open Check/Print Courses Registered and take a screenshot.</li>
              <li><b>See what changes.</b> You get your timetable now and your new one side by side.</li>
              <li><b>Make the changes one at a time.</b> Each step tells you what to do in STARS.</li>
            </ol>`
        : html`<h2>Lock in your plan first</h2>
            <p>This page gets you back to the timetable you planned, so it needs your plan.</p>
            <div class="lk"><a class="b go" href=${plan.courses.length ? '#/planner/week' : '#/planner'}>${plan.courses.length ? 'Choose my timetable' : 'Make my plan'}</a></div>
            <p class="t2">No plan? Add your indexes anyway, then choose the times you want.</p>`}
    </div>`;
  if (!courses || (answer.busy && !courses.length)) return html`<div class="res"><p class="t2" role="status">Working out your changes</p></div>`;

  if (!way) {
    const count = Object.keys(m.now).length,
      total = round1(Object.keys(m.now).reduce((sum, c) => sum + Classes.get(c).au, 0));
    const shared = Object.keys(m.now).filter((c) => planned[c]).length;
    if (toPlan && shared * 2 < count)
      return html`<div class="res">
        <${Aim} plan=${plan} hasPlan=${hasPlan} />
        <section class="fixes">
          <h2>Your plan has different courses</h2>
          <p>${shared ? `Only ${shared}` : 'None'} of the ${count} courses STARS gave you ${shared > 1 ? 'are' : 'is'} in the plan you locked in. Check that it's the right plan.</p>
          <div class="lk">
            <a class="b go" href="#/planner">Change my plan</a>
            <button type="button" class="b" onClick=${() => wantMoves(() => ({ aim: 'own' }))}>Carry on without my plan</button>
          </div>
        </section>
      </div>`;
    return html`<div class=${'res' + (answer.busy ? ' wait' : '')}>
      <${Aim} plan=${plan} hasPlan=${hasPlan} />
      ${fit && html`<${PrefsNow} prefs=${prefs} />`}
      <section class="fixes" role="status">
        <h2>${fit ? 'No available timetable' : "These courses don't fit together yet"}</h2>
        ${why && html`<p>${boldCodes(why.text)}</p>`}
        ${total > TOO_MANY &&
        html`<p class="warn">You have ${count} courses and ${total} AU here, which is too many for one semester. Two lists may have been mixed up.</p>
          <div class="lk"><button type="button" class="b go" onClick=${() => setMoves(blankMoves())}>Clear all and start again</button></div>`}
        ${!answer.fixes
          ? html`<p class="t2" role="status">Looking for ways to fix it</p>`
          : answer.fixes.length
            ? html`<h3>${fit ? 'Any one of these gives you a timetable' : 'Any one of these fixes it'}</h3>
                <div class="lk">${answer.fixes.map((f) => html`<button type="button" class="b" key=${f.text} onClick=${() => Store.setPlan(f.plan)}>${f.text}</button>`)}</div>`
            : total <= TOO_MANY && html`<p>No small change fixes this. Check your indexes against STARS, or drop more than two courses.</p>`}
      </section>
    </div>`;
  }

  const { steps, week } = way,
    n = steps.length,
    after = week ? Object.keys(week.got) : [],
    au = (codes) => round1(codes.reduce((sum, c) => sum + Classes.get(c).au, 0)),
    before = au(Object.keys(m.now)),
    colors = Object.fromEntries(courses.map((c) => [c.code, colorOf(courseType(Classes.get(c.code), state))]));
  const isHere = (w) => w.week && week && samePicks(w.week.got, week.got);
  const other = ways.filter((w) => w.week && !isHere(w)),
    counts = [...new Set(other.map((w) => w.steps.length))].sort((a, b) => a - b),
    frame = frameOf(ways.filter((w) => w.week).flatMap((w) => w.week.slots).filter((s) => weeksIn(s.w) >= 3));
  // A step can be ticked early if its class already fits, since waitlists don't always come through in order.
  const held = courses.filter((c) => c.now).map((c) => c.now),
    canDo = (step, i) => !i || (step.to ? fitsWith(step.to, held) : steps.slice(0, i).every((s) => s.type === 'drop'));
  // The classes they have before and after each step
  const stepWeeks = [];
  for (const s of steps) {
    const before = stepWeeks.length ? stepWeeks[stepWeeks.length - 1].after : held;
    const rest = before.filter((x) => x.code !== s.code);
    stepWeeks.push({ before, after: s.to ? [...rest, s.to] : rest });
  }
  const stepFrame = n ? frameOf([...held, ...stepWeeks.flatMap((w) => w.after)].flatMap((x) => x.slots).filter((x) => weeksIn(x.w) >= 3)) : null;
  const finished = !n && m.done.length > 0;
  // How many courses are at the times they were planned for
  const likePlan = (w) => Object.keys(planned).filter((c) => w && w.got[c] && sameTimes(pickIndex(c, w.got[c]), planned[c])).length,
    like = likePlan(week),
    codes = Object.keys(planned),
    nowWeek = held.length ? measure(held) : null,
    got = Object.keys(planned).filter((c) => m.now[c] && sameTimes(pickIndex(c, m.now[c]), planned[c])).length;
  // Fewer changes, as long as each extra change brings another course back, or makes the week better
  const fewer = [];
  if (fit)
    for (const w of [...ways].reverse().filter((w) => w.week && w.steps.length))
      fewer.push({ w, back: -1, text: (prefs.mode === 'pack' ? plural(w.week.days, 'day') + ' in school' : plural(Math.round(w.week.busiest), 'hour') + ' at most') + (w.week.gap >= 30 ? `, ${waitText(w.week.gap)} waiting` : '') });
  if (toPlan)
    for (const w of ways.filter((w) => w.week && w.steps.length).sort((a, b) => a.steps.length - b.steps.length || likePlan(b.week) - likePlan(a.week))) {
      const back = likePlan(w.week);
      if (back > (fewer.length ? fewer[fewer.length - 1].back : got)) fewer.push({ w, back, text: `${back} of ${codes.length} as planned` });
    }
  const keyOf = (s) => s.type + s.code + (s.to ? s.to.nos[0] : ''),
    opened = steps.some((s) => keyOf(s) === openStep) ? openStep : n ? keyOf(steps[0]) : '';
  const full = (step) =>
    Store.setPlan((p) => ({
      moves: { ...movesOf(p), goal: null },
      full: { ...p.full, [step.code]: [...(p.full[step.code] || []), step.to.nos[0]] },
    }));
  const save = () => {
    const was = plannedGot(plan);
    const list = after.map((c) => Classes.get(c)).map((c) => ({ ...c, cat: courseType(c, state).cat, on: true }));
    Store.setPlan({ semester: Classes.semester, sample: false, courses: list, keep: {} });
    saveWeek(0, week.got);
    if (was) setMoves({ orig: was }); // keep comparing with the plan from before
  };
  const saved = week && plan.saved && samePicks(plan.saved.got, week.got) && plan.courses.length === after.length;

  return html`<div class=${'res' + (answer.busy ? ' wait' : '')} aria-busy=${String(Boolean(answer.busy))} ref=${top}>
    <${ExamWarnings} plan=${{ semester: Classes.semester }} codes=${after} onLeave=${(c) => (adds.includes(c) ? leaveOut([c]) : wantMoves((x) => ({ how: { ...x.how, [c]: 'drop' } })))} />
    <${Aim} plan=${plan} hasPlan=${hasPlan} />
    ${fit && html`<${PrefsNow} prefs=${prefs} />`}
    ${fit
      ? n
        ? html`<p class="cnt" aria-live="polite"><strong>${n}</strong><span>${n === 1 ? 'change' : 'changes'} ${m.done.length ? 'left' : 'to make in STARS'}</span></p>
            <p class="std">${fitText(prefs, nowWeek, week)}</p>`
        : html`<div class="onp" aria-live="polite"><h2>${m.done.length ? 'Your timetable fits' : 'You already have the best fit'}</h2><p>${fitText(prefs, null, week)}${m.done.length ? '' : ' No other timetable is clearly better.'}</p></div>`
      : toPlan
      ? html`<${Standing} ...${{ n, like }} all=${codes.length} done=${m.done.length} />`
      : html`<p class="cnt" aria-live="polite">
          <strong>${n}</strong>
          <span>${finished ? 'changes left. You have made them all' : !n ? (Object.keys(m.how).length || m.add.length ? 'changes needed. Your timetable already works' : 'changes so far. Press Change beside a course, or add one') : n === 1 ? 'change gets you there' : 'changes get you there'}</span>
        </p>`}
    ${n > 0 && html`<${Compare} now=${nowWeek} after=${week} steps=${steps} started=${m.done.length > 0} blocked=${toPlan ? [] : prefs.blocked} />`}
    ${way.risky && html`<p class="warn">There's no order that keeps all your places. Ask your school before you drop anything.</p>`}
    ${n > 0 &&
    html`<section class="stps" aria-labelledby="h-stp">
      <div class="cmh">
        <h2 id="h-stp">${n === 1 ? 'Do this in STARS' : 'Do these in order'}</h2>
        <${StarsLink} />
      </div>
      <ol>
        ${steps.map((step, i) => html`<${Step} key=${keyOf(step)} ...${{ step, steps }} open=${keyOf(step) === opened} weeks=${stepWeeks[i]} frame=${stepFrame} onOpen=${() => setOpenStep(keyOf(step))} n=${i + 1} rank=${adds.length > 1 ? adds.indexOf(step.code) + 1 : 0} ready=${canDo(step, i)} onDone=${() => finish(step, way)} onFull=${() => full(step)} />`)}
      </ol>
      ${au(after) > before && html`<p class="t2 sm">You go from ${before} AU to ${au(after)} AU. Check your maximum in STARS.</p>`}
      <p class="t2 sm">Places can go at any time. NTUMods shows what's left, and STARS has the final say.</p>
    </section>`}
    ${fewer.length > 1 &&
    html`<section class="few" aria-labelledby="h-few">
      <h2 id="h-few">Want to make fewer changes?</h2>
      <div class="lk">
        ${fewer.map(({ w, back, text }) => html`<button type="button" class="b" key=${w.week.id} aria-pressed=${String(fit ? isHere(w) : w.steps.length === n && back === like)} onClick=${() => (setMoves({ goal: w.week.got, goalFor: aimKey(plan) }), top.current.scrollIntoView({ behavior: 'smooth' }))}>${plural(w.steps.length, 'change')}<small>${text}</small></button>`)}
      </div>
    </section>`}
    ${m.done.length > 0 &&
    html`<section class="dn">
      <h3>Done</h3>
      <ul>${m.done.map((d) => html`<li><${Icon} name="check" size=${16} /><span>${boldCodes(madeText(d))}</span></li>`)}</ul>
      <button type="button" class="u" onClick=${undo}>Undo the last one</button>
    </section>`}
    ${week &&
    !((toPlan || fit) && n) &&
    html`<section class="best" aria-labelledby="h-new">
      <div class="bx1">
        <h2 id="h-new">${n ? 'Your new week' : 'Your week'}</h2>
        <p>${offText(week)}. ${hoursText(week)}.</p>
        <${IndexList} picks=${after.map((c) => [c, week.got[c]])} />
        <${StarsLink} look="wh" />
        <button type="button" class="b ol" aria-disabled=${String(Boolean(saved))} onClick=${() => !saved && save()}>${saved ? 'Locked in as your plan' : 'Lock in as my plan'}</button>
      </div>
      <${SavedWeek} ...${{ week, colors, plan }} fixed />
    </section>`}
    ${!toPlan && !fit && counts.length > 0 && html`<h2 class="oth2">Other ways</h2>`}
    ${!toPlan && !fit && counts.map((count) => html`<section class="grp" key=${count}>
      <div class="gh">
        <h3>${count ? plural(count, 'change') : 'No changes'}</h3>
        ${count > n && html`<span class="t2">for a better week</span>`}
      </div>
      <div class="cards">
        ${other.filter((w) => w.steps.length === count).slice(0, 6).map((w) => html`<${WeekCard} key=${w.week.id} week=${w.week} ...${{ colors, frame }} vary=${w.steps.filter((s) => s.to).map((s) => s.code)} blocked=${prefs.blocked} onOpen=${() => (setMoves({ goal: w.week.got, goalFor: aimKey(plan) }), top.current.scrollIntoView({ behavior: 'smooth' }))} />`)}
      </div>
    </section>`)}
  </div>`;
}

function AddDrop({ state }) {
  const { plan } = state,
    m = movesOf(plan),
    answer = useChanges(plan),
    [adding, setAdding] = useState(false);
  if (Classes.state !== 'ready') return html`<p class="t2" role="status">${Classes.state === 'failed' ? '' : "Opening NTU's class list"}</p>`;
  // Starts this page again, including indexes marked as full for these courses
  const clear = () =>
    Store.setPlan((p) => {
      const here = new Set([...Object.keys(m.now), ...addsOf(plan), ...m.done.map((d) => d.code)]);
      return { moves: blankMoves(), full: Object.fromEntries(Object.entries(p.full).filter(([code]) => !here.has(code))) };
    });
  const have = Object.keys(m.now),
    next = answer.way && (answer.way.week ? answer.way.week.got : {}), // the index each course ends up with
    prefs = prefsOf(plan),
    own = aimOf(plan) === 'own' && (have.length > 0 || m.add.length > 0),
    au = round1(have.reduce((sum, c) => sum + ((Classes.get(c) || {}).au || 0), 0));
  return html`<div class="g2 ad">
    <div class="ctl">
      <section class="mine">
        <div class="hd">
          <h2>What STARS gave you</h2>
          ${have.length > 0 && html`<span class="t2 sm">${au} AU</span>`}
        </div>
        <${NowBox} plan=${plan} />
        <${NowList} ...${{ plan, state, next }} />
        ${have.length > 0 && html`<button type="button" class="u clr" onClick=${clear}>Start again</button>`}
      </section>
      ${!(own || adding || addsOf(plan).length)
        ? have.length > 0 && html`<button type="button" class="b" onClick=${() => setAdding(true)}>Add another course</button>`
        : html`<section class="mine">
        <div class="hd"><h2>Courses to add</h2></div>
        <${CourseBox}
          state=${state}
          where="on this page"
          has=${(code) => addsOf(plan).includes(code) || code in m.now}
          onAdd=${(codes) => wantMoves((x) => ({ add: [...x.add, ...codes], skip: x.skip.filter((c) => !codes.includes(c)) }))}
        />
        <${AddList} ...${{ plan, state, next }} />
      </section>`}
      ${have.length + m.add.length > 0 && aimOf(plan) !== 'plan' && html`<${Prefs} plan=${plan} />`}
      ${(answer.way || answer.why) && have.length > 0 && html`<button type="button" class="b go jump" onClick=${() => document.querySelector('.ad .res').scrollIntoView({ behavior: 'smooth' })}>${answer.way ? 'See your changes' : 'See how to fix this'}</button>`}
      ${aimOf(plan) === 'plan' && plan.blocked.length > 0 && html`<p class="t2 sm plc">
        Keeps ${joinWords(plan.blocked.map(blockText))} free, as in Plan. <a class="u" href="#/planner">Change</a>
      </p>`}
    </div>
    <${Changes} ...${{ plan, state, answer }} />
  </div>`;
}
