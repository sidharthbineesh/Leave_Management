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
