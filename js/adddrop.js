// The planner: type course codes, get the best index for each, and open a timetable as your week.

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const KIND_NAMES = { LEC: 'Lecture', TUT: 'Tutorial', LAB: 'Lab', SEM: 'Seminar', PRJ: 'Project', DES: 'Design', LES: 'Lesson' };

const clock = (m) => {
  const h = Math.floor(m / 60),
    min = m % 60;
  return ((h + 11) % 12) + 1 + (min ? ':' + String(min).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm');
};
const blockText = (b) => DAY_SHORT[b.d] + ' ' + clock(b.s) + ' to ' + clock(b.e);
const daysOff = (week) => [0, 1, 2, 3, 4].filter((d) => !((week.campus >> d) & 1));
const joinWords = (list) => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);
const offText = (week) => {
  const off = daysOff(week);
  if (off.length === 5) return 'No days on campus';
  return off.length ? joinWords(off.map((d) => DAY_NAMES[d])) + ' off' : 'In school every day';
};
const hoursText = (week) =>
  'Busiest day ' + plural(Math.round(week.busiest), 'hour') + (week.last ? ', ' + clock(week.first) + ' to ' + clock(week.last) : '');

// ---- Searching ----

// The index the student wants to keep for a course, if NTU still has it
const keptIndex = (plan, course) => {
  const no = (plan.keep || {})[course.code];
  return no && course.idx.some((x) => x.no === no) ? no : '';
};
const onlyIndex = (course, no) => ({ ...course, idx: course.idx.filter((x) => x.no === no) });
const keepIndex = (code, no) =>
  Store.setPlan((p) => {
    const { [code]: _, ...keep } = p.keep;
    return no ? { keep: { ...keep, [code]: no }, full: { ...p.full, [code]: (p.full[code] || []).filter((n) => n !== no) } } : { keep };
  });

// Runs the search in the background and hands back the newest finished answer.
function useTimetables(courses, plan) {
  const [answer, setAnswer] = useState({ busy: true });
  const key = JSON.stringify([
    courses.map((c) => [c.code, c.idx.length, (plan.full[c.code] || []).join(), keptIndex(plan, c)]),
    plan.blocked,
    plan.skipOneOffs,
    plan.mode,
    plan.semester,
  ]);
  useEffect(() => {
    let wanted = true;
    const run = (search) => runSmoothly(search, () => wanted);
    setAnswer((a) => ({ ...a, busy: true }));
    (async () => {
      const usable = courses.filter((c) => c.idx.length);
      const lists = usable.map((c) => choicesOf(...(keptIndex(plan, c) ? [onlyIndex(c, keptIndex(plan, c))] : [c, plan.full[c.code] || []])));
      const free = plan.blocked.length ? lists.map((l) => l.filter((c) => keepsFree(c, plan.blocked, plan.skipOneOffs))) : lists;
      const all = await run(countAll(lists));
      if (!all) return;
      const fit = free === lists ? all : await run(countAll(free));
      if (!fit) return;
      const best = await run(findBest(free, plan.mode));
      if (!best) return;
      // Are the kept indexes the reason nothing fits?
      const kept = usable.filter((c) => c.idx.length > 1 && keptIndex(plan, c)).map((c) => c.code + ' ' + keptIndex(plan, c));
      let keeping = false,
        every = lists,
        everyFree = free;
      if (!fit.total && kept.length) {
        every = usable.map((c) => choicesOf(c, plan.full[c.code] || []));
        everyFree = every.map((l) => l.filter((x) => keepsFree(x, plan.blocked, plan.skipOneOffs)));
        const any = await run(countAll(everyFree));
        if (!any) return;
        keeping = any.total > 0;
      }
      const why = fit.total
        ? null
        : keeping
          ? { text: `No timetable fits with ${joinWords(kept)}.`, keep: true }
          : usable.length && whyNone(usable, every, all.total || everyFree !== free ? everyFree : null);
      const first = { busy: false, lists, free, all, fit, groups: best.groups, complete: best.complete, why, costs: [] };
      setAnswer(first);
      if (!all.exact) return;
      const costs = [];
      for (const b of plan.blocked) {
        const left = await run(countAll(lists.map((l) => l.filter((c) => keepsFree(c, [b], plan.skipOneOffs)))));
        if (!left) return;
        costs.push(all.total - left.total);
      }
      setAnswer({ ...first, costs });
    })();
    return () => (wanted = false);
  }, [key]);
  return answer;
}

const countText = (count) => {
  if (count.exact) return fmt(count.total);
  const million = Math.floor(count.total / 1e6);
  return million ? million + ' million+' : fmt(Math.floor(count.total / 1000) * 1000) + '+';
};

// ---- Drawing a week ----

const colorOf = (course) => category(course.cat).color;
const DEEP = { '#d7143f': '#a30c2e', '#1d5fb0': '#164a8c', '#ffb422': '#7a4e00', '#12805c': '#0c5c42' };

// The hours to show. NTU's classes start at half past, so the rows do too, and every class fills its boxes.
const rowAt = (t, round) => round((t - 30) / 60) * 60 + 30;
const rowsIn = (frame) => (frame.to - frame.from) / 60;
function frameOf(slots, blocked = []) {
  const all = [...slots, ...blocked];
  return {
    from: Math.min(510, ...all.map((s) => rowAt(s.s, Math.floor))),
    to: Math.max(1110, ...all.map((s) => rowAt(s.e, Math.ceil))),
    days: slots.some((s) => s.d === 6) ? 7 : slots.some((s) => s.d === 5) ? 6 : 5,
  };
}
function place(slot, frame, lane = 0, lanes = 1) {
  const span = frame.to - frame.from,
    width = 100 / frame.days,
    end = slot.e % 30 === 20 ? slot.e + 10 : slot.e;
  return {
    left: (slot.d + lane / lanes) * width + '%',
    width: width / lanes + '%',
    top: ((slot.s - frame.from) / span) * 100 + '%',
    height: ((end - slot.s) / span) * 100 + '%',
  };
}
// Classes at the same time in different weeks sit side by side.
function withLanes(slots) {
  return slots.map((s) => {
    const group = slots.filter((o) => o.d === s.d && o.s < s.e && s.s < o.e);
    return { slot: s, lane: group.indexOf(s), lanes: group.length };
  });
}

const dayGrid = (frame) => ({ gridTemplateColumns: `repeat(${frame.days}, minmax(0, 1fr))` });
const columnLines = (frame) => ({ '--days': frame.days });

