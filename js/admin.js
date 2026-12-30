// The admin page, for the student who runs the site: how many people use it, who is stuck,
// and each student's profile. Hiding this page is only for tidiness.
// firestore.rules is what stops anyone else from reading the data.

const DAY = 864e5;
const ADMIN_PAGE_SIZE = 20;
const isOld = (person) => Date.now() - person.seen > KEEP_MONTHS * 30.4 * DAY;
const usedText = (person) => {
  const days = Math.floor((Date.now() - person.seen) / DAY);
  return days < 1 ? 'Today' : days < 31 ? plural(days, 'day') + ' ago' : dateText(person.seen);
};
const mailTo = (email, subject) => 'mailto:' + encodeURIComponent(email).replace('%40', '@') + '?subject=' + encodeURIComponent(subject);

function readBackup(text) {
  try {
    const { kind, made, people } = JSON.parse(text);
    if (kind !== 'index-planner-backup' || !Array.isArray(people)) return null;
    const good = people.filter((p) => p && typeof p.uid === 'string' && typeof p.email === 'string');
    return {
      made: toMillis(made),
      people: good.map((p) => ({ ...p, degree: String(p.degree || ''), created: toMillis(p.created), seen: toMillis(p.seen) })),
    };
  } catch {
    return null;
  }
}

function AdminPage() {
  const [data, setData] = useState(null), // { people, help }
    [backup, setBackup] = useState(null),
    [open, setOpen] = useState(null),
    [said, setSaid] = useState(null);
  const { busy, problem, setProblem, run } = useAction();
  const file = useRef();
  const load = () =>
    run(async () => {
      const [people, help] = await Promise.all([Admin.people(), Admin.help()]);
      setData({ people, help });
    });
  useEffect(() => void load(), []);
  const show = (person) => {
    setOpen(person);
    setSaid(null);
    scrollTo(0, 0);
  };

  const people = backup ? backup.people : data ? data.people : [],
    help = backup || !data ? [] : data.help;
  const forget = (person) => {
    setData({ people: data.people.filter((p) => p.uid !== person.uid), help: data.help.filter((m) => m.uid !== person.uid) });
    show(null);
    setSaid({ email: person.email });
  };
  const finished = (message) => setData({ ...data, help: data.help.filter((m) => m.uid !== message.uid) });

  const download = () =>
    run(async () => {
      const all = await Admin.everything(),
        today = new Date();
      downloadText('index-planner-backup-' + today.toISOString().slice(0, 10) + '.json', JSON.stringify({ kind: 'index-planner-backup', made: today, people: all }));
    });
  const openBackup = async (chosen) => {
    const found = chosen && readBackup(await chosen.text());
    if (!found) return setProblem("That file isn't an Index planner backup.");
    setProblem('');
    setBackup(found);
    show(null);
  };

  return html`<div class="pg p-profile p-admin">
    <${AdminTop} />
    ${open
      ? html`<${AdminPerson} key=${open.uid} person=${open} message=${help.find((m) => m.uid === open.uid)} live=${!backup} onBack=${() => show(null)} onDone=${finished} onDeleted=${forget} />`
      : html`<main class="w">
          <div class="hh pf">
            <div>
              <h1 tabindex="-1">Admin</h1>
              <p>${data || backup ? plural(people.length, 'student') + (backup ? ' in this backup' : ' with an account') : busy ? 'Getting the list' : ''}</p>
            </div>
          </div>
          ${typeof ADMIN_SAMPLE !== 'undefined' && html`<p class="notice">These students are made up, to show you how this page works.</p>`}
          ${backup &&
          html`<div class="notice bk">
            <span>You're looking at the backup from ${dateText(backup.made)}. Nothing here changes the live site.</span>
            <button type="button" class="b" onClick=${() => setBackup(null)}>Close the backup</button>
          </div>`}
          ${said && html`<${LoginLeft} email=${said.email} />`}
          ${problem &&
          html`<div class="notice bk">
            <span role="alert">${problem}</span>
            ${!data && html`<button type="button" class="b" onClick=${load}>Try again</button>`}
          </div>`}
          ${(data || backup) &&
          html`${!backup && html`<${AdminNumbers} people=${people} help=${help} />`}
            <div class="two wd2">
              <div class="col">
                ${help.length > 0 && html`<${AdminHelp} help=${help} people=${people} onOpen=${show} onDone=${finished} />`}
                <${AdminList} people=${people} help=${help} onOpen=${show} />
              </div>
              <div class="col">
                <${AdminDegrees} people=${people} />
                <${AdminTypes} people=${backup && backup.people} />
                <section>
                  <div class="hd"><h2>Backups</h2></div>
                  <p class="t2">A backup holds every student's email and profile. Keep it somewhere only you can open, and delete old ones.</p>
                  <div class="lk">
                    ${!backup && html`<button type="button" class="b" disabled=${busy} onClick=${download}>${busy ? 'Getting every profile' : 'Download a backup'}</button>`}
                    <button type="button" class="u" onClick=${() => file.current.click()}>Open a backup</button>
                  </div>
                  <input ref=${file} type="file" accept="application/json,.json" hidden aria-label="Backup file" onChange=${(e) => (openBackup(e.target.files[0]), (e.target.value = ''))} />
                </section>
              </div>
            </div>`}
        </main>`}
    <${Footer} />
  </div>`;
}

