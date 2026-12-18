from datetime import datetime, timezone
from auth import hash_password
from calendar_utils import calculate_leave_days
from db import (
    audit_collection,
    balances_collection,
    leaves_collection,
    users_collection,
    holidays_collection,
    schedules_collection,
    policies_collection,
    resets_collection,
    teams_collection,
    notices_collection,
)

CURRENT_YEAR = 2026
PREV_YEAR = CURRENT_YEAR - 1

SEED_USERS = [
    {
        "empId": "ADM001",
        "name": "HR Admin",
        "email": "admin@company.com",
        "passwordHash": hash_password("admin123"),
        "role": "admin",
        "isActive": True,
        "team": "HR",
    },
    {
        "empId": "MGR001",
        "name": "Sarah Lee",
        "email": "manager@company.com",
        "passwordHash": hash_password("manager123"),
        "role": "manager",
        "isActive": True,
        "team": "Operations",
    },
    {
        "empId": "MGR002",
        "name": "David Kim",
        "email": "manager2@company.com",
        "passwordHash": hash_password("manager123"),
        "role": "manager",
        "isActive": True,
        "team": "Engineering",
    },
    {
        "empId": "EMP001",
        "name": "John Doe",
        "email": "sidharthbineesh@gmail.com",
        "passwordHash": hash_password("password123"),
        "role": "employee",
        "isActive": True,
        "team": "Operations",
    },
    {
        "empId": "EMP002",
        "name": "Jane Smith",
        "email": "jane.smith@company.com",
        "passwordHash": hash_password("password123"),
        "role": "employee",
        "isActive": True,
        "team": "Engineering",
    },
    {
        "empId": "EMP003",
        "name": "Alex Carter",
        "email": "alex.carter@company.com",
        "passwordHash": hash_password("password123"),
        "role": "employee",
        "isActive": True,
        "team": "Engineering",
    },
]

