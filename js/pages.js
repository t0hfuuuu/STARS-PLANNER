// The front page, account pages, Home and My profile.

const SAMPLE_AUDIT = {
  ...blankState(),
  audit: {
    mode: 'audit',
    rows: {
      core: { n: 64, e: 14, r: 12, p: 0 },
      mpe: { n: 18, e: 0, r: 0, p: 0 },
      cc: { n: 14, e: 4, r: 2, p: 0 },
      csl: { n: 3, e: 0, r: 0, p: 0 },
      ps: { n: 17, e: 2, r: 2, p: 0 },
      bde: { n: 20, e: 6, r: 0, p: 0 },
    },
  },
};

function Welcome() {
  useStore();
  const [plan, setPlan] = useState({ blocked: [{ d: 1, s: 900, e: 1080 }, { d: 4, s: 780, e: 840 }], mode: 'pack', skipOneOffs: false, full: {}, semester: '' });
  const answer = useTimetables(SAMPLE_COURSES, plan);
  const colors = Object.fromEntries(SAMPLE_COURSES.map((c) => [c.code, colorOf(c)]));
  const best = (answer.groups || []).flatMap((g) => g.plans).slice(0, 6),
    vary = coursesThatVary(best);
  const back = Store.state.setUp || Store.state.plan.courses.length;
  const start = Account.on ? ['signup', 'Create an account'] : back ? ['home', 'Open my planner'] : ['about', 'Start planning'];
  return html`<div class="pg p-welcome">
    <section class="hero">
      <header class="top">
        <div class="w">
          <${Logo} to="welcome" />
          <nav aria-label="Main">
            ${Account.on ? html`<a href="#/login">Log in</a>` : !back && html`<a href="#/planner">Skip to the planner</a>`}
            <a class="b nvb" href=${'#/' + start[0]}>${start[1]}</a>
          </nav>
        </div>
      </header>
      <div class="w hi">
        <div class="tx">
          <h1 tabindex="-1">Plan before STARS opens</h1>
          <p>Pick your courses. See the timetables that fit best, and the index numbers to enter.</p>
          <a class="b go big" href=${'#/' + start[0]}>${start[1]}</a>
          <p class="ug">For NTU undergraduates only for now</p>
        </div>
      </div>
    </section>
    <main>
      <section class="see">
        <div class="w">
          <div class="shd">
            <h2>See the timetables that fit best</h2>
            <p>Block the times you can't make and the rest rearranges. Try it with this sample.</p>
          </div>
          <div class="g2">
            <${Filters} plan=${plan} costs=${answer.costs || []} change=${(c) => setPlan({ ...plan, ...c })} level="h3" />
            <div class="res">
              ${answer.fit &&
              html`<p class="cnt" aria-live="polite">
                <strong>${countText(answer.fit)}</strong>
                <span>${plan.blocked.length ? `of ${countText(answer.all)} possible timetables keep your blocked times free` : 'possible timetables for 6 courses'}</span>
              </p>`}
              ${answer.fit && !best.length && html`<p class="warn">${answer.why && answer.why.text} Remove a time to see more.</p>`}
              <div class="cards">
                ${best.map((week) => html`<${WeekCard} key=${week.id} ...${{ week, colors, vary }} blocked=${plan.blocked} frame=${{ from: 510, to: 1110, days: 5 }} />`)}
              </div>
            </div>
          </div>
        </div>
      </section>
      <section class="pho">
        <div class="ph hv">
          <div>
            <h2>It starts from your degree audit</h2>
            <p>Send a screenshot and see what's left, exemptions included.</p>
          </div>
          <div class="panel"><${Strip} data=${progress(SAMPLE_AUDIT)} /><${BarKey} /></div>
        </div>
        <div class="ph ad">
          <div><h2>It checks each course first</h2></div>
          <ul class="panel cks">
            <li><${Icon} name="check" size=${20} /><span><b>SC2103</b> Digital Systems Design<small>You have SC1005</small></span></li>
            <li><${Icon} name="lock" size=${20} /><span><b>SC2001</b> Algorithm Design & Analysis<small>Pass SC1007 and MH1812 first</small></span></li>
            <li><${Icon} name="lock" size=${20} /><span><b>HW0288</b> Engineering Communication<small>Needs Year 3</small></span></li>
          </ul>
        </div>
        <div class="ph rd">
          <div>
            <h2>You leave with your index numbers</h2>
            <p>Enter them in STARS yourself. These are from the first sample above.</p>
          </div>
          <ul class="ixs">
            ${SAMPLE_COURSES.map((c) => html`<li><span>${c.code}</span><b>${best[0] ? best[0].got[c.code] : '-----'}</b></li>`)}
          </ul>
        </div>
      </section>
    </main>
    <${Footer} />
  </div>`;
}