// Deleting a profile here can't delete the log-in: Firebase only allows that from its own console.
const LoginLeft = ({ email }) => {
  const [copied, setCopied] = useState(false);
  return html`<div class="notice bk" role="status">
    <span>The profile for ${email} is deleted. Their log-in still exists. To remove it too, find this email in Firebase and delete the account.</span>
    <span class="lk">
      <button type="button" class="b" onClick=${() => copyText(email).then(setCopied)}>${copied ? 'Copied' : 'Copy the email'}</button>
      <a class="b" href=${Admin.loginsPage()} target="_blank" rel="noopener">Open Firebase</a>
    </span>
  </div>`;
};

const AdminNumbers = ({ people, help }) => {
  const within = (key, days) => people.filter((p) => Date.now() - p[key] < days * DAY).length;
  const numbers = [
    [people.length, 'Accounts'],
    [within('seen', 30), 'Used it in the past 30 days'],
    [within('created', 30), 'Joined in the past 30 days'],
    [help.length, 'Waiting for help'],
  ];
  return html`<section class="deg">
    <dl class="nums">${numbers.map(([n, name]) => html`<div><dt>${name}</dt><dd>${fmt(n)}</dd></div>`)}</dl>
  </section>`;
};

function AdminHelp({ help, people, onOpen, onDone }) {
  return html`<section>
    <div class="hd"><h2>Waiting for help</h2></div>
    <ul class="asks">
      ${help.map((m) => {
        const person = people.find((p) => p.uid === m.uid);
        return html`<li key=${m.uid}>
          <${HelpMessage} message=${m} onDone=${onDone}>
            ${person && html`<button type="button" class="u" onClick=${() => onOpen(person)}>Open profile</button>`}
          <//>
        </li>`;
      })}
    </ul>
  </section>`;
}
function HelpMessage({ message, onDone, children }) {
  const { busy, problem, run } = useAction();
  return html`<b class="em">${message.email}</b> <span class="t2 sm">${dateText(message.when)}</span>
    <p class="quote">${message.text}</p>
    <${Problem} text=${problem} />
    <div class="lk">
      ${children}
      <a class="u" href=${mailTo(message.email, 'Your Index planner question')}>Reply by email</a>
      <button type="button" class="u" disabled=${busy} onClick=${() => run(async () => (await Admin.done(message.uid), onDone(message)))}>Mark as done</button>
    </div>`;
}

