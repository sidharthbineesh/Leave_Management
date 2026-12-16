# Leave, Notice Board & Team Management System — Complete Project & Architecture Reference (PPT Source Document)

> **Purpose of this document:** This file is a complete, accurate technical and functional specification of everything implemented in this repository (`d:\learning\leave-copy`). It is structured so an AI presentation generator (or presenter) can convert it directly into a detailed slide deck—**starting with the project overview and the `React -> Redux -> FastAPI -> MongoDB` architecture**, followed by security, database design, all three functional modules, UI/UX, audit logging, and automated testing.

---

## 1. Project Overview & Problem Statement

### What This Project Is
The **Leave, Notice Board & Team Management System** is a full-stack, role-based internal workforce portal built for three user roles: **Employee**, **Manager**, and **Admin**.

Originally designed as a leave application tracker, the system was extended with finalized HR leave policies and two tightly integrated new modules:
1. **Module 1 — Policy-Driven Leave Management:** Calendar-year leave tracking, custom working-day schedules, pending balance reservation, Other Leave workflow, Admin auto-approval, and automated annual resets with permanent historical records.
2. **Module 2 — Centralized Notice Board:** Targeted organization-wide and team/project-specific announcements with priorities, attachments, expiry scheduling, and per-employee read tracking.
3. **Module 3 — Team & Project Management:** Flexible many-to-many employee-to-project assignments, team leave calendars, membership history, and real-time integration with Notice Board visibility.

### Why These Modules Are Coupled (Not Isolated)
- An employee can work on **multiple projects/teams simultaneously**, independently of their login role.
- When a manager adds, removes, or transfers an employee between teams, **Notice Board visibility** and **Team Leave Calendars** update immediately—while historical read records and past team assignments remain intact for auditing.

---

## 2. System Architecture (`React -> Redux -> FastAPI -> MongoDB`)

The application follows a **4-tier two-way web pipeline** with strict server-side authorization and atomic database operations.

### Tech Stack Versions (from `my-app/package.json` & `backend/requirements.txt`)
- **Frontend:** React `^19.3.1`, Vite `^8.4.0`, Redux Toolkit `^2.16.0`, `react-redux` `^9.3.1`, `oxlint` `^1.94.0`
- **Backend:** FastAPI `>=0.115.0`, Uvicorn `>=0.30.0`, Pydantic `>=2.0.0`, PyMongo `>=4.8.0`, PyJWT `>=2.9.0`, `bcrypt` `>=4.2.0`
- **Database:** MongoDB (`leave_management` database)
- **Testing:** `pytest` `>=8.0.0` (with `monkeypatch`, `tmp_path`, and in-memory `FakeCollection` mocks)

### Architecture Diagram
```text
+-------------------------------------------------------------------------+
| 1. REACT 19 UI (Vite SPA)                                               |
|    Components: App, Login, Dashboard, AdminDashboard, NoticeBoard,      |
|    NoticeManagement, TeamManagement, CalendarView, ProfileView          |
|    - Triggers actions via useDispatch()                                 |
|    - Subscribes to minimal state slices via useSelector()               |
+------------------------------------+------------------------------------+
                                     |  dispatch(thunk) / re-render
                                     v
+------------------------------------+------------------------------------+
| 2. REDUX TOOLKIT GLOBAL STORE (store.js + leaveSlice.js)                |
|    - Synchronous reducers: local state updates (logout, clearError)     |
|    - Async thunks (createAsyncThunk): HTTP GET/POST/PUT/PATCH/DELETE    |
|    - extraReducers: updates global store on pending/fulfilled/rejected  |
|    - Auth token stored per-tab in sessionStorage                        |
+------------------------------------+------------------------------------+
                                     |  HTTP + JSON + Bearer JWT
                                     |  (CORS enabled via CORSMiddleware)
                                     v
+------------------------------------+------------------------------------+
| 3. FASTAPI BACKEND (Uvicorn ASGI Server — main.py, auth.py, utils)      |
|    - Pydantic BaseModels validate & parse incoming request payloads     |
|    - auth.py verifies JWT (HS256) + enforces require_roles(...) RBAC    |
|    - Business logic: leave calculations, notice visibility, team rules  |
|    - FileResponse for authorized attachment downloads                   |
+------------------------------------+------------------------------------+
                                     |  PyMongo driver (Python dicts)
                                     |  Atomic updates ($expr + $inc)
                                     v
+------------------------------------+------------------------------------+
| 4. MONGODB DATABASE (db.py — 12 Collections + Indexes)                  |
|    users, leaves, leave_balances, work_schedules, holidays,             |
|    leave_policies, year_resets, teams, team_memberships,                |
|    notices, notice_reads, audit_logs                                    |
+-------------------------------------------------------------------------+
```

