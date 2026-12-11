from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, Depends, status, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pymongo.errors import PyMongoError
from pymongo import ReturnDocument
from typing import Literal, Optional
from calendar_utils import calculate_leave_days, get_effective_schedule

from auth import (
    create_access_token,
    get_current_user,
    require_roles,
    verify_password,
)


from db import (
    holidays_collection,
    schedules_collection,
    audit_collection,
    balances_collection,
    client,
    users_collection,
    leaves_collection,
    policies_collection,
)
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
    leaveType: Literal["Casual Leave", "Sick Leave", "Other Leave"]
    startDate:str
    endDate: str
    reason:str
    otherCategory: Optional[str] = None
    includeWeekends: bool = False

class ReviewLeaveRequest(BaseModel):
    decision:Literal["Approved", "Rejected"]
    comment:Optional[str]=""

class MarkLeaveRequest(BaseModel):
    employeeId: str
    leaveType: Literal["Casual Leave", "Sick Leave", "Other Leave"]
    startDate: str
    endDate: str
    reason: str
    otherCategory: Optional[str] = None
    includeWeekends: bool = False

class HolidayCreateRequest(BaseModel):
    date: str
    name:str 

class DateExceptionItem(BaseModel):
    date:str
    isWorking:bool
    reason: Optional[str]=""

class ScheduleUpsertRequest(BaseModel):
    scope: Literal["org", "team", "employee"]
    targetId: str
    workingWeekdays:list[int]
    dateExceptions:list[DateExceptionItem]= []


class OtherCategoryItem(BaseModel):
    name: str
    isActive: bool = True


class PolicyUpdateRequest(BaseModel):
    defaultCasualEntitlement: int
    defaultSickEntitlement: int
    defaultOtherEntitlement: int
    otherCategories: list[OtherCategoryItem]


class EmployeeOtherQuotaRequest(BaseModel):
    otherEntitlement: int


def get_current_year()->int:
    return datetime.now(timezone.utc).year


def get_leave_prefix(leave_type: str) -> str:
    mapping = {
        "Casual Leave": "casual",
        "Sick Leave": "sick",
        "Other Leave": "other",
    }
    if leave_type not in mapping:
        raise HTTPException(status_code=400, detail="Invalid leave type selected.")
    return mapping[leave_type]