function AdminList({ people, help, onOpen }) {
  const [find, setFind] = useState(''),
    [only, setOnly] = useState('all'),
    [most, setMost] = useState(ADMIN_PAGE_SIZE),
    [copied, setCopied] = useState(false);
  const words = find.trim().toLowerCase(),
    waiting = new Set(help.map((m) => m.uid)),
    old = people.filter(isOld);
  const found = (only === 'old' ? old : only === 'help' ? people.filter((p) => waiting.has(p.uid)) : people).filter(
    (p) => !words || p.email.toLowerCase().includes(words) || p.degree.toLowerCase().includes(words),
  );
  const change = (set) => (e) => {
    set(e.target.value);
    setMost(ADMIN_PAGE_SIZE);
    setCopied(false);
  };
  return html`<section>
    <div class="hd"><h2>Students</h2></div>
    <div class="fnd">
      <div class="f"><label for="find" class="sm">Find a student</label><input id="find" type="text" autocomplete="off" placeholder="Email or degree" value=${find} onInput=${change(setFind)} /></div>
      <div class="f">
        <label for="only" class="sm">Show</label>
        <select id="only" value=${only} onChange=${change(setOnly)}>
          <option value="all">Everyone (${people.length})</option>
          <option value="help">Waiting for help (${help.length})</option>
          <option value="old">Not used for ${KEEP_MONTHS} months (${old.length})</option>
        </select>
      </div>
    </div>
    ${only === 'old' &&
    old.length > 0 &&
    html`<div class="warn cl">
      <p>Email these students before you delete anything. The privacy notice says you will.</p>
      <button type="button" class="b" onClick=${() => copyText(old.map((p) => p.email).join(', ')).then(setCopied)}>${copied ? 'Copied. Paste them into Bcc' : 'Copy their emails'}</button>
    </div>`}
    <ul class="ppl">
      ${found.slice(0, most).map(
        (p) => html`<li key=${p.uid}>
          <button type="button" onClick=${() => onOpen(p)}>
            <b class="em">${p.email}</b>
            <span class="t2 sm">${p.degree ? p.degree + (p.year ? ', Year ' + p.year : '') : 'Not set up yet'}</span>
            <span class="t2 sm wh">${usedText(p)}</span>
          </button>
        </li>`,
      )}
    </ul>
    ${!found.length && html`<p class="t2" role="status">${people.length ? 'No students match.' : 'Nobody has an account yet.'}</p>`}
    ${found.length > most && html`<button type="button" class="b" onClick=${() => setMost(most + ADMIN_PAGE_SIZE)}>Show more</button>`}
  </section>`;
}

function AdminDegrees({ people }) {
  const counts = new Map();
  people.forEach((p) => p.degree && counts.set(p.degree, (counts.get(p.degree) || 0) + 1));
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    top = rows.slice(0, 8),
    rest = rows.slice(8).reduce((t, r) => t + r[1], 0);
  if (!top.length) return null;
  return html`<section>
    <div class="hd"><h2>By degree</h2></div>
    <ul class="bars">
      ${top.map(([name, n]) => html`<li><span>${name}</span><b>${n}</b><i style=${{ width: (n / top[0][1]) * 100 + '%' }}></i></li>`)}
    </ul>
    ${rest > 0 && html`<p class="t2 sm nt">${plural(rest, 'student')} in ${plural(rows.length - 8, 'other degree')}</p>`}
  </section>`;
}

// Course types NTU's pages don't settle, and what students say they are. "people" is only given for a backup.
function AdminTypes({ people }) {
  const [rows, setRows] = useState(null);
  const { busy, problem, run } = useAction();
  const count = (list) => setRows(countAnswers(list.map((p) => p.state && unpackState(p.state)).filter(Boolean)));
  useEffect(() => (people ? count(people) : setRows(null)), [people]);
  return html`<section>
    <div class="hd"><h2>Course types students confirmed</h2></div>
    <p class="t2">NTU's pages don't settle these. Trust one when several students agree, or when you've checked it yourself.</p>
    <${Problem} text=${problem} />
    ${!rows && html`<button type="button" class="b" disabled=${busy} onClick=${() => run(async () => count(await Admin.everything()))}>${busy ? 'Counting' : 'Count the answers'}</button>`}
    ${rows && !rows.length && html`<p class="t2" role="status">No answers yet.</p>`}
    ${rows &&
    rows.length > 0 &&
    html`<ul class="typ">
      ${rows.slice(0, 50).map((r) => {
        const answers = Object.entries(r.answers).sort((a, b) => b[1] - a[1]);
        return html`<li key=${r.degree + r.code}>
          <b>${r.code}</b> ${r.degree}
          <span>${answers.map(([cat, n]) => `${category(cat).name} ${n}`).join(', ')}</span>
          <small class="t2">${howToSettle(r.degree, r.code, answers[0][0])}</small>
        </li>`;
      })}
    </ul>`}
  </section>`;
}

