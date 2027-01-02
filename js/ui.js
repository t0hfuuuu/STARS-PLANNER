// Pieces shared by every screen. Screens are built with Preact, a small version of React.
// html`...` turns HTML-like text into page elements, and escapes anything a student types.

const { html, render, useState, useEffect, useRef, useMemo } = htmPreact;

const go = (page) => (location.hash = '#/' + page);
const fmt = (n) => n.toLocaleString('en-SG');
const plural = (n, word) => fmt(n) + ' ' + word + (n === 1 ? '' : 's');
const round1 = (n) => Math.round(n * 10) / 10;

// Redraws a screen whenever the saved data changes.
function useStore() {
  const [drawn, redraw] = useState(Store.changes);
  useEffect(() => {
    const again = () => redraw(Store.changes);
    Store.listeners.add(again);
    if (drawn !== Store.changes) again(); // something changed before we were listening
    return () => Store.listeners.delete(again);
  }, []);
  return Store.state;
}

const ICONS = {
  check: 'M5 12.5l4.5 4.5L19 7',
  dash: 'M7 12h10',
  plus: 'M12 5v14M5 12h14',
  cross: 'M6 6l12 12M18 6L6 18',
  up: 'M12 19V5M6 11l6-6 6 6',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  alert: 'M12 8v5M12 17v.01M12 3l10 18H2z',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  out: 'M14 5h5v5M19 5l-9 9M17 14v5H5V7h5',
  lock: 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11',
};
const Icon = ({ name, size = 18 }) => html`<svg
  width=${size}
  height=${size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  style="flex: none"
>
  <path d=${ICONS[name]} />
</svg>`;

const Logo = ({ to }) => html`<a class="logo" href=${'#/' + to}>
  <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" style="flex: none; display: block">
    <rect x="0" y="0" width="7.5" height="15" rx="1.5" fill="#fff" />
    <rect x="0" y="17" width="7.5" height="9" rx="1.5" fill="#7fa6d6" />
    <rect x="9.25" y="0" width="7.5" height="7" rx="1.5" fill="#ffb422" />
    <rect x="9.25" y="9" width="7.5" height="17" rx="1.5" fill="#e23a57" />
    <rect x="18.5" y="0" width="7.5" height="11" rx="1.5" fill="#fff" />
    <rect x="18.5" y="13" width="7.5" height="13" rx="1.5" fill="#35a77a" />
  </svg>
  Index planner
</a>`;

const MENU = [
  ['home', 'Home'],
  ['planner', 'Planner'],
  ['profile', 'My profile'],
];
const Top = ({ page }) => html`<header class="top">
  <div class="w">
    <${Logo} to="home" />
    <nav aria-label="Main">
            ${MENU.map(([id, name]) => html`<a href=${'#/' + id} aria-current=${id === page ? 'page' : undefined}>${name}</a>`)}
    </nav>
  </div>
</header>`;

const STEPS = [
  ['about', 'About you'],
  ['audit', 'Degree audit'],
  ['courses', 'Courses'],
  ['check', 'Check'],
];
const StepsTop = ({ page }) => {
  const at = STEPS.findIndex(([id]) => id === page);
  return html`<header class="top">
    <div class="w">
      <${Logo} to=${Store.state.setUp ? 'home' : 'welcome'} />
      <ol class="stp" aria-label="Set up your profile">
        ${STEPS.map(
          ([id, name], i) => html`<li>
            <a href=${'#/' + id} aria-current=${i === at ? 'step' : undefined}>
              <span class=${'no' + (i < at ? ' dn' : '')}>${i < at ? html`<${Icon} name="check" size=${15} />` : i + 1}</span>
              <span class="tt">${name}</span>
            </a>
          </li>`,
        )}
      </ol>
    </div>
  </header>`;
};

const Footer = () => html`<footer class="ft">
  <div class="w">
    Made by a student, for NTU students. Not run by NTU. For undergraduates only for now. Campus photos by Lester and Chunjiang on Unsplash.
    ${' '}<a href="#/privacy">Privacy</a>
  </div>
</footer>`;

