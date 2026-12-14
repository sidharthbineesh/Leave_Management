from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import uuid4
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
    hash_password,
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
    resets_collection,
    teams_collection,
    notices_collection,
)

_last_reset_year: Optional[int] = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        balances_collection.create_index([("employeeId", 1), ("year", 1)], unique=True)
        resets_collection.create_index("year", unique=True)
        ensure_current_year_reset()
    except PyMongoError:
        # Startup check should not crash app boot if DB is temporarily unreachable
        pass
    yield


app = FastAPI(title="Leave Management API", lifespan=lifespan)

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


class AnnualResetRequest(BaseModel):
    targetYear: Optional[int] = None


class AdminUserCreateRequest(BaseModel):
    empId: str
    name: str
    email: str
    password: str
    role: Literal["employee", "manager", "admin"] = "employee"
    team: str = ""


class AdminUserUpdateRequest(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    role: Optional[Literal["employee", "manager", "admin"]] = None
    team: Optional[str] = None
    isActive: Optional[bool] = None
    password: Optional[str] = None


class TeamCreateRequest(BaseModel):
    name: str


class NoticeCreateRequest(BaseModel):
    title: str
    message: str
    isActive: bool = True


class NoticeUpdateRequest(BaseModel):
    isActive: bool


def get_current_year()->int:
    return datetime.now(timezone.utc).year


def run_annual_reset(target_year: int, actor_id: str = "SYSTEM") -> dict:
    """Idempotently close all open leave years prior to target_year and allocate target_year balances."""
    now_iso = datetime.now(timezone.utc).isoformat()
    cancelled_pending_count = 0

    # 1. Auto-cancel any leftover Pending leaves from years prior to target_year
    stale_pending = list(
        leaves_collection.find({"year": {"$lt": target_year}, "status": "Pending"})
    )
    for lv in stale_pending:
        updated_lv = leaves_collection.find_one_and_update(
            {"_id": lv["_id"], "status": "Pending"},
            {
                "$set": {
                    "status": "Cancelled",
                    "reviewedBy": actor_id,
                    "reviewedAt": now_iso,
                    "reviewComment": "Auto-cancelled during annual year-end close",
                }
            },
        )
        if updated_lv:
            cancelled_pending_count += 1
            prefix = get_leave_prefix(lv["leaveType"])
            balances_collection.update_one(
                {"employeeId": lv["employeeId"], "year": lv["year"], "isClosed": False},
                {"$inc": {f"{prefix}Pending": -lv["days"]}},
            )

    # 2. Close every open balance from prior years and record expired unused leaves
    closed_balances_count = 0
    open_prior_balances = list(
        balances_collection.find({"year": {"$lt": target_year}, "isClosed": False})
    )
    for bal in open_prior_balances:
        casual_expired = max(0, bal.get("casualEntitlement", 0) - bal.get("casualApproved", 0))
        sick_expired = max(0, bal.get("sickEntitlement", 0) - bal.get("sickApproved", 0))
        other_expired = max(0, bal.get("otherEntitlement", 0) - bal.get("otherApproved", 0))

        closed_doc = balances_collection.find_one_and_update(
            {"_id": bal["_id"], "isClosed": False},
            {
                "$set": {
                    "casualPending": 0,
                    "sickPending": 0,
                    "otherPending": 0,
                    "casualExpired": casual_expired,
                    "sickExpired": sick_expired,
                    "otherExpired": other_expired,
                    "isClosed": True,
                    "closedAt": now_iso,
                }
            },
        )
        if closed_doc:
            closed_balances_count += 1

    # 3. Create target_year allocations using current policy defaults without overwriting existing rows
    policy = get_or_create_policy()
    active_users = list(users_collection.find({"isActive": True}, {"empId": 1}))
    created_allocations_count = 0
    existing_allocations_count = 0

    for user in active_users:
        result = balances_collection.update_one(
            {"employeeId": user["empId"], "year": target_year},
            {
                "$setOnInsert": {
                    "employeeId": user["empId"],
                    "year": target_year,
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
                    "closedAt": None,
                }
            },
            upsert=True,
        )
        if result.upserted_id is not None:
            created_allocations_count += 1
        else:
            existing_allocations_count += 1

    resets_collection.update_one(
        {"year": target_year},
        {
            "$setOnInsert": {"year": target_year, "firstExecutedAt": now_iso},
            "$set": {"lastExecutedAt": now_iso, "lastActorId": actor_id},
            "$inc": {"executionCount": 1},
        },
        upsert=True,
    )

    if closed_balances_count > 0 or created_allocations_count > 0 or actor_id != "SYSTEM":
        log_audit(
            actor_id,
            "ANNUAL_RESET",
            str(target_year),
            (
                f"Closed={closed_balances_count}, CancelledPending={cancelled_pending_count}, "
                f"Created={created_allocations_count}, Existing={existing_allocations_count}"
            ),
        )

    return {
        "targetYear": target_year,
        "closedBalancesCount": closed_balances_count,
        "cancelledPendingCount": cancelled_pending_count,
        "createdAllocationsCount": created_allocations_count,
        "existingAllocationsCount": existing_allocations_count,
        "executedAt": now_iso,
        "idempotent": True,
    }


def ensure_current_year_reset() -> int:
    global _last_reset_year
    current_year = get_current_year()
    if _last_reset_year != current_year:
        run_annual_reset(current_year, actor_id="SYSTEM")
        _last_reset_year = current_year
    return current_year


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


def get_or_create_balance(emp_id:str, year:int, create_if_missing: bool = True)->dict:
    balance=balances_collection.find_one({"employeeId":emp_id, "year":year})
    if balance:
        return balance

    policy = get_or_create_policy()
    if not create_if_missing:
        return {
            "employeeId": emp_id,
            "year": year,
            "casualEntitlement": 0,
            "casualApproved": 0,
            "casualPending": 0,
            "casualExpired": 0,
            "sickEntitlement": 0,
            "sickApproved": 0,
            "sickPending": 0,
            "sickExpired": 0,
            "otherEntitlement": 0,
            "otherApproved": 0,
            "otherPending": 0,
            "otherExpired": 0,
            "isClosed": True,
            "closedAt": None,
        }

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
        "closedAt": None,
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

def serialize_user(
    user_doc: dict,
    year: int,
    include_history: bool = True,
    create_if_missing: bool = True,
) -> dict:
    bal = get_or_create_balance(
        user_doc["empId"], year, create_if_missing=create_if_missing
    )
    is_closed = bool(bal.get("isClosed", False))
    casual_available = (
        0
        if is_closed
        else bal["casualEntitlement"] - bal["casualApproved"] - bal["casualPending"]
    )
    sick_available = (
        0
        if is_closed
        else bal["sickEntitlement"] - bal["sickApproved"] - bal["sickPending"]
    )
    other_entitlement = bal.get("otherEntitlement", 0)
    other_approved = bal.get("otherApproved", 0)
    other_pending = bal.get("otherPending", 0)
    other_available = (
        0 if is_closed else other_entitlement - other_approved - other_pending
    )

    user_data = {
        "id": user_doc["empId"],
        "name": user_doc["name"],
        "email": user_doc["email"],
        "role": user_doc.get("role", "employee"),
        "team": user_doc.get("team", ""),
        "workingWeekdays": get_effective_schedule(user_doc)["workingWeekdays"],
        "year": year,
        "isClosed": is_closed,
        "closedAt": bal.get("closedAt"),
        "casualEntitlement": bal["casualEntitlement"],
        "casualApproved": bal["casualApproved"],
        "casualPending": bal["casualPending"],
        "casualExpired": bal.get("casualExpired", 0),
        "casualAvailable": max(0, casual_available),
        "sickEntitlement": bal["sickEntitlement"],
        "sickApproved": bal["sickApproved"],
        "sickPending": bal["sickPending"],
        "sickExpired": bal.get("sickExpired", 0),
        "sickAvailable": max(0, sick_available),
        "otherEntitlement": other_entitlement,
        "otherApproved": other_approved,
        "otherPending": other_pending,
        "otherExpired": bal.get("otherExpired", 0),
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
        bal_years = balances_collection.distinct(
            "year", {"employeeId": user_doc["empId"]}
        )
        leave_years = leaves_collection.distinct(
            "year", {"employeeId": user_doc["empId"]}
        )
        user_data["availableYears"] = sorted(
            {get_current_year(), *bal_years, *leave_years}, reverse=True
        )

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
    year = ensure_current_year_reset()
    return {
        "token":token,
        "user": serialize_user(user_doc,year, include_history=True),
    }

@app.get("/api/me")
def get_me(
    year: Optional[int] = Query(None),
    current_user: dict = Depends(get_current_user),
):
    current_year = ensure_current_year_reset()
    target_year = year or current_year
    return {
        "user": serialize_user(
            current_user,
            target_year,
            include_history=True,
            create_if_missing=(target_year == current_year),
        )
    }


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

    current_year = ensure_current_year_reset()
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
    ensure_current_year_reset()
    now_iso= datetime.now(timezone.utc).isoformat()
    emp_id= current_user["empId"]
    existing = leaves_collection.find_one({"leaveId": leave_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Leave request not found.")
    if existing["employeeId"] != emp_id:
        raise HTTPException(status_code=403, detail="You can only cancel your own leave.")
    if existing.get("status") != "Pending":
        raise HTTPException(status_code=400, detail="Only Pending requests can be cancelled.")

    bal = balances_collection.find_one(
        {"employeeId": emp_id, "year": existing["year"]}
    )
    if bal and bal.get("isClosed"):
        raise HTTPException(
            status_code=400,
            detail="Cannot cancel leave requests from a closed leave year.",
        )

    cancelled_leave= leaves_collection.find_one_and_update(
        {"leaveId": leave_id, "employeeId": emp_id, "status": "Pending"},
        {"$set": {"status": "Cancelled", "reviewedAt": now_iso}},
        return_document=ReturnDocument.AFTER,
    )
    if not cancelled_leave:
        raise HTTPException(status_code=400, detail="Only Pending requests can be cancelled.")
    
    prefix = get_leave_prefix(cancelled_leave["leaveType"])
    balances_collection.update_one(
        {"employeeId": emp_id, "year": cancelled_leave["year"]},
        {"$inc": {f"{prefix}Pending": -cancelled_leave["days"]}},
    )
    log_audit(
        emp_id,
        "CANCEL_LEAVE",
        leave_id,
        f"Released {cancelled_leave['days']} {prefix} pending day(s)",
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
    current_year = ensure_current_year_reset()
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
    ensure_current_year_reset()
    leave = leaves_collection.find_one({"leaveId": leave_id})
    if not leave:
        raise HTTPException(status_code=404, detail="Leave request not found.")

    bal = balances_collection.find_one(
        {"employeeId": leave["employeeId"], "year": leave["year"]}
    )
    if bal and bal.get("isClosed"):
        raise HTTPException(
            status_code=400,
            detail="Cannot review leave requests from a closed leave year.",
        )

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
    current_year = ensure_current_year_reset()
    target_year = year or current_year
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
    team_names = sorted(
        {
            *(t["name"] for t in teams_collection.find({}, {"_id": 0, "name": 1}) if t.get("name")),
            *(u["team"] for u in users if u.get("team")),
        }
    )
    return {"schedules": docs, "users": users, "teams": team_names}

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


@app.post("/api/admin/annual-reset")
def trigger_annual_reset(
    payload: Optional[AnnualResetRequest] = None,
    current_user: dict = Depends(require_roles("admin")),
):
    current_year = get_current_year()
    target_year = (payload.targetYear if payload and payload.targetYear else current_year)
    if target_year > current_year:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot run annual reset for a future year ({target_year}) before January 1.",
        )
    summary = run_annual_reset(target_year, actor_id=current_user["empId"])
    global _last_reset_year
    if target_year == current_year:
        _last_reset_year = current_year
    return summary


@app.get("/api/admin/reports/yearly")
def get_yearly_report(
    year: Optional[int] = Query(None),
    current_user: dict = Depends(require_roles("admin")),
):
    current_year = ensure_current_year_reset()

    bal_years = balances_collection.distinct("year")
    leave_years = leaves_collection.distinct("year")
    reset_years = resets_collection.distinct("year")
    available_years = sorted(
        {current_year, *bal_years, *leave_years, *reset_years}, reverse=True
    )
    selected_year = year or current_year

    # Include any users who have records in selected_year (even if inactive later) + active users
    bal_docs = {
        b["employeeId"]: b
        for b in balances_collection.find({"year": selected_year})
    }
    year_leaves = list(
        leaves_collection.find({"year": selected_year}).sort("createdAt", -1)
    )
    user_ids_in_leaves = {lv["employeeId"] for lv in year_leaves}
    users_cursor = users_collection.find(
        {
            "$or": [
                {"isActive": True},
                {"empId": {"$in": list(set(bal_docs.keys()) | user_ids_in_leaves)}},
            ]
        }
    ).sort("empId", 1)

    leave_stats_by_emp: dict[str, dict] = {}
    for lv in year_leaves:
        emp_id = lv["employeeId"]
        stats = leave_stats_by_emp.setdefault(
            emp_id,
            {
                "approvedCount": 0,
                "pendingCount": 0,
                "rejectedCount": 0,
                "cancelledCount": 0,
                "cancelledDays": 0,
            },
        )
        st = lv.get("status", "Approved")
        if st == "Approved":
            stats["approvedCount"] += 1
        elif st == "Pending":
            stats["pendingCount"] += 1
        elif st == "Rejected":
            stats["rejectedCount"] += 1
        elif st == "Cancelled":
            stats["cancelledCount"] += 1
            stats["cancelledDays"] += lv.get("days", 0)

    employees_report = []
    totals = {
        "casualEntitlement": 0,
        "casualApproved": 0,
        "casualExpired": 0,
        "sickEntitlement": 0,
        "sickApproved": 0,
        "sickExpired": 0,
        "otherEntitlement": 0,
        "otherApproved": 0,
        "otherExpired": 0,
        "cancelledCount": 0,
        "cancelledDays": 0,
    }

    for user_doc in users_cursor:
        emp_id = user_doc["empId"]
        if emp_id not in bal_docs and emp_id not in user_ids_in_leaves and selected_year != current_year:
            continue

        row = serialize_user(
            user_doc,
            selected_year,
            include_history=False,
            create_if_missing=(selected_year == current_year),
        )
        stats = leave_stats_by_emp.get(
            emp_id,
            {
                "approvedCount": 0,
                "pendingCount": 0,
                "rejectedCount": 0,
                "cancelledCount": 0,
                "cancelledDays": 0,
            },
        )
        row.update(stats)
        employees_report.append(row)

        for key in (
            "casualEntitlement",
            "casualApproved",
            "casualExpired",
            "sickEntitlement",
            "sickApproved",
            "sickExpired",
            "otherEntitlement",
            "otherApproved",
            "otherExpired",
            "cancelledCount",
            "cancelledDays",
        ):
            totals[key] += row.get(key, 0)

    reset_doc = resets_collection.find_one({"year": selected_year}, {"_id": 0})
    next_reset_doc = resets_collection.find_one({"year": selected_year + 1}, {"_id": 0})

    return {
        "year": selected_year,
        "currentYear": current_year,
        "availableYears": available_years,
        "isClosed": bool(employees_report) and all(e["isClosed"] for e in employees_report),
        "resetInfo": reset_doc,
        "nextYearResetInfo": next_reset_doc,
        "totals": totals,
        "employees": employees_report,
        "leaves": [serialize_leave(doc) for doc in year_leaves],
    }


def serialize_admin_user(user_doc: dict) -> dict:
    return {
        "id": user_doc["empId"],
        "name": user_doc["name"],
        "email": user_doc["email"],
        "role": user_doc.get("role", "employee"),
        "team": user_doc.get("team", ""),
        "isActive": bool(user_doc.get("isActive", True)),
    }


def get_all_team_names() -> list[str]:
    team_docs = [t["name"] for t in teams_collection.find({}, {"_id": 0, "name": 1}) if t.get("name")]
    user_teams = [t for t in users_collection.distinct("team") if t]
    return sorted({*team_docs, *user_teams})


@app.get("/api/admin/users")
def list_admin_users(current_user: dict = Depends(require_roles("admin"))):
    users = [
        serialize_admin_user(u)
        for u in users_collection.find({}).sort("empId", 1)
    ]
    return {"users": users, "teams": get_all_team_names()}


@app.post("/api/admin/users")
def create_admin_user(
    payload: AdminUserCreateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    emp_id = payload.empId.strip().upper()
    name = payload.name.strip()
    email = payload.email.strip().lower()
    team = payload.team.strip()

    if not emp_id or not name or not email or not payload.password:
        raise HTTPException(
            status_code=400,
            detail="Employee ID, name, email, and password are required.",
        )
    if len(payload.password) < 6:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 6 characters long.",
        )

    existing = users_collection.find_one(
        {"$or": [{"empId": emp_id}, {"email": email}]}
    )
    if existing:
        raise HTTPException(
            status_code=400,
            detail="An employee with this ID or email already exists.",
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    if team:
        teams_collection.update_one(
            {"name": team},
            {"$setOnInsert": {"name": team, "createdAt": now_iso}},
            upsert=True,
        )

    user_doc = {
        "empId": emp_id,
        "name": name,
        "email": email,
        "passwordHash": hash_password(payload.password),
        "role": payload.role,
        "team": team,
        "isActive": True,
    }
    users_collection.insert_one(user_doc)

    current_year = ensure_current_year_reset()
    get_or_create_balance(emp_id, current_year)

    log_audit(
        current_user["empId"],
        "CREATE_USER",
        emp_id,
        f"{name} ({payload.role}, team={team or 'Unassigned'})",
    )
    return {"user": serialize_admin_user(user_doc), "teams": get_all_team_names()}


@app.patch("/api/admin/users/{emp_id}")
def update_admin_user(
    emp_id: str,
    payload: AdminUserUpdateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    target = users_collection.find_one({"empId": emp_id})
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    if emp_id == current_user["empId"]:
        if payload.isActive is False:
            raise HTTPException(
                status_code=400, detail="You cannot deactivate your own admin account."
            )
        if payload.role is not None and payload.role != "admin":
            raise HTTPException(
                status_code=400, detail="You cannot remove your own admin role."
            )

    updates: dict = {}
    if payload.name is not None:
        cleaned_name = payload.name.strip()
        if not cleaned_name:
            raise HTTPException(status_code=400, detail="Name cannot be empty.")
        updates["name"] = cleaned_name

    if payload.email is not None:
        cleaned_email = payload.email.strip().lower()
        if not cleaned_email:
            raise HTTPException(status_code=400, detail="Email cannot be empty.")
        conflict = users_collection.find_one(
            {"email": cleaned_email, "empId": {"$ne": emp_id}}
        )
        if conflict:
            raise HTTPException(
                status_code=400, detail="Another user already uses that email."
            )
        updates["email"] = cleaned_email

    if payload.role is not None:
        updates["role"] = payload.role

    if payload.team is not None:
        cleaned_team = payload.team.strip()
        updates["team"] = cleaned_team
        if cleaned_team:
            teams_collection.update_one(
                {"name": cleaned_team},
                {
                    "$setOnInsert": {
                        "name": cleaned_team,
                        "createdAt": datetime.now(timezone.utc).isoformat(),
                    }
                },
                upsert=True,
            )

    if payload.isActive is not None:
        updates["isActive"] = bool(payload.isActive)

    if payload.password:
        if len(payload.password) < 6:
            raise HTTPException(
                status_code=400,
                detail="New password must be at least 6 characters long.",
            )
        updates["passwordHash"] = hash_password(payload.password)

    if not updates:
        return {"user": serialize_admin_user(target), "teams": get_all_team_names()}

    updated = users_collection.find_one_and_update(
        {"empId": emp_id},
        {"$set": updates},
        return_document=ReturnDocument.AFTER,
    )
    if updated and updated.get("isActive", True):
        get_or_create_balance(emp_id, ensure_current_year_reset())

    summary_fields = ", ".join(
        f"{k}={updates[k]}" for k in updates if k != "passwordHash"
    )
    if "passwordHash" in updates:
        summary_fields = (
            f"{summary_fields}, passwordReset=True" if summary_fields else "passwordReset=True"
        )
    log_audit(current_user["empId"], "UPDATE_USER", emp_id, summary_fields)
    return {"user": serialize_admin_user(updated), "teams": get_all_team_names()}


@app.post("/api/admin/teams")
def create_team(
    payload: TeamCreateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    team_name = payload.name.strip()
    if not team_name:
        raise HTTPException(status_code=400, detail="Team name is required.")
    if teams_collection.find_one({"name": team_name}):
        raise HTTPException(status_code=400, detail="Team already exists.")

    now_iso = datetime.now(timezone.utc).isoformat()
    teams_collection.insert_one({"name": team_name, "createdAt": now_iso})
    log_audit(current_user["empId"], "CREATE_TEAM", team_name, "Added team")
    return {"teams": get_all_team_names()}


@app.delete("/api/admin/teams/{team_name}")
def delete_team(
    team_name: str,
    current_user: dict = Depends(require_roles("admin")),
):
    cleaned = team_name.strip()
    in_use = users_collection.find_one({"team": cleaned, "isActive": True})
    if in_use:
        raise HTTPException(
            status_code=400,
            detail=f"Reassign active employees from '{cleaned}' before deleting it.",
        )
    deleted = teams_collection.find_one_and_delete({"name": cleaned})
    if not deleted:
        raise HTTPException(status_code=404, detail="Team not found.")
    log_audit(current_user["empId"], "DELETE_TEAM", cleaned, "Removed team")
    return {"teams": get_all_team_names()}


@app.get("/api/notices")
def list_active_notices(current_user: dict = Depends(get_current_user)):
    docs = list(
        notices_collection.find({"isActive": True}, {"_id": 0}).sort("createdAt", -1)
    )
    return {"notices": docs}


@app.get("/api/admin/notices")
def list_all_notices(current_user: dict = Depends(require_roles("admin"))):
    docs = list(notices_collection.find({}, {"_id": 0}).sort("createdAt", -1))
    return {"notices": docs}


@app.post("/api/admin/notices")
def create_notice(
    payload: NoticeCreateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    title = payload.title.strip()
    message = payload.message.strip()
    if not title or not message:
        raise HTTPException(
            status_code=400, detail="Notice title and message are required."
        )
    now_iso = datetime.now(timezone.utc).isoformat()
    doc = {
        "noticeId": f"NOT-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid4().hex[:4]}",
        "title": title,
        "message": message,
        "isActive": bool(payload.isActive),
        "createdBy": current_user["empId"],
        "createdAt": now_iso,
    }
    notices_collection.insert_one(doc)
    log_audit(current_user["empId"], "CREATE_NOTICE", doc["noticeId"], title)
    doc.pop("_id", None)
    return {"notice": doc}


@app.patch("/api/admin/notices/{notice_id}")
def update_notice_status(
    notice_id: str,
    payload: NoticeUpdateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    updated = notices_collection.find_one_and_update(
        {"noticeId": notice_id},
        {"$set": {"isActive": bool(payload.isActive)}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Notice not found.")
    updated.pop("_id", None)
    log_audit(
        current_user["empId"],
        "UPDATE_NOTICE",
        notice_id,
        f"isActive={updated['isActive']}",
    )
    return {"notice": updated}


@app.delete("/api/admin/notices/{notice_id}")
def delete_notice(
    notice_id: str,
    current_user: dict = Depends(require_roles("admin")),
):
    deleted = notices_collection.find_one_and_delete({"noticeId": notice_id})
    if not deleted:
        raise HTTPException(status_code=404, detail="Notice not found.")
    log_audit(
        current_user["empId"], "DELETE_NOTICE", notice_id, deleted.get("title", "")
    )
    return {"deleted": notice_id}


@app.get("/api/admin/audit-logs")
def get_audit_logs(
    action: Optional[str] = Query(None),
    actorId: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    current_user: dict = Depends(require_roles("admin")),
):
    query: dict = {}
    if action and action != "ALL":
        query["action"] = action
    if actorId and actorId != "ALL":
        query["actorId"] = actorId

    cursor = audit_collection.find(query, {"_id": 0}).sort("createdAt", -1)
    logs = list(cursor)[:limit]
    actions = sorted(a for a in audit_collection.distinct("action") if a)
    actors = sorted(a for a in audit_collection.distinct("actorId") if a)
    return {"logs": logs, "actions": actions, "actors": actors}