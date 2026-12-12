# HRorbit — Premium HRM Portal

A full-stack Human Resource Management (HRM) web application built using React (Vite) on the frontend, Node.js & Express on the backend, and MongoDB for database storage. It supports role-based features for HR Directors and Employees (Shift logging, Leave approvals, Recruitment ATS Kanban, Learning academy, and Support helpdesk).

---

## Repository Structure

```
HRM_PROJECT/
├── backend/            # Express REST API Server
│   ├── config/         # Database configuration
│   ├── middleware/     # Auth and validation middleware
│   ├── models/         # Mongoose DB schemas
│   ├── routes/         # Router controllers
│   ├── scripts/        # seed_demo.js (demo database only)
│   └── server.js       # Main server entry
├── frontend/           # React SPA Client (Vite)
│   ├── src/
│   │   ├── components/ # Sidebar, Header, Modals, Toasts
│   │   ├── context/    # Auth and Data sync providers
│   │   ├── pages/      # Login gateway, HR workspace, Employee workspace
│   │   └── api.js      # Axios client configuration
│   └── index.html      # Root HTML template
└── README.md           # Setup & execution instructions (this file)
```

---

## Setup & Running Instructions

Make sure you have [Node.js](https://nodejs.org/) installed.

### 1. Configuration (environment variables only)
The backend reads all configuration from environment variables; nothing has a built-in fallback.
Put them in `backend/.env` (git-ignored):
```env
PORT=5001
MONGODB_URI=<connection string, including the database name, e.g. .../hrorbit?retryWrites=true>
JWT_SECRET=<a long random string>
CLOUDINARY_CLOUD_NAME=<optional, for avatar hosting>
CLOUDINARY_API_KEY=<optional>
CLOUDINARY_API_SECRET=<optional>
```

Databases:
- `hrorbit` — production (real records). Never seed or test against it.
- `hrorbit_demo` — demo/preview data. Rebuild it with:
  ```bash
  cd backend
  # backend/.env.demo (git-ignored) holds MONGODB_URI=.../hrorbit_demo?..., DEMO_HR_PASSWORD, DEMO_EMPLOYEE_PASSWORD
  node scripts/seed_demo.js
  ```
  The script refuses to run unless the database name ends in `_demo` (or the host is local), and it drops that database first.

On Vercel Preview the backend checks the demo database at start-up: if either demo login (`hr@company.com`, `employee@company.com`) is missing, it clears `hrorbit_demo` and seeds it again. Deleting a demo login therefore resets the demo data.

Tests run against a local database only: `MONGODB_URI=mongodb://127.0.0.1:27017/hrorbit_test npm test`.

### Deployment (Vercel project `hrorbit.`)
Each variable is set separately per environment:

| Variable | Production | Preview |
|---|---|---|
| `MONGODB_URI` | `.../hrorbit?retryWrites=true&w=majority` | `.../hrorbit_demo?retryWrites=true&w=majority` |
| `JWT_SECRET` | production secret | a different secret |
| `DEMO_HR_PASSWORD`, `DEMO_EMPLOYEE_PASSWORD` | not set | demo logins (from `backend/.env.demo`) |
| `CLOUDINARY_*` | set | set (optional) |

The server enforces the split: a Preview deployment refuses any database not ending in `_demo`, Production refuses a `_demo` database,
and a URI without a database name is rejected. On first start, a Preview deployment fills an empty demo database with the demo data.
`GET /api/health` shows the database name and which variables are present (never their values).

Three Vercel projects build Production from `main`: `hrorbit.` (hrorbit.vercel.app), `hrorbit` (hrorbit-sigma.vercel.app)
and `hrorbit-sigma` (hrorbit-sigma-eight.vercel.app). The last two skip Preview builds (Ignored Build Step
`[ "$VERCEL_ENV" != "production" ]`). Vercel applies a changed environment variable only to deployments built after the change.

#### Releasing to Production
1. Preview: reset the demo (`POST /api/demo/reset` as HR) and sign in with both demo logins.
2. Production variables (each project): `MONGODB_URI` ends in `/hrorbit`, holds the current Atlas password; `JWT_SECRET` set.
3. Merge without rewriting history: `git checkout main && git merge --ff-only redesign && git push origin main`.
4. For each project, once the build is Ready: `GET /api/health` → `"database":"connected"`, `"dbName":"hrorbit"`,
   `"environment":"production"`; sign in as HR and as an employee; no "DEMO DATA" badge; `POST /api/demo/reset` → 404.

#### Rolling back
- **Fastest:** Vercel → project → Deployments → the previous Production deployment → *Instant Rollback*. It restores that
  build *and the environment variables it was built with* (an old database password comes back with it).
- **Previous code with current variables:** that deployment → *Redeploy* (rebuilds the same commit with today's variables).
- **Code:** `git revert --no-edit <first>^..<last>` on `main` (one revert per commit, no force-push), then push to redeploy.
- Rollbacks do not touch the database; nothing in a release migrates or deletes data.

---

### 2. Start Backend Server
Install dependencies and run the Node.js development server (port `5001` with hot-reloading). On first run, a default HR Director account will be automatically created in the database:
```bash
# Navigate to the backend directory
cd backend

# Install dependencies
npm install

# Run server
npm run dev
```

---

### 3. Start React Frontend
In a new terminal window, install dependencies and boot up the local Vite development server (port `5173`):
```bash
# Navigate to the frontend directory
cd frontend

# Install dependencies
npm install

# Launch Dev Server
npm run dev
```
Vite will automatically proxy requests to `/api` directly to your backend on port `5001`.

---

## Sandbox Login Credentials

Login passwords are **not** kept in this repository. Ask the project owner for the HR and employee test logins, or set your own in `backend/.env.demo` (`DEMO_HR_PASSWORD`, `DEMO_EMPLOYEE_PASSWORD`, git-ignored) for the demo database.

- **HR Portal**: select **HR Portal** on the login card.
- **Employee Portal**: select **Employee Portal** on the login card.
- **Registration**: new accounts from **Create an account** wait for HR approval (Employee Management → Registrations waiting for approval). Set `REGISTRATION_MODE=open` to approve sign-ups instantly on a demo site.

> Passwords that were previously listed here have been public; change them on the live database.
