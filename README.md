# Leave Management System

A full-stack **Leave Management System** built with **React**, **Redux Toolkit**, **FastAPI**, and **MongoDB**.  
This repository currently runs a working MVP (authentication, employee leave balance tracking, leave application, and admin overview) and documents the finalized enterprise leave policy specification for upcoming phases.

---

## Tech Stack

- **Frontend**: React 19, Redux Toolkit (`@reduxjs/toolkit`, `react-redux`), Vite
- **Backend**: Python, FastAPI, Uvicorn, Pydantic
- **Database**: MongoDB (`pymongo`)

---

## Current MVP Features (Implemented)

- **Role-Based Login**: Email & password authentication backed by MongoDB (`users` collection).
- **Employee Dashboard**:
  - Displays fixed Casual & Sick leave quotas, leaves taken, and remaining balances.
  - **Apply for Leave** button automatically disables (greyed out and unclickable) when `0` total leaves remain.
  - Toggleable leave request form that opens only on button click and validates against remaining pool balance.
  - Personal leave history persisted in MongoDB (`leaves` collection).
- **Admin Dashboard**:
  - Displays all employees' leave balances in a summary table.
  - Displays company-wide leave history across all employees with Employee and Leave Type filters.
- **Redux Async Thunks**: Uses `createAsyncThunk` and `extraReducers` for `POST /api/login`, `POST /api/leaves`, and `GET /api/admin/leaves`.

---

## Project Structure

```text
leave-management/
├── backend/
│   ├── db.py                # MongoDB connection & collection handles
│   ├── main.py              # FastAPI app, CORS, Pydantic models, & API routes
│   ├── seed.py              # Seeds MongoDB with initial admin & employee data
│   └── requirements.txt     # Python dependencies
├── my-app/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Login.jsx
│   │   │   ├── Dashboard.jsx
│   │   │   └── AdminDashboard.jsx
│   │   ├── store/
│   │   │   ├── store.js
│   │   │   └── leaveSlice.js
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

| Role | Email | Password | Notes |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@company.com` | `admin123` | Views all employee balances & leave history |
| **Employee** | `john.doe@company.com` | `password123` | Both Sick & Casual leaves available |
| **Employee** | `jane.smith@company.com` | `password123` | `0` Sick leaves left, Casual leaves available |
| **Employee** | `alex.carter@company.com` | `password123` | `0` total leaves left (Apply button disabled) |

---

## Finalized Product & Leave Policy Specification (Roadmap)

The sections below define the complete business rules to be implemented in the production build.

### 1.1 Leave Year and Annual Reset
- **Calendar Year**: Runs **January 1 to December 31**.
- **Default Annual Entitlement**:
  - **Casual Leave**: `12` days
  - **Sick Leave**: `6` days
- **Reset & Expiry Rules**:
  - Leave balances reset automatically on **January 1** every year.
  - Unused Casual Leave and Sick Leave **expire** at the end of the leave year and are **never carried forward**.
  - Historical leave records are **permanently retained** and must never be deleted or overwritten during reset.
  - Separate leave allocation/ledger records are maintained per employee per calendar year, allowing Admins to inspect prior years' allocations, leaves taken, cancellations, and closing balances.

### 1.2 Working Days, Saturdays, Sundays, and Holidays
- **Organization Default Schedule**:
  - **Monday – Friday**: Working days
  - **Saturday & Sunday**: Non-working days by default
- **Custom Calendars & Exceptions**:
  - Admin can configure organization-level working days and public holidays.
  - Admin can define **team-specific** or **employee-specific** working-day exceptions (e.g., working Saturdays).
  - The system distinguishes between ordinary non-working days, configured working weekends, and public holidays.
- **Leave Day Calculation**:
  - Calculations use the applicable employee's working calendar.
  - Weekends and public holidays are excluded from leave deductions by default during multi-day ranges (e.g., applying **Friday to Monday** deducts only Friday and Monday when Saturday/Sunday are non-working; if Saturday is a configured working day for that employee, Saturday is also deducted).
  - **Explicit Weekend Selection**: If an employee explicitly selects a Saturday or Sunday as a leave date, that selected date is treated as a working leave day and deducted from the relevant leave balance.

### 1.3 Pending Leave Balance Reservation
Pending leave requests **reserve** requested days for validation without permanently deducting them until approved:

- **Example**:
  - Casual Leave entitlement: `12` days
  - Approved leaves: `3` days
  - Pending applications: `2` days
  - **Available balance for new applications**: `7` days
- **Rules**:
  - Pending applications reserve leave days immediately so multiple pending requests cannot exceed the remaining entitlement.
  - Upon **Approval**: reserved days convert into permanent approved leave deductions.
  - Upon **Rejection or Cancellation**: reserved days are released back to available balance.
  - Reservation, approval, rejection, and cancellation updates must execute **transactionally** to guarantee balance integrity.

### 1.4 Other Leave Approval
- Follows the same approval workflow as Casual Leave and Sick Leave.
- When an employee applies for **Other Leave**, the request appears in all active managers' pending queues; **any one authorized manager** can approve or reject it.
- Approved Other Leave appears on the calendar.
- Does **not** consume Casual Leave or Sick Leave entitlement.
- Maintains a separate history/ledger, with entitlements and applicable categories configurable by the Admin.

### 1.5 Admin Leave Privileges
- Admin accounts have unrestricted administrative privileges (managing employee records, leave policies, team structures, working calendars, public holidays, notices, and configurations).
- Admins can also apply for **Casual Leave**, **Sick Leave**, or **Other Leave**:
  - Admin leave applications are **auto-approved** (no manager or secondary admin approval required).
  - Admin leave balances, organization calendar entries, and audit history are still tracked and maintained.

### 1.6 Annual Leave Reset and Historical Records
At the start of each calendar year (automated, **idempotent**, and safe to re-run without duplicating allocations or corrupting balances):
1. Close the previous year's leave balance per employee.
2. Record final entitlement, total approved leaves consumed, and remaining unused balance (marked as **expired**).
3. Create the new year's leave allocation using the active configured entitlement.

**Example Year-End Rollover:**

| Description | 2026 | 2027 |
| :--- | :---: | :---: |
| Casual entitlement | 12 | 12 |
| Casual leaves taken | 8 | 0 |
| Unused casual leave expired | 4 | 0 |
| Sick entitlement | 6 | 6 |
| Sick leaves taken | 3 | 0 |
| Unused sick leave expired | 3 | 0 |

---

## Upcoming Implementation Phases

1. **Auth & Security**: Password hashing (`bcrypt`) and JWT-based role authorization (`employee`, `manager`, `admin`).
2. **Approval & Reservation Engine**: `Pending` / `Approved` / `Rejected` / `Cancelled` state machine with transactional reservation & release, Manager approval queue, and auto-approved Admin leaves.
3. **Working Calendar & Holidays**: Configurable org/team/employee working schedules, public holidays, and accurate leave-day calculation.
4. **Other Leave & Policies**: Configurable Other Leave categories and separate tracking.
5. **Annual Ledger & Idempotent Reset**: Per-year allocation documents (`leave_balances_by_year`) and scheduled/idempotent January 1 rollover job with historical reporting.
