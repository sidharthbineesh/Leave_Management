import os
from pymongo import MongoClient

MONGO_URI = os.getenv("MONGO_URI","mongodb://localhost:27017")
DB_NAME= os.getenv("MONGO_DB_NAME","leave_management")

client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=5000)
db = client[DB_NAME]

users_collection = db["users"]
leaves_collection = db["leaves"]
balances_collection=db["leave_balances"]
audit_collection= db["audit_logs"]
schedules_collection= db["work_schedules"]
holidays_collection= db["holidays"]
policies_collection = db["leave_policies"]
resets_collection = db["year_resets"]
teams_collection = db["teams"]
notices_collection = db["notices"]
notice_reads_collection = db["notice_reads"]


def ensure_notice_indexes() -> None:
    """Create indexes for notices and notice_reads safely."""
    try:
        notices_collection.create_index("noticeId", unique=True)
        notices_collection.create_index([("isPublished", 1), ("publicationDate", -1), ("expiryDate", 1)])
        notices_collection.create_index("targetTeams")
        notices_collection.create_index("createdBy")
        notice_reads_collection.create_index(
            [("noticeId", 1), ("employeeId", 1)], unique=True
        )
    except Exception:
        pass