// A message under the header, such as "not saved yet".
const Notice = () => {
  const text =
    Account.notice || (!Store.canSave && !Account.signedIn ? "This browser isn't letting us save, so your work will be lost when you close the page." : '');
  return text ? html`<p class="notice" role="status">${text}</p>` : null;
};

const Swatch = ({ color }) => html`<span class="sw" style=${{ background: color }}></span>`;

// The row of small bars, one per AU.
const DONE_COLOR = '#22a86f',
  NOW_COLOR = '#f5a800',
  TODO_COLOR = '#d7143f';
const barColor = (r, i) => (i < r.done ? DONE_COLOR : i < r.done + r.now ? NOW_COLOR : TODO_COLOR);
function Strip({ data }) {
  const cells = (r, gap) =>
    Array.from(
      { length: Math.min(200, Math.ceil(Math.max(r.n, r.done + r.now))) },
      (_, i) =>
        html`<i
          class=${gap && !i ? 'gap' : ''}
          style=${{ background: barColor(r, i) }}
        ></i>`,
    );
  const [core, mpe, , , , bde] = data.rows,
    iccParts = data.rows.filter((r) => r.icc);
  const groups = [
    [core, cells(core)],
    [mpe, cells(mpe)],
    [data.icc, iccParts.map((r, i) => cells(r, i > 0))],
    [bde, cells(bde)],
  ].filter(([r]) => r.n + r.done + r.now > 0);
  const widest = Math.max(1, ...groups.map(([r]) => Math.max(r.n, r.done + r.now)));
  const t = data.total;
  return html`<div
    class="strip"
    role="img"
    aria-label=${`${round1(t.done)} AU done, ${round1(t.now)} this semester and ${round1(t.left)} to go, out of ${round1(t.n)}`}
  >
    ${groups.map(
      ([r, bars]) => html`<div class="g" style=${{ flexGrow: Math.max(8, r.n, r.done + r.now) }}>
        <div class="gl"><b>${r.name}</b><span class="t2">${round1(r.left)} to go</span></div>
        <div class="c" style=${{ width: (Math.max(r.n, r.done + r.now) / widest) * 100 + '%' }}>${bars}</div>
      </div>`,
    )}
  </div>`;
}
// What the colours mean, for the strip. The table's headings say it there.
const BarKey = () => html`<p class="t2 sm" style="display: flex; gap: 20px; margin: 16px 0 0; font-size: 14px" aria-hidden="true">
  ${[['Done', DONE_COLOR], ['Now', NOW_COLOR], ['To go', TODO_COLOR]].map(
    ([name, color]) => html`<span><i style=${{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '3px', marginRight: '6px', background: color }}></i>${name}</span>`,
  )}
</p>`;
// AU for each type: a bar, then the numbers. The three columns also explain the bar's colours.
function AUTable({ data }) {
  const { rows, icc, total } = data,
    [core, mpe] = rows,
    bde = rows[rows.length - 1],
    size = (r) => Math.max(r.n, r.done + r.now),
    widest = Math.max(1, ...[core, mpe, icc, bde].map(size));
  const cells = (r) =>
    Array.from({ length: Math.min(200, Math.ceil(size(r))) }, (_, i) => html`<i style=${{ background: barColor(r, i) }}></i>`);
  const numbers = (r) => html`<td>${round1(r.done)}</td><td>${round1(r.now)}</td><td>${total.n ? round1(r.left) : '-'}</td>`;
  const row = (r) => html`<tr>
    <th scope="row">
      <span class="ty"><span>${r.name}</span><span class="br" style=${{ '--part': size(r) / widest }} aria-hidden="true">${cells(r)}</span></span>
    </th>
    ${numbers(r)}
  </tr>`;
  return html`<table class="aut">
    <thead>
      <tr>
        <th scope="col"><span class="vh">Type</span></th>
        <th scope="col"><i style=${{ background: DONE_COLOR }}></i>Done</th>
        <th scope="col"><i style=${{ background: NOW_COLOR }}></i>Now</th>
        <th scope="col"><i style=${{ background: TODO_COLOR }}></i>To go</th>
      </tr>
    </thead>
    <tbody>
      ${row(core)} ${row(mpe)} ${row(icc)}
      ${rows.filter((r) => r.icc).map((r) => html`<tr class="in"><th scope="row">${r.name}</th>${numbers(r)}</tr>`)}
      ${row(bde)}
    </tbody>
  </table>`;
}

