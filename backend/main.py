from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException,Query, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pymongo.errors import PyMongoError

from db import client, users_collection, leaves_collection
app= FastAPI(title="Leave Management API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class LoginRequest(BaseModel):
    email:str
    password:str

class ApplyLeaveRequest(BaseModel):
    employeeId:str
    leaveType:str
    startDate:str
    days:int
    reason:str

def serialize_leave(doc: dict) -> dict:
    return {
        "id": doc.get("leaveId") or str(doc["_id"]),
        "employeeId": doc["employeeId"],
        "employeeName": doc["employeeName"],
        "employeeEmail": doc["employeeEmail"],
        "leaveType": doc["leaveType"],
        "startDate": doc["startDate"],
        "days": doc["days"],
        "reason": doc["reason"],
        "createdAt": doc.get("createdAt", ""),
    }

def serialize_user(user_doc: dict, include_history: bool = True) -> dict:
    user_data = {
        "id": user_doc["empId"],
        "name": user_doc["name"],
        "email": user_doc["email"],
        "role": user_doc.get("role", "employee"),
        "sickLeaveQuota": user_doc.get("sickLeaveQuota", 0),
        "sickLeavesTaken": user_doc.get("sickLeavesTaken", 0),
        "casualLeaveQuota": user_doc.get("casualLeaveQuota", 0),
        "casualLeavesTaken": user_doc.get("casualLeavesTaken", 0),
    }

    if include_history:
        history_cursor=leaves_collection.find(
            {"employeeId":user_doc['empId']}
        ).sort("createdAt",-1)
        user_data["leaveHistory"]=[serialize_leave(doc) for doc in history_cursor]

    return user_data
    
@app.get("/api/health")
def health_check():
    try:
        client.admin.command("ping")
        return {"status":"ok","database": "connected"}
    except PyMongoError as exc:
        raise HTTPException(
            status_code=503, detail=f"MongoDB connection failed: {exc}"
        )

@app.post("/api/login")
def login(payload: LoginRequest):
    normalized_email=payload.email.strip().lower()
    user_doc=users_collection.find_one({"email":normalized_email})

    if not user_doc or user_doc.get("password")!=payload.password:
        raise HTTPException(status_code=401,detail="Invalid email or password.")
    include_history = user_doc.get("role","employee")!="admin"
    return {"user": serialize_user(user_doc, include_history=include_history)}

@app.post("/api/leaves")
def apply_leave(payload: ApplyLeaveRequest):
    employee= users_collection.find_one({"empId":payload.employeeId})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")

    if payload.days <= 0:
        raise HTTPException(
            status_code=400, detail="Please enter at least 1 leave day."
        )

    if not payload.startDate.strip():
        raise HTTPException(status_code=400, detail="Start date is required.")

    if not payload.reason.strip():
        raise HTTPException(status_code=400, detail="Reason is required.")

    if payload.leaveType == "Sick Leave":
        remaining = employee["sickLeaveQuota"] - employee["sickLeavesTaken"]
        inc_field = "sickLeavesTaken"
    elif payload.leaveType == "Casual Leave":
        remaining = employee["casualLeaveQuota"] - employee["casualLeavesTaken"]
        inc_field = "casualLeavesTaken"
    else:
        raise HTTPException(status_code=400, detail="Invalid leave type selected.")

    if payload.days > remaining:
        label = "sick" if payload.leaveType == "Sick Leave" else "casual"
        raise HTTPException(
            status_code=400, detail=f"Only {remaining} {label} leave(s) remaining."
        )

    users_collection.update_one(
        {"empId": employee["empId"]},
        {"$inc": {inc_field: payload.days}},
    )

    now = datetime.now(timezone.utc)
    leave_doc = {
        "leaveId": f"LV-{int(now.timestamp() * 1000)}",
        "employeeId": employee["empId"],
        "employeeName": employee["name"],
        "employeeEmail": employee["email"],
        "leaveType": payload.leaveType,
        "startDate": payload.startDate,
        "days": payload.days,
        "reason": payload.reason.strip(),
        "createdAt": now.isoformat(),
    }
    leaves_collection.insert_one(leave_doc)

    updated_employee = users_collection.find_one({"empId": employee["empId"]})
    return {
        "user": serialize_user(updated_employee, include_history=True),
        "leave": serialize_leave(leave_doc),
    }


@app.get("/api/admin/leaves")
def get_admin_overview(adminId: str = Query(..., min_length=1)):
    admin_user = users_collection.find_one({"empId": adminId, "role": "admin"})
    if not admin_user:
        raise HTTPException(
            status_code=403, detail="Admin privileges required to view all leaves."
        )

    employees_cursor = users_collection.find({"role": "employee"}).sort("empId", 1)
    leaves_cursor = leaves_collection.find({}).sort("createdAt", -1)

    return {
        "employees": [
            serialize_user(emp, include_history=False) for emp in employees_cursor
        ],
        "leaves": [serialize_leave(doc) for doc in leaves_cursor],
    }