### Step-by-Step Request Lifecycle (How Data Flows Two Ways)
1. **User Action in React:** A component dispatches either a synchronous reducer (e.g., `logout()`, `clearPreview()`) or an async thunk (`createAsyncThunk`, e.g., `applyLeave`, `fetchNotices`, `createManagedTeam`).
2. **HTTP Request:** The thunk reads the JWT from Redux/state and sends an HTTP request (`GET`, `POST`, `PUT`, `PATCH`, or `DELETE`) with `Authorization: Bearer <token>` to FastAPI running on Uvicorn (`http://127.0.0.1:8000/api`).
3. **CORS & Payload Validation:**
   - `CORSMiddleware` allows the Vite frontend (`localhost:5173` / `127.0.0.1:5173`) to communicate with FastAPI.
   - **Pydantic** `BaseModel` schemas validate request bodies (types, required fields, `Literal` enums) and return `422`/`400` automatically on invalid data.
4. **Authentication & Authorization (`backend/auth.py`):**
   - `get_current_user` decodes and verifies the JWT (`HS256`) and confirms the user exists and `isActive: True` in MongoDB.
   - `require_roles("manager", "admin")` or `require_roles("admin")` blocks unauthorized roles with `403 Forbidden`.
5. **Database Execution (`backend/db.py` & `backend/main.py`):**
   - PyMongo reads/writes documents in MongoDB as Python dictionaries.
   - Critical balance updates use **atomic MongoDB operations** (`find_one_and_update` with `$expr` condition + `$inc`) to prevent concurrent race conditions.
6. **JSON Response & Selective UI Re-render:**
   - FastAPI serializes the returned Python `dict` to JSON.
   - Redux `extraReducers` update the relevant state fields on `.fulfilled` / `.rejected`.
   - `useSelector(...)` ensures **only React components subscribed to changed state fields re-render**.

---

## 3. Authentication, Security & Storage Design (`backend/auth.py` & `leaveSlice.js`)

| Security Mechanism | Implementation Detail |
| :--- | :--- |
| **Password Hashing** | Passwords are hashed with **`bcrypt`** (`bcrypt.hashpw` + `bcrypt.gensalt()`) before storage—never stored in plain text. |
| **Session Tokens** | Signed **JWT** (`PyJWT`, `HS256`, 24-hour expiration `TOKEN_EXPIRE_HOURS = 24`) containing `sub` (`empId`), `role`, `iat`, `exp`. |
| **Browser Storage Choice** | Stored in **`sessionStorage`** (`leave_mgmt_token`), **not** passwords. Each browser tab keeps an isolated login session (ideal for testing Employee, Manager, and Admin simultaneously across tabs and auto-clears on tab close). *(Note: unlike `localStorage`, which persists across all tabs until expiry/logout; neither storage hides tokens from JS, so production apps pair this with strict XSS hygiene or `HttpOnly` cookies.)* |
| **Server-Side RBAC** | Every protected route enforces JWT verification and role checks on the backend—UI hiding alone is never trusted. |

---

## 4. MongoDB Data Model (`backend/db.py`)

The database (`leave_management`) uses **12 collections**:

1. **`users`**: Employee accounts (`empId`, `name`, `email`, `passwordHash`, `role`, `team`, `isActive`).
2. **`leaves`**: Leave applications (`leaveId`, `year`, `employeeId`, `leaveType`, `otherCategory`, `startDate`, `endDate`, `countedDates`, `days`, `reason`, `status`, `reviewedBy`, `reviewedAt`).
3. **`leave_balances`**: Per-employee, per-year balances with unique index `(employeeId, year)` tracking `Entitlement`, `Approved`, `Pending`, `Expired`, and `isClosed`.
4. **`work_schedules`**: Working weekdays and `dateExceptions` at `org`, `team`, or `employee` scope.
5. **`holidays`**: Admin-configured public holidays (`holidayId`, `year`, `date`, `name`).
6. **`leave_policies`**: Default entitlements (`12` Casual, `6` Sick, `5` Other) and `otherCategories`.
7. **`year_resets`**: Unique index on `year` recording idempotent annual reset runs.
8. **`teams`**: Project/team records with unique `teamId` and case-insensitive unique `nameLower` (`name`, `description`, `projectName`, `status`: `Active`/`Inactive`).
9. **`team_memberships`**: Many-to-many links (`membershipId`, `teamId`, `employeeId`, `isActive`, `assignedBy`, `assignedAt`, `removedBy`, `removedAt`). Uses a **partial unique index** on `(teamId, employeeId)` where `isActive: true` so duplicates are blocked while soft-removed history is preserved forever.
10. **`notices`**: Announcements (`noticeId`, `title`, `message`, `audienceType`: `organization`/`teams`, `targetTeams[]`, `category`, `priority`, `isPublished`, `publicationDate`, `expiryDate`, `attachments[]`, `createdBy`, `createdByName`, `history[]`).
11. **`notice_reads`**: Unique compound index `(noticeId, employeeId)` storing `isRead` and `firstReadAt` (via `$setOnInsert` so first read timestamp is never overwritten).
12. **`audit_logs`**: Immutable action log (`actorId`, `action`, `targetId`, `details`, `previousValue`, `newValue`, `createdAt`).

---

## 5. Module 1 — Leave Management & Policy Engine

- **Calendar Year & Entitlements:** Leave year runs **Jan 1 – Dec 31**. Defaults: **12 Casual Leave**, **6 Sick Leave**, plus configurable **Other Leave** (with active categories and per-employee entitlement overrides). Unused balances expire at year-end (no carry-forward).
- **Working Schedule Hierarchy (`backend/calendar_utils.py`):**
  - Precedence: **Employee (`self`) → Team (`group`) → Organization (`org`) → Default (`Mon–Fri`)**.
  - Day classification order (`classify_day`): **Date Exceptions → Public Holidays → Working Weekdays → Weekend**.
  - Selecting a single weekend day (or checking `includeWeekends`) counts that weekend date as a leave day; spanning Friday–Monday with non-working weekends deducts only Friday and Monday.
- **Pending Balance Reservation & Atomic Concurrency:**
  - `Available = Entitlement - Approved - Pending`.
  - Submitting a request atomically reserves `Pending` days in MongoDB (`find_one_and_update` with `$expr` + `$inc`) so parallel requests cannot exceed entitlement.
  - Approval converts `Pending` → `Approved`; rejection or cancellation releases `Pending`.
- **Other Leave & Admin Privileges:**
  - Other Leave appears in managers' pending queue without consuming Casual/Sick balances and keeps separate history.
  - Admin leave applications are **auto-approved** (`status: "Approved"`), bypass pending queues, update balances/calendar, and are audited.
- **Idempotent Annual Reset (`run_annual_reset`):**
  - Safe to run multiple times for the same year: closes prior open years, cancels leftover stale `Pending` requests, records `Expired` unused days, creates new-year allocations, and leaves all historical leave records immutable.

---

## 6. Module 2 — Centralized Notice Board

