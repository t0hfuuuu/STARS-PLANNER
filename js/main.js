// Starts the site and shows the right screen for the address, such as #/planner.

const PAGES = {
  welcome: [Welcome, 'Index planner: plan before STARS opens'],
  signup: [SignUp, 'Create your account'],
  verify: [Verify, 'Check your email'],
  login: [Login, 'Log in'],
  forgot: [Forgot, 'Reset your password'],
  about: [About, 'About you'],
  audit: [Audit, 'Degree audit'],
  courses: [Courses, 'Your courses'],
  check: [Check, 'Check your profile'],
  home: [Home, 'Home'],
  planner: [Planner, 'Planner'],
  profile: [Profile, 'My profile'],
  privacy: [Privacy, 'Privacy notice'],
};
const ACCOUNT_PAGES = ['signup', 'verify', 'login', 'forgot'];

function currentPage() {
  const [page, step] = location.hash.replace(/^#\/?/, '').split('/');
  let name = PAGES[page] ? page : '';
  if (!name) name = Store.state.setUp ? 'home' : 'welcome';
  if (ACCOUNT_PAGES.includes(name)) {
    if (!Account.on) name = Store.state.setUp ? 'home' : 'about';
    else if (Account.signedIn) name = Store.state.setUp ? 'home' : 'about';
  } else if (!['welcome', 'privacy'].includes(name) && Account.on && !Account.signedIn && !Account.guest && !Store.state.setUp && !Store.state.plan.courses.length) {
    name = 'login'; // with accounts on, new visitors log in or choose to go on without one
  }
  return { name, step: ['week', 'change'].includes(step) ? step : 'pick' };
}

function App() {
  useStore();
  const [, redraw] = useState(0);
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    addEventListener('hashchange', again);
    return () => removeEventListener('hashchange', again);
  }, []);
  const { name, step } = currentPage(),
    first = useRef(true);
  useEffect(() => {
    document.title = PAGES[name][1] + (name === 'welcome' ? '' : ' | Index planner');
    if (first.current) return void (first.current = false);
    scrollTo(0, 0);
    const heading = document.querySelector('h1');
    if (heading) heading.focus({ preventScroll: true }); // so screen readers start at the new page
  }, [name, step]);
  if (!Account.ready) return html`<p class="load" role="status">Opening your planner</p>`;
  return html`<${PAGES[name][0]} key=${name} step=${step} />`;
}

Store.start();
// A page left open overnight moves on to the new day when the student comes back to it.
let openedOn = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || openedOn === today()) return;
  openedOn = today();
  Store.open(Store.state);
});
render(html`<${App} />`, document.getElementById('app'));
Account.start();