function MiniWeek({ week, colors, blocked, frame }) {
  const usual = week.slots.filter((s) => weeksIn(s.w) >= 3);
  return html`<span class="mw" style=${columnLines(frame)} aria-hidden="true">
      ${blocked.filter((b) => b.d < frame.days).map((b) => html`<i class="hatch" style=${place(b, frame)}></i>`)}
      ${withLanes(usual).map(
        ({ slot, lane, lanes }) =>
          html`<i
            style=${{
              ...place(slot, frame, lane, lanes),
              background: slot.kind === 'LEC' ? `color-mix(in srgb, ${colors[slot.code]} 18%, #ffffff)` : colors[slot.code],
            }}
          ></i>`,
      )}
    </span>
    <span class="md" style=${dayGrid(frame)} aria-hidden="true">
      ${DAY_SHORT.slice(0, frame.days).map((d) => html`<span>${frame.days > 5 ? d.slice(0, 2) : d[0]}</span>`)}
    </span>`;
}

// The courses whose index isn't the same in every timetable. Those are the numbers worth comparing.
const coursesThatVary = (weeks) => (weeks[0] ? Object.keys(weeks[0].got).filter((code) => weeks.some((w) => w.got[code] !== weeks[0].got[code])) : []);

function WeekCard({ week, colors, blocked, frame, vary = [], plus = true, onOpen }) {
  const off = daysOff(week).length > 0,
    hours = week.last ? clock(week.first) + ' to ' + clock(week.last) : '';
  const inside = html`<${MiniWeek} ...${{ week, colors, blocked, frame }} /><b>${off || !hours ? offText(week) : hours}</b><small>${off || !hours ? hoursText(week) : 'Busiest day ' + plural(Math.round(week.busiest), 'hour')}</small>
    ${plus && week.oneOffs.length > 0 && html`<small>Plus ${oneOffText(week.oneOffs)}</small>`}
    ${vary.length > 0 && html`<span class="nos">${vary.map((code) => html`<span><i>${code}</i>${week.got[code]}</span>`)}</span>`}`;
  if (!onOpen) return html`<div class="card">${inside}</div>`;
  return html`<button type="button" class="card" onClick=${onOpen}>${inside}</button>`;
}
const oneOffText = (list) =>
  joinWords([...new Set(list.map((s) => s.code + ' on ' + DAY_SHORT[s.d] + ' in ' + weeksText(s.w)))].slice(0, 2)) +
  (list.length > 2 ? ' and more' : '');

// ---- Filters ----

const HALF_HOURS = Array.from({ length: 30 }, (_, i) => 480 + i * 30);

function Filters({ plan, costs, change, level = 'h2', oneOffs }) {
  const [draft, setDraft] = useState({ d: 0, s: 510, e: 630 });
  const H = level;
  const bad = draft.e <= draft.s || plan.blocked.some((b) => b.d === draft.d && b.s <= draft.s && b.e >= draft.e);
  const add = () =>
    change({
      // Join it with any block it touches on the same day
      blocked: [
        ...plan.blocked.filter((b) => b.d !== draft.d || b.e < draft.s || b.s > draft.e),
        plan.blocked
          .filter((b) => b.d === draft.d && b.e >= draft.s && b.s <= draft.e)
          .reduce((a, b) => ({ d: a.d, s: Math.min(a.s, b.s), e: Math.max(a.e, b.e) }), draft),
      ].sort((a, b) => a.d - b.d || a.s - b.s),
    });
  const pick = (name, field, options) => html`<label>
    ${name}
    <select value=${draft[field]} onChange=${(e) => setDraft({ ...draft, [field]: Number(e.target.value) })}>
      ${options.map(([value, text]) => html`<option value=${value}>${text}</option>`)}
    </select>
  </label>`;
  const mode = (id, title, line, bars) => html`<button
    type="button"
    aria-pressed=${String(plan.mode === id)}
    onClick=${() => change({ mode: id })}
  >
    <span class="bars" aria-hidden="true">${bars.map((h) => html`<i style=${{ height: h + '%' }}></i>`)}</span>
    <b>${title}</b><small>${line}</small>
  </button>`;
  return html`<div class="flt">
    <section>
      <${H}>Keep these times free<//>
      <p class="t2">Work, CCA, lunch or anything else</p>
      <ul class="bz">
        ${plan.blocked.map(
          (b, i) => html`<li key=${blockText(b)}>
            <span><b>${blockText(b)}</b>${costs[i] !== undefined && html`<small>Rules out ${fmt(costs[i])}</small>`}</span>
            <button
              type="button"
              aria-label=${'Stop keeping ' + blockText(b) + ' free'}
              onClick=${() => change({ blocked: plan.blocked.filter((x) => x !== b) })}
            >
              <${Icon} name="cross" />
            </button>
          </li>`,
        )}
      </ul>
      <div class="add">
        ${pick('Day', 'd', DAY_NAMES.slice(0, 6).map((d, i) => [i, d]))}
        ${pick('From', 's', HALF_HOURS.slice(0, -1).map((t) => [t, clock(t)]))}
        ${pick('To', 'e', HALF_HOURS.slice(1).map((t) => [t, clock(t)]))}
        <button type="button" class="b" disabled=${bad} onClick=${add}>Block this time</button>
      </div>
      ${oneOffs &&
      plan.blocked.length > 0 &&
      html`<label class="tick">
        <input type="checkbox" checked=${plan.skipOneOffs} onChange=${(e) => change({ skipOneOffs: e.target.checked })} />
        <span>Allow classes held in only 1 or 2 weeks</span>
      </label>`}
    </section>
    <section>
      <${H}>How do you want your week?<//>
      <div class="hw" role="group" aria-label="How do you want your week?">
        ${mode('pack', 'Pack it in', 'Fewer days on campus', [100, 82, 92, 8, 8])}
        ${mode('even', 'Spread it out', 'Similar hours every day', [56, 50, 58, 52, 54])}
      </div>
    </section>
  </div>`;
}

// ---- Your courses ----

const PLAN_GROUPS = [
  ['core', 'Core'],
  ['cc', 'ICC, Common Core'],
  ['csl', 'ICC, Care, Serve, Learn'],
  ['ps', 'ICC, Professional Series'],
  ['mpe', 'MPE'],
  ['bde', 'BDE'],
];

const removeCourse = (code) =>
  Store.setPlan((p) => {
    const { [code]: _, ...full } = p.full,
      { [code]: __, ...keep } = p.keep;
    return { courses: p.courses.filter((c) => c.code !== code), full, keep };
  });