// One student's profile, to look at but not change.
function AdminPerson({ person, message, live, onBack, onDone, onDeleted }) {
  const [saved, setSaved] = useState(undefined), // text once loaded, null if there is none
    [asking, setAsking] = useState(false),
    [typed, setTyped] = useState(''),
    [said, setSaid] = useState('');
  const { busy, problem, run } = useAction();
  const dialog = useRef(),
    heading = useRef();
  const load = () => run(async () => setSaved(live ? await Admin.open(person.uid) : person.state));
  useEffect(() => {
    load();
    heading.current.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (asking && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [asking]);

  const state = useMemo(() => (saved ? unpackState(saved) : null), [saved]),
    mine = Boolean(Account.user && Account.user.uid === person.uid),
    week = state && savedWeek(state.plan);
  const colors = week ? Object.fromEntries(state.plan.courses.map((c) => [c.code, colorOf(c)])) : {};
  const remove = () =>
    run(async () => {
      await Admin.remove(person.uid);
      onDeleted(person);
    });

  return html`<main class="w">
    <div class="hh pf">
      <div>
        <button type="button" class="u bck" onClick=${onBack}><${Icon} name="left" size=${18} />All students</button>
        <h1 tabindex="-1" ref=${heading} class="em">${person.email}</h1>
        <p>Joined ${dateText(person.created)}. Last used: ${usedText(person).toLowerCase()}.</p>
      </div>
    </div>
    ${message && html`<section class="deg"><${HelpMessage} message=${message} onDone=${onDone} /></section>`}
    ${state && html`<${AUCard} ...${{ state, data: progress(state) }} fixed />`}
    <div class="two">
      <div class="col">
        ${state && html`<${AboutCard} about=${state.about} fixed />`}
        <section>
          <div class="hd"><h2>Help this student</h2></div>
          <p class=${problem ? 'bad' : 't2 sm'} role="status">
            ${problem || said || (saved === undefined ? 'Opening their profile' : saved === null ? 'This student has no saved profile.' : !state ? "This profile is damaged and can't be shown." : '')}
          </p>
          <div class="lk">
            ${saved === undefined && problem && html`<button type="button" class="u" onClick=${load}>Try again</button>`}
            <a class="u" href=${mailTo(person.email, 'Your Index planner account')}>Email</a>
            ${live &&
            html`<button type="button" class="u" disabled=${busy} onClick=${() => run(async () => (await Admin.sendReset(person.email), setSaid('We emailed them a link to choose a new password.')))}>
              Send a password reset
            </button>`}
            ${saved && html`<button type="button" class="u" onClick=${() => downloadText('index-planner-copy.json', saved)}>Download their copy</button>`}
            ${live && !mine && html`<button type="button" class="u" onClick=${() => setAsking(true)}>Delete this profile</button>`}
          </div>
          ${saved && html`<p class="t2 sm nt">To restore their profile, email them their copy. They open it with Load a copy in My profile.</p>`}
        </section>
      </div>
      ${state &&
      html`<div class="col">
        ${week &&
        html`<section>
          <div class="hd"><h2>Saved timetable</h2></div>
          <${SavedWeek} ...${{ week, colors, plan: state.plan }} fixed />
          <ul class="got2">${Object.entries(week.got).map(([code, no]) => html`<li><span>${code}</span><b>${no}</b></li>`)}</ul>
        </section>`}
        <${CoursesCard} state=${state} fixed />
      </div>`}
    </div>
    ${asking &&
    html`<dialog ref=${dialog} class="ask" aria-labelledby="h-ask" onClose=${() => (setAsking(false), setTyped(''))}>
      <h2 id="h-ask">Delete this student's profile?</h2>
      <p>Their courses, AU and timetables will be gone for good. This can't be undone.</p>
      <div class="f">
        <label for="sure">Type <span class="em">${person.email}</span> to confirm</label>
        <input id="sure" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" value=${typed} onInput=${(e) => setTyped(e.target.value)} />
      </div>
      <${Problem} text=${problem} />
      <div class="lk">
        <button type="button" class="b go" disabled=${busy || typed.trim().toLowerCase() !== person.email.toLowerCase()} onClick=${remove}>Delete this profile</button>
        <button type="button" class="b" onClick=${() => dialog.current.close()}>Keep it</button>
      </div>
    </dialog>`}
  </main>`;
}


// ---- Opening the page ----

const logOutHere = () => Account.logOut();
const AdminTop = () => html`<header class="top">
  <div class="w">
    <${Logo} to="home" />
    <nav aria-label="Main">
      <a href="#/home">Planner</a>
      ${Account.signedIn && html`<button type="button" class="u" onClick=${logOutHere}>Log out</button>`}
    </nav>
  </div>
</header>`;

function AdminLogin() {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState('');
  const { busy, problem, setProblem, run } = useAction();
  const submit = (e) => {
    e.preventDefault();
    const bad = checkEmail(email.trim()) || (password ? '' : 'Type your password.');
    if (bad) return setProblem(bad);
    run(async () => {
      await Account.logIn(email.trim().toLowerCase(), password);
      Store.tell();
    });
  };
  return html`<form class="bx" onSubmit=${submit} novalidate>
    <div class="hh2"><h1 tabindex="-1">Admin log in</h1><p class="t2">Only for the student who runs this site.</p></div>
    <div class="f">
      <label for="email">School email</label>
      <input id="email" type="email" autocomplete="email" value=${email} onInput=${(e) => setEmail(e.target.value)} />
    </div>
    <${PasswordBox} id="pw" label="Index planner password" autocomplete="current-password" value=${password} onInput=${setPassword} />
    <${Problem} text=${problem} />
    <div>
      <button type="submit" class="b go big" disabled=${busy}>${busy ? 'Logging in' : 'Log in'}</button>
      <div class="lk"><a class="u" href="#/forgot">I forgot my password</a><a class="u" href="#/home">Go to the planner</a></div>
    </div>
  </form>`;
}

// Shown instead of the admin page to everyone who isn't an admin.
const AdminClosed = ({ title, text }) => html`<div class="bx">
  <div class="hh2"><h1 tabindex="-1">${title}</h1><p class="t2">${text}</p></div>
  <div class="lk">
    <a class="b go big" href="#/home">Go to the planner</a>
    ${Account.user && html`<button type="button" class="u" onClick=${logOutHere}>Use another account</button>`}
  </div>
</div>`;

function AdminApp() {
  useStore();
  if (!Account.ready) return html`<p class="load" role="status">Opening the admin page</p>`;
  if (Account.admin || typeof ADMIN_SAMPLE !== 'undefined') return html`<${AdminPage} />`;
  const inside = !Account.on
    ? html`<${AdminClosed} title="Admin isn't open yet" text=${firebaseConfig ? "Log in isn't working right now. Try again later." : 'Accounts are turned off, so there are no students to show.'} />`
    : !Account.user
      ? html`<${AdminLogin} />`
      : Account.signedIn
        ? html`<${AdminClosed} title="You can't open this page" text="This account isn't an admin." />`
        : html`<${AdminClosed} title="Confirm your email first" text="Open the link we emailed you, then log in here again." />`;
  return html`<${AccountPage} name="login" say="Admin" small=${MADE_BY}>${inside}<//>`;
}

// Links such as #/home belong to the planner, so send them there.
addEventListener('hashchange', () => location.hash.startsWith('#/') && location.replace('./' + location.hash));

Store.start();
render(html`<${AdminApp} />`, document.getElementById('app'));
Account.start();
