# How it works

Read the files in this order. Each starts with a short note on what it does.

## 1. Getting classes: `tools/get-classes.js` and `js/classes.js`

Every morning GitHub runs `tools/get-classes.js`. Every course code has a number in it, so it searches NTU's public Class Schedule for 0, then 1, up to 9, and that finds every course. `readCourse` turns each course's table into short lists, and the result is saved as `data/classes.js`.

It then opens NTU's Exam Timetable page for the same semester. `readExams` saves each exam's date, start and length in the same file. If that page is down, the exams from the last good run are kept and the classes still update. `examsFor` in `js/classes.js` puts a plan's exams in date order and marks the ones that overlap, share a day, or fall on the next day.

The planner loads that file once. `Classes.search` finds courses as the student types, and `Classes.get` gives one course with all its indexes.

NTU lists a lecture once per room, and online weeks on their own line. `joinClasses` turns those rows back into one class.

Weeks are kept as bits in a number. If bit 3 is on, there is class in week 3. Two classes share a week when `a.w & b.w` isn't zero, which is a very quick check.

## 2. Finding timetables: `js/timetables.js`

1. `choicesOf` groups indexes with the same times. The extra ones become backups.
2. `keepsFree` drops choices that use a blocked time.
3. `prepare` works out once which pairs of choices clash.
4. `countAll` counts every timetable. It picks one choice per course and skips any that clash.
5. `findBest` lists them. "Pack it in" tries one day on campus, then two, and so on. "Spread it out" tries a busiest day of two hours, then three, and so on.

A plan with many electives can have millions of timetables. The count then stops at a limit and shows a +, and the page keeps the best 600.

The searches are generators (`function*`). They pause every few milliseconds so the page doesn't freeze.

## 3. Reading the audit: `js/audit.js`

`cleanPicture` wipes out the table lines and lines up each row, then Tesseract turns the picture into text. This happens in the browser, so the picture isn't uploaded.

Every AU row has five numbers, and the last is what's left after the others. If they don't add up, the page asks the student to check that row.

## 4. Progress: `js/progress.js`

`progress` works out AU done, taking now and to go. `canTake` checks prerequisites such as "MH1812 & SC1007 OR SC1007 & SC1124".

## 5. Saving: `js/store.js` and `js/account.js`

`Store.set` changes the data, saves it, and redraws the page. Without accounts it saves in the browser. With accounts it saves to Firebase a second after the last change.

Firebase keeps four groups of records. `users` has each student's whole profile. `people` has a short card for each student (email, degree, year, last used), so the admin page can list everyone without opening every profile. `help` has messages waiting for an answer. `admins` lists who can use the admin page (`admin.html` and `js/admin.js`, separate from the planner). `firestore.rules` decides who can open each one, on Firebase's side.

## Easy first changes

- Add a degree, or its AU: `js/degrees.js`
- Change which courses are Core or MPE for a degree: `data/types.js`. Check it when NTU puts out a new year's curriculum
- What counts as a better timetable: `byPack` and `byEven` in `js/timetables.js`
- Longer passwords: `MIN_PASSWORD` in `js/rules.js`
- Colours: the `:root` lines at the top of `css/app.css`

Run `npm test` after each change.