// Why these codes can't be planned. Codes from 6000 are Master's and PhD courses.
function whyMissing(codes) {
  const noTimes = codes.filter((c) => Classes.noTimes.has(c)),
    later = codes.filter((c) => !Classes.noTimes.has(c)),
    masters = later.filter((c) => /^[A-Z]{2}[6-9]\d{3}/.test(c)),
    unknown = later.filter((c) => !masters.includes(c));
  return [
    noTimes.length && `NTU offers ${joinWords(noTimes)} in ${ntuTermText(Classes.semester)} but gives no class times, so there's nothing to plan.`,
    masters.length && `${joinWords(masters)} ${masters.length > 1 ? "aren't undergraduate courses" : "isn't an undergraduate course"}. Index planner only works for undergraduates for now.`,
    unknown.length && `NTU has no undergraduate classes for ${joinWords(unknown)} in ${ntuTermText(Classes.semester)}. Check the code.`,
  ]
    .filter(Boolean)
    .join(' ');
}

// Also used on the add/drop page, which passes its own has and onAdd.
function CourseBox({ state, label = 'Type a course code', where = 'in your plan', has, onAdd }) {
  const { plan } = state;
  const [query, setQuery] = useState(''),
    [problem, setProblem] = useState('');
  const box = useRef();
  const inPlan = has || ((code) => plan.courses.some((c) => c.code === code));
  const add = (codes) => {
    const fresh = codes.filter((code) => !inPlan(code));
    const found = fresh.map((code) => Classes.get(code)).filter(Boolean);
    const missing = fresh.filter((code) => !Classes.raw.has(code));
    if (found.length && onAdd) onAdd(found.map((c) => c.code));
    else if (found.length)
      Store.setPlan((p) => ({
        semester: Classes.semester,
        sample: false,
        courses: [...p.courses, ...found.map((c) => ({ ...c, cat: courseType(c, state).cat, on: true }))],
      }));
    setProblem(
      missing.length
        ? whyMissing(missing)
        : codes.length && !fresh.length
          ? `${joinWords(codes)} ${codes.length > 1 ? 'are' : 'is'} already ${where}.`
          : '',
    );
    setQuery('');
    box.current.focus();
  };
  const hits = Classes.search(query, 6);
  const submit = (e) => {
    e.preventDefault();
    const codes = readCodes(query);
    if (codes.length) add(codes);
    else if (hits.length) add([hits[0].code]);
    else if (query.trim()) setProblem(`We couldn't find "${query.trim()}". Try the course code, such as SC2001.`);
  };
  const several = readCodes(query).length > 1;

  return html`<form class="find" onSubmit=${submit}>
    <label for="code">${label}</label>
    <div class="ty1">
      <input
        id="code"
        ref=${box}
        type="text"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        placeholder="SC2001"
        aria-describedby="code-note"
        value=${query}
        onInput=${(e) => (setQuery(e.target.value), setProblem(''))}
        onKeyDown=${(e) => e.key === 'Escape' && setQuery('')}
      />
      <button type="submit" class="b go" disabled=${Classes.state !== 'ready'}>Add</button>
    </div>
    <p id="code-note" class=${problem ? 'bad' : 'hint'} role="status">
      ${problem || (Classes.state === 'loading' ? "Opening NTU's class list" : 'You can also search by name, or add several codes at once.')}
    </p>
    ${query.trim() &&
    !several &&
    hits.length > 0 &&
    html`<div class="hits">
      ${hits.map((c) => {
        const check = canTake({ ...c, need: [] }, state);
        return html`<button type="button" key=${c.code} disabled=${inPlan(c.code)} onClick=${() => add([c.code])}>
          <b>${c.code}</b> ${c.name}<small>${inPlan(c.code) ? 'Already ' + where : check.final ? check.why : c.au + ' AU'}</small>
        </button>`;
      })}
    </div>`}
  </form>`;
}

// NTU's pages don't always say a course's type. The planner uses the likely one and asks the student to confirm it.
// Their answer stays in their profile. With an account the admin page counts it, and without one they can send it.
function ConfirmType({ course, state }) {
  const [open, setOpen] = useState(false);
  const type = courseType(course, state),
    degree = state.about && state.about.degree,
    known = Boolean(COURSE_TYPES[degree]);
  const name = category(course.cat).name;
  const confirm = (cat) => {
    setOpen(false);
    Store.set((s) => ({
      types: { ...s.types, [course.code]: cat },
      plan: { ...s.plan, courses: s.plan.courses.map((c) => (c.code === course.code ? { ...c, cat } : c)) },
    }));
  };
  const picker = html`<label class="pick">Type of ${course.code}
    <${CategorySelect} value=${course.cat} onChange=${confirm} />
  </label>`;
  const change = html`<button type="button" class="u" aria-label=${'Change the type of ' + course.code} onClick=${() => setOpen(true)}>Change</button>`;
  if (type.said)
    return html`<small role="status">You confirmed this as ${name}. ${change}</small>
      ${open && picker}
      ${known && !Account.signedIn && html`<small><a class="u" href=${sendType(course, degree, state.about.intake)} target="_blank" rel="noopener">Send your answer to us on GitHub</a> so other students get the right type.</small>`}`;
  if (!known) return html`<small>Most likely ${name}. ${change}</small>${open && picker}`;
  return html`<div class="cfm">
    <p>NTU doesn't say what type this is for your degree. We think it's <b>${name}</b>. Does your degree audit or curriculum agree?</p>
    <div class="lk">
      <button type="button" class="b" onClick=${() => confirm(course.cat)}>Yes, it's ${name}</button>
      ${!open && html`<button type="button" class="u" onClick=${() => setOpen(true)}>No, change it</button>`}
    </div>
    ${open && picker}
  </div>`;
}
// Opens a GitHub issue that is already filled in. The student sees all of it before sending.
const sendType = (course, degree, intake) =>
  REPORT_PAGE +
  '?' +
  new URLSearchParams({
    title: `Course type: ${course.code} is ${category(course.cat).name} for ${degree}`,
    body: `Degree: ${degree}\nIntake: ${intakeText(intake)}\nCourse: ${course.code} ${course.name}\nType: ${category(course.cat).name}\nWhere I checked (degree audit, curriculum or school office): \n\nThis page is public, so please don't add your name, matriculation number or a screenshot.\n\n---\n${howToSettle(degree, course.code, course.cat)}\n`,
  });

