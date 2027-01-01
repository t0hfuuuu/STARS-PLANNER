// Sign-up rules. Firebase and firestore.rules check them again on the server side.
const EMAIL_DOMAIN = 'e.ntu.edu.sg',
  MIN_PASSWORD = 6;
const KEEP_MONTHS = 18; // profiles not used for this long can be deleted
const PRIVACY_DATE = '30 December 2026'; // change this whenever the privacy page changes
const CONTACT = typeof contactEmail === 'string' ? contactEmail.trim() : ''; // set in firebase-config.js
const REPORT_PAGE = 'https://github.com/t0hfuuuu/STARS-PLANNER/issues/new'; // where students without an account can send a course type
// NTU's own link to the STARS Planner. It asks the student to log in on NTU's page first.
const STARS_PAGE = 'https://wish.wis.ntu.edu.sg/pls/webexe/ldap_login.login?w_url=https://wish.wis.ntu.edu.sg/pls/webexe/aus_stars_planner.main';
const PASSWORD_RULES = [
  [`${MIN_PASSWORD} or more characters`, (p) => p.length >= MIN_PASSWORD],
  ['An upper case letter', (p) => /[A-Z]/.test(p)],
  ['A lower case letter', (p) => /[a-z]/.test(p)],
  ['A number', (p) => /[0-9]/.test(p)],
  ['A symbol, like !', (p) => /[^A-Za-z0-9\s]/.test(p)],
];
const checkPassword = (p) =>
  p.length > 200
    ? 'Use 200 characters or fewer.'
    : PASSWORD_RULES.every((r) => r[1](p))
      ? ''
      : 'Your password still needs ' +
        PASSWORD_RULES.filter((r) => !r[1](p))
          .map((r) => r[0].toLowerCase())
          .join(', ');
const checkEmail = (e) =>
  /^[a-z0-9._%+-]{1,64}@/i.test(e) && e.toLowerCase().split('@').slice(1).join('@') === EMAIL_DOMAIN
    ? ''
    : `Use your NTU student email, ending in @${EMAIL_DOMAIN}.`;
if (typeof module !== 'undefined')
  module.exports = { EMAIL_DOMAIN, PASSWORD_RULES, checkPassword, checkEmail };