SEED_BALANCES = [
    {
        "employeeId": "ADM001",
        "year": CURRENT_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 0,
        "casualPending": 0,
        "casualExpired": 0,
        "sickEntitlement": 6,
        "sickApproved": 0,
        "sickPending": 0,
        "sickExpired": 0,
        "otherEntitlement": 5,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 0,
        "isClosed": False,
    },
    {
        "employeeId": "MGR001",
        "year": CURRENT_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 2,
        "casualPending": 0,
        "casualExpired": 0,
        "sickEntitlement": 6,
        "sickApproved": 1,
        "sickPending": 0,
        "sickExpired": 0,
        "otherEntitlement": 5,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 0,
        "isClosed": False,
    },
    {
        "employeeId": "MGR002",
        "year": CURRENT_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 0,
        "casualPending": 0,
        "casualExpired": 0,
        "sickEntitlement": 6,
        "sickApproved": 0,
        "sickPending": 0,
        "sickExpired": 0,
        "otherEntitlement": 5,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 0,
        "isClosed": False,
    },
    {
        "employeeId": "EMP001",
        "year": CURRENT_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 3,
        "casualPending": 2,
        "casualExpired": 0,
        "sickEntitlement": 6,
        "sickApproved": 2,
        "sickPending": 0,
        "sickExpired": 0,
        "otherEntitlement": 5,
        "otherApproved": 0,
        "otherPending": 1,
        "otherExpired": 0,
        "isClosed": False,
    },
    {
        "employeeId": "EMP002",
        "year": CURRENT_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 4,
        "casualPending": 0,
        "casualExpired": 0,
        "sickEntitlement": 6,
        "sickApproved": 6,
        "sickPending": 0,
        "sickExpired": 0,
        "otherEntitlement": 8,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 0,
        "isClosed": False,
    },
    {
        "employeeId": "EMP003",
        "year": CURRENT_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 12,
        "casualPending": 0,
        "casualExpired": 0,
        "sickEntitlement": 6,
        "sickApproved": 6,
        "sickPending": 0,
        "sickExpired": 0,
        "otherEntitlement": 0,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 0,
        "isClosed": False,
    },
    # Closed 2025 historical balances (demonstrating year-end expiry & no carry-forward)
    {
        "employeeId": "ADM001",
        "year": PREV_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 2,
        "casualPending": 0,
        "casualExpired": 10,
        "sickEntitlement": 6,
        "sickApproved": 1,
        "sickPending": 0,
        "sickExpired": 5,
        "otherEntitlement": 5,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 5,
        "isClosed": True,
        "closedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
    },
    {
        "employeeId": "MGR001",
        "year": PREV_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 5,
        "casualPending": 0,
        "casualExpired": 7,
        "sickEntitlement": 6,
        "sickApproved": 2,
        "sickPending": 0,
        "sickExpired": 4,
        "otherEntitlement": 5,
        "otherApproved": 1,
        "otherPending": 0,
        "otherExpired": 4,
        "isClosed": True,
        "closedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
    },
    {
        "employeeId": "MGR002",
        "year": PREV_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 4,
        "casualPending": 0,
        "casualExpired": 8,
        "sickEntitlement": 6,
        "sickApproved": 0,
        "sickPending": 0,
        "sickExpired": 6,
        "otherEntitlement": 5,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 5,
        "isClosed": True,
        "closedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
    },
    {
        "employeeId": "EMP001",
        "year": PREV_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 8,
        "casualPending": 0,
        "casualExpired": 4,
        "sickEntitlement": 6,
        "sickApproved": 3,
        "sickPending": 0,
        "sickExpired": 3,
        "otherEntitlement": 5,
        "otherApproved": 2,
        "otherPending": 0,
        "otherExpired": 3,
        "isClosed": True,
        "closedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
    },
    {
        "employeeId": "EMP002",
        "year": PREV_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 6,
        "casualPending": 0,
        "casualExpired": 6,
        "sickEntitlement": 6,
        "sickApproved": 4,
        "sickPending": 0,
        "sickExpired": 2,
        "otherEntitlement": 5,
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 5,
        "isClosed": True,
        "closedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
    },
    {
        "employeeId": "EMP003",
        "year": PREV_YEAR,
        "casualEntitlement": 12,
        "casualApproved": 10,
        "casualPending": 0,
        "casualExpired": 2,
        "sickEntitlement": 6,
        "sickApproved": 5,
        "sickPending": 0,
        "sickExpired": 1,
        "otherEntitlement": 5,
        "otherApproved": 1,
        "otherPending": 0,
        "otherExpired": 4,
        "isClosed": True,
        "closedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
    },
]