function YourCourses({ state }) {
  const { plan } = state,
    data = progress(state),
    codes = plan.courses.map((c) => c.code),
    degree = state.about && state.about.degree;
  return html`<section class="mine">
    <div class="hd">
      <h2>Your courses</h2>
      ${codes.length > 0 && html`<span class="t2 sm">${plural(codes.length, 'course')}, ${round1(sumAU(plan.courses))} AU</span>`}
    </div>
    <${CourseBox} state=${state} />
    ${PLAN_GROUPS.map(([k, name]) => {
      const list = plan.courses.filter((c) => c.cat === k);
      if (!list.length) return null;
      return html`<section class="tyg" key=${k}>
        <div class="tyh">
          <h3><${Swatch} color=${category(k).color} />${name}</h3>
          ${state.audit.mode !== 'none' && html`<span>${round1(data.rows.find((r) => r.k === k).left)} AU to go</span>`}
        </div>
        ${list.map((c) => {
          const check = canTake(c, state, codes),
            full = plan.full[c.code] || [];
          return html`<div class="crs" key=${c.code} data-course=${c.code}>
            <div class="crt">
              <h4>${c.code}</h4>
              <span>${c.au} AU</span>
              <button type="button" class="rm" aria-label=${'Remove ' + c.code} onClick=${() => removeCourse(c.code)}><${Icon} name="cross" /></button>
            </div>
            <p>${c.name}</p>
            ${c.idx.length > 1
              ? html`<label class="ixs">
                  Index
                  <select aria-label=${'Index for ' + c.code} value=${keptIndex(plan, c)} onChange=${(e) => keepIndex(c.code, e.target.value)}>
                    <option value="">Any of ${c.idx.length}</option>
                    ${c.idx.map((x) => html`<option value=${x.no}>Only ${x.no}</option>`)}
                  </select>
                </label>`
              : html`<small>${c.idx.length ? 'Only 1 index' : 'No class times'}</small>`}
            ${check.why && html`<small class=${check.ok ? '' : 'no-go'}>${!check.ok && html`<${Icon} name="alert" size="16" />`}${check.why}</small>`}
            ${c.note && html`<small>${c.note}</small>`}
            ${(Classes.rules[c.code] || {}).pf && html`<small>Pass/Fail, so no letter grade</small>`}
            ${full.length > 0 &&
            html`<small>
              Skipping ${joinWords(full)}, marked as full.
              <button type="button" class="u" onClick=${() => Store.setPlan((p) => ({ full: { ...p.full, [c.code]: [] } }))}>Use ${full.length > 1 ? 'them' : 'it'} again</button>
            </small>`}
            ${(!courseType(c, state).sure || courseType(c, state).said) && html`<${ConfirmType} key=${c.cat} course=${c} state=${state} />`}
          </div>`;
        })}
      </section>`;
    })}
    ${codes.length > 0 &&
    html`<p class="t2 sm tyn">
      ${COURSE_TYPES[degree]
        ? `Types follow NTU's lists for ${degree}.`
        : degree
          ? `We don't have NTU's course list for ${degree} yet, so check each type.`
          : 'Add your degree in My profile to get the right type for each course.'}
    </p>`}
  </section>`;
}

// Says why nothing fits, with a way out.
function Stuck({ why }) {
  if (!why) return html`<p class="warn">None of these courses has class times yet.</p>`;
  return html`<p class="warn">${why.text}</p>
    ${why.keep && html`<button type="button" class="b" onClick=${() => Store.setPlan({ keep: {} })}>Use any index</button>`}
    ${why.oneOffs &&
    !Store.state.plan.skipOneOffs &&
    html`<button type="button" class="b" onClick=${() => Store.setPlan({ skipOneOffs: true })}>Allow classes held in only 1 or 2 weeks</button>`}
    ${why.drop && html`<button type="button" class="b" onClick=${() => removeCourse(why.drop)}>Leave out ${why.drop}</button>`}`;
}

// ---- Exams ----

