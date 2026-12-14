# Leave Management System

A full-stack **Leave Management System** built with **React**, **Redux Toolkit**, **FastAPI**, and **MongoDB**.  
Features JWT + `bcrypt` authentication, role-based workflows (`employee`, `manager`, `admin`), atomic pending leave reservations, a configurable working-day & holiday calendar engine, and an audit trail.

---

## Tech Stack

- **Frontend**: React 19, Redux Toolkit (`@reduxjs/toolkit`, `react-redux`), Vite
- **Backend**: Python, FastAPI, Uvicorn, Pydantic, PyJWT, bcrypt
- **Database**: MongoDB (`pymongo`)

---

## Implemented Features

### Authentication, Roles & Security
- **`bcrypt` Password Hashing & JWT Auth (`auth.py`)**: Stateless `HS256` bearer tokens (`24h` expiry) with `localStorage` session restore via `GET /api/me`.
- **Server-Side Role Guards**: `Depends(get_current_user)` and `Depends(require_roles(...))` enforce `employee`, `manager`, and `admin` permissions on every endpoint.

### Leave Balances, Pending Reservation & Approvals
- **Yearly Balance Records (`leave_balances`)**: Tracks `Entitlement`, `Approved`, `Pending`, `Available`, and `Expired` per employee per calendar year (`12` Casual / `6` Sick defaults).
- **Atomic Reservation Engine (`1.3`)**: Uses MongoDB `find_one_and_update` with `$expr` so rapid or concurrent requests cannot exceed remaining entitlement:
  - Applying reserves days in `Pending` (`casualPending` / `sickPending` / `otherPending`).
  - **Cancel** (`POST /api/leaves/{id}/cancel`) or **Reject** releases reserved days immediately.
  - **Approve** atomically moves days from `Pending` to `Approved` (preventing double-approval race conditions).
- **Admin Privileges (`1.5`)**: Admin leave applications are **auto-approved** immediately (`Approved`).
- **Manager / Admin Actions (`AdminDashboard.jsx`)**:
  - Pending approval queue with optional review comments.
  - **Mark Employee Leave** (`POST /api/approvals/mark`) to record unreported absences on an employee's behalf as `Approved`.
  - Filterable team leave history (by employee, leave type, and status) + `audit_logs` tracking.

### Working Calendar, Holidays & Smart Day Counting (`1.2`)
- **Hierarchical Schedule Inheritance (`calendar_utils.py`)**: Resolves working days in order:
  **Employee Date Exception → Public Holiday → Employee Schedule → Team Schedule → Organization Default (`Mon–Fri`)**.
- **Date-Range Leave Calculator**: Computes working days between `startDate` and `endDate`, skipping non-working weekends and public holidays automatically—while counting single-day weekend selections (`Sat`/`Sun`) or explicitly opted-in weekend ranges as leave days.
- **Live Preview (`GET /api/calendar/preview`)**: Displays exact countable working days and skipped weekends/holidays before submission.
- **Role-Scoped Calendar (`CalendarView.jsx`)**:
  - **Employee**: sees own approved leaves, holidays, and personal working schedule.
  - **Manager**: sees employees' + own approved leaves.
  - **Admin**: sees organization-wide approved leaves, plus UI to manage **Public Holidays** (`GET`/`POST`/`DELETE /api/admin/holidays`) and **Org / Team / Employee Working Schedules & Date Exceptions** (`GET`/`PUT /api/admin/schedules`).

### Other Leave Support (`1.4`)
- Configurable shared `otherEntitlement` pool (`GET /api/policies`, `PUT /api/admin/policies`), per-employee quota overrides (`PATCH /api/admin/employees/{emp_id}/other-entitlement`), and Admin-managed categories (`Bereavement`, `Marriage`, `Study / Exam`, `Paternity / Maternity`, `Special Leave`, etc.).
- Employee Other Leave requests appear in all active managers' pending queues (first approval/rejection wins), render on the calendar with category labels, do not consume Casual or Sick Leave, and maintain a separate **Other Leave History**.

### Admin Management, Notices & Audit Viewer (`1.5`)
- **Employee & Team CRUD (`GET/POST/PATCH /api/admin/users`, `POST/DELETE /api/admin/teams`)**: Create users (`bcrypt`-hashed passwords + initial balances), edit roles/teams/emails, reset passwords, soft-deactivate/reactivate accounts (blocking self-deactivation/demotion), and manage teams.
- **Organization Notices (`GET /api/notices`, `GET/POST/PATCH/DELETE /api/admin/notices`)**: Admins publish, hide/show, and delete notices; active notices appear on employees', managers', and admins' personal dashboards.
- **Audit Log Viewer (`GET /api/admin/audit-logs`)**: Filterable log table by action and actor across approvals, mark-leave, policy/schedule/holiday edits, user/team CRUD, notices, and annual resets.

