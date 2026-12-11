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

### Other Leave Support (`1.4` — Backend & Redux Ready, UI In Progress)
- Backend & Redux thunks implemented for a configurable `otherEntitlement` pool, Admin-managed categories (`GET /api/policies`, `PUT /api/admin/policies`), per-employee Other Leave quota overrides (`PATCH /api/admin/employees/{emp_id}/other-entitlement`), and separate `otherLeaveHistory`.

---

## Project Structure

```text
leave-management/
├── backend/
│   ├── auth.py              # bcrypt password hashing & JWT verification dependencies
│   ├── calendar_utils.py    # Working schedule inheritance & date-range day calculator
│   ├── db.py                # MongoDB connection & collection handles
│   ├── main.py              # FastAPI app, CORS, Pydantic models, & API routes
│   ├── seed.py              # Seeds MongoDB with users, yearly balances, leaves, holidays, schedules, & policies
│   └── requirements.txt     # Python dependencies
├── my-app/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Login.jsx
│   │   │   ├── Dashboard.jsx       # Personal balances, date-range apply form, & history
│   │   │   ├── AdminDashboard.jsx  # Approvals, Mark Leave form, balances table, & team history
│   │   │   └── CalendarView.jsx    # Monthly calendar grid & Admin holiday/schedule settings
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

### 2. Start the Frontend (`React + Vite`)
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
| **Employee** | `john.doe@company.com` | `password123` | `Operations` | Has pending leaves & `Operations` Mon–Sat schedule |
| **Employee** | `jane.smith@company.com` | `password123` | `Engineering` | `0` Sick leaves left; custom `8` Other Leave quota |
| **Employee** | `alex.carter@company.com` | `password123` | `Engineering` | `0` leaves left (Apply button disabled) |

---

## Finalized Section 1 Policy Specification & Remaining Roadmap

### 1.1 Leave Year and Annual Reset
- Calendar year runs **January 1 to December 31** (`12` Casual, `6` Sick default).
- Unused Casual & Sick leaves expire at year-end (no carry-forward), while historical leave records and per-year closing balances remain permanently retained.

### 1.2 Working Days, Weekends & Holidays *(Implemented)*
- Org default `Mon–Fri`, configurable at org, team, and employee levels plus individual date exceptions and public holidays.
- Multi-day ranges skip non-working weekends and holidays; explicitly selected weekend dates deduct as working leave days.

### 1.3 Pending Leave Balance Reservation *(Implemented)*
- Pending applications reserve days (`Available = Entitlement - Approved - Pending`); approval deducts permanently, while rejection/cancellation releases reserved days atomically.

### 1.4 Other Leave Approval *(Backend Complete, UI In Progress)*
- Shared configurable pool (`otherEntitlement`) + Admin-configurable categories; appears in all active managers' queues; maintains a separate history without consuming Casual or Sick leave.

### 1.5 Admin Leave Privileges *(Core Implemented, Management UI Upcoming)*
- Auto-approved Admin leaves, unrestricted calendar visibility, and upcoming Admin management screens for employee/manager accounts, leave policies, and audit log viewer.

### 1.6 Annual Leave Reset & Historical Records *(Upcoming)*
- Automated, **idempotent** January 1 rollover closing the previous year (recording entitlement, consumed, and expired balances) and creating new-year allocations with historical year reporting (`2026` → `2027`).

### Remaining Milestones
1. **Finish Milestone 3 UI**: Wire **Other Leave** into `Dashboard.jsx`, `AdminDashboard.jsx`, `CalendarView.jsx`, and `Login.jsx`.
2. **Milestone 4 — Admin Management & Audit Viewer**: Employee/Manager CRUD, Leave Policy & Category UI, and Audit Log screen.
3. **Milestone 5 — Idempotent Annual Reset & Yearly Reports**: Automated Jan 1 rollover job + previous-year historical reporting UI.
4. **Verification & Deployment**: `pytest` backend test suite + `.env` configuration + live deployment.