def get_or_create_policy() -> dict:
    policy = policies_collection.find_one({"configId": "default"}, {"_id": 0})
    if policy:
        return policy

    default_policy = {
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
    policies_collection.insert_one({**default_policy})
    return default_policy


def get_or_create_balance(emp_id:str, year:int)->dict:
    balance=balances_collection.find_one({"employeeId":emp_id, "year":year})
    if balance:
        return balance

    policy = get_or_create_policy()
    new_balance={
        "employeeId": emp_id,
        "year": year,
        "casualEntitlement": policy["defaultCasualEntitlement"],
        "casualApproved": 0,
        "casualPending": 0,
        "casualExpired": 0,
        "sickEntitlement": policy["defaultSickEntitlement"],
        "sickApproved": 0,
        "sickPending": 0,
        "sickExpired": 0,
        "otherEntitlement": policy["defaultOtherEntitlement"],
        "otherApproved": 0,
        "otherPending": 0,
        "otherExpired": 0,
        "isClosed": False,
    }

    balances_collection.insert_one(new_balance)
    return new_balance


def log_audit(actor_id:str, action:str, target_id:str, details:str):
    audit_collection.insert_one(
        {
            "actorId":actor_id,
            "action":action,
            "targetId":target_id,
            "details":details,
            "createdAt":datetime.now(timezone.utc).isoformat(),
        }
    )

def serialize_leave(doc: dict) -> dict:
    return {
        "id": doc.get("leaveId") or str(doc["_id"]),
        "year":doc.get("year"),
        "employeeId": doc["employeeId"],
        "employeeName": doc["employeeName"],
        "employeeEmail": doc["employeeEmail"],
        "leaveType": doc["leaveType"],
        "otherCategory": doc.get("otherCategory"),
        "startDate": doc["startDate"],
        "endDate": doc.get("endDate",doc["startDate"]),
        "countedDates": doc.get("countedDates", []),
        "days": doc["days"],
        "reason": doc["reason"],
        "status":doc.get("status", "Approved"),
        "reviewedBy": doc.get("reviewedBy"),
        "reviewedAt": doc.get("reviewedAt"),
        "reviewComment": doc.get("reviewComment", ""),
        "createdAt": doc.get("createdAt", ""),
    }

def serialize_user(user_doc: dict, year: int, include_history: bool = True) -> dict:
    bal = get_or_create_balance(user_doc["empId"], year)
    casual_available = (
        bal["casualEntitlement"] - bal["casualApproved"] - bal["casualPending"]
    )
    sick_available = (
        bal["sickEntitlement"] - bal["sickApproved"] - bal["sickPending"]
    )
    other_entitlement = bal.get("otherEntitlement", 0)
    other_approved = bal.get("otherApproved", 0)
    other_pending = bal.get("otherPending", 0)
    other_available = other_entitlement - other_approved - other_pending

    user_data = {
        "id": user_doc["empId"],
        "name": user_doc["name"],
        "email": user_doc["email"],
        "role": user_doc.get("role", "employee"),
        "team": user_doc.get("team", ""),
        "workingWeekdays": get_effective_schedule(user_doc)["workingWeekdays"],
        "year": year,
        "casualEntitlement": bal["casualEntitlement"],
        "casualApproved": bal["casualApproved"],
        "casualPending": bal["casualPending"],
        "casualAvailable": max(0, casual_available),
        "sickEntitlement": bal["sickEntitlement"],
        "sickApproved": bal["sickApproved"],
        "sickPending": bal["sickPending"],
        "sickAvailable": max(0, sick_available),
        "otherEntitlement": other_entitlement,
        "otherApproved": other_approved,
        "otherPending": other_pending,
        "otherAvailable": max(0, other_available),
    }

    if include_history:
        history_cursor = leaves_collection.find(
            {"employeeId": user_doc["empId"], "year": year}
        ).sort("createdAt", -1)
        all_history = [serialize_leave(doc) for doc in history_cursor]
        user_data["leaveHistory"] = [
            h for h in all_history if h["leaveType"] != "Other Leave"
        ]
        user_data["otherLeaveHistory"] = [
            h for h in all_history if h["leaveType"] == "Other Leave"
        ]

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
    user_doc=users_collection.find_one({"email":normalized_email, "isActive":True})

    if not user_doc or not verify_password(
        payload.password, user_doc["passwordHash"]
    ):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    token= create_access_token(user_doc["empId"], user_doc["role"])
    year=get_current_year()
    return {
        "token":token,
        "user": serialize_user(user_doc,year, include_history=True),
    }

@app.get("/api/me")
def get_me(current_user: dict = Depends(get_current_user)):
    year=get_current_year()
    return { "user": serialize_user(current_user,year, include_history=True)}


def create_leave_record(
    target_user: dict,
    actor_user: dict,
    leave_type: str,
    start_date: str,
    end_date: str,
    reason: str,
    auto_approve: bool,
    audit_action: str,
    include_weekends: bool = False,
    review_comment: str = "",
    other_category: Optional[str] = None,
) -> dict:
    start_date_clean = start_date.strip()
    reason_clean = reason.strip()
    if not start_date_clean:
        raise HTTPException(status_code=400, detail="Start date is required.")
    if not reason_clean:
        raise HTTPException(status_code=400, detail="Reason is required.")

    category_clean = None
    if leave_type == "Other Leave":
        category_clean = (other_category or "").strip()
        policy = get_or_create_policy()
        active_names = {
            c["name"]
            for c in policy.get("otherCategories", [])
            if c.get("isActive", True)
        }
        if category_clean not in active_names:
            raise HTTPException(
                status_code=400,
                detail="Please select a valid active Other Leave category.",
            )

    calc = calculate_leave_days(start_date, end_date, target_user, include_weekends)

    current_year = get_current_year()
    if calc["year"] != current_year:
        raise HTTPException(
            status_code=400,
            detail=f"Leave requests must be within the active calendar year ({current_year}).",
        )
    days = calc["days"]

    emp_id = target_user["empId"]
    get_or_create_balance(emp_id, current_year)

    prefix = get_leave_prefix(leave_type)
    target_field = f"{prefix}Approved" if auto_approve else f"{prefix}Pending"
    updated_balance = balances_collection.find_one_and_update(
        {
            "employeeId": emp_id,
            "year": current_year,
            "isClosed": False,
            "$expr": {
                "$lte": [
                    {
                        "$add": [
                            f"${prefix}Approved",
                            f"${prefix}Pending",
                            days,
                        ]
                    },
                    f"${prefix}Entitlement",
                ]
            },
        },
        {"$inc": {target_field: days}},
        return_document=ReturnDocument.AFTER,
    )

    if not updated_balance:
        bal = get_or_create_balance(emp_id, current_year)
        available = (
            bal.get(f"{prefix}Entitlement", 0)
            - bal.get(f"{prefix}Approved", 0)
            - bal.get(f"{prefix}Pending", 0)
        )
        raise HTTPException(
            status_code=400,
            detail=f"Only {max(0, available)} {prefix} leave(s) available for {target_user['name']}.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    status = "Approved" if auto_approve else "Pending"
    leave_doc = {
        "leaveId": f"LV-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "year": current_year,
        "employeeId": emp_id,
        "employeeName": target_user["name"],
        "employeeEmail": target_user["email"],
        "leaveType": leave_type,
        "otherCategory": category_clean,
        "startDate": start_date_clean,
        "endDate": end_date.strip(),
        "countedDates": calc["countedDates"],
        "days": days,
        "reason": reason_clean,
        "status": status,
        "reviewedBy": actor_user["empId"] if auto_approve else None,
        "reviewedAt": now_iso if auto_approve else None,
        "reviewComment": review_comment,
        "createdAt": now_iso,
    }
    leaves_collection.insert_one(leave_doc)
    log_audit(
        actor_user["empId"],
        audit_action,
        leave_doc["leaveId"],
        f"{emp_id} {leave_type} ({days}d) - {status}",
    )
    return leave_doc


@app.post("/api/leaves")
def apply_leave(
    payload: ApplyLeaveRequest, current_user: dict = Depends(get_current_user)
):
    is_admin = current_user.get("role") == "admin"
    leave_doc = create_leave_record(
        target_user=current_user,
        actor_user=current_user,
        leave_type=payload.leaveType,
        start_date=payload.startDate,
        end_date=payload.endDate,
        include_weekends=payload.includeWeekends,
        reason=payload.reason,
        auto_approve=is_admin,
        audit_action="APPLY_LEAVE",
        review_comment="Auto-approved (Admin)" if is_admin else "",
        other_category=payload.otherCategory,
    )
    return {
        "user": serialize_user(
            current_user, get_current_year(), include_history=True
        ),
        "leave": serialize_leave(leave_doc),
    }

@app.post("/api/leaves/{leave_id}/cancel")
def cancel_pending_leave(
    leave_id: str, current_user: dict= Depends(get_current_user)
):
    now_iso= datetime.now(timezone.utc).isoformat()
    emp_id= current_user["empId"]
    cancelled_leave= leaves_collection.find_one_and_update(
        {"leaveId": leave_id, "employeeId": emp_id, "status": "Pending"},
        {"$set": {"status": "Cancelled", "reviewedAt": now_iso}},
        return_document=ReturnDocument.AFTER,
    )

    if not cancelled_leave:
        existing= leaves_collection.find_one({"leaveId": leave_id})
        if not existing:
            raise HTTPException(status_code=404, detail="Leave request not found.")
        if existing["employeeId"]!=emp_id:
            raise HTTPException(status_code=403, detail="You can only cancel your own leave.")
        raise HTTPException(status_code=400, detail="Only Pending requests can be cancelled.")
    
    prefix = get_leave_prefix(cancelled_leave["leaveType"])
    balances_collection.update_one(
        {"employeeId": emp_id, "year": cancelled_leave["year"]},
        {"$inc": {f"{prefix}Pending": -cancelled_leave["days"]}},
    )
    log_audit(
        emp_id,
        "CANCEL_LEAVE",
        leave_id,f"Released {cancelled_leave["days"]} {prefix} pending day(s)",
    )

    return {
        "user": serialize_user(
            current_user, get_current_year(), include_history=True
        ),
        "leave": serialize_leave(cancelled_leave),
    }


@app.get("/api/approvals")
def get_approvals_overview(
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    current_year = get_current_year()
    is_admin = current_user["role"] == "admin"

    user_filter = (
        {"isActive": True}
        if is_admin
        else {"role": "employee", "isActive": True}
    )
    users_list = list(users_collection.find(user_filter).sort("empId", 1))

    if is_admin:
        leaves_cursor = leaves_collection.find({"year": current_year}).sort(
            "createdAt", -1
        )
    else:
        allowed_ids = [u["empId"] for u in users_list]
        leaves_cursor = leaves_collection.find(
            {"year": current_year, "employeeId": {"$in": allowed_ids}}
        ).sort("createdAt", -1)

    return {
        "year": current_year,
        "employees": [
            serialize_user(u, current_year, include_history=False)
            for u in users_list
        ],
        "leaves": [serialize_leave(doc) for doc in leaves_cursor],
    }


@app.post("/api/approvals/mark")
def mark_employee_leave(
    payload: MarkLeaveRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    target_user = users_collection.find_one(
        {"empId": payload.employeeId, "isActive": True}
    )
    if not target_user:
        raise HTTPException(status_code=404, detail="Employee not found.")

    if target_user["empId"] == current_user["empId"]:
        raise HTTPException(
            status_code=400, detail="Use your own Apply Leave form for yourself."
        )

    if current_user["role"] == "manager" and target_user.get("role") != "employee":
        raise HTTPException(
            status_code=403,
            detail="Managers can only mark leave for employees.",
        )

    leave_doc = create_leave_record(
        target_user=target_user,
        actor_user=current_user,
        leave_type=payload.leaveType,
        start_date=payload.startDate,
        end_date=payload.endDate,
        include_weekends=payload.includeWeekends,
        reason=payload.reason,
        auto_approve=True,
        audit_action="MARK_LEAVE",
        review_comment=f"Marked by {current_user['name']}",
        other_category=payload.otherCategory,
    )

    return {
        "leave": serialize_leave(leave_doc),
        "employee": serialize_user(
            target_user, leave_doc["year"], include_history=False
        ),
    }


@app.patch("/api/approvals/{leave_id}")
def review_leave(
    leave_id: str,
    payload: ReviewLeaveRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    leave = leaves_collection.find_one({"leaveId": leave_id})
    if not leave:
        raise HTTPException(status_code=404, detail="Leave request not found.")

    if leave["employeeId"] == current_user["empId"]:
        raise HTTPException(
            status_code=403, detail="You cannot approve or reject your own leave."
        )

    if current_user["role"] == "manager":
        target_user = users_collection.find_one({"empId": leave["employeeId"]})
        if not target_user or target_user.get("role") != "employee":
            raise HTTPException(
                status_code=403,
                detail="Managers can only review employee leave requests.",
            )

    now_iso = datetime.now(timezone.utc).isoformat()
    updated_leave = leaves_collection.find_one_and_update(
        {"leaveId": leave_id, "status": "Pending"},
        {
            "$set": {
                "status": payload.decision,
                "reviewedBy": current_user["empId"],
                "reviewedAt": now_iso,
                "reviewComment": (payload.comment or "").strip(),
            }
        },
        return_document=ReturnDocument.AFTER,
    )

    if not updated_leave:
        raise HTTPException(
            status_code=400, detail="This leave request has already been processed."
        )

    prefix = get_leave_prefix(updated_leave["leaveType"])
    inc_update = {f"{prefix}Pending": -updated_leave["days"]}
    if payload.decision == "Approved":
        inc_update[f"{prefix}Approved"] = updated_leave["days"]

    balances_collection.update_one(
        {"employeeId": updated_leave["employeeId"], "year": updated_leave["year"]},
        {"$inc": inc_update},
    )

    log_audit(
        current_user["empId"],
        f"REVIEW_{payload.decision.upper()}",
        leave_id,
        f"{updated_leave['employeeId']} {updated_leave['leaveType']} ({updated_leave['days']}d)",
    )

    target_user = users_collection.find_one({"empId": updated_leave["employeeId"]})
    return {
        "leave": serialize_leave(updated_leave),
        "employee": serialize_user(
            target_user, updated_leave["year"], include_history=False
        ),
    }

@app.get("/api/calendar/preview")
def preview_leave_days(
    startDate: str= Query(...),
    endDate: str= Query(...),
    includeWeekends: bool= Query(False),
    employeeId: Optional[str]= Query(None),
    current_user: dict= Depends(get_current_user),
):
    target_user=current_user
    if employeeId and current_user.get("role") in ("manager","admin"):
        found= users_collection.find_one({"empId": employeeId, "isActive": True})
        if not found:
            raise HTTPException(status_code=404, detail="Employee not found.")
        target_user=found
    return calculate_leave_days(
        startDate,endDate,target_user,include_weekends=includeWeekends
    )

@app.get("/api/calendar")
def get_organization_calendar(
    year: Optional[int] = Query(None),
    current_user: dict = Depends(get_current_user),
):
    target_year = year or get_current_year()
    holidays = list(
        holidays_collection.find({"year": target_year}, {"_id": 0}).sort("date", 1)
    )

    role = current_user.get("role", "employee")
    leave_query = {"year": target_year, "status": "Approved"}
    if role == "employee":
        leave_query["employeeId"] = current_user["empId"]
    elif role == "manager":
        emp_ids = [
            u["empId"]
            for u in users_collection.find(
                {"role": "employee", "isActive": True}, {"empId": 1}
            )
        ]
        emp_ids.append(current_user["empId"])
        leave_query["employeeId"] = {"$in": emp_ids}

    approved_leaves = list(
        leaves_collection.find(leave_query).sort("startDate", 1)
    )
    schedule = get_effective_schedule(current_user)
    return {
        "year": target_year,
        "holidays": holidays,
        "approvedLeaves": [serialize_leave(doc) for doc in approved_leaves],
        "mySchedule": schedule,
    }

@app.get("/api/admin/holidays")
def list_holidays(
    current_user: dict= Depends(require_roles("admin")),
):
    docs= list(holidays_collection.find({},{"_id":0}).sort("date",1))
    return {"holidays": docs}

@app.post("/api/admin/holidays")
def add_holiday(
    payload:HolidayCreateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    date_clean= payload.date.strip()
    name_clean= payload.name.strip()
    if not name_clean:
        raise HTTPException(status_code= 400, detail="Holiday name is required.")
    try:
        holiday_year= datetime.strptime(date_clean, "%Y-%m-%d").year
    except ValueError:
        raise HTTPException(status_code=400, detail="Date must be YYYY-MM-DD.")
    
    if holidays_collection.find_one({"date": date_clean}):
        raise HTTPException(status_code=400, detail="Holiday already exists on this date.")

    doc = {
        "holidayId": f"HOL-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "date": date_clean,
        "name": name_clean,
        "year": holiday_year,
    }
    holidays_collection.insert_one(doc)
    log_audit(current_user["empId"], "ADD_HOLIDAY", doc["holidayId"], f"{date_clean} {name_clean}")
    doc.pop("_id", None)
    return {"holiday": doc}

@app.delete("/api/admin/holidays/{holiday_id}")
def delete_holiday(
    holiday_id: str,
    current_user: dict = Depends(require_roles("admin")),
):
    deleted = holidays_collection.find_one_and_delete({"holidayId": holiday_id})
    if not deleted:
        raise HTTPException(status_code=404, detail="Holiday not found.")
    log_audit(current_user["empId"], "DELETE_HOLIDAY", holiday_id, deleted["date"])
    return {"deleted": holiday_id}

@app.get("/api/admin/schedules")
def list_schedules(
    current_user: dict = Depends(require_roles("admin")),
):
    docs = list(schedules_collection.find({}, {"_id": 0}))
    users = list(
        users_collection.find(
            {"isActive": True},
            {"_id": 0, "empId": 1, "name": 1, "team": 1, "role": 1},
        ).sort("empId", 1)
    )
    return {"schedules": docs, "users": users}

@app.put("/api/admin/schedules")
def upsert_schedule(
    payload: ScheduleUpsertRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    target_clean = payload.targetId.strip()
    if payload.scope == "org":
        target_clean = "default"
    elif not target_clean:
        raise HTTPException(status_code=400, detail="Target ID is required.")

    valid_days = sorted({d for d in payload.workingWeekdays if 0 <= d <= 6})
    if not valid_days:
        raise HTTPException(
            status_code=400, detail="Select at least one working weekday."
        )

    cleaned_exceptions = []
    for exc in payload.dateExceptions:
        date_str = exc.date.strip()
        try:
            datetime.strptime(date_str, "%Y-%m-%d")
        except ValueError:
            raise HTTPException(
                status_code=400, detail=f"Invalid exception date: {date_str}"
            )
        cleaned_exceptions.append(
            {
                "date": date_str,
                "isWorking": bool(exc.isWorking),
                "reason": (exc.reason or "").strip(),
            }
        )

    schedules_collection.update_one(
        {"scope": payload.scope, "targetId": target_clean},
        {
            "$set": {
                "scope": payload.scope,
                "targetId": target_clean,
                "workingWeekdays": valid_days,
                "dateExceptions": cleaned_exceptions,
            }
        },
        upsert=True,
    )
    log_audit(
        current_user["empId"],
        "UPDATE_SCHEDULE",
        f"{payload.scope}:{target_clean}",
        f"Weekdays={valid_days}, exceptions={len(cleaned_exceptions)}",
    )
    updated = schedules_collection.find_one(
        {"scope": payload.scope, "targetId": target_clean}, {"_id": 0}
    )
    return {"schedule": updated}


@app.get("/api/policies")
def get_leave_policy(current_user: dict = Depends(get_current_user)):
    return {"policy": get_or_create_policy()}


@app.put("/api/admin/policies")
def update_leave_policy(
    payload: PolicyUpdateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    if (
        payload.defaultCasualEntitlement < 0
        or payload.defaultSickEntitlement < 0
        or payload.defaultOtherEntitlement < 0
    ):
        raise HTTPException(
            status_code=400, detail="Entitlements cannot be negative."
        )

    cleaned_cats = []
    seen = set()
    for cat in payload.otherCategories:
        name = cat.name.strip()
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        cleaned_cats.append({"name": name, "isActive": bool(cat.isActive)})

    if not cleaned_cats:
        raise HTTPException(
            status_code=400, detail="Provide at least one Other Leave category."
        )

    policies_collection.update_one(
        {"configId": "default"},
        {
            "$set": {
                "configId": "default",
                "defaultCasualEntitlement": payload.defaultCasualEntitlement,
                "defaultSickEntitlement": payload.defaultSickEntitlement,
                "defaultOtherEntitlement": payload.defaultOtherEntitlement,
                "otherCategories": cleaned_cats,
            }
        },
        upsert=True,
    )
    log_audit(
        current_user["empId"],
        "UPDATE_POLICY",
        "default",
        f"C={payload.defaultCasualEntitlement}, S={payload.defaultSickEntitlement}, O={payload.defaultOtherEntitlement}",
    )
    return {"policy": get_or_create_policy()}


@app.patch("/api/admin/employees/{emp_id}/other-entitlement")
def set_employee_other_entitlement(
    emp_id: str,
    payload: EmployeeOtherQuotaRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    if payload.otherEntitlement < 0:
        raise HTTPException(
            status_code=400, detail="Entitlement cannot be negative."
        )

    target_user = users_collection.find_one({"empId": emp_id, "isActive": True})
    if not target_user:
        raise HTTPException(status_code=404, detail="Employee not found.")

    year = get_current_year()
    bal = get_or_create_balance(emp_id, year)
    used_or_pending = bal.get("otherApproved", 0) + bal.get("otherPending", 0)
    if payload.otherEntitlement < used_or_pending:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot set below already approved + pending days ({used_or_pending}).",
        )

    balances_collection.update_one(
        {"employeeId": emp_id, "year": year},
        {"$set": {"otherEntitlement": payload.otherEntitlement}},
    )
    log_audit(
        current_user["empId"],
        "UPDATE_OTHER_ENTITLEMENT",
        emp_id,
        f"Set {year} otherEntitlement to {payload.otherEntitlement}",
    )
    return {"employee": serialize_user(target_user, year, include_history=False)}