const examDay = (x) =>
  new Date(x.date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');

// 1pm–3pm, kept on one line
const examTime = (x) => html`<span style="white-space: nowrap">${clock(x.s)}–${clock(x.e)}</span>`;

// Exam dates belong to one semester, so a plan for another semester shows none.
const showExams = (plan) => Boolean(Classes.exams) && plan.courses.length > 0 && plan.semester === Classes.semester;

function Exams({ plan }) {
  if (!showExams(plan)) return null;
  const codes = plan.courses.map((c) => c.code),
    list = Classes.examsFor(codes),
    out = Object.keys(Classes.exams).length > 0;
  if (out && !list.length) return null; // none of these courses has an exam
  return html`<section class="exs">
    <h2>Exams</h2>
    ${list.length > 0 &&
    html`<ol>
      ${list.map((x) => {
        return html`<li key=${x.code}>
          <b>${examDay(x)}</b>
          <span class="xt"><strong>${x.code}</strong>${examTime(x)}</span>
          ${x.clash.length > 0 && html`<small class="no-go">Clashes with ${joinWords(x.clash)}</small>`}
          ${x.sameDay.length > 0 && html`<small class="same">Same day as ${joinWords(x.sameDay)}</small>`}
          ${!x.sameDay.length && x.dayBefore.length > 0 && html`<small>Day after ${joinWords(x.dayBefore)}</small>`}
          ${x.typo && html`<small>NTU's page shows the wrong year. Check the date.</small>`}
        </li>`;
      })}
    </ol>`}
    ${out
      ? html`<p class="t2 sm">From NTU. Dates can change.</p>`
      : html`<p class="t2 sm">NTU hasn't put out the exam dates for ${ntuTermText(plan.semester)} yet.</p>`}
  </section>`;
}

// Exams matter more than any timetable, so these show above the results: red for exams at the same time,
// yellow for exams on the same day at different times.
const examTimes = (exams) => html`<ul>${exams.map((x) => html`<li key=${x.code}><b>${x.code}</b>${' '}${examTime(x)}</li>`)}</ul>`;
function ExamWarnings({ plan, codes = plan.courses.map((c) => c.code), onLeave = removeCourse }) {
  if (!codes.length || !Classes.exams || plan.semester !== Classes.semester) return null;
  const list = Classes.examsFor(codes),
    clashing = list.filter((x) => x.clash.length),
    clashes = [],
    busy = [...new Set(list.filter((x) => x.sameDay.length).map((x) => x.day))].map((day) => list.filter((x) => x.day === day));
  for (const x of clashing) {
    const group = clashes.find((g) => g.some((o) => x.clash.includes(o.code)));
    if (group) group.push(x);
    else clashes.push([x]);
  }
  return html`${clashes.length > 0 &&
  html`<div class="exc" role="status">
    ${clashes.map((exams) => html`<section key=${exams[0].code}><p>Exams at the <b>same time</b>, ${examDay(exams[0])}</p>${examTimes(exams)}</section>`)}
    <p>Leave one out, or ask your school if you need both.</p>
    <div>${clashing.map(({ code }) => html`<button type="button" class="b" key=${code} onClick=${() => onLeave(code)}>Leave out ${code}</button>`)}</div>
  </div>`}
  ${busy.length > 0 &&
  html`<div class="exc day" role="status">
    ${busy.map((exams) => html`<section key=${exams[0].day}><p>Exams on the <b>same day</b>, ${examDay(exams[0])}</p>${examTimes(exams)}</section>`)}
  </div>`}`;
}

// ---- The best indexes, and every other timetable ----

// Up to three saved timetables. Plan 1 is the one on the home page, and the others are backups.
const savedPlans = (plan) => [plan.saved, ...plan.backups];
const samePicks = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(b).every((code) => a[code] === b[code]);
const savedAs = (plan, got) => savedPlans(plan).findIndex((p) => p && samePicks(p.got, got)); // -1 when it isn't saved
const saveWeek = (at, got) =>
  Store.setPlan((p) => {
    const [saved, ...backups] = savedPlans(p).map((old, i) => (i === at ? { got, when: new Date().toISOString() } : old));
    // A newly locked plan is the one the add/drop page should aim for
    return at ? { saved, backups } : { saved, backups, moves: { ...p.moves, orig: null, goal: null } };
  });

// The plan the student locked in, which is Plan 1. Null if it no longer matches their courses.
const lockedPlan = (plan) => {
  const courses = plan.courses.filter((c) => c.idx.length);
  return savedWeek(plan) && Object.keys(plan.saved.got).length === courses.length ? plan.saved : null;
};

// Says whether the timetable on screen is the locked plan or one they're only looking at. Looking never changes the plan.
function LockBar({ plan, got, onOpen }) {
  const [before, setBefore] = useState(null); // the plan that was just replaced, so it can be brought back
  const locked = lockedPlan(plan),
    here = locked && samePicks(locked.got, got),
    backup = plan.backups.findIndex((p) => p && samePicks(p.got, got));
  useEffect(() => {
    if (!here) setBefore(null); // they moved on, so there's nothing to undo here
  }, [Boolean(here)]);
  const lock = () => (setTimeout(() => setBefore(locked)), saveWeek(0, got));
  if (here)
    return html`<div class="lkb on" role="status">
      <${Icon} name="lock" size=${20} />
      <p><b>This is your plan.</b> ${before ? 'It replaced your earlier one.' : 'The arrows let you look at others without changing it.'}</p>
      ${before
        ? html`<button type="button" class="u" onClick=${() => (Store.setPlan({ saved: before }), onOpen(before.got), setBefore(null))}>Undo</button>`
        : html`<button type="button" class="u" onClick=${() => (onOpen(got), Store.setPlan({ saved: null }))}>Unlock</button>`}
    </div>`;
  if (!locked)
    return html`<div class="lkb" role="status">
      <p>${backup >= 0 ? `This is Plan ${backup + 2}, one of your backups.` : 'Found the one you want?'}</p>
      <button type="button" class="b go" onClick=${lock}><${Icon} name="lock" size=${17} /> Lock in this timetable</button>
    </div>`;
  return html`<div class="lkb" role="status">
    <p><b>Just looking.</b> ${backup >= 0 ? `This is Plan ${backup + 2}, a backup.` : "Your plan hasn't changed."}</p>
    <div class="lk">
      <button type="button" class="b go" onClick=${() => onOpen(locked.got)}>Back to my plan</button>
      <button type="button" class="b" onClick=${lock}>Lock in this one instead</button>
    </div>
  </div>`;
}

// The index numbers to enter. Tapping a code or an index copies it.
function IndexList({ picks }) {
  const [copied, setCopied] = useState('');
  const copy = (text) => copyText(text).then((ok) => ok && (setCopied(text), setTimeout(() => setCopied((now) => (now === text ? '' : now)), 2000)));
  const part = (text, what) =>
    text
      ? html`<button type="button" aria-label=${`Copy ${what} ${text}`} onClick=${() => copy(text)}><b>${text}</b><${Icon} name=${copied === text ? 'check' : 'copy'} size=${15} /></button>`
      : html`<span>No class times</span>`;
  return html`<ul class="ixl">
      ${picks.map(([code, no]) => html`<li key=${code} data-course=${code}>${part(code, 'course code')}${part(no, 'index')}</li>`)}
    </ul>
    <p class="vh" aria-live="polite">${copied && copied + ' copied'}</p>`;
}
const StarsLink = ({ look }) => html`<a class=${'b ' + look} href=${STARS_PAGE} target="_blank" rel="noopener noreferrer">Open STARS <${Icon} name="out" size=${16} /></a>`;

// Save the timetable on screen as Plan 1, 2 or 3, or open one saved earlier.
function PlanSlots({ plan, got, onOpen }) {
  const codes = Object.keys(got);
  return html`<div class="slots">
    <h3>Your plans</h3>
    <p>Plan 1 is the one you lock in. Keep two backups in case an index is full.</p>
    <ol>
      ${savedPlans(plan).map((p, i) => {
        const name = 'Plan ' + (i + 1),
          week = p && savedWeek({ ...plan, saved: p }),
          fits = week && Object.keys(p.got).length === codes.length,
          here = p && samePicks(p.got, got),
          changed = fits ? codes.filter((code) => p.got[code] !== got[code]).length : 0;
        return html`<li key=${i}>
          <span><b>${name}${i === 0 && p ? html` <${Icon} name="lock" size=${14} />` : ''}</b><small>${!p ? 'Empty' : !fits ? 'Has different courses' : here ? offText(week) : changed + (changed === 1 ? ' different index' : ' different indexes')}</small></span>
          ${here
            ? html`<em>Showing now</em>`
            : html`${fits && html`<button type="button" aria-label=${'Open ' + name} onClick=${() => onOpen(p.got)}>Open</button>`}
                <button type="button" aria-label=${(p ? 'Replace ' : 'Save as ') + name} onClick=${() => saveWeek(i, got)}>${p ? 'Replace' : 'Save here'}</button>`}
        </li>`;
      })}
    </ol>
  </div>`;
}

function BestMatch({ week, plan, courses, colors, onOpen, onPlan }) {
  const at = savedAs(plan, week.got),
    free = savedPlans(plan).findIndex((p) => !p);
  return html`<section class="best" aria-labelledby="h-best">
    <div class="bx1">
      <h2 id="h-best">Your best indexes</h2>
      <p>${offText(week)}. ${hoursText(week)}.</p>
      <${IndexList} picks=${courses.map((c) => [c.code, week.got[c.code]])} />
      <${StarsLink} look="wh" />
      <button type="button" class="b ol" onClick=${onOpen}>Open this week</button>
      ${(at >= 0 || free >= 0) &&
      html`<button type="button" class="b ol" aria-disabled=${String(at >= 0)} onClick=${() => at < 0 && saveWeek(free, week.got)}>
        ${at === 0 ? 'Locked in as your plan' : at > 0 ? 'Saved as Plan ' + (at + 1) : free === 0 ? 'Lock in this week' : 'Save as Plan ' + (free + 1)}
      </button>`}
      ${at !== 0 && lockedPlan(plan) && html`<p class="oth1">You've locked in a different timetable. <button type="button" class="u" onClick=${onPlan}>See my plan</button></p>`}
    </div>
    <${SavedWeek} ...${{ week, colors, plan }} fixed />
  </section>`;
}

function Results({ plan, answer, onOpen }) {
  const [show, setShow] = useState(12);
  const courses = plan.courses;
  const key = JSON.stringify([plan.blocked, plan.mode, plan.skipOneOffs, courses.map((c) => c.code)]);
  useEffect(() => setShow(12), [key]);
  if (!courses.length)
    return html`<div class="res none">
      <h2>Your best indexes show up here</h2>
      <p class="t2">Type the courses you want. The planner checks every index NTU has listed, skips the ones that clash, and picks the set that suits your week.</p>
    </div>`;
  const colors = Object.fromEntries(courses.map((c) => [c.code, colorOf(c)]));
  const groups = answer.groups || [],
    weeks = groups.flatMap((g) => g.plans),
    best = weeks[0],
    ready = weeks.length;
  const frame = frameOf(courses.flatMap((c) => c.idx.flatMap((x) => x.slots)).filter((s) => weeksIn(s.w) >= 3));
  const vary = coursesThatVary(weeks);
  // A one-off class that is in every timetable is mentioned once, above the cards.
  const oneOffs = new Set(weeks.map((w) => oneOffText(w.oneOffs))),
    shared = oneOffs.size === 1 ? [...oneOffs][0] : '';
  const total = answer.fit ? answer.fit.total : 0;
  let left = show;
  return html`<div class=${'res' + (answer.busy ? ' wait' : '')} aria-busy=${String(Boolean(answer.busy))}>
    <${ExamWarnings} plan=${plan} />
    ${answer.fit &&
    html`<p class="cnt" aria-live="polite">
      <strong>${countText(answer.fit)}</strong>
      <span>
        ${plan.blocked.length
          ? `of ${countText(answer.all)} possible ${answer.all.total === 1 ? 'timetable' : 'timetables'} ${total === 1 ? 'keeps' : 'keep'} your blocked times free`
          : `possible ${answer.all.total === 1 ? 'timetable' : 'timetables'} for your ${plural(courses.length, 'course')}`}
      </span>
    </p>`}
    ${shared && html`<p class="t2 all1">Every one also has a one-off class: ${shared}.</p>`}
    ${!answer.fit && html`<p class="t2" role="status">Finding your indexes</p>`}
    ${answer.fit && !total && html`<${Stuck} why=${answer.why} />`}
    ${best && html`<${BestMatch} ...${{ week: best, plan, courses, colors }} onOpen=${() => onOpen(best)} onPlan=${() => onOpen(plan.saved)} />`}
    ${ready > 1 && html`<h2 class="oth2">Other timetables that work</h2>`}
    ${groups.map((g, i) => {
      const cards = (i ? g.plans : g.plans.slice(1)).slice(0, Math.max(0, left));
      left -= cards.length;
      if (!cards.length) return null;
      return html`<section class="grp" key=${plan.mode + g.level}>
        <div class="gh">
          <h3>
            ${plan.mode === 'pack' ? (g.level ? plural(g.level, 'day') + ' in school' : 'All online') : 'Busiest day ' + plural(g.level, 'hour')}
          </h3>
          <span class="t2">${g.all ? plural(g.seen, 'timetable') : 'The best of more than ' + fmt(g.seen)}</span>
        </div>
        <div class="cards">
          ${cards.map((week) => html`<${WeekCard} key=${week.id} ...${{ week, colors, frame, vary }} plus=${!shared} blocked=${plan.blocked} onOpen=${() => onOpen(week)} />`)}
        </div>
      </section>`;
    })}
    ${ready - 1 > show &&
    html`<button type="button" class="b big all" onClick=${() => setShow(ready <= 120 ? ready : show + 48)}>
      ${ready <= 120 ? 'Show all ' + ready : 'Show 48 more'}
    </button>`}
    ${ready - 1 <= show &&
    ready < total &&
    html`<p class="t2 end">These are the best ${fmt(ready)}. Block more times to narrow down the rest.</p>`}
    ${Classes.checked && html`<p class="t2 sm end1">Class times come from NTU's Class Schedule for ${ntuTermText(plan.semester)}, last checked ${dateText(Date.parse(Classes.checked))}. This planner doesn't show places left. Check those on NTU's Check Vacancies page.</p>`}
  </div>`;
}

// ---- One week ----

const slotText = (s) =>
  (KIND_NAMES[s.kind] || 'Class') + ' ' + DAY_SHORT[s.d] + ' ' + clock(s.s) + ' to ' + clock(s.e) +
  (weeksIn(s.w) < 12 ? ', ' + weeksText(s.w) : '') + (s.c ? '' : ', online');

function YourWeek({ plan, courses, answer, got, setGot, onBack }) {
  const [picked, setPicked] = useState(''),
    [copied, setCopied] = useState(false);
  const usable = courses.filter((c) => c.idx.length);
  const find = (code, no) =>
    choicesOf(usable.find((c) => c.code === code)).find((x) => x.nos.includes(no));
  const best = (answer.groups || []).flatMap((g) => g.plans);
  const wanted = got || (lockedPlan(plan) && plan.saved.got) || (best[0] && best[0].got);
  const parts = wanted && usable.map((c) => wanted[c.code] && find(c.code, wanted[c.code]));
  const week = parts && usable.length && parts.every(Boolean) ? measure(parts) : null;
  useEffect(() => {
    if (!week && best[0] && got) setGot(null);
  }, [week === null, best.length]);

  if (!week)
    return html`<div class="solo">
      ${!usable.length
        ? html`<p class="warn">You haven't added any courses yet.</p>`
        : answer.fit && !answer.fit.total
          ? html`<${Stuck} why=${answer.why} />`
          : html`<p class="t2" role="status">Finding timetables</p>`}
      <button type="button" class="b" onClick=${onBack}>Back to your plan</button>
    </div>`;

  const byCode = Object.fromEntries(usable.map((c) => [c.code, c]));
  const at = best.findIndex((w) => usable.every((c) => w.same[c.code].includes(week.got[c.code])));
  const step = (n) => {
    setPicked('');
    setGot(best[(at + n + best.length) % best.length].got);
  };
  const frame = frameOf(week.slots, plan.blocked.filter((b) => b.d < 5));
  const hours = Array.from({ length: rowsIn(frame) }, (_, i) => frame.from + i * 60);

  // Other indexes for the class that was tapped
  let others = [];
  if (picked && byCode[picked]) {
    const rest = parts.filter((p) => p.code !== picked),
      now = parts.find((p) => p.code === picked);
    others = choicesOf(byCode[picked], plan.full[picked] || [])
      .filter((x) => x.nos[0] !== now.nos[0])
      .map((x) => {
        const clash = rest.find((r) => choicesClash(r, x));
        const busy = !keepsFree(x, plan.blocked, plan.skipOneOffs);
        return { x, clash, busy, rank: clash ? 2 : busy ? 1 : 0 };
      })
      .sort((a, b) => a.rank - b.rank);
  }
  const markFull = (code) => {
    const nos = week.same[code];
    const next = others.find((o) => !o.clash);
    if (keptIndex(plan, byCode[code]) === week.got[code]) keepIndex(code, '');
    Store.setPlan((p) => ({ full: { ...p.full, [code]: [...(p.full[code] || []), week.got[code]] } }));
    if (nos.length > 1) setGot({ ...week.got, [code]: nos.find((n) => n !== week.got[code]) });
    else setGot(next ? { ...week.got, [code]: next.x.nos[0] } : null);
  };
  const list = usable
    .map((c) => {
      const more = week.same[c.code].filter((n) => n !== week.got[c.code]);
      return c.code + ' ' + week.got[c.code] + (more.length ? ' (same times: ' + more.slice(0, 5).join(', ') + ')' : '');
    })
    .join('\n');
  const chosen = picked && byCode[picked];

  return html`<div class="g3">
      <section class="wkb">
        <div class="wt">
          <p>
            ${offText(week)}. ${week.last ? `First class ${clock(week.first)}, last one ends ${clock(week.last)}. ` : ''}Busiest day
            ${' '}${plural(Math.round(week.busiest), 'hour')}.
          </p>
          ${best.length > 1 &&
          html`<div class="stepr" role="group" aria-label="Go through the timetables">
            <button type="button" aria-label="Previous timetable" onClick=${() => step(at < 0 ? 0 : -1)}><${Icon} name="left" /></button>
            <span aria-live="polite">${at < 0 ? 'Your own mix' : fmt(at + 1) + (answer.complete && answer.fit.total <= best.length ? ' of ' : ' of the best ') + fmt(best.length)}</span>
            <button type="button" aria-label="Next timetable" onClick=${() => step(1)}><${Icon} name="right" /></button>
          </div>`}
        </div>
        <${LockBar} plan=${plan} got=${week.got} onOpen=${(g) => (setPicked(''), setGot(g))} />
        <div class="tt" style=${{ ...columnLines(frame), '--rows': rowsIn(frame) }}>
        <div class="days" style=${dayGrid(frame)} aria-hidden="true">${DAY_SHORT.slice(0, frame.days).map((d) => html`<span>${d}</span>`)}</div>
        <div class="wk">
          <div class="hrs" aria-hidden="true">${hours.map((t) => html`<span>${clock(t)}</span>`)}</div>
          <div class="grid">
            ${plan.blocked
              .filter((b) => b.d < frame.days)
              .map((b) => html`<div class="zz" style=${place(b, frame)}>${clock(b.s)} to ${clock(b.e)}</div>`)}
            ${withLanes(week.slots).map(({ slot: s, lane, lanes }) => {
              const color = colorOf(byCode[s.code]),
                rare = weeksIn(s.w) < 3,
                pale = s.kind === 'LEC' || rare;
              return html`<button
                type="button"
                key=${s.code + s.kind + s.d + s.s}
                data-slot=${s.code}
                class=${'k' + (picked === s.code ? ' sel' : '') + (s.e - s.s < 80 ? ' short' : '') + (lanes > 1 ? ' slim' : '') + (rare ? ' rare' : '')}
                aria-pressed=${String(picked === s.code)}
                aria-label=${s.code + ' index ' + s.no + '. ' + slotText(s) + (s.v ? ', ' + s.v : '') + '. See other indexes'}
                style=${{
                  ...place(s, frame, lane, lanes),
                  background: pale ? `color-mix(in srgb, ${color} 15%, #ffffff)` : color,
                  color: pale ? DEEP[color] : color === '#ffb422' ? '#16213a' : '#fff',
                  opacity: picked && picked !== s.code ? 0.42 : 1,
                }}
                onClick=${() => setPicked(picked === s.code ? '' : s.code)}
              >
                <span class="r"><b>${s.code}</b>${s.kind !== 'LEC' && html`<b>${s.no}</b>`}</span>
                <small>${KIND_NAMES[s.kind] || 'Class'} ${clock(s.s)}${weeksIn(s.w) < 12 ? ', ' + weeksText(s.w) : ''}</small>
              </button>`;
            })}
          </div>
        </div>
        </div>
        ${!chosen && html`<p class="t2 tp">Tap a class to see its room and other indexes. Pale ones are lectures.</p>`}
        ${chosen &&
        html`<div class="oth" aria-live="polite">
          <div class="hd">
            <h2>${chosen.code} ${week.got[picked]}</h2>
            <button type="button" class="u" onClick=${() => setPicked('')}>Close</button>
          </div>
          <ul class="det">
            ${week.slots.filter((s) => s.code === picked).map((s) => html`<li>${slotText(s)}${s.v ? ', ' + s.v : ''}</li>`)}
          </ul>
          ${week.same[picked].length > 1 &&
          html`<p class="t2">Same times: ${week.same[picked].filter((n) => n !== week.got[picked]).slice(0, 12).join(', ')}. Use one of these if ${week.got[picked]} is full.</p>`}
          <div class="lk">
            ${byCode[picked].idx.length > 1 &&
            html`<button type="button" class="b" aria-pressed=${String(keptIndex(plan, chosen) === week.got[picked])} onClick=${() => keepIndex(picked, keptIndex(plan, chosen) === week.got[picked] ? '' : week.got[picked])}>
              ${keptIndex(plan, chosen) === week.got[picked] ? html`<${Icon} name="lock" size=${16} /> Keeping ${week.got[picked]}` : 'Keep ' + week.got[picked]}
            </button>`}
            <button type="button" class="b" onClick=${() => markFull(picked)}>${week.got[picked]} is full</button>
          </div>
          <h3>${others.length ? 'Other times' : 'There are no other times for this course'}</h3>
          <ul class="ot">
            ${others.slice(0, 40).map(
              ({ x, clash, busy }) => html`<li>
                <button type="button" disabled=${Boolean(clash)} onClick=${() => (keptIndex(plan, chosen) && keepIndex(picked, x.nos[0]), setGot({ ...week.got, [picked]: x.nos[0] }))}>
                  <b>${x.nos[0]}</b>
                  <span>${x.slots.filter((s) => s.kind !== 'LEC' || x.slots.every((o) => o.kind === 'LEC')).map(slotText).join('. ')}</span>
                  <small>${clash ? 'Clashes with ' + clash.code : busy ? 'Switch, but it uses a time you blocked' : 'Switch to this'}</small>
                </button>
              </li>`,
            )}
          </ul>
        </div>`}
      </section>
      <aside class="side red">
        <h2>For STARS</h2>
        <p>
          Open STARS and log in on NTU's page. Add each course there, then choose its index. Tap a code or index here to copy it.
        </p>
        ${lockedPlan(plan) && !samePicks(plan.saved.got, week.got) && html`<p class="nmy"><${Icon} name="alert" size=${18} /> These are for the timetable on screen, not your locked plan.</p>`}
        <${IndexList} picks=${usable.map((c) => [c.code, week.got[c.code]])} />
        ${courses.length > usable.length &&
        html`<p>No class times for ${joinWords(courses.filter((c) => !c.idx.length).map((c) => c.code))}, so check ${courses.length - usable.length > 1 ? 'them' : 'it'} yourself.</p>`}
        <${StarsLink} look="wh" />
        <button
          type="button"
          class="b ol"
          onClick=${() => copyText(list).then((ok) => (setCopied(ok), setTimeout(() => setCopied(false), 2500)))}
        >
          ${copied ? 'List copied' : 'Copy the list'}
        </button>
        <${PlanSlots} plan=${plan} got=${week.got} onOpen=${(g) => (setPicked(''), setGot(g))} />
      </aside>
    </div>
    <${Exams} plan=${plan} />
    <button type="button" class="u bk" onClick=${onBack}>Back to your plan</button>`;
}

// ---- The planner page ----

const PLAN_STEPS = [
  ['pick', 'Plan'],
  ['week', 'Your week'],
  ['change', 'Add/drop'],
];

// NTU sometimes changes classes. This gives the courses in the plan their newest times and the right type.
function refreshPlan() {
  const { plan } = Store.state;
  if (Classes.state !== 'ready') return;
  if (plan.sample) return Store.setPlan(blankState().plan);
  if (!plan.courses.length || plan.semester !== Classes.semester) return;
  const times = (c) => JSON.stringify([c.need, c.note, c.bde, c.not, c.rules, packCourse(c).slots, packCourse(c).idx]);
  const courses = plan.courses.map((c) => {
    const now = Classes.get(c.code) || { ...c, idx: [], note: 'NTU no longer lists this course' };
    const type = courseType(now, Store.state),
      cat = type.cat;
    if (times(now) !== times(c)) return { ...now, cat, on: true };
    return cat === c.cat ? c : { ...c, cat };
  });
  if (courses.some((c, i) => c !== plan.courses[i])) Store.setPlan({ courses });
}

function Planner({ step }) {
  const state = useStore(),
    { plan } = state;
  const [got, setGot] = useState(null);
  useEffect(() => {
    if (Classes.state === 'ready') refreshPlan();
    else
      Classes.load(() => {
        refreshPlan();
        Store.tell();
      });
  }, []);
  const courses = plan.courses,
    answer = useTimetables(courses, plan);
  const move = (to) => go(to === 'pick' ? 'planner' : 'planner/' + to);
  const old = Classes.state === 'ready' && courses.length > 0 && plan.semester !== Classes.semester;
  const lost = plan.saved && courses.length > 0 && !savedWeek(plan);
  const hasOneOffs = courses.some((c) => c.idx.some((x) => x.slots.some((s) => weeksIn(s.w) < 3)));
  return html`<div class=${'pg p-planner ' + (step === 'pick' ? 'at-gaia' : 'at-adm')}>
    <${Top} page="planner" />
    <div class="band pb">
      <div class="w">
        <div>
          ${Classes.semester && html`<p class="badge">${(step === 'change' && addDropText()) || ntuTermText((courses.length && plan.semester) || Classes.semester)}</p>`}
          <h1 tabindex="-1">${{ week: 'Your week', change: 'Add/drop' }[step] || 'Plan your semester'}</h1>
        </div>
        <ol class="tabs" aria-label="Planning steps">
          ${PLAN_STEPS.map(
            ([id, name], i) => html`<li>
              <button type="button" aria-current=${id === step ? 'step' : undefined} disabled=${id === 'week' && !courses.length && id !== step} onClick=${() => move(id)}>
                <span>${i + 1}</span>${name}
              </button>
            </li>`,
          )}
        </ol>
      </div>
    </div>
    <main class="w pm">
      <${Notice} />
      ${Classes.state === 'failed' &&
      html`<div class="notice bk">
        <span>We couldn't open NTU's class list. Check your internet, then try again.</span>
        <button type="button" class="b" onClick=${() => (Classes.load(() => (refreshPlan(), Store.tell())), Store.tell())}>Try again</button>
      </div>`}
      ${old &&
      html`<div class="notice bk">
        <span>This plan is for ${ntuTermText(plan.semester) || 'an earlier semester'}. NTU's classes for ${ntuTermText(Classes.semester)} are out.</span>
        <button type="button" class="b" onClick=${() => Store.setPlan({ ...blankState().plan, blocked: plan.blocked, mode: plan.mode })}>Plan ${ntuTermText(Classes.semester)}</button>
      </div>`}
      ${lost && html`<p class="notice">Your saved timetable doesn't match your courses any more. Save a new one.</p>`}
      ${step === 'change'
        ? html`<${AddDrop} state=${state} />`
        : step === 'week'
        ? html`<${YourWeek} ...${{ plan, courses, answer, got, setGot }} onBack=${() => move('pick')} />`
        : html`<div class="g2">
            <div class="ctl">
              <${YourCourses} state=${state} />
              <${Exams} plan=${plan} />
              ${answer.fit &&
              answer.fit.total > 0 &&
              html`<button type="button" class="b go jump" onClick=${() => document.getElementById('h-best').scrollIntoView({ behavior: 'smooth' })}>See your best indexes</button>`}
              <${Filters} plan=${plan} costs=${answer.costs || []} change=${(c) => Store.setPlan(c)} oneOffs=${hasOneOffs} />
            </div>
            <${Results} ...${{ plan, answer }} onOpen=${(week) => (setGot(week.got), move('week'))} />
          </div>`}
    </main>
    <${Footer} />
  </div>`;
}
