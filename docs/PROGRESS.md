# HR Orbit: progress log

Work branch: `release-dec` (not merged to `main`). Each line names the commit so it can be traced.

## Done (12 Dec 2026)

| Area | What changed | Commit |
|---|---|---|
| Bugs 083–087 | Helpdesk and welfare actions by role (Withdraw for requesters), leave-cancel confirmation, 12-digit Aadhaar / 10-digit phone on client and server | `c459283` |
| Fake data | Removed mock employee auto-seeding, mock profile and avatar fallbacks, mock vault documents | `c459283` |
| Shared validation | `backend/utils/validators.js` + `frontend/src/utils/validators.js` (phone, Aadhaar, PAN, IFSC, bank account, UAN, PIN, email, text, amount) | `c459283` |
| Payroll v1 | Real payroll in both portals: structures, statutory rules, runs, payslips, exports, own-data access; demo salary code removed | `b5061f9` |
| Tests and CI | 9 payroll unit tests (`npm run test:unit`), payroll API test, GitHub Actions workflow | `b5061f9` |
| Cost | Notification polling every 2 min and only in visible tabs (was 30 s) | this commit |
| Docs | `AUDIT.md`, `BUG_STATUS.csv`, `PAYROLL_SPEC.md`, `ARCHITECTURE_FUTURE.md`, this file | `7b8412d` |
| Security | Self-registration waits for HR approval (`REGISTRATION_MODE=open` to undo); live passwords removed from README | `0162ee0`, `c4320fb` |
| Fake features | Training certificates now recorded by HR with a real score; System Settings save is real | `0162ee0` |
| UI tests | `npm run test:ui`: login, payroll screens at desktop and phone width, and every module of both portals (52 checks, mocked API, in CI) | `29870a5`, `69124c1` |
| UI fixes | Payroll table/modal layout; three modules that crashed on missing data (Approval Matrix, Leave policy, Policy Repository) | `29870a5`, `69124c1` |
| Security | Login lockout (5 failures in 15 min → 15 min wait), security headers, 1 MB body limit, optional `ALLOWED_ORIGINS`; indexes on leave and timesheet | `de49942` |
| Double submits | Server-side guard: the same POST from the same user within 5 s gets 409 `DUPLICATE_SUBMIT` (`DUPLICATE_GUARD=off` to disable) | `de49942` |
| Code quality | Frontend lint errors 40 → 0 | `e8b3c5a` |
| Fake data | Invented chart data removed (performance, learning, attendance quality); charts show "No data yet" | `a42ff9f` |
| Payroll v2: income tax | TDS engine for both regimes (FY 2026-27 rules as data), employee tax declarations, annual tax statement (Form 16 Part B data), "Calculate from tax rules" option per salary structure; 7 tax unit tests and an API test | this commit |
| Payroll v3 | Loss of pay suggested from attendance, loans and advances recovered through payroll, quarterly TDS (24Q data) CSV, Form 16 Part B PDF; 4 unit tests, API test, 3 new UI checks | this commit |
| Release | `release-dec` (up to `6839141`) fast-forwarded to `main` on 12 Dec 2026 at the owner's request; v3 is on `release-dec` only | `6839141` |
| Pricing | Pricing and positioning proposal for management (Claude Doc, shared separately) | n/a |

## Needs you (cannot be done from code)

1. **Enable GitHub Actions** (repo Settings → Actions → General → Allow all actions). CI is pushed but not running; the database tests, including payroll, only run there.
2. **Preview database:** set the Preview-only `MONGODB_URI` in Vercel to the `hrorbit_demo` database, redeploy, then test the preview.
3. **Security:** make the repo private; change the HR and employee passwords that used to be in `README.md` (they are in the public git history); rotate MongoDB, JWT and Cloudinary secrets.
4. **Registration:** sign-ups now wait for HR approval. If testers need instant accounts on the preview, set `REGISTRATION_MODE=open` there only.
5. **Payroll before go-live:** enter PT/LWF slabs for your states; have a CA check the PF/ESI defaults, the October 2026 PF ceiling change and the income-tax defaults; run one month in parallel with the current payroll.

## Next (in order)

1. Retest all bugs on the preview and update the tracker from `BUG_STATUS.csv`; investigate 072 and 073A on the preview.
2. Playwright journeys against the real preview (login, leave, attendance, payroll) once the preview database is fixed.
3. Split `HRApp.jsx` and `EmployeeApp.jsx` by module (lowers regression risk; no behaviour change).
4. Multi-company (`companyId`) scoping before a second client shares one deployment.
5. Payroll: half-day and late-mark rules for loss of pay; full-and-final settlement linked to payroll.
