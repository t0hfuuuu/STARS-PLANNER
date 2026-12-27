// Accounts: sign up, log in, and saving each student's work online with Firebase.
// Accounts are off while firebase-config.js says null. The planner then saves in the browser.

const FIREBASE = 'https://www.gstatic.com/firebasejs/13.5.0/';

const ACCOUNT_ERRORS = {
  'auth/invalid-credential': 'Your email or password is incorrect.',
  'auth/wrong-password': 'Your email or password is incorrect.',
  'auth/user-not-found': 'Your email or password is incorrect.',
  'auth/email-already-in-use': 'This email already has an account. Log in, or reset your password.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/network-request-failed': "Can't connect. Check your internet, then try again.",
  'auth/quota-exceeded': "Today's email limit has been reached. Try again tomorrow.",
};

const Account = {
  on: Boolean(firebaseConfig), // are accounts set up?
  ready: false,
  user: null,
  admin: false, // is this person listed under "admins" in the database?
  help: null, // the student's open message to the admin
  guest: false, // chose to go on without an account
  notice: '',
  A: null,
  F: null,
  auth: null,
  db: null,
  card: null, // the student's own entry in "people"
  rev: 0, // goes up with every save, so an old tab can't overwrite newer work
  dirty: false,
  saving: null,
  timer: 0,

  explain(error) {
    return (
      ACCOUNT_ERRORS[error.code] ||
      (/password/.test(error.code || '') ? "That password doesn't meet the rules." : 'Something went wrong. Try again.')
    );
  },

  async start() {
    if (!this.on) return this.finish();
    try {
      const [app, authLib, storeLib] = await Promise.all([
        import(FIREBASE + 'firebase-app.js'),
        import(FIREBASE + 'firebase-auth.js'),
        import(FIREBASE + 'firebase-firestore-lite.js'),
      ]);
      this.A = authLib;
      this.F = storeLib;
      const firebase = app.initializeApp(firebaseConfig);
      this.auth = authLib.getAuth(firebase);
      this.db = storeLib.getFirestore(firebase);
      await this.auth.authStateReady();
      this.user = this.auth.currentUser;
      if (this.user && this.user.emailVerified) await this.load();
    } catch (error) {
      console.error(error);
      this.on = false;
      this.notice = "Log in isn't working right now, so your work is being saved in this browser only.";
    }
    this.finish();
  },
  finish() {
    this.ready = true;
    Store.tell();
  },

  get signedIn() {
    return Boolean(this.user && this.user.emailVerified);
  },

  async signUp(email, password) {
    this.user = (await this.A.createUserWithEmailAndPassword(this.auth, email, password)).user;
    await this.A.sendEmailVerification(this.user);
  },
  async logIn(email, password) {
    this.user = (await this.A.signInWithEmailAndPassword(this.auth, email, password)).user;
    if (this.user.emailVerified) await this.load();
  },
  async checkConfirmed() {
    await this.user.reload();
    this.user = this.auth.currentUser;
    if (this.user.emailVerified) await this.load();
    return this.user.emailVerified;
  },
  sendConfirmation() {
    return this.A.sendEmailVerification(this.user);
  },
  async sendReset(email) {
    try {
      await this.A.sendPasswordResetEmail(this.auth, email);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error; // don't reveal who has an account
    }
  },

  // ---- Saving ----
  record(group = 'users', uid = this.user.uid) {
    return this.F.doc(this.db, group, uid);
  },
  async load() {
    await this.user.getIdToken(true); // picks up a freshly confirmed email
    const read = (group) => this.F.getDoc(this.record(group));
    const [saved, card, admin, help] = await Promise.all([read('users'), read('people'), read('admins'), read('help')]);
    this.admin = admin.exists();
    this.help = help.exists() ? help.data() : null;
    this.card = card.exists() ? card.data() : null;
    Store.online = () => this.saveSoon();
    if (saved.exists()) {
      this.rev = saved.data().rev;
      Store.open(unpackState(saved.data().state));
      this.updateCard();
      return;
    }
    // First log-in: bring along anything already entered in this browser.
    this.rev = 0;
    this.dirty = true;
    if (await this.save()) disk.remove(SAVE_KEY);
  },
  // Keeps the short card behind the admin page up to date: once a day, or when the degree changes.
  async updateCard() {
    if (this.updatingCard) return;
    const about = Store.state.about || {},
      degree = String(about.degree || '').slice(0, 100),
      year = Number.isInteger(about.year) ? about.year : 0,
      old = this.card;
    if (old && old.degree === degree && old.year === year && Date.now() - toMillis(old.seen) < 864e5) return;
    const now = this.F.serverTimestamp();
    this.updatingCard = true;
    try {
      await this.F.setDoc(this.record('people'), {
        email: this.user.email,
        degree,
        year,
        agreed: old ? old.agreed : PRIVACY_DATE, // the privacy notice they said yes to
        created: old ? old.created : now,
        seen: now,
      });
      this.card = (await this.F.getDoc(this.record('people'))).data();
    } catch (error) {
      console.error(error); // not worth interrupting the student for
    }
    this.updatingCard = false;
  },
  saveSoon() {
    this.dirty = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 1200);
  },
  async save() {
    clearTimeout(this.timer);
    if (this.saving) await this.saving;
    if (!this.dirty) return true;
    this.saving = this.saveNow();
    const ok = await this.saving;
    this.saving = null;
    return ok;
  },
  async saveNow() {
    this.dirty = false;
    const state = packState(Store.state);
    try {
      await this.F.runTransaction(this.db, async (t) => {
        const now = await t.get(this.record());
        if (!now.exists() && this.rev > 0) throw Object.assign(Error('deleted'), { gone: true });
        if (now.exists() && now.data().rev !== this.rev) throw Object.assign(Error('newer copy'), { newer: now.data() });
        t.set(this.record(), { state, rev: this.rev + 1 });
      });
      this.rev++;
      this.updateCard();
      if (this.notice) {
        this.notice = '';
        Store.tell();
      }
      return true;
    } catch (error) {
      if (error.gone) {
        // Deleted from another device, or by the admin. Don't bring it back.
        await this.leave();
        this.notice = 'This profile was deleted, so you have been logged out.';
        Store.tell();
        return true;
      }
      if (error.newer) {
        this.rev = error.newer.rev;
        this.dirty = false;
        this.notice = 'We loaded newer changes from another tab or device. Please redo your last change.';
        Store.open(unpackState(error.newer.state));
        return true;
      }
      console.error(error);
      this.dirty = true;
      this.notice = "Your last change isn't saved yet. Check your internet. We'll keep trying.";
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.save(), 15000);
      Store.tell();
      return false;
    }
  },

  async logOut() {
    if (!(await this.save())) return false;
    await this.leave();
    return true;
  },
  async leave() {
    clearTimeout(this.timer);
    Store.online = null;
    await this.A.signOut(this.auth);
    this.forget();
  },
  forget() {
    this.user = this.card = this.help = null;
    this.admin = this.dirty = false;
    Store.clearBrowser();
    Store.open(blankState());
  },
  async askForHelp(text) {
    const F = this.F;
    if (text) await F.setDoc(this.record('help'), { email: this.user.email, text: text.slice(0, 1000), when: F.serverTimestamp() });
    else await F.deleteDoc(this.record('help'));
    this.help = text ? { text, when: Date.now() } : null;
    Store.tell();
  },
  async remove(password) {
    await this.A.reauthenticateWithCredential(this.user, this.A.EmailAuthProvider.credential(this.user.email, password));
    clearTimeout(this.timer);
    this.dirty = false;
    if (this.saving) await this.saving;
    Store.online = null;
    await this.removeData(this.user.uid);
    await this.A.deleteUser(this.user);
    this.forget();
  },
  async removeData(uid) {
    const all = this.F.writeBatch(this.db);
    for (const group of ['users', 'people', 'help']) all.delete(this.record(group, uid));
    await all.commit();
  },
};

