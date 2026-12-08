# EduVault: one-page pitch outline

> Fill the `[brackets]` yourself. Nothing here is a legal or tax statement; have the legal parts checked locally before you sign anything.

## 1. The problem (30 seconds)
Schools keep attendance in exercise books, marks in Excel, fees in a cash book and the library on cards. Parents hear about problems late, the bursar cannot see who owes what, and the head cannot answer "how is the school doing?" without a week of collating.

## 2. What EduVault is
One system for the whole school, working on a phone: classes and timetable, attendance, marks and published results, fees with receipts and reminders, library, notices, and a parent view. Each school's data is separate and protected at database level, not just in the screens.

## 3. Why it is different
- **Fees that match how schools collect:** invoices per class or learner, part-payments, EcoCash/bank/cash/card, sequential receipt numbers, overdue lists, reminder e-mails, CSV export, USD and ZWG kept apart. Errors are voided, never silently edited.
- **Parents see their own children only:** results (once published), attendance, fees, notices.
- **Real isolation between schools:** row-level security in the database; one school cannot read another's data even if there were a bug in a page.
- **Accountability:** audit trail of who changed what; used records cannot be deleted.
- **Insight pages:** attendance trend, results distribution, library and fee charts for the head.
- **Built for local conditions:** light pages, works on a phone browser, no app install. [Say whether offline use is on your roadmap.]

## 4. Demo flow (10 minutes, `npm run seed:demo`)
1. **Admin:** Insights charts, then Members, Classes, Academics (add/edit/delete in one click).
2. **Teacher:** open a class, take today's register, enter marks, publish them.
3. **Bursar:** Fees overview, overdue list, record an EcoCash payment, print receipt, send reminders.
4. **Librarian:** lend and return a book; show overdue loans.
5. **Parent:** sign in, see child's results, attendance and balance.
6. Close on a notice posted to everyone.

## 5. Pilot offer
- [Number] school(s), [duration, e.g. one term], free or at [price].
- We load your classes, learners and fee structure from your spreadsheets: [included / extra].
- Training: [one session for staff, one for bursar].
- Success measures agreed up front: e.g. register taken daily, fees recorded in system, results published to parents.
- At the end: keep using at [price] or take a full export of your data.

## 6. Pricing (decide before the meeting)
[Per learner per term / flat per school per month]. Anchor: [what the school spends now on paper, printing, time]. Payment in [USD / ZWG / EcoCash].

## 7. Data protection and trust
Data hosted on [region]. Each school owns its data; export available on request; deletion on exit within [x] days; role-based access; audit log; backups [state what you have actually tested]. Prepare a short data-processing agreement; check whether you must register as a data controller or processor under Zimbabwe's Cyber and Data Protection Act (POTRAZ), and with a local lawyer. [Do not claim compliance until checked.]

## 8. Honest limits to state, not hide
No SMS notices or built-in mobile-money collection yet (payments are recorded, not processed); no report-card PDF yet; support is [hours/channel]. These are the roadmap items the pilot school helps prioritise.

## 9. The ask
"Let us run one term with [class/form] and review the numbers together on [date]."
