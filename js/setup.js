// Setting up a profile: about you, degree audit, courses, check.

const YEARS = [1, 2, 3, 4, 5];
const POSTGRADUATE = /\b(masters?|master's|m\.?sc|m\.?eng|m\.?a|mba|emba|ph\.?d|doctorate|doctor of|post-?grad\w*|graduate (diploma|certificate|student|programme)|pgde|pgdip)\b/i;
const thisIntake = () => {
  const now = new Date();
  return now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
};
const intakeText = yearText;

function About() {
  const state = useStore(),
    was = state.about || {};
  const [query, setQuery] = useState(was.degree || ''),
    [picked, setPicked] = useState(was.degree || ''),
    [year, setYear] = useState(was.year || 1),
    [intake, setIntake] = useState(was.intake || thisIntake()),
    [join, setJoin] = useState(was.join || 'In Year 1'),
    [problem, setProblem] = useState('');
  const q = query.trim().toLowerCase(),
    words = q.replace(/&/g, 'and').split(/\s+/);
  const matches = q
    ? DEGREES.filter((d) => words.every((w) => d.name.toLowerCase().replace(/&/g, 'and').includes(w)))
        .sort((a, b) => a.name.length - b.name.length)
        .slice(0, 20)
    : [];
  const exact = DEGREES.find((d) => d.name === picked);
  const chosen = Boolean(picked) && picked === query.trim(); // the box shows the choice, so the list can close
  // Fills the box with the degree that was clicked, then moves on to the next question.
  const choose = (name) => {
    setQuery(name);
    setPicked(name);
    setProblem('');
    document.getElementById('y').focus({ preventScroll: true });
  };
  const option = (name, line, pick) => html`<button type="button" onClick=${pick}>
    <span><b>${name}</b>${line && html`<small>${line}</small>`}</span>
  </button>`;
  const next = (e) => {
    e.preventDefault();
    // Typing the full name counts too, without clicking the list.
    const typed = DEGREES.find((d) => d.name.toLowerCase() === q);
    const degree = picked || (typed ? typed.name : '');
    if (!degree && POSTGRADUATE.test(q)) {
      setProblem('Index planner only works for undergraduate degrees for now.');
      return document.getElementById('deg').focus();
    }
    if (!degree) {
      setProblem(q ? 'Choose your degree from the list, or use what you typed.' : 'Type your degree first.');
      return document.getElementById('deg').focus();
    }
    const changed = state.about && state.about.degree !== degree,
      listed = DEGREES.find((d) => d.name === degree);
    Store.set((s) => ({
      about: { degree, college: (listed && listed.college) || '', year, intake, join },
      types: changed || (state.about && state.about.intake !== intake) ? {} : s.types, // types depend on both
      audit: changed && s.audit.mode === 'estimate' ? blankState().audit : s.audit,
    }));
    go('audit');
  };
  return html`<div class="pg p-about">
    <${StepsTop} page="about" />
    <main class="w ab">
      <div class="hh">
        <h1 tabindex="-1">What are you studying?</h1>
        <p>Index planner is for NTU undergraduates only for now. It doesn't cover Master's, PhD or part-time programmes.</p>
      </div>
      <div class="sd"></div>
      <form class="fm" onSubmit=${next} novalidate>
        <div class="f">
          <label for="deg">Degree programme</label>
          <input
            id="deg"
            type="text"
            autocomplete="off"
            placeholder="For example, Computer Engineering"
            value=${query}
            aria-describedby="deg-problem"
            onInput=${(e) => (setQuery(e.target.value), setPicked(''), setProblem(''))}
          />
          ${q &&
          !chosen &&
          html`<div class="pk" role="group" aria-label="Matching degrees">
            ${matches.map((d) => option(d.name, d.college, () => choose(d.name)))}
            ${!matches.some((d) => d.name.toLowerCase() === q) &&
            !POSTGRADUATE.test(q) &&
            option('Use "' + query.trim().slice(0, 80) + '"', "If your degree isn't listed", () => choose(query.trim().slice(0, 80)))}
          </div>`}
          <p class="got" role="status">
            ${chosen && html`<${Icon} name="check" /><span>${(exact && exact.college) || 'Degree chosen'}</span>`}
          </p>
          <p id="deg-problem" class="bad" role="alert">${problem}</p>
        </div>
        <div class="f">
          <label for="y">Year of study</label>
          <select id="y" value=${year} onChange=${(e) => setYear(Number(e.target.value))}>
            ${YEARS.map((n) => html`<option value=${n}>Year ${n}</option>`)}
          </select>
        </div>
        <div class="tw">
          <div class="f">
            <label for="i">When you started</label>
            <select id="i" value=${intake} onChange=${(e) => setIntake(Number(e.target.value))}>
              ${[0, 1, 2, 3, 4, 5].map((n) => html`<option value=${thisIntake() - n}>${intakeText(thisIntake() - n)}</option>`)}
            </select>
          </div>
          <div class="f">
            <label for="j">How you joined</label>
            <select id="j" value=${join} onChange=${(e) => setJoin(e.target.value)}>
              ${['In Year 1', 'Direct entry to Year 2'].map((t) => html`<option value=${t}>${t}</option>`)}
            </select>
          </div>
        </div>
        <div class="nx" style="padding-top: 8px"><button type="submit" class="b go big">Next: degree audit</button></div>
      </form>
    </main>
    <${Footer} />
  </div>`;
}

// Reads a screenshot or pasted text, then takes out whatever it recognises:
// the AU table, the course list, or both.
function useAuditReader() {
  const [status, setStatus] = useState({ step: '', text: '', picture: '' });
  const readText = (text, picture = '') => {
    const rows = readRequirements(text),
      courses = readCourseList(text);
    const found = CATEGORIES.filter((c) => rows[c.k]).length;
    if (found) {
      Store.set((s) => ({
        audit: { mode: 'audit', rows: { ...(s.audit.mode === 'audit' ? s.audit.rows : {}), ...rows }, updated: new Date().toISOString() },
      }));
    }
    if (courses.length >= 2) saveCourses(courses);
    setStatus({ step: found || courses.length >= 2 ? 'done' : 'none', rows: found, unsure: CATEGORIES.filter((c) => rows[c.k] && !rows[c.k].sure).length, courses: courses.length >= 2 ? courses.length : 0, picture });
  };
  const readFile = async (file) => {
    const picture = URL.createObjectURL(file);
    setStatus({ step: 'reading', picture });
    try {
      readText(await readPicture(file), picture);
    } catch (error) {
      console.error(error);
      setStatus({ step: 'broken', picture });
    }
  };
  return { status, readText, readFile };
}

function saveCourses(found) {
  Store.set((s) => {
    // If the type couldn't be read, NTU's list for the degree beats a guess from the code.
    const plain = ({ code, name, au, cat, read, term }) => ({ code, name, au, cat: (!read && settledType(code, s)) || cat, term: isTerm(term) ? term : '' });
    const codes = new Set(found.map((c) => c.code)),
      current = (c) => isTerm(c.term) && c.term >= currentTerm(); // the list says which semester each course was in
    return sortTerms({
      ...s,
      taken: [...s.taken.filter((c) => !codes.has(c.code)), ...found.filter((c) => !current(c)).map(plain)],
      now: [...s.now.filter((c) => !codes.has(c.code)), ...found.filter(current).map(plain)],
    });
  });
}

function PasteBox({ id, label, onText }) {
  const [open, setOpen] = useState(false),
    [text, setText] = useState('');
  if (!open) return html`<button type="button" class="u" onClick=${() => setOpen(true)}>Paste the text instead</button>`;
  return html`<div class="f pb2">
    <label for=${id}>${label}</label>
    <textarea id=${id} rows="4" value=${text} onInput=${(e) => setText(e.target.value)}></textarea>
    <button type="button" class="b" disabled=${text.trim().length < 10} onClick=${() => onText(text)}>Read this</button>
  </div>`;
}

const READING = 'Reading your picture. The first time takes a little longer.';
const BROKEN = "We couldn't open the picture reader. Check your internet, or paste the text instead.";

const AUDIT_ROWS = [
  ...CATEGORIES.map((c) => ({ k: c.k, name: c.full, color: c.color })),
  { k: 'total', name: 'Total', total: true },
  { k: 'letter', name: 'Minimum AU of Letter-Graded Courses' },
  { k: 'letterCore', name: 'Minimum AU of Letter-Graded Core & Major PE Courses' },
];
const AUDIT_COLUMNS = [
  ['n', 'AU Required', 'Required'],
  ['e', 'Total AU Earned Todate', 'Earned'],
  ['r', 'AU Currently Registered', 'Registered'],
  ['p', 'AU Pending Result', 'Pending'],
];
const num = (x) => Number(x) || 0;
const balance = (row) => Math.max(0, num(row.n) - num(row.e) - num(row.r) - num(row.p));

function Audit() {
  const state = useStore(),
    { audit } = state,
    { status, readText, readFile } = useAuditReader();
  const edit = (k, field, value) => {
    const clean = value.replace(/[^\d.]/g, '').slice(0, 5);
    Store.set((s) => ({
      audit: {
        ...s.audit,
        mode: field !== 'n' || s.audit.mode === 'audit' ? 'audit' : s.audit.mode === 'none' ? 'audit' : s.audit.mode,
        updated: new Date().toISOString(),
        rows: { ...s.audit.rows, [k]: { ...(s.audit.rows[k] || {}), [field]: clean, sure: true } },
      },
    }));
  };
  const skip = () => {
    if (audit.mode !== 'audit') {
      const rows = estimateRows(state.about && state.about.degree, state.about && state.about.intake);
      Store.set({ audit: { mode: rows ? 'estimate' : 'none', rows: rows || {}, updated: '' } });
    }
    go('courses');
  };
  const main = CATEGORIES.map((c) => audit.rows[c.k] || {});
  const cell = (row, [field, long]) => {
    const value = (audit.rows[row.k] || {})[field];
    return html`<td>
      ${row.total
        ? html`<span class="v">${round1(main.reduce((t, r) => t + num(r[field]), 0))}</span>`
        : html`<input inputmode="decimal" aria-label=${row.name + ', ' + long} value=${value === undefined ? '' : value} onInput=${(e) => edit(row.k, field, e.target.value)} />`}
    </td>`;
  };
  const real = audit.mode === 'audit';
  return html`<div class="pg p-audit">
    <${StepsTop} page="audit" />
    <main class="w">
      <div class="hh">
        <h1 tabindex="-1">Add your degree audit</h1>
        <p>It has the exact AU for your degree, so we use its numbers. Send a screenshot, or type them in.</p>
      </div>
      <div class=${'up panel' + (status.picture ? '' : ' plain')}>
        ${status.picture && html`<img src=${status.picture} alt="Your screenshot" />`}
        <div>
          <h2>
            ${status.step === 'reading'
              ? 'Reading your picture'
              : status.step === 'done' && status.rows
                ? 'We read your AU requirements'
                : status.step === 'done'
                  ? `That's your course list, so we saved ${plural(status.courses, 'course')}`
                  : status.step === 'none'
                    ? "We couldn't find the AU table in that"
                    : status.step === 'broken'
                      ? "That didn't work"
                      : 'Use a screenshot of the table called AU Requirements'}
          </h2>
          <p class="t2" role="status">
            ${status.step === 'reading'
              ? READING
              : status.step === 'broken'
                ? BROKEN
                : status.step === 'none'
                  ? 'Try a sharper screenshot of the whole table, or type the numbers in below.'
                  : status.step === 'done' && status.unsure
                    ? `Please check the ${plural(status.unsure, 'row')} marked below. The numbers didn't add up.`
                    : status.step === 'done' && status.rows
                      ? 'Every row adds up. Check the numbers below.'
                      : status.step === 'done'
                        ? 'Now add the AU Requirements table too.'
                        : "It's in your degree audit on Student Intranet. Crop out your name and matric number first. The picture is read on your device and isn't uploaded."}
          </p>
          <div class="pair">
            <${PictureButton} onPicture=${readFile} go=${!status.step && !real}>
              ${status.step || real ? 'Choose another picture' : 'Choose a picture'}
            <//>
            <${PasteBox} id="audit-text" label="Copy the table from your degree audit and paste it here" onText=${(t) => readText(t)} />
          </div>
        </div>
      </div>
      <div class="hd ck2">
        <h2>${real ? 'Check the numbers' : 'Or type the numbers in'}</h2>
        <p class="t2 sm">Same order as your audit. We work out the balance.</p>
      </div>
      <div class="panel tb">
        <table class="ad">
          <thead>
            <tr>
              <th scope="col">Course Type</th>
              ${AUDIT_COLUMNS.map(([, long, short]) => html`<th scope="col"><span class="lg">${long}</span><span class="lb">${short}</span></th>`)}
              <th scope="col"><span class="lg">Balance AU</span><span class="lb">Balance</span></th>
            </tr>
          </thead>
          <tbody>
            ${AUDIT_ROWS.map((row) => {
              const values = audit.rows[row.k] || {},
                unsure = real && !row.total && values.sure === false;
              return html`<tr class=${(row.total ? 'tot' : '') + (unsure ? ' unsure' : '')}>
                <th scope="row">
                  <span class="nm">${row.color && html`<${Swatch} color=${row.color} />`}${row.name}</span>
                  ${unsure && html`<small class="bad">Check this row</small>`}
                </th>
                ${AUDIT_COLUMNS.map((column) => cell(row, column))}
                <td class="bl">${round1(row.total ? main.reduce((t, r) => t + balance(r), 0) : balance(values))}</td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
      <p class="t2 sm" style="padding-top: 16px">Total AU Earned Todate includes your exemptions</p>
      <div class="nx">
        <button type="button" class="b go big" onClick=${() => go('courses')} disabled=${!real}>Next: courses</button>
        ${!real && html`<button type="button" class="u" onClick=${skip}>I don't have my audit with me</button><span class="t2 sm">You can add it later</span>`}
      </div>
    </main>
    <${Footer} />
  </div>`;
}

// A semester is over. The student says whether they passed its courses, because the site can't see results.
function FinishedNotice({ edit }) {
  const state = useStore(),
    over = finishedCourses(state);
  if (!over.length) return null;
  const terms = [...new Set(over.map((c) => c.term))].map(termText);
  return html`<div class="notice bk">
    <span>${joinWords(terms)} ${terms.length > 1 ? 'are' : 'is'} over. Did you pass ${over.length === 1 ? over[0].code : 'all ' + over.length + ' courses'}? ${edit ? 'Yes moves them to Taken.' : "Remove any you didn't pass, then press Yes."}</span>
    <div class="lk">
      <button type="button" class="b" onClick=${() => Store.set((s) => passFinished(s))}>Yes, I passed</button>
      ${edit && html`<a class="b" href="#/courses">No, let me change them</a>`}
    </div>
  </div>`;
}

const inTerms = (list) => [...new Set(list.map((c) => c.term || ''))].sort().map((term) => [term, list.filter((c) => (c.term || '') === term)]);
const SemesterSelect = ({ about, value, onChange, ...rest }) => html`<select ...${rest} value=${value} onChange=${(e) => onChange(e.target.value)}>
  ${!value && html`<option value="">Choose a semester</option>`}
  ${termsFor(about).reverse().map((id) => html`<option value=${id}>${yearAndTerm(about, id)} (${yearText(id.slice(0, 4))})</option>`)}
</select>`;

// The type is plain text once NTU has settled it. Only unclear ones can be changed.
function CourseList({ title, note, list, field }) {
  const state = useStore();
  const setTerm = (code, term) => Store.set((s) => ({ [field]: s[field].map((x) => (x.code === code ? { ...x, term } : x)) }));
  const setType = (code, cat) => Store.set((s) => ({ [field]: s[field].map((x) => (x.code === code ? { ...x, cat } : x)) }));
  return html`<section aria-label=${title}>
    <div class="hd"><h2>${title}</h2><span class="t2">${plural(list.length, 'course')}, ${round1(sumAU(list))} AU</span></div>
    <p class="t2 sm">${note}</p>
    ${inTerms(list).map(([term, courses]) => html`<div class="sem" key=${term}>
    <div class="hd">
      <h3>${term ? yearAndTerm(state.about, term) : 'Semester not set'}</h3>
      <span class="t2 sm">${term ? `${yearText(term.slice(0, 4))}${termStatus(term) === 'Finished' ? '' : '. ' + termStatus(term)}` : ''}</span>
      ${courses.length < list.length && html`<span class="t2 sm au">${round1(sumAU(courses))} AU</span>`}
    </div>
    ${!term && html`<p class="t2 sm">Send your course list again and we'll sort these, or choose the semester for each one.</p>`}
    <ul>
      ${courses.map(
        (c) => {
          const settled = settledType(c.code, state);
          return html`<li key=${c.code}>
          <${Swatch} color=${category(c.cat).color} />
          <div>
            <b>${c.code}</b>${settled && html`<span class="kind">${category(c.cat).name}</span>`}
            <small>${c.name}</small>
            ${!term && html`<${SemesterSelect} class="tiny" about=${state.about} aria-label=${'Semester of ' + c.code} value="" onChange=${(id) => setTerm(c.code, id)} />`}
            ${!settled && html`<${CategorySelect} class="tiny" aria-label=${'Type of ' + c.code} value=${c.cat} onChange=${(cat) => setType(c.code, cat)} />`}
            ${settled &&
            settled !== c.cat &&
            html`<small>NTU lists this as ${category(settled).name}. <button type="button" class="u" onClick=${() => setType(c.code, settled)}>Use ${category(settled).name}</button></small>`}
          </div>
          <span class="t2">${c.au} AU</span>
          <button type="button" class="u sm" aria-label=${'Remove ' + c.code} onClick=${() => Store.set((s) => ({ [field]: s[field].filter((x) => x.code !== c.code) }))}>
            Remove
          </button>
        </li>`;
        },
      )}
    </ul>
    </div>`)}
    ${!list.length && html`<ul><li class="none"><span></span><span class="t2">None yet</span></li></ul>`}
  </section>`;
}

function Courses() {
  const state = useStore(),
    { status, readText, readFile } = useAuditReader();
  const [query, setQuery] = useState(''),
    [semester, setSemester] = useState(currentTerm()),
    [extra, setExtra] = useState({ au: '3', cat: 'core' }),
    [byCourse, setByCourse] = useState({ name: '', cat: 'core', au: '' }),
    [byAU, setByAU] = useState({ cat: 'bde', au: '' });
  const q = query.trim().toLowerCase();
  const all = new Map(Object.entries(KNOWN_COURSES).map(([code, [name, au]]) => [code, { code, name, au, cat: courseType({ code }, state).cat }]));
  useEffect(() => Classes.load(() => Store.tell()), []);
  if (q) Classes.search(q, 6).forEach((c) => all.has(c.code) || all.set(c.code, { ...c, cat: courseType(c, state).cat }));
  const hits = q ? [...all.values()].filter((c) => (c.code + ' ' + c.name).toLowerCase().includes(q)).slice(0, 4) : [];
  const has = (code) => [...state.taken, ...state.now].some((c) => c.code === code);
  const add = (c) => {
    const field = semester < currentTerm() ? 'taken' : 'now';
    Store.set((s) => ({ [field]: [...s[field], { ...c, term: semester }] }));
    setQuery('');
  };
  const typedCode = q.toUpperCase().match(/^([A-Z]{2}\d{4}[A-Z]?)\b\s*(.*)$/);
  const buttons = (c) => html`<span class="ok">
    <button type="button" class="u" aria-label=${'Add ' + c.code} onClick=${() => add(c)}>Add</button>
  </span>`;
  const exempt = (item) => Store.set((s) => ({ exempt: [...s.exempt, item] }));
  const done = sumAU(state.taken),
    freed = sumAU(state.exempt),
    earned = CATEGORIES.reduce((t, c) => t + num((state.audit.rows[c.k] || {}).e), 0),
    compare = state.audit.mode === 'audit' && (done || freed),
    same = done + freed === earned;
  return html`<div class="pg p-courses">
    <${StepsTop} page="courses" />
    <main class="w">
      <div class="hh">
        <h1 tabindex="-1">Which courses have you taken?</h1>
        <p>Include the ones you are registered for now</p>
      </div>
      <${FinishedNotice} />
      <div class="two in1">
        <section>
          <h2>Send a screenshot</h2>
          <div class="th">
            ${status.picture && html`<img src=${status.picture} alt="Your screenshot" />`}
            <div>
              <p role="status">
                ${status.step === 'reading'
                  ? READING
                  : status.step === 'broken'
                    ? BROKEN
                    : status.step === 'none' || (status.step === 'done' && !status.courses)
                      ? "We couldn't find a course list in that. Try a sharper screenshot."
                      : status.step === 'done'
                        ? html`<b>${plural(status.courses, 'course')} found</b>. Check them below.`
                        : 'Use the course list in your degree audit'}
              </p>
              <p class="t2 sm">Crop out your name and grades first. The picture stays on your device.</p>
            </div>
          </div>
          <div class="pair">
            <${PictureButton} onPicture=${readFile}>${status.step ? 'Choose another picture' : 'Choose a picture'}<//>
            <${PasteBox} id="list-text" label="Copy your course list and paste it here" onText=${(t) => readText(t)} />
          </div>
        </section>
        <section>
          <h2><label for="q">Or search by code or name</label></h2>
          <input id="q" type="text" autocomplete="off" placeholder="For example, SC1005" value=${query} onInput=${(e) => setQuery(e.target.value)} />
          <div class="tow"><label for="qs">Add it to</label><${SemesterSelect} id="qs" about=${state.about} value=${semester} onChange=${setSemester} /></div>
          <div class="res" aria-live="polite">
            ${hits.map(
              (c) => html`<div>
                <span><b>${c.code}</b> ${c.name}, ${c.au} AU</span>
                ${has(c.code) ? html`<span class="ok"><${Icon} name="check" />Added</span>` : buttons(c)}
              </div>`,
            )}
            ${q &&
            !hits.length &&
            (typedCode
              ? has(typedCode[1])
                ? html`<div><span><b>${typedCode[1]}</b></span><span class="ok"><${Icon} name="check" />Added</span></div>`
                : html`<div class="own">
                    <span><b>${typedCode[1]}</b> isn't in NTU's list for next semester, but you can still add it</span>
                    <label>AU <select value=${extra.au} onChange=${(e) => setExtra({ ...extra, au: e.target.value })}>${[1, 2, 3, 4, 5, 6, 8, 10].map((n) => html`<option value=${String(n)}>${n}</option>`)}</select></label>
                    <label>Type <${CategorySelect} value=${extra.cat} onChange=${(cat) => setExtra({ ...extra, cat })} /></label>
                    ${buttons({ code: typedCode[1], name: tidyName(typedCode[2]), au: Number(extra.au), cat: extra.cat })}
                  </div>`
              : html`<p class="t2">No match. Type the full course code to add it, such as SC1005.</p>`)}
          </div>
        </section>
      </div>
      <div class="two">
        <${CourseList} title="Taken" note="Counted as cleared" list=${state.taken} field="taken" />
        <${CourseList} title="Taking now" note="Shown under Now in your AU" list=${state.now} field="now" />
      </div>
      <section class="ex" aria-labelledby="h-ex">
        <div class="hd"><h2 id="h-ex">Exemptions</h2><span class="t2">${round1(freed)} AU</span></div>
        <p class="t2">Add AU you earned without taking the course at NTU, such as from polytechnic. Use whichever way is easier.</p>
        <div class="two in2">
          <div class="f">
            <h3>By course</h3>
            <div class="f">
              <label class="sm" for="xc">Course code or name</label>
              <input id="xc" type="text" placeholder="For example, Digital Logic" value=${byCourse.name} onInput=${(e) => setByCourse({ ...byCourse, name: e.target.value.slice(0, 100) })} />
            </div>
            <div class="duo">
              <div class="f"><label class="sm" for="xk">Category</label><${CategorySelect} id="xk" value=${byCourse.cat} onChange=${(cat) => setByCourse({ ...byCourse, cat })} /></div>
              <div class="f"><label class="sm" for="xa">AU</label><input id="xa" type="text" inputmode="decimal" value=${byCourse.au} onInput=${(e) => setByCourse({ ...byCourse, au: e.target.value })} /></div>
            </div>
            <button type="button" class="b" disabled=${!byCourse.name.trim() || !num(byCourse.au)} onClick=${() => (exempt({ cat: byCourse.cat, name: byCourse.name.trim(), au: num(byCourse.au) }), setByCourse({ ...byCourse, name: '', au: '' }))}>
              Add this course
            </button>
          </div>
          <div class="f">
            <h3>By AU only</h3>
            <p class="t2 sm">Use this if you don't know the course names</p>
            <div class="duo">
              <div class="f"><label class="sm" for="yk">Category</label><${CategorySelect} id="yk" value=${byAU.cat} onChange=${(cat) => setByAU({ ...byAU, cat })} /></div>
              <div class="f"><label class="sm" for="ya">AU</label><input id="ya" type="text" inputmode="decimal" value=${byAU.au} onInput=${(e) => setByAU({ ...byAU, au: e.target.value })} /></div>
            </div>
            <button type="button" class="b" disabled=${!num(byAU.au)} onClick=${() => (exempt({ cat: byAU.cat, name: '', au: num(byAU.au) }), setByAU({ ...byAU, au: '' }))}>Add this AU</button>
          </div>
        </div>
        <ul class="exl">
          ${state.exempt.map(
            (c, i) => html`<li>
              <${Swatch} color=${category(c.cat).color} />
              <span><b>${categoryText(c.cat)}</b> ${c.name || 'Added by AU only'}</span>
              <span class="t2">${round1(c.au)} AU</span>
              <button type="button" class="u sm" aria-label=${'Remove ' + round1(c.au) + ' AU of ' + categoryText(c.cat)} onClick=${() => Store.set((s) => ({ exempt: s.exempt.filter((_, n) => n !== i) }))}>Remove</button>
            </li>`,
          )}
        </ul>
      </section>
      ${compare
        ? html`<p class="tally" role="status">
            <span style=${{ color: same ? '#12805c' : '#a35c00' }}><${Icon} name=${same ? 'check' : 'alert'} size=${22} /></span>
            <span>
              ${round1(done)} AU from courses and ${round1(freed)} AU exempted make ${round1(done + freed)},
              ${same ? ' the same as your degree audit' : ` but your degree audit says ${round1(earned)}. Check for a missing or extra course.`}
            </span>
          </p>`
        : null}
      <div class="nx" style="padding-top: 28px">
        <button type="button" class="b go big" onClick=${() => go('check')}>Next: check your profile</button>
        ${!state.taken.length && !state.now.length && html`<button type="button" class="u" onClick=${() => go('check')}>I haven't taken any courses yet</button>`}
      </div>
    </main>
    <${Footer} />
  </div>`;
}

// Used on both the check page and My profile
const Edit = ({ to, what }) => html`<a class="u sm" href=${'#/' + to} aria-label=${'Edit ' + what}>Edit</a>`;
const doneText = (t) => (t.n ? `${round1(t.done)} of ${round1(t.n)} AU done` : `${round1(t.done)} AU done`);

const AUCard = ({ state, data, fixed }) => html`<section class="deg" aria-labelledby="h-au">
  <div class="hd"><h2 id="h-au">${doneText(data.total)}</h2>${!fixed && html`<${Edit} to="audit" what="your AU" />`}</div>
  <${AUTable} data=${data} />
  ${state.audit.mode !== 'audit' &&
  !fixed &&
  html`<p class="t2 sm nt">
    ${state.audit.mode === 'estimate'
      ? "The AU needed comes from NTU's website and may not match yours. Add your degree audit for exact numbers."
      : 'Add your degree audit to see how many AU you need.'}
  </p>`}
</section>`;

const AboutCard = ({ about, fixed }) => html`<section>
  <div class="hd"><h2>${fixed ? 'About' : 'About you'}</h2>${!fixed && html`<${Edit} to="about" what="about you" />`}</div>
  <dl>
    <div><dt>Degree</dt><dd>${about ? about.degree : 'Not added yet'}</dd></div>
    ${about &&
    html`<div><dt>Year of study</dt><dd>Year ${about.year}</dd></div>
      <div><dt>Started</dt><dd>${intakeText(about.intake)}</dd></div>
      <div><dt>Joined</dt><dd>${about.join}</dd></div>`}
  </dl>
</section>`;

const CoursesCard = ({ state, fixed }) => {
  const line = (title, list) => html`<div class="hd ln"><span>${title}</span><span class="t2">${plural(list.length, 'course')}, ${round1(sumAU(list))} AU</span></div>
    ${list.length > 0 && html`<ul class="cd">${list.map((c) => html`<li><${Swatch} color=${category(c.cat).color} />${c.code}</li>`)}</ul>`}`;
  return html`<section>
    <div class="hd"><h2>${fixed ? 'Courses' : 'Your courses'}</h2>${!fixed && html`<${Edit} to="courses" what="your courses" />`}</div>
    ${inTerms(state.taken).map(([term, list]) => line(term ? yearAndTerm(state.about, term) : 'Taken', list))} ${line('Taking now', state.now)}
    <div class="hd ln"><span>Exemptions</span><span class="t2">${round1(sumAU(state.exempt))} AU</span></div>
  </section>`;
};

function Check() {
  const state = useStore(),
    data = progress(state);
  return html`<div class="pg p-check">
    <${StepsTop} page="check" />
    <main class="w">
      <div class="hh">
        <h1 tabindex="-1">Does everything look right?</h1>
        <p>You can change any of this later in My profile</p>
      </div>
      <${AUCard} ...${{ state, data }} />
      <div class="two">
        <div class="col"><${AboutCard} about=${state.about} /></div>
        <div class="col"><${CoursesCard} state=${state} /></div>
      </div>
      <div class="nx">
        <button type="button" class="b go big" onClick=${() => (Store.set({ setUp: true }), go('home'))}>Save my profile</button>
      </div>
    </main>
    <${Footer} />
  </div>`;
}