// Firebase's times, plain numbers and ISO text, all as milliseconds
const toMillis = (time) => (!time ? 0 : time.toMillis ? time.toMillis() : typeof time === 'number' ? time : Date.parse(time) || 0);

// What the admin page can do. firestore.rules decides whether it is allowed.
const Admin = {
  async readAll(group, size, order) {
    const { F, db } = Account,
      found = [];
    let last = null;
    while (found.length < 3000) {
      const steps = [...(order ? [F.orderBy(order, 'desc')] : []), ...(last ? [F.startAfter(last)] : []), F.limit(size)];
      const page = await F.getDocs(F.query(F.collection(db, group), ...steps));
      page.docs.forEach((d) => found.push({ uid: d.id, ...d.data() }));
      if (page.docs.length < size) break;
      last = page.docs[page.docs.length - 1];
    }
    return found;
  },
  async people() {
    const cards = await this.readAll('people', 500, 'seen');
    return cards.map((p) => ({ ...p, created: toMillis(p.created), seen: toMillis(p.seen) }));
  },
  async help() {
    const messages = await this.readAll('help', 100, 'when');
    return messages.map((m) => ({ ...m, when: toMillis(m.when) }));
  },
  async open(uid) {
    const saved = await Account.F.getDoc(Account.record('users', uid));
    return saved.exists() ? saved.data().state : null;
  },
  async everything() {
    const [people, profiles] = await Promise.all([this.people(), this.readAll('users', 50)]);
    const states = new Map(profiles.map((p) => [p.uid, p.state]));
    return people.map((p) => ({ ...p, state: states.get(p.uid) || null }));
  },
  remove: (uid) => Account.removeData(uid),
  done: (uid) => Account.F.deleteDoc(Account.record('help', uid)),
  sendReset: (email) => Account.sendReset(email),
  loginsPage: () => 'https://console.firebase.google.com/project/' + encodeURIComponent((firebaseConfig || {}).projectId || '_') + '/authentication/users',
};

addEventListener('online', () => Account.dirty && Account.signedIn && Account.save());
addEventListener('visibilitychange', () => document.hidden && Account.signedIn && Account.save());
addEventListener('beforeunload', (e) => {
  if (Account.dirty && Account.signedIn) {
    Account.save();
    e.preventDefault();
  }
});
