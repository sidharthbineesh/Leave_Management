# Notice Board & Team/Project Management — Implementation Guide

This document is a complete, step-by-step specification for implementing **Sections 2–8** of the SRS Addendum (Notice Board, Team & Project Management, Role-Based Navigation, Dashboards, Audit Logs, and Acceptance Tests) in this codebase (`FastAPI + MongoDB` backend, `React + Redux Toolkit + Vite` frontend).

---

## 1. Current State vs. SRS Requirements (Gap Analysis)

A minimal MVP for organization notices already exists in the codebase:

| Area | What Exists Today | What Needs to Be Built |
| :--- | :--- | :--- |
| **Database (`backend/db.py`)** | `notices_collection` (`noticeId`, `title`, `message`, `isActive`, `createdBy`, `createdAt`) | Extended `notices` schema (audience, teams, category, priority, dates, attachments, history), `notice_reads` collection, notification config |
| **Permissions (`backend/main.py`)** | Admin-only (`require_roles("admin")`) on `/api/admin/notices*` | Allow **Managers & Admins** to create/manage notices; managers can only edit/delete/unpublish **their own** notices; admins can manage **all** notices; employees remain read-only |
| **Targeting & Visibility** | All active notices returned to every logged-in user | Support **Entire Organization**, **Single Team**, and **Multiple Selected Teams**; filter out unpublished/expired notices; deduplicate notices |
| **Form & Metadata** | `title`, `message`, `isActive` only | Category, Priority (`Normal`, `Important`, `Urgent`), Publication Date, Expiry Date, Target Audience, File Attachment |
| **Read Tracking** | None | Per-employee read/unread status, `firstReadAt` timestamp, read count & analytics for Managers/Admins |
| **Notifications** | None | Configurable email notifications for `Important` and `Urgent` notices (org-wide or targeted teams only) |
| **Employee UI (`Dashboard.jsx`)** | Simple `.notices-banner` list | Dedicated Notice Board with unread highlights, priority badges, search, category/date filters, detail view modal, mark-as-read, attachment download |
| **Management UI (`AdminDashboard.jsx`)** | Basic `"notices"` subtab visible only to Admin | Dedicated Manager Notice Management screen (own notices) + Admin centralized management screen (all notices), including edit, publish/unpublish, targeted count, and read stats |

---

## 2. Database Schema Design (MongoDB)

### 2.1 `notices` Collection (`notices_collection`)
Update/extend the document structure:

```json
{
  "noticeId": "NOT-1734160000000-a1b2",
  "title": "Q4 Town Hall",
  "message": "Full notice description/content...",
  "category": "Meeting",
  "priority": "Important",
  "audienceType": "teams",
  "targetTeams": ["Engineering", "Operations"],
  "isPublished": true,
  "publicationDate": "2026-12-14T00:00:00+00:00",
  "expiryDate": "2026-12-31T23:59:59+00:00",
  "attachments": [
    {
      "attachmentId": "ATT-...",
      "filename": "agenda.pdf",
      "contentType": "application/pdf",
      "sizeBytes": 102400,
      "storagePath": "uploads/notices/ATT-..._agenda.pdf"
    }
  ],
  "createdBy": "MGR001",
  "createdByName": "Sarah Lee",
  "createdByRole": "manager",
  "createdAt": "2026-12-14T09:00:00+00:00",
  "updatedAt": "2026-12-14T09:30:00+00:00",
  "history": [
    {
      "action": "CREATED",
      "actorId": "MGR001",
      "timestamp": "2026-12-14T09:00:00+00:00",
      "details": "Created as published"
    }
  ]
}
```

- **Allowed `category` values:**
  - `General Announcement`
  - `Project Update`
  - `Meeting`
  - `Holiday Announcement`
  - `Office Policy`
  - `Important Instruction`
  - `Other`
- **Allowed `priority` values:** `Normal`, `Important`, `Urgent`
- **Allowed `audienceType` values:** `organization`, `teams` (handles both single and multiple teams via `targetTeams: list[str]`)
- **Indexes to add:**
  - `noticeId` (unique)
  - `(isPublished, publicationDate, expiryDate)`
  - `targetTeams`
  - `createdBy`

