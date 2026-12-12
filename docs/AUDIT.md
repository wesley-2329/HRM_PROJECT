# HR Orbit audit: 12 December 2026

Branch audited: `release-dec` (11 unmerged commits on top of `main`, plus the fixes listed in `PROGRESS.md`).
Method: code review of every backend route file and the main frontend modules, build and lint runs, and checks against bug tracker sheet 8 (87 bugs). A live run against a database was not possible from the audit environment (see "What could not be verified").

## 1. Architecture at a glance

| Layer | What it is |
|---|---|
| Frontend | React 19 + Vite 8, Tailwind 4, Chart.js. Two portals rendered by two very large files: `HRApp.jsx` (~2,900 lines) and `EmployeeApp.jsx` (~3,850 lines), plus module folders under `pages/`. |
| API | Express, 37 route files, ~420 endpoints, one Vercel serverless function (`api/`). |
| Auth | JWT (`protect`), single admin role check (`adminOnly` = role `hr`). Ownership checks are written inside each handler. |
| Data | MongoDB Atlas via Mongoose, ~200 models. Files in GridFS (`vaultFiles`, `uploads`), avatars in Cloudinary. |
| Tests | `node --test` API tests (need a local MongoDB), payroll unit tests (`npm run test:unit`). CI workflow added in `.github/workflows/ci.yml`. |

## 2. Findings by priority

### P0: fix before any real client data goes in

1. **Anyone could create an account (fixed: now waits for HR approval).** `POST /api/auth/register` is public and sets `status: 'Approved'` immediately. A stranger can register and then read the employee directory and org chart (`/api/employees/public`). For a commercial product, registration must be invite-only or wait for HR approval. *Business decision needed* (it was made auto-approve on purpose for the demo).
2. **Live passwords were in `README.md`** (removed; still in git history, so change them) ("Sandbox Login Credentials") and the repository is public. Anyone can log in to the live site as HR. Make the repo private, change those passwords, move them out of the README.
3. **No company separation (multi-tenancy).** No model carries a company/tenant id. One deployment = one company. A second client needs its own deployment and database until `companyId` scoping is built (see `ARCHITECTURE_FUTURE.md`).
4. **CI is not running.** The workflow was pushed but GitHub shows no workflows for the repo, which usually means Actions is disabled (Settings → Actions → General → Allow all actions). Until it runs, the database-backed tests (including payroll) are unverified.

### P1: fake behaviour (removed or still to fix)

| Where | What it did | Status |
|---|---|---|
| Payroll (both portals) | Salary guessed from job title (3 copies of `getSalaryDetails`), flat 10% TDS, PF without ceiling, no ESI | **Replaced** with real payroll v1 |
| `GET /api/employees` | Filled an empty employee collection with sample people from `config/mock_data.js` | **Removed** |
| `/api/auth/me`, avatar upload | Fell back to sample profiles | **Removed** |
| Vault document lookup | Served three fake "mock-" documents | **Removed** |
| HR payroll chart | Hardcoded ₹4.2–5.1 lakh bars | **Replaced** with real run totals |
| HR "System Settings" form | Showed "Settings saved successfully" but saved nothing | **Fixed**: portal name saved and applied |
| Training "Take Exam & Issue Cert" | No exam existed; employees self-issued a certificate with a fixed score of 90 and a link to a non-existent domain | **Fixed**: HR records the result; certificate only at the pass mark |

### P1: security and data quality

- Validation was scattered per screen. A shared rule set now exists (`backend/utils/validators.js`, mirrored in `frontend/src/utils/validators.js`) and is used by registration, employee update and payroll. Remaining forms should move to it.
- 76 write routes are reachable by any logged-in user (no `adminOnly`). Spot checks of the riskiest (employee update, promotions, increments, PIP, transfers, probation, tasks, meetings, daily reports) found correct in-handler HR/owner checks. The training certificate route above is the exception found.
- Login had no rate limiting or lockout. **Fixed** (`de49942`): 5 failed attempts in 15 minutes lock the account for 15 minutes.
- 40 lint errors and ~300 warnings in the frontend. **Errors fixed** (`e8b3c5a`); warnings remain (mostly unused variables and React-compiler advice).

### P2: maintainability and performance

- `HRApp.jsx` and `EmployeeApp.jsx` hold most screens. Every change risks unrelated regressions; split by module (payroll now lives in `pages/payroll/`).
- Notifications polled every 30 seconds per open tab. **Changed** to 2 minutes, visible tabs only.
- Repeated "first click does not save / duplicate rows" bugs came from per-screen submit handling. **Server guard added** (`de49942`): identical POSTs within 5 seconds are rejected. Screens should still disable buttons while saving.

## 3. Bug sheet

See `BUG_STATUS.csv` (one row per bug, with root cause and commit). Summary:

| Verified status | Count |
|---|---|
| Fixed in code, needs retest on the preview/live site | 83 |
| Fixed and covered by an automated test | 1 (041) |
| Superseded by real payroll | 1 (017) |
| Needs live retest (no fix found in code; could not reproduce without data) | 2 (072, 073A) |

The tracker still marks **Bug 018 (vault upload) as Open**; the code fix is commit `4fe5a2a`. Most of 021–087 have no status in the tracker export.

## 4. What could not be verified here

- No MongoDB server could be started in the audit environment, so API tests that need a database did not run here. They run in CI once Actions is enabled.
- Visual bugs (spacing, contrast, overlaps) need a browser check on the preview.