// ---- Accounts ----

function AccountPage({ name, say, small, blocks, children }) {
  return html`<div class=${'pg p-' + name}>
    <main class="acc">
      <div class="lft">
        <${Logo} to="welcome" />
        ${blocks && html`<img class="a3" src="img/blocks.webp" width="1400" height="1190" alt="" />`}
        <div class="sh"></div>
        <div class="wd"><p class="sy">${say}</p><p class="mo">${small}</p></div>
      </div>
      <div class="rgt">${children}</div>
    </main>
  </div>`;
}
const MADE_BY = 'Made by a student, for NTU students. Not run by NTU.';
const ONCE = "Add your courses once and they'll be here every time you log in";

// Runs an account action, and shows what went wrong if it fails.
function useAction() {
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const run = async (action) => {
    setBusy(true);
    setProblem('');
    try {
      await action();
    } catch (error) {
      console.error(error);
      setProblem(Account.explain(error));
    }
    setBusy(false);
  };
  return { busy, problem, setProblem, run };
}
const Problem = ({ text }) => html`<p class="bad" role="alert">${text}</p>`;
const Guest = () => html`<button type="button" class="u" onClick=${() => ((Account.guest = true), go(Store.state.setUp ? 'home' : 'about'))}>Use it without an account</button>`;

function PasswordBox({ id, label, value, onInput, autocomplete, children }) {
  const [shown, setShown] = useState(false);
  return html`<div class="f">
    <label for=${id}>${label}</label>
    <div class="pw">
      <input id=${id} type=${shown ? 'text' : 'password'} autocomplete=${autocomplete} value=${value} onInput=${(e) => onInput(e.target.value)} />
      <button type="button" aria-label=${shown ? 'Hide password' : 'Show password'} onClick=${() => setShown(!shown)}>${shown ? 'Hide' : 'Show'}</button>
    </div>
    ${children}
  </div>`;
}

function SignUp() {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [agreed, setAgreed] = useState(false);
  const { busy, problem, setProblem, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const bad = checkEmail(email.trim()) || checkPassword(password) || (agreed ? '' : 'Please read the privacy notice and tick the box to agree.');
    if (bad) return setProblem(bad);
    run(async () => {
      await Account.signUp(email.trim().toLowerCase(), password);
      go('verify');
    });
  };
  return html`<${AccountPage} name="signup" say=${ONCE} small=${MADE_BY} blocks>
    <form class="bx" onSubmit=${submit} novalidate>
      <div class="hh2"><h1 tabindex="-1">Create your account</h1></div>
      <div class="f">
        <label for="email">School email</label>
        <input id="email" type="email" autocomplete="email" placeholder="john@e.ntu.edu.sg" value=${email} onInput=${(e) => setEmail(e.target.value)} />
        <span class="hint">It must end in @${EMAIL_DOMAIN}. This is for undergraduates only for now.</span>
      </div>
      <${PasswordBox} id="pw" label="Choose a password" autocomplete="new-password" value=${password} onInput=${setPassword}>
        <span class="hint">Make a new one. Don't use your NTU password.</span>
        <ul class="rl">
          ${PASSWORD_RULES.map(([text, test]) => {
            const ok = test(password);
            return html`<li style=${{ color: ok ? '#16213a' : '#566074' }}>
              <${Icon} name=${ok ? 'check' : 'dash'} size=${16} /><span>${text}<span class="vh">${ok ? ', done' : ', still needed'}</span></span>
            </li>`;
          })}
        </ul>
      <//>
      <label class="tick">
        <input type="checkbox" checked=${agreed} onChange=${(e) => setAgreed(e.target.checked)} />
        <span>
          I agree to my profile being saved online. The student who runs this site can see my email, courses, AU and plans.
          ${' '}<a href="#/privacy" target="_blank">Privacy notice</a>
        </span>
      </label>
      <${Problem} text=${problem} />
      <div>
        <button type="submit" class="b go big" disabled=${busy}>${busy ? 'Creating your account' : 'Create account'}</button>
        <div class="lk"><a class="u" href="#/login">I already have an account</a><${Guest} /></div>
        <p class="hint">You can delete your account and everything in it at any time.</p>
      </div>
    </form>
  <//>`;
}

