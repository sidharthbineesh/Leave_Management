from datetime import datetime, timezone
from db import users_collection, leaves_collection

SEED_USERS = [
    {
        "empId": "ADM001",
        "name": "HR Admin",
        "email": "admin@company.com",
        "password": "admin123",
        "role": "admin",
        "sickLeaveQuota": 0,
        "sickLeavesTaken": 0,
        "casualLeaveQuota": 0,
        "casualLeavesTaken": 0,
    },
    {
        "empId": "EMP001",
        "name": "John Doe",
        "email": "john.doe@company.com",
        "password": "password123",
        "role": "employee",
        "sickLeaveQuota": 5,
        "sickLeavesTaken": 2,
        "casualLeaveQuota": 10,
        "casualLeavesTaken": 3,
    },
    {
        "empId": "EMP002",
        "name": "Jane Smith",
        "email": "jane.smith@company.com",
        "password": "password123",
        "role": "employee",
        "sickLeaveQuota": 5,
        "sickLeavesTaken": 5,
        "casualLeaveQuota": 10,
        "casualLeavesTaken": 4,
    },
    {
        "empId": "EMP003",
        "name": "Alex Carter",
        "email": "alex.carter@company.com",
        "password": "password123",
        "role": "employee",
        "sickLeaveQuota": 5,
        "sickLeavesTaken": 5,
        "casualLeaveQuota": 10,
        "casualLeavesTaken": 10,
    },
]

SEED_LEAVES = [
    {
        "leaveId": "LV-101",
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "john.doe@company.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-10-12",
        "days": 2,
        "reason": "Seasonal fever",
        "createdAt": datetime(2026, 10, 10, 9, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-102",
        "employeeId": "EMP001",
        "employeeName": "John Doe",
        "employeeEmail": "john.doe@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-11-04",
        "days": 3,
        "reason": "Family trip",
        "createdAt": datetime(2026, 11, 1, 10, 30, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-201",
        "employeeId": "EMP002",
        "employeeName": "Jane Smith",
        "employeeEmail": "jane.smith@company.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-09-18",
        "days": 5,
        "reason": "Recovery from flu",
        "createdAt": datetime(2026, 9, 17, 8, 15, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-202",
        "employeeId": "EMP002",
        "employeeName": "Jane Smith",
        "employeeEmail": "jane.smith@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-11-20",
        "days": 4,
        "reason": "Personal errands",
        "createdAt": datetime(2026, 11, 18, 11, 0, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-301",
        "employeeId": "EMP003",
        "employeeName": "Alex Carter",
        "employeeEmail": "alex.carter@company.com",
        "leaveType": "Sick Leave",
        "startDate": "2026-08-10",
        "days": 5,
        "reason": "Medical rest",
        "createdAt": datetime(2026, 8, 9, 9, 45, tzinfo=timezone.utc).isoformat(),
    },
    {
        "leaveId": "LV-302",
        "employeeId": "EMP003",
        "employeeName": "Alex Carter",
        "employeeEmail": "alex.carter@company.com",
        "leaveType": "Casual Leave",
        "startDate": "2026-10-01",
        "days": 10,
        "reason": "Annual vacation",
        "createdAt": datetime(2026, 9, 25, 14, 0, tzinfo=timezone.utc).isoformat(),
    },
]


def seed_database():
    users_collection.create_index("email", unique=True)
    users_collection.create_index("empId", unique=True)
    leaves_collection.create_index("employeeId")

    users_collection.delete_many({})
    leaves_collection.delete_many({})

    users_collection.insert_many(SEED_USERS)
    leaves_collection.insert_many(SEED_LEAVES)
    print(f"Seeded {len(SEED_USERS)} users and {len(SEED_LEAVES)} leave records.")


if __name__ == "__main__":
    seed_database()