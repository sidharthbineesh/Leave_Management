from datetime import datetime, timezone
from auth import hash_password
from db import (
    audit_collection,
    balances_collection,
    leaves_collection,
    users_collection,
)

CURRENT_YEAR = 2026

SEED_USERS = [
    {
        "empId": "ADM001",
        "name": "HR Admin",
        "email": "admin@company.com",
        "passwordHash": hash_password("admin123"),
        "role": "admin",
        "isActive": True,
    },
    {
        "empId": "MGR001",
        "name": "Sarah Lee",
        "email": "manager@company.com",
        "passwordHash": hash_password("manager123"),
        "role": "manager",
        "isActive": True,
    },
    {
        "empId": "EMP001",
        "name": "John Doe",
        "email": "john.doe@company.com",
        "passwordHash": hash_password("password123"),
        "role": "employee",
        "isActive": True,
    },
    {
        "empId": "EMP002",
        "name": "Jane Smith",
        "email": "jane.smith@company.com",
        "passwordHash": hash_password("password123"),
        "role": "employee",
        "isActive": True,
    },
    {
        "empId": "EMP003",
        "name": "Alex Carter",
        "email": "alex.carter@company.com",
        "passwordHash": hash_password("password123"),
        "role": "employee",
        "isActive": True,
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
        "isClosed": False,
    },
]

SEED_LEAVES = [
    {
        "leaveId": "LV-101",
        "year": CURRENT_YEAR,
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "john.doe@company.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-10-12",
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
        "employeeEmail": "john.doe@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-11-04",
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
        "employeeEmail": "john.doe@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-12-22",
        "days": 2,
        "reason": "Year-end travel",
        "status": "Pending",
        "reviewedBy": None,
        "reviewedAt": None,
        "createdAt": datetime(2026, 12, 8, 15, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-150",
        "year": CURRENT_YEAR,
        "employeeId": "MGR001",
        "employeeName": "Sarah Lee",
        "employeeEmail": "manager@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-09-10",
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
        "days": 12,
        "reason": "Annual vacation",
        "status": "Approved",
        "reviewedBy": "ADM001",
        "reviewedAt": datetime(2026, 9, 26, 9, 0, tzinfo=timezone.utc).isoformat(),
        "createdAt": datetime(2026, 9, 25, 14, 0, tzinfo=timezone.utc).isoformat(),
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

    users_collection.delete_many({})
    balances_collection.delete_many({})
    leaves_collection.delete_many({})
    audit_collection.delete_many({})

    users_collection.insert_many(SEED_USERS)
    balances_collection.insert_many(SEED_BALANCES)
    leaves_collection.insert_many(SEED_LEAVES)
    print(
        f"Seeded {len(SEED_USERS)} users, {len(SEED_BALANCES)} yearly balances, "
        f"and {len(SEED_LEAVES)} leave records."
    )


if __name__ == "__main__":
    seed_database()