function Verify() {
  useStore();
  const { busy, problem, setProblem, run } = useAction(),
    [sent, setSent] = useState(false);
  const email = Account.user ? Account.user.email : 'your school email';
  return html`<${AccountPage} name="verify" say=${ONCE} small=${MADE_BY}>
    <div class="bx">
      <div class="hh2">
        <h1 tabindex="-1">Check your email</h1>
        <p class="t2">We've sent a link to <strong>${email}</strong>. Click it to confirm the address is yours, then come back here.</p>
      </div>
      <${Problem} text=${problem} />
      <div>
        <button
          type="button"
          class="b go big"
          disabled=${busy}
          onClick=${() =>
            run(async () => {
              if (await Account.checkConfirmed()) go(Store.state.setUp ? 'home' : 'about');
              else setTimeout(() => setProblem("It isn't confirmed yet. Click the link in the email first."));
            })}
        >
          I've confirmed my email
        </button>
        <p class="hint" style="padding-top: 16px" role="status">${sent ? 'Sent again. Use the newest email.' : "Can't find it? Look in your junk folder."}</p>
        <div class="lk">
          <button type="button" class="u" onClick=${() => run(async () => (await Account.sendConfirmation(), setSent(true)))}>Send it again</button>
          <button type="button" class="u" onClick=${() => run(async () => (await Account.A.signOut(Account.auth), (Account.user = null), go('signup')))}>Use a different email</button>
        </div>
      </div>
    </div>
  <//>`;
}

function Login() {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState('');
  const { busy, problem, setProblem, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const bad = checkEmail(email.trim()) || (password ? '' : 'Type your password.');
    if (bad) return setProblem(bad);
    run(async () => {
      await Account.logIn(email.trim().toLowerCase(), password);
      go(!Account.signedIn ? 'verify' : Store.state.setUp ? 'home' : 'about');
    });
  };
  return html`<${AccountPage} name="login" say="Your courses and plans are where you left them" small="By students, for students.">
    <form class="bx" onSubmit=${submit} novalidate>
      <div class="hh2"><h1 tabindex="-1">Log in</h1><p class="t2">Index planner is not run by NTU.</p></div>
      <${Notice} />
      <div class="f">
        <label for="email">School email</label>
        <input id="email" type="email" autocomplete="email" placeholder="john@e.ntu.edu.sg" value=${email} onInput=${(e) => setEmail(e.target.value)} />
      </div>
      <${PasswordBox} id="pw" label="Index planner password" autocomplete="current-password" value=${password} onInput=${setPassword}>
        <span class="hint">The one you made for this site, not your NTU password.</span>
      <//>
      <${Problem} text=${problem} />
      <div>
        <button type="submit" class="b go big" disabled=${busy}>${busy ? 'Logging in' : 'Log in'}</button>
        <div class="lk"><a class="u" href="#/forgot">I forgot my password</a><a class="u" href="#/signup">Create an account</a><${Guest} /></div>
      </div>
    </form>
  <//>`;
}