- **Role Permissions & Ownership:**
  - **Employees:** Read-only access to notices visible to them.
  - **Managers:** Can create notices for **Entire Organization**, **one team**, or **multiple teams**; can edit, publish/unpublish, delete, and view read stats **only for notices they created** (`403 Forbidden` on others').
  - **Admin:** Centralized access to create and manage **all** notices (including managers').
- **Dynamic Visibility & Deduplication:**
  - Only notices with `isPublished: true`, `publicationDate <= now`, and `expiryDate >= now` (or unset) appear on the active board.
  - Team-specific notices dynamically resolve the user's active `team_memberships` (plus `users.team`) and return each notice **only once** even if the user belongs to multiple targeted teams.
- **Form Metadata & Attachments:**
  - Required: Title, Description/Content, Target Audience (`organization` or `teams`).
  - Optional: Category (`General Announcement`, `Project Update`, `Meeting`, `Holiday Announcement`, `Office Policy`, `Important Instruction`, `Other`), Priority (`Normal`, `Important`, `Urgent`), Publication Date, Expiry Date, File Attachments.
  - **Attachments:** Uploaded as base64 in JSON (validated extension + 5 MB max), stored under `backend/uploads/notices/`, and downloaded via `GET /api/notices/{id}/attachments/{att_id}` (`FileResponse`) with visibility authorization.
- **Read Tracking & History:**
  - Opening a notice triggers `POST /api/notices/{id}/read`, recording `firstReadAt` idempotently.
  - Managers/Admins view `readCount / targetedCount` plus detailed reader and unread employee lists.
  - Every notice retains an embedded `history[]` timeline (`PUBLISHED`, `CREATED_DRAFT`, `UPDATED`, `UNPUBLISHED`).
- **In-App Notice Delivery:**
  - All notices (`Normal`, `Important`, and `Urgent`) are displayed strictly in-app on the Notice Board (with distinct priority styling and unread highlights, without sending external emails).

---

## 7. Module 3 — Team & Project Management

- **Many-to-Many Project Grouping:** Employees can belong to multiple active teams simultaneously; team names are unique case-insensitively (`nameLower`).
- **Member Assignment & Search:** Managers and Admins can search active employees by name, `empId`, or department (`GET /api/employees/search`), add multiple employees (with duplicate active membership blocked), soft-remove members (`isActive: false`), and atomically transfer employees between teams (`POST /api/teams/transfer`).
- **Team Details & Team Leave Calendar:**
  - `GET /api/teams/{team_id}` returns active members, currently-on-leave employees, upcoming approved leaves, team-specific notices, and full historical membership logs.
  - `GET /api/teams/{team_id}/leaves` powers the Team Leave Calendar; multi-team employees appear automatically on every assigned team's calendar.
- **Lifecycle Controls:** Both Managers and Admins can create, edit, deactivate, and reactivate teams; permanent deletion (`DELETE /api/teams/{team_id}`) is restricted to Admin and blocked if active members remain.

---

## 8. Role-Based Navigation, Dashboards & Audit Logs

### Unified VS Code-Style Vertical Sidebar (`App.jsx`)
- **No clustered mega-pages:** Replaced stacked walls and nested sidebars with one clean vertical sidebar per role and dedicated **List → Create/Edit** page flows (`+ Create Notice` / `+ Create Team` with `← Back` navigation):
  - **Admin:** Overview, Approvals & History, Employee Leave Overview, Leave Calendar, Teams & Projects, Notice Board, Manage Notices, Employees & Depts, Policies & Annual Reset, Audit Logs, My Leaves, My Profile.
  - **Manager:** Overview, Approvals & History, Team Balances, Leave Calendar, Teams & Projects, Notice Board, Manage Notices, My Leaves, My Profile.
  - **Employee:** Dashboard, Notice Board, Apply & My Leaves, My Teams / Projects (read-only), Leave Calendar, My Profile.

### Dashboard Overview & Audit Trail
- **Overview Widgets (`GET /api/dashboard/summary`):** Active teams/projects, multi-team employee counts, pending & on-leave counts, **Team Distribution**, **On Leave Today & Upcoming**, and **Recent Notices & Read Stats** (`readCount / targetedCount`).
- **Structured Audit Logs:** Every Leave, Notice Board, and Team Management action writes `actorId`, `action`, `targetId`, `details`, `createdAt`, plus structured **`previousValue`** and **`newValue`** JSON snapshots rendered in the Admin Audit Log Viewer.

---

## 9. Automated Testing (`pytest`)

All 3 backend test suites use **`pytest`** (`@pytest.fixture`, `monkeypatch`, `tmp_path`, plain `assert`, and `pytest.raises`) with in-memory `FakeCollection` mocks so tests run fast, offline, and never alter production MongoDB data:

1. **`backend/test_annual_reset.py` (2 tests):** Idempotent annual reset, unused leave expiration, stale pending cancellation, historical report accuracy, and closed-year mutation guards.
2. **`backend/test_admin_management.py` (2 tests):** User/team CRUD, active-member delete protection, admin self-demotion guard, legacy notice CRUD, and audit log filtering.
3. **`backend/test_notices_and_teams.py` (5 tests — SRS Scenarios 5–10):** Org-wide & date-filtered notices, team-specific visibility (`403` for outsiders), multi-team deduplication, membership removal retaining historical reads/assignments, multi-manager collaboration & notice ownership boundaries, attachment access control, dashboard summary stats, and `previousValue`/`newValue` audit diffs.

Run all **9 tests**:
```powershell
cd backend
.\venv\Scripts\pytest.exe -v
```

---

## 10. Recommended Slide-by-Slide Blueprint for PPT Generation

1. **Slide 1 — Title:** Project name, 4-tier tech stack badges, 3 core modules.
2. **Slide 2 — Project Overview & Problem Statement:** Why the organization needed unified Leave Policy, Notice Board, and Team/Project Management.
3. **Slide 3 — System Architecture (`React -> Redux -> FastAPI -> MongoDB`):** Visual pipeline diagram + explanation of `useDispatch`, `createAsyncThunk`, `extraReducers`, `useSelector`, Uvicorn, Pydantic, and PyMongo.
4. **Slide 4 — Authentication, Security & Storage:** `bcrypt` password hashing, `PyJWT` (`HS256`, 24h), `CORSMiddleware`, RBAC (`require_roles`), and `sessionStorage` vs `localStorage` rationale.
5. **Slide 5 — MongoDB Data Model:** The 12 collections in `db.py`, unique/partial indexes, and relationships (`team_memberships` ↔ `notices` ↔ `notice_reads`).
6. **Slide 6 — Module 1: Leave Management & Working Schedule Hierarchy:** Entitlements, `Employee -> Team -> Org -> Default` schedule precedence, atomic `$expr + $inc` balance reservation, Other Leave, and idempotent annual reset.
7. **Slide 7 — Module 2: Centralized Notice Board:** Role permissions (Manager ownership vs Admin override), org & multi-team targeting/deduplication, priorities, attachments, and read tracking.
8. **Slide 8 — Notice Visibility, Filtering & Read Analytics:** Dynamic active/expiry filtering, search/category/date filters, unread highlights, and `readCount / targetedCount` tracking.
9. **Slide 9 — Module 3: Team & Project Management:** Many-to-many project memberships, soft removal history, transfers, Team Leave Calendar, and live sync with Notice Board.
10. **Slide 10 — Role-Based UI & Overview Dashboards:** VS Code vertical sidebar, dedicated List → Create/Edit flows, Team Distribution, On Leave Today, Read Stats, and My Profile.
11. **Slide 11 — Governance & Audit Logs:** Structured `previousValue` → `newValue` change tracking across all modules.
12. **Slide 12 — Automated Testing (`pytest`) & Future Roadmap:** 9 isolated `pytest` test cases (`FakeCollection` + `monkeypatch` + `tmp_path`) + readiness for Attendance, WFH, Payroll, and Performance modules.