SEED_LEAVES = [
    {
        "leaveId": "LV-101",
        "year": CURRENT_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-10-12",
        "endDate": "2026-10-13",
        "days": 2,
        "reason": "Seasonal fever",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2026, 10, 10, 12, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 10, 10, 9, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-102",
        "year": CURRENT_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-11-04",
        "endDate": "2026-11-06",
        "days": 3,
        "reason": "Family trip",
        "status": "Approved",
        "reviewedBy": "MGR001",
        "reviewedAt": datetime(2026, 11, 2, 10, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 11, 1, 10, 30, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-103",
        "year": CURRENT_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-12-22",
        "endDate": "2026-12-23",
        "days": 2,
        "reason": "Year-end travel",
        "status": "Pending",
        "reviewedBy": None,
        "reviewedAt": None,
        "createdAt": datetime(2026, 12, 8, 15, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-104",
        "year": CURRENT_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Other Leave",
        "otherCategory": "Study / Exam",
        "startDate": "2026-12-28",
        "endDate": "2026-12-28",
        "days": 1,
        "reason": "Cloud certification exam",
        "status": "Pending",
        "reviewedBy": None,
        "reviewedAt": None,
        "createdAt": datetime(2026, 12, 9, 10, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-150",
        "year": CURRENT_YEAR,
        "employeeId": "MGR001",
        "employeeName": "Sarah Lee",
        "employeeEmail": "manager@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-09-10",
        "endDate": "2026-09-11",
        "days": 2,
        "reason": "Personal break",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2026, 9, 8, 11, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 9, 7, 14, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-151",
        "year": CURRENT_YEAR,
        "employeeId": "MGR001",
        "employeeName": "Sarah Lee",
        "employeeEmail": "manager@company.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-10-05",
        "endDate": "2026-10-05",
        "days": 1,
        "reason": "Dental appointment",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2026, 10, 4, 16, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 10, 4, 9, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-201",
        "year": CURRENT_YEAR,
        "employeeId": "EMP002",
        "employeeName": "Jane Smith",
        "employeeEmail": "jane.smith@company.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-09-18",
        "endDate": "2026-09-25",
        "days": 6,
        "reason": "Recovery from flu",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2026, 9, 17, 10, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 9, 17, 8, 15, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-202",
        "year": CURRENT_YEAR,
        "employeeId": "EMP002",
        "employeeName": "Jane Smith",
        "employeeEmail": "jane.smith@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-11-20",
        "endDate": "2026-11-25",
        "days": 4,
        "reason": "Personal errands",
        "status": "Approved",
        "reviewedBy": "MGR001",
        "reviewedAt": datetime(2026, 11, 18, 15, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 11, 18, 11, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-301",
        "year": CURRENT_YEAR,
        "employeeId": "EMP003",
        "employeeName": "Alex Carter",
        "employeeEmail": "alex.carter@company.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-08-10",
        "endDate": "2026-08-17",
        "days": 6,
        "reason": "Medical rest",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2026, 8, 9, 12, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 8, 9, 9, 45, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-302",
        "year": CURRENT_YEAR,
        "employeeId": "EMP003",
        "employeeName": "Alex Carter",
        "employeeEmail": "alex.carter@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-10-01",
        "endDate": "2026-10-19",
        "days": 12,
        "reason": "Annual vacation",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2026, 9, 26, 9, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 9, 25, 14, 0, tzinfo=timezone.utc).isoformat(),
    },
    # Historical 2025 leave records (approved + cancelled)
    {
        "leaveId": "LV-2025-01",
        "year": PREV_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Casual Leave",
        "startDate": f"{PREV_YEAR}-04-07",
        "endDate": f"{PREV_YEAR}-04-15",
        "days": 8,
        "reason": "Spring family vacation",
        "status": "Approved",
        "reviewedBy": "MGR001",
        "reviewedAt": datetime(2025, 4, 2, 10, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2025, 4, 1, 9, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-2025-02",
        "year": PREV_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Sick Leave",
        "startDate": f"{PREV_YEAR}-07-14",
        "endDate": f"{PREV_YEAR}-07-16",
        "days": 3,
        "reason": "Viral flu recovery",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2025, 7, 13, 11, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2025, 7, 13, 8, 30, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-2025-03",
        "year": PREV_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Other Leave",
        "otherCategory": "Study / Exam",
        "startDate": f"{PREV_YEAR}-09-10",
        "endDate": f"{PREV_YEAR}-09-11",
        "days": 2,
        "reason": "Certification workshop",
        "status": "Approved",
        "reviewedBy": "MGR001",
        "reviewedAt": datetime(2025, 9, 5, 14, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2025, 9, 4, 10, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-2025-04",
        "year": PREV_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "sidharthbineesh@gmail.com",
        "leaveType": "Casual Leave",
        "startDate": f"{PREV_YEAR}-11-10",
        "endDate": f"{PREV_YEAR}-11-11",
        "days": 2,
        "reason": "Cancelled travel plans",
        "status": "Cancelled",
        "reviewedBy": None,
        "reviewedAt": datetime(2025, 11, 5, 9, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2025, 11, 3, 9, 0, tzinfo=timezone.utc).isoformat(),
    },
]

SEED_SCHEDULES = [
    {
        "scope": "org",
        "targetId": "default",
        "workingWeekdays": [0, 1, 2, 3, 4],  # Mon-Fri
        "dateExceptions": [],
    },
    {
        "scope": "team",
        "targetId": "Operations",
        "workingWeekdays": [0, 1, 2, 3, 4, 5],  # Mon-Sat working
        "dateExceptions": [],
    },
]

SEED_HOLIDAYS = [
    {"holidayId": "HOL-1", "date": f"{CURRENT_YEAR}-01-26", "name": "Republic Day", "year": CURRENT_YEAR},
    {"holidayId": "HOL-2", "date": f"{CURRENT_YEAR}-08-15", "name": "Independence Day", "year": CURRENT_YEAR},
    {"holidayId": "HOL-3", "date": f"{CURRENT_YEAR}-10-02", "name": "Gandhi Jayanti", "year": CURRENT_YEAR},
    {"holidayId": "HOL-4", "date": f"{CURRENT_YEAR}-12-25", "name": "Christmas Day", "year": CURRENT_YEAR},
]

SEED_POLICY = {
    "configId": "default",
    "defaultCasualEntitlement": 12,
    "defaultSickEntitlement": 6,
    "defaultOtherEntitlement": 5,
    "otherCategories": [
        {"name": "Bereavement", "isActive": True},
        {"name": "Marriage", "isActive": True},
        {"name": "Study / Exam", "isActive": True},
        {"name": "Paternity / Maternity", "isActive": True},
        {"name": "Special Leave", "isActive": True},
    ],
}

SEED_TEAMS = [
    {"name": "HR", "createdAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00"},
    {"name": "Operations", "createdAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00"},
    {"name": "Engineering", "createdAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00"},
]

SEED_NOTICES = [
    {
        "noticeId": "NOT-101",
        "title": "Annual Leave Year Policy",
        "message": (
            f"The {CURRENT_YEAR} leave year runs Jan 1 to Dec 31. Unused Casual and Sick leaves "
            "expire at year-end with no carry-forward."
        ),
        "isActive": True,
        "createdBy": "ADM001",
        "createdAt": f"{CURRENT_YEAR}-01-02T09:00:00+00:00",
    },
    {
        "noticeId": "NOT-102",
        "title": "Operations Saturday Schedule",
        "message": "Operations team follows a Monday–Saturday working schedule unless a holiday or exception applies.",
        "isActive": True,
        "createdBy": "ADM001",
        "createdAt": f"{CURRENT_YEAR}-01-05T09:00:00+00:00",
    },
]


def seed_database():
    users_collection.create_index("email", unique=True)
    users_collection.create_index("empId", unique=True)
    balances_collection.create_index(
        [("employeeId", 1), ("year", 1)], unique=True
    )
    leaves_collection.create_index([("employeeId", 1), ("year", 1)])
    audit_collection.create_index("createdAt")
    schedules_collection.create_index([("scope", 1), ("targetId", 1)], unique=True)
    holidays_collection.create_index("date", unique=True)
    policies_collection.create_index("configId", unique=True)
    resets_collection.create_index("year", unique=True)
    teams_collection.create_index("name", unique=True)
    notices_collection.create_index("noticeId", unique=True)

    users_collection.delete_many({})
    balances_collection.delete_many({})
    leaves_collection.delete_many({})
    audit_collection.delete_many({})
    schedules_collection.delete_many({})
    holidays_collection.delete_many({})
    policies_collection.delete_many({})
    resets_collection.delete_many({})
    teams_collection.delete_many({})
    notices_collection.delete_many({})

    users_collection.insert_many(SEED_USERS)
    balances_collection.insert_many(SEED_BALANCES)
    schedules_collection.insert_many(SEED_SCHEDULES)
    holidays_collection.insert_many(SEED_HOLIDAYS)
    policies_collection.insert_one(SEED_POLICY)
    teams_collection.insert_many(SEED_TEAMS)
    notices_collection.insert_many(SEED_NOTICES)
    resets_collection.insert_one(
        {
            "year": CURRENT_YEAR,
            "firstExecutedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
            "lastExecutedAt": f"{CURRENT_YEAR}-01-01T00:00:00+00:00",
            "lastActorId": "SYSTEM",
            "executionCount": 1,
        }
    )

    user_map = {u["empId"]: u for u in SEED_USERS}
    enriched_leaves = []
    for leave in SEED_LEAVES:
        calc = calculate_leave_days(
            leave["startDate"], leave["endDate"], user_map[leave["employeeId"]]
        )
        enriched_leaves.append(
            {**leave, "days": calc["days"], "countedDates": calc["countedDates"]}
        )

    leaves_collection.insert_many(enriched_leaves)

    print(
        f"Seeded {len(SEED_USERS)} users, {len(SEED_BALANCES)} yearly balances, "
        f"and {len(SEED_LEAVES)} leave records."
    )


if __name__ == "__main__":
    seed_database()