### 2.2 `notice_reads` Collection (New in `backend/db.py`)
```json
{
  "noticeId": "NOT-...",
  "employeeId": "EMP001",
  "isRead": true,
  "firstReadAt": "2026-12-14T10:15:00+00:00"
}
```
- **Unique compound index:** `(noticeId, employeeId)` so repeated "mark as read" calls are idempotent and `firstReadAt` is never overwritten.

### 2.3 Email Notification Settings
Store in `policies_collection` (or a `settings_collection`) so Admin can toggle email behavior without redeploying:
```json
{
  "key": "notice_email_config",
  "enabled": true,
  "notifyOnPriorities": ["Important", "Urgent"]
}
```

---

## 3. Backend Tasks (`backend/`)

### 3.1 Permissions & Role-Based Access Control
- **Create / Edit / Publish / Unpublish / Delete:** `require_roles("manager", "admin")`
- **Ownership enforcement:**
  - If `current_user["role"] == "manager"`, allow `PUT/PATCH/DELETE` **only** if `notice["createdBy"] == current_user["empId"]`. Return `403 Forbidden` otherwise.
  - If `current_user["role"] == "admin"`, allow managing **all** notices (including those created by managers).
- **Employee (`role == "employee"`):** Read-only access to targeted active notices and mark-as-read endpoint.

### 3.2 Visibility, Scheduling & Deduplication Rules
When an employee/manager/admin fetches the dashboard Notice Board (`GET /api/notices`):
1. **Active window filter:**
   - `isPublished == True`
   - `publicationDate <= now` (if `publicationDate` is set)
   - `expiryDate is None or expiryDate >= now`
2. **Audience filter:**
   - **Admin:** sees all active notices (or can filter by audience).
   - **Employee / Manager:** sees notices where:
     - `audienceType == "organization"`, **OR**
     - `audienceType == "teams"` and the user's team (`user["team"]` — or `user["teams"]` if multi-team is supported) intersects `notice["targetTeams"]`.
3. **Deduplication:** Query `notices_collection` with `$or` on `noticeId` so an employee belonging to multiple selected teams never receives duplicate entries.
4. **Search & Filters (query params):**
   - `q`: case-insensitive regex/text match on `title` and `message`
   - `category`: exact match
   - `priority`: exact match
   - `fromDate` / `toDate`: filter by `publicationDate` (or `createdAt`)
   - `unreadOnly`: filter using `notice_reads`
   - Sort: **Latest first** (`publicationDate` / `createdAt` descending).

### 3.3 API Endpoints to Add / Update (`backend/main.py`)
- **Employee / Dashboard endpoints:**
  - `GET /api/notices` — Returns active, visible notices for `current_user` enriched with `isRead`, `firstReadAt`, `createdByName`, and `attachments`. Supports `q`, `category`, `priority`, `fromDate`, `toDate`, `unreadOnly`.
  - `GET /api/notices/{notice_id}` — Returns full notice details (verifying visibility permission).
  - `POST /api/notices/{notice_id}/read` — Marks notice as read for `current_user["empId"]` (`upsert` in `notice_reads` using `$setOnInsert` for `firstReadAt`).
  - `GET /api/notices/{notice_id}/attachments/{attachment_id}` — Downloads attachment (validates user has visibility to the notice).
- **Manager & Admin Management endpoints:**
  - `GET /api/manage/notices` —
    - Manager: returns notices where `createdBy == current_user["empId"]`.
    - Admin: returns **all** notices across all managers and admins.
    - Enrich each notice with `targetedCount` (count of active users matching audience) and `readCount` (count from `notice_reads`).
  - `POST /api/manage/notices` — Create notice (supports multipart/form-data or JSON + separate attachment upload). Triggers email notification if published immediately and priority is `Important` or `Urgent`.
  - `PUT /api/manage/notices/{notice_id}` — Edit notice fields (records modification in `history` and `audit_logs`).
  - `PATCH /api/manage/notices/{notice_id}/publish` — Publish / unpublish toggle (updates `isPublished`, records `PUBLISHED` / `UNPUBLISHED` in `history`, triggers email on first publish if `Important`/`Urgent`).
  - `DELETE /api/manage/notices/{notice_id}` — Delete notice (also clean up `notice_reads` and stored attachment files).
  - `GET /api/manage/notices/{notice_id}/reads` — Returns read summary (`targetedCount`, `readCount`, list of readers with `empId`, `name`, `team`, `firstReadAt`).
  - `GET/PUT /api/admin/notice-settings` — Admin endpoint to configure email notification behavior.

