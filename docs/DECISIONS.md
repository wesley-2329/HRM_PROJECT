# Decisions and assumptions

| Date | Decision | Why |
|---|---|---|
| 12 Dec 2026 | Work continues on the existing `release-dec` branch, not a new branch | Owner's instruction; `main` stays as the live site until merge |
| 12 Dec 2026 | Payroll v1: PF, ESI, PT, LWF calculated; TDS is a monthly amount set by HR | A correct, testable payroll first; the income-tax engine is v2 |
| 12 Dec 2026 | No state PT/LWF slabs built in; HR enters them | Wrong statutory numbers are worse than none; values must come from each state's notification |
| 12 Dec 2026 | PF ceiling ₹25,000 applied from October 2026 (notified 17 Sep 2026) | First full wage month; September treatment to be confirmed with a CA (editable rule) |
| 12 Dec 2026 | New `PayrollRule` model instead of the existing `PfRuleMaster`/`EsiRuleMaster`/`PtRuleMaster` | Old masters have no effective dates and default values that would be wrong for most states; they stay for the compliance screens |
| 12 Dec 2026 | Loss of pay entered by HR per month, not derived from attendance | Attendance data may be incomplete for clients who do not use the punch clock; deriving it is a later option |
| 12 Dec 2026 | UI: keep the current visual identity and make it consistent, rather than a new redesign | Lower regression risk; the app was redesigned in November |
| 12 Dec 2026 | No new npm dependencies added | Payroll PDF reuses the existing `utils/pdfGenerator.js`; CSV is built in code |
| 12 Dec 2026 | ESLint React Compiler rules (`refs`, `purity`, `immutability`) reported as warnings, not errors | The app does not use the React Compiler; the remaining hits are not correctness bugs. Lint errors are now 0 and CI enforces lint |
| 12 Dec 2026 | Server-side duplicate-submit guard (5 s window per session + body) | One central fix for the recurring double-save bugs instead of per-screen patches |
| 12 Dec 2026 | Failed sign-in lockout kept in MongoDB | Serverless instances share no memory; a database counter works across them |