function Forgot() {
  const [email, setEmail] = useState(''),
    [sent, setSent] = useState(false);
  const { busy, problem, setProblem, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    if (checkEmail(email.trim())) return setProblem(checkEmail(email.trim()));
    run(async () => (await Account.sendReset(email.trim().toLowerCase()), setSent(true)));
  };
  return html`<${AccountPage} name="login" say="Your courses and plans are where you left them" small="By students, for students.">
    <form class="bx" onSubmit=${submit} novalidate>
      <div class="hh2">
        <h1 tabindex="-1">Reset your password</h1>
        <p class="t2" role="status">
          ${sent ? `If ${email.trim()} has an account, a reset link is on its way. Look in your junk folder too.` : "We'll email you a link to choose a new one."}
        </p>
      </div>
      ${!sent &&
      html`<div class="f">
          <label for="email">School email</label>
          <input id="email" type="email" autocomplete="email" placeholder="john@e.ntu.edu.sg" value=${email} onInput=${(e) => setEmail(e.target.value)} />
        </div>
        <${Problem} text=${problem} />
        <button type="submit" class="b go big" disabled=${busy}>Send reset link</button>`}
      <a class="u" href="#/login">Back to log in</a>
    </form>
  <//>`;
}

// ---- Home ----

// The saved timetable, if its courses and indexes still exist
function savedWeek(plan) {
  if (!plan.saved) return null;
  const parts = Object.entries(plan.saved.got).map(([code, no]) => {
    const course = plan.courses.find((c) => c.code === code);
    return course && choicesOf(course).find((x) => x.nos.includes(no));
  });
  return parts.length && parts.every(Boolean) ? { ...measure(parts), got: plan.saved.got } : null;
}