### Annual Leave Reset & Historical Records (`1.1` & `1.6`)
- **Automated & Idempotent Rollover**: `run_annual_reset` executes automatically on server startup and year rollover (plus manual admin trigger/verification via `POST /api/admin/annual-reset`).
- Closes open prior-year balances (`isClosed: true`), auto-cancels stale prior-year `Pending` requests, records expired unused Casual/Sick/Other days (`casualExpired`, `sickExpired`, `otherExpired`) with no carry-forward, and upserts new-year allocations (`$setOnInsert`) without duplicating or overwriting existing records.
- **Historical Reporting (`GET /api/admin/reports/yearly`, `GET /api/me?year=YYYY`)**: Permanent retention of prior-year allocations, leaves taken, cancellations, expired balances, and leave history with year selectors in both `AdminDashboard.jsx` and `Dashboard.jsx`.

---

## Project Structure

```text
leave-management/
├── backend/
│   ├── auth.py                   # bcrypt password hashing & JWT verification dependencies
│   ├── calendar_utils.py         # Working schedule inheritance & date-range day calculator
│   ├── db.py                     # MongoDB connection & collection handles
│   ├── main.py                   # FastAPI app, CORS, Pydantic models, annual reset, & API routes
│   ├── seed.py                   # Seeds users, 2025/2026 balances, leaves, teams, notices, holidays, schedules, & policies
│   ├── test_annual_reset.py      # Unit tests for idempotent annual reset, yearly reports, & closed-year guards
│   ├── test_admin_management.py  # Unit tests for user/team CRUD, notices, & audit log filtering
│   └── requirements.txt          # Python dependencies
├── my-app/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Login.jsx
│   │   │   ├── Dashboard.jsx       # Notices banner, balances (Core + Other), apply form, year switcher, & separate histories
│   │   │   ├── AdminDashboard.jsx  # Approvals, Mark Leave, Balances, User/Team CRUD, Policy/Reset Reports, Notices & Audit Log
│   │   │   └── CalendarView.jsx    # Monthly calendar grid (Casual/Sick/Other) & Admin holiday/schedule settings
│   │   ├── store/
│   │   │   ├── store.js
│   │   │   └── leaveSlice.js       # Redux Toolkit async thunks & slice reducers
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.jsx
│   └── package.json
├── .gitignore
└── README.md
```

---

## Getting Started (Local Setup)

### Prerequisites
- **Node.js & npm**
- **Python 3.10+**
- **MongoDB Community Server** running locally on `mongodb://localhost:27017`

### 1. Start the Backend (`FastAPI`)
```powershell
cd backend
py -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
py seed.py
uvicorn main:app --reload
```
- API runs at `http://127.0.0.1:8000`
- Interactive Swagger docs available at `http://127.0.0.1:8000/docs`
- Health check endpoint: `GET /api/health`

### 2. Run Backend Tests & Frontend Checks
```powershell
# Backend unit tests (in backend/)
.\venv\Scripts\python.exe -m unittest discover -s . -p "test_*.py" -v

# Frontend lint & production build (in my-app/)
npm run lint
npm run build
```

### 3. Start the Frontend (`React + Vite`)
In a second terminal:
```powershell
cd my-app
npm install
npm run dev
```
- App runs at `http://localhost:5173`

### Seeded Test Accounts

| Role | Email | Password | Team | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Admin** | `admin@company.com` | `admin123` | `HR` | Unrestricted access; own leaves auto-approve |
| **Manager** | `manager@company.com` | `manager123` | `Operations` | Reviews/marks employees; Mon–Sat schedule |
| **Manager** | `manager2@company.com` | `manager123` | `Engineering` | Second active manager to test shared queues |
| **Employee** | `john.doe@company.com` | `password123` | `Operations` | Has pending leaves, `2025` closed history, & Mon–Sat schedule |
| **Employee** | `jane.smith@company.com` | `password123` | `Engineering` | `0` Sick leaves left; custom `8` Other Leave quota |
| **Employee** | `alex.carter@company.com` | `password123` | `Engineering` | `0` leaves left (Apply button disabled) |

---

## SRS Addendum Compliance Summary

- **1.1 Leave Year & Historical Retention *(Implemented)*:** Jan 1 – Dec 31 calendar year (`12` Casual / `6` Sick defaults), expiration with no carry-forward, and permanent per-year records.
- **1.2 Working Days, Weekends & Holidays *(Implemented)*:** Org, team, and employee schedule inheritance, individual date exceptions, public holidays, and single-day / opted-in weekend counting.
- **1.3 Pending Leave Balance Reservation *(Implemented)*:** Atomic reservation on apply, permanent deduction on approval, and immediate release on rejection or cancellation.
- **1.4 Other Leave Approval *(Implemented)*:** Configurable pool and categories, shared active-manager approval queue, calendar visibility, and separate history without consuming Casual or Sick leave.
- **1.5 Admin Leave Privileges & Management *(Implemented)*:** Auto-approved admin leaves, organization calendar visibility, employee/team CRUD, policy/category configuration, notices, and audit log viewer.
- **1.6 Annual Leave Reset & Historical Records *(Implemented)*:** Automated, idempotent January 1 rollover closing prior-year balances, recording consumed/expired totals, creating new-year allocations, and exposing yearly historical reports (`2025` & `2026` seeded).