const CategorySelect = ({ value, onChange, ...rest }) => html`<select
  value=${value}
  onChange=${(e) => onChange(e.target.value)}
  ...${rest}
>
  <option value="core">Core</option>
  <option value="mpe">MPE</option>
  <optgroup label="ICC">
    ${CATEGORIES.filter((c) => c.icc).map((c) => html`<option value=${c.k}>${c.name}</option>`)}
  </optgroup>
  <option value="bde">BDE</option>
</select>`;

// A button that opens the file picker for a screenshot.
// Pointing at a course in a list lights up its classes in the timetables on the page, and fades the rest.
// Lists carry data-course and classes carry data-slot. An index that belongs to one timetable also carries data-week and
// data-no, and then only that timetable lights up. Style rules do it, so it still holds when a timetable redraws.
const lightSheet = (() => {
  try {
    const sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return sheet;
  } catch {
    return null; // an old browser: no lighting up, and the rest works as before
  }
})();
let litNow = '';
function lightUp(el) {
  const at = el && el.closest && el.closest('[data-course]'),
    index = at && el.closest('[data-no]'),
    code = at && /^[A-Z0-9]+$/.test(at.dataset.course) ? at.dataset.course : '',
    week = code && index ? index.dataset.week : '',
    key = code + week;
  if (!lightSheet || key === litNow) return;
  litNow = key;
  const inWeek = week ? `[data-week="${week}"] ` : '',
    name = (w, no) => (/^\d{5}$/.test(no) ? `[data-week="${w}"] figcaption::after { content: "${code} ${no}" }` : '');
  // The index each timetable has for this course goes beside its title
  const names = week
    ? name(week, index.dataset.no)
    : [...document.querySelectorAll('figure[data-week]')].map((f) => name(f.dataset.week, (f.dataset.picks.match(new RegExp(code + ':(\\d{5})')) || [])[1])).join(' ');
  lightSheet.replaceSync(
    code
      ? `${inWeek}[data-slot]:not([data-slot="${code}"]) { opacity: 0.2 !important } ${inWeek}[data-slot="${code}"] { opacity: 1 !important; outline: 3px solid #142a57; outline-offset: -3px; box-shadow: inset 0 0 0 4px #fff } ${names}`
      : '',
  );
}
if (lightSheet) {
  document.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && lightUp(e.target));
  document.documentElement.addEventListener('pointerleave', () => lightUp(null));
  document.addEventListener('focusin', (e) => e.target.matches(':focus-visible') && lightUp(e.target));
  document.addEventListener('focusout', () => lightUp(null));
  addEventListener('hashchange', () => lightUp(null));
}

function PictureButton({ onPicture, children, go }) {
  const input = useRef();
  return html`<button type="button" class=${'b' + (go ? ' go' : '')} onClick=${() => input.current.click()}>${children}</button>
    <input
      ref=${input}
      type="file"
      accept="image/*"
      hidden
      aria-label="Screenshot"
      onChange=${(e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (file) onPicture(file);
      }}
    />`;
}

function copyText(text) {
  const old = () => {
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  };
  if (!navigator.clipboard) return Promise.resolve(old());
  return navigator.clipboard.writeText(text).then(() => true, old);
}

const dateText = (time) => (time ? new Date(time).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' }) : 'never');

// Saves text as a file on the person's device.
function downloadText(name, text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