// The student's courses, one semester at a time
function Semesters({ state }) {
  const now = currentTerm(),
    all = [...state.taken, ...state.now],
    terms = [...new Set([...all.map((c) => c.term || ''), now])].sort();
  const [picked, setPicked] = useState(now),
    term = terms.includes(picked) ? picked : now,
    at = terms.indexOf(term);
  const list = all.filter((c) => (c.term || '') === term);
  const turn = (name, to, icon) => html`<button type="button" aria-label=${name} disabled=${!terms[to] && terms[to] !== ''} onClick=${() => setPicked(terms[to])}><${Icon} name=${icon} /></button>`;
  return html`<section class="cur" aria-labelledby="h-now">
    <div class="hd">
      <div aria-live="polite">
        <h2 id="h-now">${term ? yearAndTerm(state.about, term) : 'Semester not set'}</h2>
        <p class="t2">${term ? [yearText(term.slice(0, 4)), termStatus(term)].filter(Boolean).join('. ') : 'Choose the semester for these on your courses page'}</p>
      </div>
      <div class="tsw" role="group" aria-label="Change semester">
        <span class="t2 sm">${list.length ? `${plural(list.length, 'course')}, ${round1(sumAU(list))} AU` : ''}</span>
        ${turn('Previous semester', at - 1, 'left')}${turn('Next semester', at + 1, 'right')}
      </div>
    </div>
    ${list.length
      ? html`<ul class="tk">
          ${list.map((c) => html`<li key=${c.code}><${Swatch} color=${category(c.cat).color} /><div><b>${c.code}</b><small>${c.name}</small></div><div class="r"><span>${c.au} AU</span><small>${category(c.cat).name}</small></div></li>`)}
        </ul>`
      : html`<p class="t2">You haven't added your courses for this semester.</p>`}
    <a class="u" href="#/courses">${list.length ? 'Change courses' : 'Add courses'}</a>
  </section>`;
}

function Home() {
  const state = useStore(),
    data = progress(state),
    t = data.total,
    { plan, about } = state;
  const saved = savedWeek(plan);
  const courses = saved ? plan.courses.filter((c) => saved.got[c.code]) : [];
  const colors = Object.fromEntries(courses.map((c) => [c.code, colorOf(c)]));
  const ticked = plan.courses.length;

  return html`<div class="pg p-home">
    <${Top} page="home" />
    <main class="w hm2">
      <div class="say">
        <p class="badge">${todayAtNTU()}</p>
        <h1 tabindex="-1">${round1(t.done)} AU done<br />${t.n ? round1(t.left) + ' to go' : ''}</h1>
        <p>
          ${about ? `${about.degree}, Year ${about.year}. ` : ''}${t.now
            ? `The other ${round1(t.now)} AU are the courses you ${finishedCourses(state).length ? 'just finished' : /^Starts/.test(termStatus(currentTerm())) ? 'are registered for' : 'are taking now'}.`
            : ''}
        </p>
      </div>
      <${Notice} />
      <${FinishedNotice} edit />
      <${AddDropNotice} />
      <section class="panel" aria-labelledby="h-left">
        <div class="hd"><h2 id="h-left">AU by type</h2><a class="u sm" href="#/audit">${state.audit.mode === 'audit' ? 'Send a new audit' : 'Add your degree audit'}</a></div>
        <${AUTable} data=${data} />
        ${state.audit.mode !== 'audit' &&
        html`<p class="t2 sm nt">${state.audit.mode === 'estimate' ? "The AU needed comes from NTU's website and may not match yours." : 'You have not added how many AU you need.'}</p>`}
        ${state.exempt.length > 0 &&
        html`<p class="t2 sm nt">
          Done includes ${joinWords([...new Set(state.exempt.map((c) => c.cat))].map((k) => round1(sumAU(state.exempt.filter((c) => c.cat === k))) + ' AU of ' + category(k).name))} you were exempted from
        </p>`}
      </section>
      <section class="nxt" aria-labelledby="h-next">
        <div class="ntx">
          <h2 id="h-next">${saved ? 'Your saved timetable' + (plan.semester ? ' for ' + ntuTermText(plan.semester) : '') : 'Next semester'}</h2>
          ${saved
            ? html`<p class="big">${plural(saved.days, 'day')} in school${daysOff(saved).length && daysOff(saved).length < 5 ? ', ' + offText(saved) : ''}</p>
                <p class="t2">
                  ${plural(courses.length, 'course')}, ${round1(sumAU(courses))} AU${plan.blocked.length ? ', planned around ' + joinWords(plan.blocked.slice(0, 2).map(blockText)) : ''}.
                  You can still change it.
                </p>
                <a class="b wh" href="#/planner">Keep planning</a>`
            : html`<p class="big">${ticked ? plural(ticked, 'course') + ' in your plan' : 'Plan your timetable'}</p>
                <p class="t2">${ticked ? 'Pick a timetable and save it to see it here.' : 'Type your course codes and get the best index for each one.'}</p>
                <a class="b wh" href="#/planner">${ticked ? 'Keep planning' : 'Open the planner'}</a>`}
        </div>
        ${saved && html`<${SavedWeek} ...${{ week: saved, colors, plan }} />`}
      </section>
      <${Semesters} state=${state} />
    </main>
    <${Footer} />
  </div>`;
}

function SavedWeek({ week, colors, plan, fixed }) {
  const usual = week.slots.filter((s) => weeksIn(s.w) >= 3),
    frame = frameOf(usual);
  const link = fixed ? {} : { href: '#/planner/week', 'aria-label': 'Open your saved timetable' };
  return html`<${fixed ? 'div' : 'a'} class="mini" ...${link}>
    <span class="days" style=${dayGrid(frame)} aria-hidden="true">${DAY_SHORT.slice(0, frame.days).map((d) => html`<span>${d}</span>`)}</span>
    <span class="mg" style=${columnLines(frame)} aria-hidden="true">
      ${plan.blocked.filter((b) => b.d < frame.days).map((b) => html`<span class="z" style=${place(b, frame)}></span>`)}
      ${withLanes(usual).map(({ slot: s, lane, lanes }) => {
        const pale = s.kind === 'LEC',
          color = colors[s.code];
        return html`<span
          data-slot=${s.code}
          class=${'s' + (s.e - s.s < 80 ? ' tiny' : '') + (lanes > 1 ? ' half' : '')}
          style=${{ ...place(s, frame, lane, lanes), background: pale ? `color-mix(in srgb, ${color} 15%, #ffffff)` : color, color: pale ? DEEP[color] : color === '#ffb422' ? '#16213a' : '#fff' }}
          ><b>${s.code}</b>${!pale && html`<span>${week.got[s.code]}</span>`}</span
        >`;
      })}
    </span>
  <//>`;
}

// ---- Privacy notice ----

const Privacy = () => html`<div class="pg p-profile p-privacy">
  <header class="top"><div class="w"><${Logo} to="welcome" /></div></header>
  <main class="w">
    <div class="hh"><h1 tabindex="-1">Privacy notice</h1><p>Last changed ${PRIVACY_DATE}</p></div>
    <section class="read">
      <h2>Who runs this</h2>
      <p>One NTU student runs Index planner as a personal project. NTU doesn't run it and doesn't get your data from it.</p>

      <h2>If you don't have an account</h2>
      <p>Your work stays in this browser, on this device. We can't see it.</p>

      <h2>If you have an account</h2>
      <p>We keep these so your profile is there each time you log in:</p>
      <ul>
        <li>your school email</li>
        <li>your degree, year of study and how you joined NTU</li>
        <li>your AU, courses and exemptions</li>
        <li>the course types you confirm, which we count to get them right for everyone</li>
        <li>your plans, blocked times and saved timetable</li>
        <li>when you joined and when you last used the planner</li>
        <li>any message you send through Get help</li>
      </ul>
      <p>We never ask for your name, matriculation number, grades or NTU password. Screenshots are read on your own device and aren't uploaded.</p>

      <h2>Who can see it</h2>
      <p>You, and the student who runs this site. They look at a profile only to help someone, fix a problem or delete old profiles. They can't see your password. We don't sell your data or give it to other students.</p>

      <h2>Where it is kept</h2>
      <p>Profiles are kept with Google Firebase, in a database in Singapore. Google handles log-ins in the United States. GitHub hosts the web page. Backup copies may be kept offline by the student who runs this site.</p>

      <h2>How long we keep it</h2>
      <p>Until you delete it. If you haven't used the planner for ${KEEP_MONTHS} months, your profile may be deleted. We'll email you first.</p>

      <h2>Your choices</h2>
      <p>In My profile you can change anything, download a copy, or delete your account. Deleting removes your profile and log-in straight away. Backup copies are replaced over time.</p>
      <p>Your school email may stop working after you graduate. You couldn't reset your password then, so download a copy first.</p>

      <h2>Questions</h2>
      <p>${CONTACT ? html`Email <a href=${'mailto:' + CONTACT}>${CONTACT}</a>.` : 'Log in and use Get help in My profile.'}</p>
    </section>
  </main>
  <${Footer} />
</div>`;

// ---- My profile ----

function GetHelp() {
  const [text, setText] = useState('');
  const { busy, problem, run } = useAction();
  const open = Account.help;
  return html`<section>
    <div class="hd"><h2>Get help</h2></div>
    ${open
      ? html`<p class="quote">${open.text}</p>
          <p class="t2 sm">Sent ${dateText(toMillis(open.when))}. We'll reply to your school email.</p>
          <${Problem} text=${problem} />
          <button type="button" class="u" disabled=${busy} onClick=${() => run(() => Account.askForHelp(''))}>Take back this message</button>`
      : html`<div class="f">
          <label for="help" class="sm">What are you stuck on?</label>
          <textarea id="help" rows="3" maxlength="1000" value=${text} onInput=${(e) => setText(e.target.value)}></textarea>
          <span class="hint">We may open your profile to help you. Never send a password.</span>
          <${Problem} text=${problem} />
          <button type="button" class="b" disabled=${busy || !text.trim()} onClick=${() => run(async () => (await Account.askForHelp(text.trim()), setText('')))}>Send message</button>
        </div>`}
  </section>`;
}

function Profile() {
  const state = useStore(),
    data = progress(state);
  const [asking, setAsking] = useState(false),
    [password, setPassword] = useState(''),
    [said, setSaid] = useState('');
  const { busy, problem, run } = useAction();
  const file = useRef(),
    dialog = useRef();
  useEffect(() => {
    if (asking && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [asking]);
  const updated = state.audit.updated && new Date(state.audit.updated).toLocaleDateString('en-SG', { day: 'numeric', month: 'long', year: 'numeric' });
  const download = () => downloadText('index-planner-copy.json', packState(state));
  const restore = async (chosen) => {
    const copy = chosen && unpackState(await chosen.text());
    if (!copy) return setSaid("That file isn't an Index planner copy.");
    Store.set(copy);
    setSaid('Your copy is loaded.');
  };
  const erase = () =>
    run(async () => {
      if (Account.signedIn) await Account.remove(password);
      else {
        Store.clearBrowser();
        Store.open(blankState());
      }
      go('welcome');
    });

  return html`<div class="pg p-profile">
    <${Top} page="profile" />
    <main class="w">
      <div class="hh pf">
        <div>
          <h1 tabindex="-1">My profile</h1>
          <p>${updated ? 'Degree audit from ' + updated : 'No degree audit added yet'}</p>
        </div>
        <div class="ns">
          <p>New semester? Send your latest degree audit and we'll update your AU.</p>
          <a class="b" href="#/audit">${updated ? 'Send a new audit' : 'Add your audit'}</a>
        </div>
      </div>
      <${Notice} />
      <${AUCard} ...${{ state, data }} />
      <div class="two">
        <div class="col">
          <${AboutCard} about=${state.about} />
          <section>
            <div class="hd"><h2>${Account.signedIn ? 'Your account' : 'Where this is saved'}</h2></div>
            ${Account.signedIn
              ? html`<dl><div><dt>School email</dt><dd>${Account.user.email}</dd></div></dl>`
              : html`<p class="t2">
                  In this browser, on this device only. Clearing your browsing data deletes it.${Account.on ? ' Log in to keep it everywhere.' : ' Download a copy to be safe, or to move to another device.'}
                </p>`}
            ${Account.signedIn &&
            html`<p class=${state.about && state.about.year >= 4 ? 'warn' : 't2 sm'}>
              Before you graduate, download a copy. If you lose your school email, you can't reset your password here.
            </p>`}
            <p class=${problem ? 'bad' : 't2 sm'} role="status">${problem || said}</p>
            <div class="lk">
              ${Account.signedIn &&
              html`<button type="button" class="u" onClick=${() => run(async () => (await Account.sendReset(Account.user.email), setSaid("We've emailed you a link to choose a new password.")))}>Change password</button>
                <button type="button" class="u" disabled=${busy} onClick=${() => run(async () => ((await Account.logOut()) ? go('welcome') : setSaid("Your last change isn't saved yet. Check your internet, then log out.")))}>Log out</button>`}
              ${!Account.signedIn && Account.on && html`<a class="u" href="#/login">Log in</a>`}
              <button type="button" class="u" onClick=${download}>Download a copy</button>
              <button type="button" class="u" onClick=${() => file.current.click()}>Load a copy</button>
              <button type="button" class="u" onClick=${() => setAsking(true)}>${Account.signedIn ? 'Delete my account' : 'Delete everything'}</button>
            </div>
            <input ref=${file} type="file" accept="application/json,.json" hidden aria-label="Saved copy" onChange=${(e) => (restore(e.target.files[0]), (e.target.value = ''))} />
          </section>
        </div>
        <div class="col">
          <${CoursesCard} state=${state} />
          ${Account.signedIn && html`<${GetHelp} />`}
        </div>
      </div>
    </main>
    ${asking &&
    html`<dialog ref=${dialog} class="ask" aria-labelledby="h-ask" onClose=${() => (setAsking(false), setPassword(''))}>
      <h2 id="h-ask">${Account.signedIn ? 'Delete your account?' : 'Delete everything?'}</h2>
      <p>Your profile, courses and timetables will be gone for good. This can't be undone.</p>
      ${Account.signedIn && html`<${PasswordBox} id="dpw" label="Index planner password" autocomplete="current-password" value=${password} onInput=${setPassword} />`}
      <${Problem} text=${problem} />
      <div class="lk">
        <button type="button" class="b go" disabled=${busy || (Account.signedIn && !password)} onClick=${erase}>${Account.signedIn ? 'Delete my account' : 'Delete everything'}</button>
        <button type="button" class="b" onClick=${() => dialog.current.close()}>Keep it</button>
      </div>
    </dialog>`}
    <${Footer} />
  </div>`;
}
