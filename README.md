# Index planner

Plan your NTU timetable before STARS opens. Type your course codes, say when you want to be free, and get the best index for each course.

Made by a student, for NTU students. Not run by NTU, and not connected to STARS.

**Use it here: https://t0hfuuuu.github.io/STARS-PLANNER/**

## How students use it

1. Set up a profile: degree, degree audit, courses taken. A screenshot of the audit is enough.
2. Open the planner and type the course codes, one at a time or all together.
3. Block the times to keep free, and choose "Pack it in" or "Spread it out".
4. Enter the best indexes in STARS, or open another timetable and swap any index.

## What it can't do

- It doesn't show vacancies, because it's for planning before registration opens. Students can mark an index as full.
- It warns about exams at the same time, but NTU can still change exam dates.
- It knows the AU needed for only some degrees. A student's own degree audit always wins.
- Class times are checked once a day. NTU can change them in between.

## Put a new version online

1. On GitHub, open the repository and choose **Add file**, then **Upload files**.
2. Drag in everything inside this folder, folders included.
3. Press **Commit changes** and wait about a minute.

## Turn on the daily class update

The website already has every class for AY2026 Semester 2, copied from NTU on 27 December 2026. After this, GitHub gets the newest classes from NTU every morning by itself. It's free for public repositories.

1. Upload everything, including the `.github` folder. Check that `.github/workflows/classes.yml` shows on GitHub. If it doesn't, choose **Add file**, **Create new file**, type `.github/workflows/classes.yml` as the name, paste in the text from that file, and commit.
2. Open the **Actions** tab. If GitHub asks, allow workflows.
3. Choose **Update classes from NTU**, then **Run workflow**. Wait for a green tick, about a minute.
4. Open the planner. The line at the bottom should show today as the last check.

If it fails, the website keeps the classes it had, and GitHub emails you. The usual reason would be NTU changing its page, which means `tools/get-classes.js` needs a fix. When NTU switches to a new semester, the update follows it.

The tool makes about ten slow searches a day on NTU's public Class Schedule page, and two on its public Exam Timetable page. It needs no log-in. NTU hasn't approved it, so if NTU asks you to stop, delete `.github/workflows/classes.yml`.

## Turn on accounts

Until you do this, everything is saved in each student's own browser.

1. Go to console.firebase.google.com, sign in with your Google account and create a project. The free plan is enough to start.
2. In **Authentication**, turn on the **Email/Password** sign-in method.
3. In **Authentication**, **Settings**, **Authorized domains**, add `t0hfuuuu.github.io`.
4. In **Firestore Database**, create a database in production mode. Choose the Singapore location, `asia-southeast1`.
5. Open its **Rules** tab, replace everything with the text in `firestore.rules`, and press **Publish**.
6. In **Project settings**, add a web app. Copy the `firebaseConfig` block it shows.
7. In `firebase-config.js`, replace `null` with that block. Upload the file to GitHub.
8. Try it: create an account, confirm the email, log out, log in on another device.

The values in `firebaseConfig` are meant to be public. `firestore.rules` is what stops one student opening another's data, so don't skip step 5.

In step 7, replace only the word `null`. Keep the `contactEmail` line and put an email you check in it. It shows on the privacy page, for students who can't log in.

## Make yourself the admin

1. On the website, create a normal account with your school email and confirm it.
2. In Firebase, open **Authentication**, **Users**. Copy the **User UID** next to your email.
3. Open **Firestore Database**, **Data** and press **Start collection**. Name it `admins`.
4. For **Document ID**, paste your User UID. Add one field, such as `role` with the value `admin`, and save.
5. Open https://t0hfuuuu.github.io/STARS-PLANNER/admin.html and log in. Bookmark it, because the planner doesn't link to it.

Only you can add an admin, because the website isn't allowed to write to `admins`. To remove one, delete that document.

Turn on 2-step verification for the Google account that owns the Firebase project. Anyone who gets into that account can read every profile.

## Check the locks before you share the link

The access rules haven't been run on a real Firebase project yet, so do this once:

1. Make a second account with a friend's school email, with their permission.
2. Logged in as them, open `admin.html`. It must say "You can't open this page".
3. In Firestore, **Rules**, open the **Rules Playground**. Simulate a `get` on `/users/YOUR-UID` as an authenticated user with a different UID, `email_verified` set to true and an `@e.ntu.edu.sg` email. It must say denied.
4. Do the same with authentication switched off. It must say denied.
5. As the admin, open your friend's profile. Then have them delete their account and check it is gone from `users`, `people` and `help`.

## Looking after the site

- **Every week or so:** open `admin.html` and answer anyone waiting for help.
- **Every month, and before STARS opens:** press **Download a backup**. It has every student's email and profile, so keep it private and delete old ones.
- **Once a year:** in `admin.html`, show students who haven't used the planner for 18 months. Email them, give them time to reply, then delete their profiles.
- **After you delete a profile:** the log-in is still there. Remove it in Firebase under **Authentication**, **Users**. Firebase doesn't let a web page delete someone else's log-in.
- **If someone loses their work:** press **Open a backup**, find them, press **Download their copy** and email it to them. They open it with **Load a copy** in My profile.
- **If you change what you keep or who can see it:** update the privacy notice in `js/pages.js` and the date in `js/rules.js`, and tell students.

Automatic backups need Firebase's paid Blaze plan. The button above is free.

The privacy notice describes what the code does. It isn't legal advice. Read it before you share the link and make sure you can keep its promises, such as emailing people before you delete old profiles.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page. Everything else is loaded from here |
| `data/classes.js` | Every NTU course, index, class time and exam date. Made by the tool below |
| `tools/get-classes.js` | Gets the newest classes and exam dates from NTU |
| `.github/workflows/classes.yml` | Tells GitHub to run that tool every morning |
| `js/classes.js` | Looks up courses in that data |
| `js/timetables.js` | Finds the timetables and puts the best first |
| `js/audit.js` | Reads the degree audit, from text or a screenshot |
| `js/progress.js` | AU progress and prerequisite checks |
| `data/types.js` | Which courses are Core, MPE and Professional Series for each degree, from NTU's curriculum pages |
| `js/degrees.js` | The degree list, with AU where it has been checked |
| `js/store.js` | Saves everything in the browser |
| `js/account.js` | Accounts and online saving with Firebase |
| `admin.html`, `js/admin.js` | The admin page, at its own address |
| `firestore.rules` | Who can open what. Paste this into Firebase |
| `js/ui.js`, `js/planner.js`, `js/setup.js`, `js/pages.js` | The screens |
| `js/main.js` | Starts the page and picks the screen |
| `css/app.css` | Colours, fonts and layout |
| `lib/` | Code by other people: Preact, htm and Tesseract |
| `test/` | Automatic checks. Run `npm test` after changing the code (needs Node.js 22) |

## Credits

- Campus photos by Chunjiang and Lester on Unsplash, under the Unsplash License. One was recoloured.
- Mona Sans by GitHub, under the SIL Open Font License.
- Preact (MIT), htm and Tesseract.js (Apache 2.0). Their licences are in `lib/`.