*(Keep or deprecate `/api/admin/notices*` cleanly while migrating the frontend to `/api/manage/notices*`.)*

### 3.4 Attachment Handling
- Store uploaded files under a dedicated directory (e.g., `backend/uploads/notices/`) with UUID-prefixed filenames to prevent path traversal and collisions.
- Validate file size (e.g., max 5–10 MB) and allowed extensions/MIME types (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.docx`, `.xlsx`, `.txt`).
- Add `python-multipart` to `backend/requirements.txt` if using FastAPI `UploadFile` / `Form`.

### 3.5 Email Notifications (Section 2.7)
- Add an async/background email sender utility (e.g., `backend/email_utils.py` using Python `smtplib` + `email.message.EmailMessage`, configured via env vars `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`).
- Use FastAPI `BackgroundTasks` so notice creation/publishing doesn't block on SMTP.
- **Recipient resolution:**
  - `organization`: all `users_collection.find({"isActive": True})` emails.
  - `teams`: all `users_collection.find({"isActive": True, "team": {"$in": targetTeams}})` emails (deduplicated).
- **Trigger rule:** Only send when notice is published (`isPublished == True`), priority is `Important` or `Urgent`, and email notifications are enabled in settings. (Avoid resending duplicate emails on minor edits unless explicitly requested.)

---

## 4. Frontend Tasks (`my-app/src/`)

### 4.1 State Management (`my-app/src/store/`)
Update `leaveSlice.js` (or extract a dedicated `noticeSlice.js` registered in `store.js`) with thunks and state for:
- `notices`, `unreadCount`, `selectedNotice`
- `manageNotices`, `noticeReadStats`, `noticeSettings`
- Thunks: `fetchNotices`, `fetchNoticeDetail`, `markNoticeAsRead`, `fetchManageNotices`, `createNotice`, `updateNotice`, `togglePublishNotice`, `deleteNotice`, `fetchNoticeReads`, `fetchNoticeSettings`, `updateNoticeSettings`.

### 4.2 Employee Dashboard Notice Board (`Dashboard.jsx` / `NoticeBoard.jsx`)
Replace the basic `.notices-banner` with a full Notice Board section:
- **Header:** Title + Unread badge count + "View All Notices" toggle/modal.
- **Filters & Search Bar:**
  - Search input (title or content)
  - Category dropdown (`All`, `General Announcement`, `Project Update`, `Meeting`, `Holiday Announcement`, `Office Policy`, `Important Instruction`, `Other`)
  - Date filter (from/to or date picker)
  - Priority filter / Unread-only toggle
- **Notice List Cards (Latest first):**
  - Visual distinction for **Unread** notices (bold title, accent border, "Unread" dot/badge)
  - Visual distinction for **Important** (amber/orange badge) and **Urgent** (red badge/highlight)
  - Show: Title, short description preview, Created by, Publication date, Category badge, Priority badge, Attachment paperclip indicator
- **Notice Detail Modal / Drawer:**
  - Opens full notice content, metadata, and downloadable attachment links
  - Automatically calls `markNoticeAsRead(noticeId)` on open (plus an explicit "Mark as Read" button if desired)

### 4.3 Manager & Admin Notice Management Screen
- **Visibility:** Accessible to both `manager` and `admin` roles (currently the `"notices"` subtab in `AdminDashboard.jsx` is gated behind `isAdmin`).
  - **Managers** see only notices they created + Create/Edit/Publish/Unpublish/Delete/View Details/Read Stats.
  - **Admins** see all notices (from all managers and admins) + Creator filter + Email Notification Settings toggle.
- **Notice Creation / Edit Form:**
  - **Required:** Title, Description/Content, Target Audience (`Entire Organization` or `Selected Teams` with multi-select checkboxes from `teams_collection`)
  - **Optional:** Category, Priority (`Normal`, `Important`, `Urgent`), Publication Date, Expiry Date, Attachment upload
- **Management Table / List:**
  - Columns/Info: Title, Publication Status (`Published` / `Draft` / `Scheduled` / `Expired`), Target Audience, Creation Date, Expiry Date, Targeted Employees count, Read count (e.g., `12 / 25 read` with click-to-view reader list), and Action buttons (`View`, `Edit`, `Publish/Unpublish`, `Delete`).

---

## 5. Recommended Implementation Checklist

1. **Phase 1 — Backend Core & RBAC**
   - [ ] Extend `notices` schema and add `notice_reads` collection + indexes in `backend/db.py`.
   - [ ] Update endpoints to allow `manager` and `admin` with ownership checks for managers.
   - [ ] Implement audience targeting (`organization` vs `teams`), publication/expiry date filtering, search/category/date query filters, and deduplication.
   - [ ] Maintain `history` array on every notice create/edit/publish/unpublish.

2. **Phase 2 — Attachments & Read Tracking**
   - [ ] Add `python-multipart` to `backend/requirements.txt` and implement file upload/download endpoints with type & size validation.
   - [ ] Implement `POST /api/notices/{notice_id}/read` and `GET /api/manage/notices/{notice_id}/reads`.

3. **Phase 3 — Email Notifications**
   - [ ] Create `backend/email_utils.py` (SMTP via env vars, safe no-op/log fallback when SMTP is not configured in dev).
   - [ ] Wire `BackgroundTasks` to send emails for `Important` / `Urgent` published notices to targeted active employees.
   - [ ] Add Admin notification configuration endpoint.

4. **Phase 4 — Frontend Employee Notice Board**
   - [ ] Update Redux slice with new notice thunks & state.
   - [ ] Build `NoticeBoard` component (search, category/date filters, unread highlight, priority styling, detail modal, mark-as-read, attachment download).

5. **Phase 5 — Frontend Manager & Admin Management**
   - [ ] Expose Notice Management tab/screen to **both Managers and Admins**.
   - [ ] Build Create/Edit Notice form with multi-team selection, category, priority, dates, and file upload.
   - [ ] Display targeted employee counts, read tracking modal, publish/unpublish, and Admin centralized view + email settings.

6. **Phase 6 — Verification**
   - [ ] Add backend pytest/unittest cases covering: manager vs admin permissions, team targeting & multi-team deduplication, expiry/publication date filtering, read tracking idempotency, and attachment access control.
   - [ ] Verify frontend build (`npm run build` / lint in `my-app/`) and end-to-end flows across Employee, Manager, and Admin accounts.

---

## 6. Module 3: Team and Project Management

### 6.1 Current State vs. Target State
- **Today (`backend/main.py`):** `teams_collection` only stores `{ "name", "createdAt" }`. Each user has a single `team` string (`users.team`), and only `admin` can create/delete teams (`/api/admin/teams`).
- **Target:** Many-to-many relationship between **Employees** and **Teams/Projects**. An employee can belong to **0, 1, or multiple** active teams simultaneously, independently of their login `role` (`employee`, `manager`, `admin`).

> **Backward Compatibility Note:** Keep `users.team` (primary/department label) if existing leave/schedule logic reads it, OR migrate/sync `team_memberships` alongside it so nothing in Part 1 (Leave Management) breaks.

### 6.2 Database Schema (`backend/db.py`)

#### `teams` Collection (`teams_collection`) — Extended
```json
{
  "teamId": "TEAM-1734160000000-a1b2",
  "name": "Project Alpha",
  "nameLower": "project alpha",
  "description": "Core platform migration team",
  "projectName": "Platform v2",
  "status": "Active",
  "createdBy": "MGR001",
  "createdAt": "2026-12-14T09:00:00+00:00",
  "updatedAt": "2026-12-14T09:00:00+00:00"
}
```
- **Unique index:** `nameLower` (unique) so team names are unique case-insensitively across the organization.
- **Allowed `status`:** `"Active"` | `"Inactive"`.

#### `team_memberships` Collection (New: `team_memberships_collection`)
Store current **and** historical memberships in one collection (never hard-delete history):
```json
{
  "membershipId": "MEM-1734160000000-c3d4",
  "teamId": "TEAM-1734160000000-a1b2",
  "employeeId": "EMP001",
  "isActive": true,
  "assignedBy": "MGR001",
  "assignedAt": "2026-12-14T09:05:00+00:00",
  "removedBy": null,
  "removedAt": null
}
```
- **Partial unique index** on `(teamId, employeeId)` where `isActive == true` — guarantees the same employee cannot be added twice to the same active team, while allowing historical re-adds.
- **How Notice Board integrates:** To resolve an employee's teams, query:
  `team_memberships_collection.find({"employeeId": emp_id, "isActive": True})` -> join active `teams` (`status == "Active"`). Membership changes take effect **immediately** for team-specific notices and team calendars.

### 6.3 Backend Endpoints (`backend/main.py`)
All team management endpoints use `require_roles("manager", "admin")` unless noted:

| Method & Path | Who | Behavior |
| :--- | :--- | :--- |
| `GET /api/teams` | `manager`, `admin` | List all teams (filterable by `status=Active/Inactive`). Include `memberCount`, `projectName`, `createdAt`, `status`. |
| `GET /api/my-teams` | `employee`, `manager`, `admin` | Return only teams where `current_user["empId"]` has `isActive: true` membership (read-only). |
| `POST /api/teams` | `manager`, `admin` | Create team (`name`, `description`, `projectName`, optional `memberIds[]`, `status`). Enforce unique `nameLower`. Log `CREATE_TEAM`. |
| `PUT /api/teams/{team_id}` | `manager`, `admin` | Edit `name`, `description`, `projectName`. Log `UPDATE_TEAM` with old/new values. |
| `PATCH /api/teams/{team_id}/status` | `manager`, `admin` | Toggle `Active` / `Inactive`. Log `DEACTIVATE_TEAM` / `REACTIVATE_TEAM`. |
| `DELETE /api/teams/{team_id}` | `admin` only | Admin-only delete (block or archive if active members exist, or deactivate memberships). Log `DELETE_TEAM`. |
| `GET /api/teams/{team_id}` | `manager`, `admin` (or member) | Return team details, active members list (`empId`, `name`, `email`, `department/team`, `role`), team-specific notices, and membership history. |
| `POST /api/teams/{team_id}/members` | `manager`, `admin` | Add one or multiple `employeeIds[]`. Skip/reject duplicates (`400` or idempotent). Log `ADD_TEAM_MEMBER`. |
| `DELETE /api/teams/{team_id}/members/{emp_id}` | `manager`, `admin` | Soft-remove: set `isActive=false`, `removedBy`, `removedAt`. Historical record stays intact. Log `REMOVE_TEAM_MEMBER`. |
| `POST /api/teams/transfer` | `manager`, `admin` | Body: `{ employeeId, fromTeamId, toTeamId }`. Atomically deactivate `fromTeamId` membership and activate `toTeamId` membership. Log `TRANSFER_TEAM_MEMBER`. |
| `GET /api/teams/{team_id}/leaves` | `manager`, `admin` | Return approved & upcoming leaves + currently-on-leave employees for all active members of `team_id` (used for **Team Leave Calendar**). If an employee is in 2 teams, their approved leaves appear in both team calendars automatically. |
| `GET /api/employees/search?q=...` | `manager`, `admin` | Search active employees by `name`, `empId`, or `department/team` for the assignment picker. |

---

## 7. Updated Role-Based Navigation (`my-app/src/`)

Refactor navigation so each role sees its exact menu items (do not rely only on hiding UI buttons — enforce every route on the backend too):

- **Admin:**
  - Dashboard | Employee Management | Manager Management | Team & Project Management | Leave Applications | Leave Calendar | Employee Leave Overview | Leave Policy Configuration | Working Days & Holiday Configuration | Notice Board Management | Reports & Analytics | Audit Logs | Settings | My Profile
- **Manager:**
  - Dashboard | Pending Leave Requests | Leave History | Team & Project Management | Team Leave Calendar | Notice Board | Create Notice | My Leave Applications | My Leave Balance | My Profile
- **Employee:**
  - Dashboard | Notice Board | Apply for Leave | My Leave Applications | My Leave Calendar | My Leave Balance | My Teams / Projects *(read-only)* | My Profile

---

## 8. Updated Dashboard Metrics & Widgets

Add a dedicated summary endpoint (e.g. `GET /api/dashboard/summary`) or extend existing dashboard fetches:

- **Admin Dashboard:**
  - Total active teams, total active projects (distinct `projectName`s on active teams), count of employees assigned to **multiple** teams (`count > 1`).
  - Active notices count, Important & Urgent notices count, overall notice read statistics.
  - Team-wise employee distribution & team-wise upcoming approved leaves.
- **Manager Dashboard:**
  - Total teams, total distinct employees across teams, pending leave requests, upcoming team leaves, employees currently on leave today.
  - Recently published notices, notice read statistics, quick-action buttons: **Create Notice** and **Manage Teams**.
- **Employee Dashboard:**
  - Personal leave balance, upcoming approved leaves, pending leave applications.
  - Recently published organization-wide notices, recently published team-specific notices, **Unread Important/Urgent** notices highlight.
  - Assigned projects and teams card.

---

## 9. Updated Audit Log Requirements (`audit_collection`)

Extend `log_audit(actor_id, action, target_id, details)` (or add `previousValue` / `newValue` fields) to record:

- **Notice Board:** `CREATE_NOTICE`, `UPDATE_NOTICE`, `PUBLISH_NOTICE`, `UNPUBLISH_NOTICE`, `DELETE_NOTICE`, `UPDATE_NOTICE_AUDIENCE`, `UPDATE_NOTICE_EXPIRY`
- **Team Management:** `CREATE_TEAM`, `UPDATE_TEAM`, `DEACTIVATE_TEAM`, `REACTIVATE_TEAM`, `DELETE_TEAM`, `ADD_TEAM_MEMBER`, `REMOVE_TEAM_MEMBER`, `TRANSFER_TEAM_MEMBER`

Every audit entry must store: `actorId` (user who performed the action), `targetId` (affected notice/team/employee), `createdAt` (timestamp), and `previousValue` / `newValue` (relevant before/after state).

---

## 10. Acceptance Testing Checklist (Before Deployment)

Write automated tests (`backend/test_notices_and_teams.py`) + manual E2E checks covering all 10 scenarios:

- [ ] **Scenario 1 (Annual Reset):** 12 Casual / 6 Sick -> use 8 Casual / 3 Sick -> Jan 1 reset initializes new year to configured entitlement; prior year usage & expired balances remain readable.
- [ ] **Scenario 2 (Weekend Leave):** Mon–Fri schedule: explicit Saturday leave = 1 day; Friday–Monday leave with non-working Sat/Sun = 2 days.
- [ ] **Scenario 3 (Other Leave):** Employee applies -> all active managers see it -> one approves -> recorded without deducting Casual/Sick balance.
- [ ] **Scenario 4 (Admin Leave):** Admin applies -> auto-approved, no pending request created, balance & calendar updated.
- [ ] **Scenario 5 (Org-wide Notice):** Manager publishes org-wide notice -> all active employees see it on Notice Board after login.
- [ ] **Scenario 6 (Team-specific Notice):** Manager publishes notice for Project A -> only Project A members see it; other employees do not.
- [ ] **Scenario 7 (Multi-team Membership):** Employee in Project A & Project B sees notices for either, and a notice targeting **both** A & B appears **only once**.
- [ ] **Scenario 8 (Membership Change):** Remove employee from Project A -> employee no longer sees Project A-specific notices; historical `notice_reads` and `team_memberships` (`isActive: false`) remain intact.
- [ ] **Scenario 9 (Multiple Managers):** Two managers view the same pending leaves, org-wide notices, and teams; changes by Manager 1 immediately reflect for Manager 2.
- [ ] **Scenario 10 (Read Tracking):** Urgent notice published -> subset of employees open/read it -> Manager sees exact `readCount`, `unreadCount`, and who read/hasn't read it.

---

## 11. Architectural Guardrails for Implementers
1. **Dynamic Visibility:** Never cache team-targeted notice lists per user permanently; compute visibility from current `team_memberships` (`isActive: true`) + notice `audienceType`/`targetTeams`.
2. **Decoupled Roles & Teams:** `users.role` controls permissions; `team_memberships` controls project/team grouping and notice targeting.
3. **Resilient Email:** Wrap SMTP calls in `try/except` inside `BackgroundTasks` so email failures log an error without failing notice creation/publishing or leave transactions.
4. **Server-Side Authorization:** Every endpoint must check JWT + role + ownership (for manager-owned notices) on the server.
5. **Extensible Design:** Keep `team_memberships` and `audit_logs` clean so future modules (attendance, WFH, payroll, performance) can reference `teamId` and `employeeId` directly.

