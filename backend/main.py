import base64
import os
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import uuid4
from fastapi import BackgroundTasks,FastAPI, HTTPException, Depends, status, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from pymongo.errors import PyMongoError
from pymongo import ReturnDocument
from typing import Any, Literal, Optional
from calendar_utils import calculate_leave_days, get_effective_schedule
from email_utils import send_leave_decision_email,send_notice_emails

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
    team_memberships_collection,
    notices_collection,
    notice_reads_collection,
    ensure_notice_indexes,
    ensure_team_indexes,
)

_last_reset_year: Optional[int] = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        balances_collection.create_index([("employeeId", 1), ("year", 1)], unique=True)
        resets_collection.create_index("year", unique=True)
        ensure_notice_indexes()
        ensure_team_indexes()
        ensure_legacy_teams_migrated()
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

class ChangePasswordRequest(BaseModel):
    currentPassword:str
    newPassword:str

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


class TeamCreateRequest(BaseModel):
    name: str


NOTICE_CATEGORIES = (
    "General Announcement",
    "Project Update",
    "Meeting",
    "Holiday Announcement",
    "Office Policy",
    "Important Instruction",
    "Other",
)
NOTICE_PRIORITIES = ("Normal", "Important", "Urgent")
ALLOWED_ATTACHMENT_EXTS = {
    ".pdf",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".txt",
    ".csv",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
}
MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024
NOTICE_UPLOAD_DIR = os.path.join(os.path.dirname(__file__), "uploads", "notices")


class AttachmentUpload(BaseModel):
    filename: str
    contentType: Optional[str] = "application/octet-stream"
    dataBase64: str


class NoticeCreateRequest(BaseModel):
    title: str
    message: str
    audienceType: Literal["organization", "teams"] = "organization"
    targetTeams: list[str] = []
    category: str = "General Announcement"
    priority: Literal["Normal", "Important", "Urgent"] = "Normal"
    isPublished: Optional[bool] = None
    isActive: Optional[bool] = None
    publicationDate: Optional[str] = None
    expiryDate: Optional[str] = None
    attachments: list[AttachmentUpload] = []


class NoticeUpdateRequest(BaseModel):
    title: Optional[str] = None
    message: Optional[str] = None
    audienceType: Optional[Literal["organization", "teams"]] = None
    targetTeams: Optional[list[str]] = None
    category: Optional[str] = None
    priority: Optional[Literal["Normal", "Important", "Urgent"]] = None
    isPublished: Optional[bool] = None
    isActive: Optional[bool] = None
    publicationDate: Optional[str] = None
    expiryDate: Optional[str] = None
    attachments: list[AttachmentUpload] = []
    removeAttachmentIds: list[str] = []


class NoticePublishRequest(BaseModel):
    isPublished: bool


class TeamFullCreateRequest(BaseModel):
    name: str
    description: str = ""
    projectName: str = ""
    status: Literal["Active", "Inactive"] = "Active"
    memberIds: list[str] = []


class TeamUpdateRequest(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    projectName: Optional[str] = None


class TeamStatusRequest(BaseModel):
    status: Literal["Active", "Inactive"]


class TeamMembersAddRequest(BaseModel):
    employeeIds: list[str]


class TeamTransferRequest(BaseModel):
    employeeId: str
    fromTeamId: str
    toTeamId: str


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


def log_audit(
    actor_id: str,
    action: str,
    target_id: str,
    details: str,
    previous_value: Any = None,
    new_value: Any = None,
):
    entry: dict[str, Any] = {
        "actorId": actor_id,
        "action": action,
        "targetId": target_id,
        "details": details,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    if previous_value is not None:
        entry["previousValue"] = previous_value
    if new_value is not None:
        entry["newValue"] = new_value
    audit_collection.insert_one(entry)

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

@app.post("/api/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: dict=Depends(get_current_user),
):
    if not verify_password(payload.currentPassword, current_user["passwordHash"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if len(payload.newPassword.strip())<6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long.")
    if payload.newPassword==payload.currentPassword:
        raise HTTPException(status_code=400, detail="New password must be different from current password.")
    users_collection.update_one(
        {"empId": current_user["empId"]},
        {"$set":{"passwordHash":hash_password(payload.newPassword)}},
    )
    log_audit(
        current_user["empId"],
        "CHANGE_PASSWORD",
        current_user["empId"],
        "User changed account password",
    )
    return{"message":"Password changed successfully."}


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
def review_leave_route(
    leave_id: str,
    payload: ReviewLeaveRequest,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    return review_leave(
        leave_id,
        payload,
        current_user=current_user,
        background_tasks=background_tasks,
    )



def review_leave(
    leave_id: str,
    payload: ReviewLeaveRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
    background_tasks: Optional[BackgroundTasks]= None,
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
    if background_tasks is not None:
        email_leave_doc = dict(updated_leave)
        if target_user and target_user.get("email"):
            email_leave_doc["employeeEmail"] = target_user["email"]
        background_tasks.add_task(
            send_leave_decision_email,
            email_leave_doc,
            current_user.get("name", current_user["empId"]),
        )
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
    teams_collection.insert_one(
        {
            "teamId": f"TEAM-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid4().hex[:4]}",
            "name": team_name,
            "nameLower": team_name.lower(),
            "description": "",
            "projectName": team_name,
            "status": "Active",
            "createdBy": current_user["empId"],
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
    )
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


def get_user_team_names(user: dict) -> list[str]:
    teams: list[str] = []
    emp_id = user.get("empId")
    if emp_id:
        active_memberships = list(
            team_memberships_collection.find(
                {"employeeId": emp_id, "isActive": True}, {"_id": 0, "teamId": 1}
            )
        )
        team_ids = [m["teamId"] for m in active_memberships if m.get("teamId")]
        if team_ids:
            for t in teams_collection.find(
                {"teamId": {"$in": team_ids}, "status": {"$ne": "Inactive"}},
                {"_id": 0, "name": 1},
            ):
                if t.get("name") and t["name"] not in teams:
                    teams.append(t["name"])

    raw_teams = user.get("teams")
    if isinstance(raw_teams, list):
        for t in raw_teams:
            if isinstance(t, str) and t.strip() and t.strip() not in teams:
                teams.append(t.strip())
    single_team = user.get("team")
    if isinstance(single_team, str) and single_team.strip() and single_team.strip() not in teams:
        teams.append(single_team.strip())
    return teams


def normalize_iso_boundary(raw_date: Optional[str], end_of_day: bool = False) -> Optional[str]:
    if raw_date is None:
        return None
    cleaned = raw_date.strip()
    if not cleaned:
        return None
    if len(cleaned) == 10 and re.match(r"^\d{4}-\d{2}-\d{2}$", cleaned):
        return f"{cleaned}T23:59:59+00:00" if end_of_day else f"{cleaned}T00:00:00+00:00"
    return cleaned


def is_notice_published(notice: dict) -> bool:
    if "isPublished" in notice:
        return bool(notice["isPublished"])
    return bool(notice.get("isActive", False))


def is_notice_visible_to_user(notice: dict, user: dict, now_iso: str) -> bool:
    if not is_notice_published(notice):
        return False
    pub_date = notice.get("publicationDate") or notice.get("createdAt")
    if pub_date and pub_date > now_iso:
        return False
    exp_date = notice.get("expiryDate")
    if exp_date and exp_date < now_iso:
        return False

    if user.get("role") == "admin":
        return True

    audience = notice.get("audienceType", "organization")
    if audience == "organization":
        return True

    user_teams = set(get_user_team_names(user))
    target_teams = set(notice.get("targetTeams") or [])
    return bool(user_teams & target_teams)


def get_targeted_employees(notice: dict) -> list[dict]:
    if notice.get("audienceType", "organization") == "organization":
        return list(
            users_collection.find(
                {"isActive": True},
                {"_id": 0, "empId": 1, "name": 1, "email": 1, "team": 1, "role": 1},
            )
        )

    target_teams = notice.get("targetTeams") or []
    if not target_teams:
        return []

    target_lower = [t.lower() for t in target_teams]
    team_docs = list(
        teams_collection.find(
            {
                "$or": [{"name": {"$in": target_teams}}, {"nameLower": {"$in": target_lower}}],
                "status": {"$ne": "Inactive"},
            },
            {"_id": 0, "teamId": 1},
        )
    )
    team_ids = [t["teamId"] for t in team_docs if t.get("teamId")]
    member_emp_ids = (
        team_memberships_collection.distinct(
            "employeeId", {"teamId": {"$in": team_ids}, "isActive": True}
        )
        if team_ids
        else []
    )

    return list(
        users_collection.find(
            {
                "isActive": True,
                "$or": [
                    {"team": {"$in": target_teams}},
                    {"teams": {"$in": target_teams}},
                    {"empId": {"$in": member_emp_ids}},
                ],
            },
            {"_id": 0, "empId": 1, "name": 1, "email": 1, "team": 1, "role": 1},
        )
    )


def save_notice_attachments(uploads: list[AttachmentUpload]) -> list[dict]:
    if not uploads:
        return []
    os.makedirs(NOTICE_UPLOAD_DIR, exist_ok=True)
    saved: list[dict] = []
    for item in uploads:
        safe_name = os.path.basename(item.filename or "").strip()
        if not safe_name:
            raise HTTPException(status_code=400, detail="Attachment filename is required.")
        _, ext = os.path.splitext(safe_name)
        if ext.lower() not in ALLOWED_ATTACHMENT_EXTS:
            raise HTTPException(
                status_code=400,
                detail=f"Attachment type '{ext or 'unknown'}' is not allowed.",
            )
        raw_b64 = item.dataBase64.strip()
        if "," in raw_b64 and raw_b64.startswith("data:"):
            raw_b64 = raw_b64.split(",", 1)[1]
        try:
            content = base64.b64decode(raw_b64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid attachment encoding.") from exc
        if len(content) > MAX_ATTACHMENT_BYTES:
            raise HTTPException(
                status_code=400,
                detail=f"Attachment '{safe_name}' exceeds 5 MB limit.",
            )
        att_id = f"ATT-{uuid4().hex[:10]}"
        stored_name = f"{att_id}_{re.sub(r'[^A-Za-z0-9._-]', '_', safe_name)}"
        full_path = os.path.join(NOTICE_UPLOAD_DIR, stored_name)
        with open(full_path, "wb") as f:
            f.write(content)
        saved.append(
            {
                "attachmentId": att_id,
                "filename": safe_name,
                "contentType": item.contentType or "application/octet-stream",
                "sizeBytes": len(content),
                "storedName": stored_name,
            }
        )
    return saved


def delete_attachment_files(attachments: list[dict]) -> None:
    for att in attachments or []:
        stored_name = att.get("storedName")
        if stored_name:
            path = os.path.join(NOTICE_UPLOAD_DIR, stored_name)
            try:
                if os.path.isfile(path):
                    os.remove(path)
            except OSError:
                pass


def resolve_creator_names(notices: list[dict]) -> dict[str, str]:
    missing_ids = sorted(
        {
            n["createdBy"]
            for n in notices
            if n.get("createdBy") and not n.get("createdByName")
        }
    )
    if not missing_ids:
        return {}
    return {
        u["empId"]: u["name"]
        for u in users_collection.find(
            {"empId": {"$in": missing_ids}}, {"_id": 0, "empId": 1, "name": 1}
        )
        if u.get("empId") and u.get("name")
    }


def serialize_notice_for_client(
    notice: dict,
    read_doc: Optional[dict] = None,
    targeted_count: Optional[int] = None,
    read_count: Optional[int] = None,
    creator_name: Optional[str] = None,
) -> dict:
    pub_flag = is_notice_published(notice)
    attachments = [
        {
            "attachmentId": att["attachmentId"],
            "filename": att["filename"],
            "contentType": att.get("contentType", "application/octet-stream"),
            "sizeBytes": att.get("sizeBytes", 0),
        }
        for att in (notice.get("attachments") or [])
    ]
    result = {
        "noticeId": notice["noticeId"],
        "title": notice["title"],
        "message": notice["message"],
        "audienceType": notice.get("audienceType", "organization"),
        "targetTeams": notice.get("targetTeams", []),
        "category": notice.get("category", "General Announcement"),
        "priority": notice.get("priority", "Normal"),
        "isPublished": pub_flag,
        "isActive": pub_flag,
        "publicationDate": notice.get("publicationDate") or notice.get("createdAt"),
        "expiryDate": notice.get("expiryDate"),
        "attachments": attachments,
        "createdBy": notice.get("createdBy"),
        "createdByName": notice.get("createdByName") or creator_name or notice.get("createdBy"),
        "createdByRole": notice.get("createdByRole", "admin"),
        "createdAt": notice.get("createdAt"),
        "updatedAt": notice.get("updatedAt") or notice.get("createdAt"),
        "history": notice.get("history", []),
    }
    if read_doc is not None:
        result["isRead"] = bool(read_doc.get("isRead", False))
        result["firstReadAt"] = read_doc.get("firstReadAt")
    else:
        result["isRead"] = False
        result["firstReadAt"] = None
    if targeted_count is not None:
        result["targetedCount"] = targeted_count
    if read_count is not None:
        result["readCount"] = read_count
    return result


def maybe_send_notice_emails(notice:dict,background_tasks: Optional[BackgroundTasks])->None:
    if background_tasks is None or not is_notice_published(notice):
        return
    if notice.get("priority", "Normal") not in ("Important","Urgent"):
        return
    recipients=[
        u["email"]
        for u in get_targeted_employees(notice) if u.get("email")
    ]
    if recipients:
        background_tasks.add_task(send_notice_emails,recipients, notice)


def assert_can_manage_notice(notice: dict, current_user: dict) -> None:
    if current_user.get("role") == "admin":
        return
    if notice.get("createdBy") != current_user.get("empId"):
        raise HTTPException(
            status_code=403,
            detail="Managers can only edit, publish, or delete notices they created.",
        )


def validate_notice_fields(
    title: str,
    message: str,
    audience_type: str,
    target_teams: list[str],
    category: str,
    priority: str,
) -> tuple[str, str, list[str], str]:
    cleaned_title = title.strip()
    cleaned_message = message.strip()
    if not cleaned_title or not cleaned_message:
        raise HTTPException(
            status_code=400, detail="Notice title and description are required."
        )
    if category not in NOTICE_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid notice category '{category}'.")
    if priority not in NOTICE_PRIORITIES:
        raise HTTPException(status_code=400, detail=f"Invalid notice priority '{priority}'.")
    cleaned_teams = sorted({t.strip() for t in target_teams if t and t.strip()})
    if audience_type == "teams" and not cleaned_teams:
        raise HTTPException(
            status_code=400, detail="Select at least one team for team-specific notices."
        )
    if audience_type == "organization":
        cleaned_teams = []
    return cleaned_title, cleaned_message, cleaned_teams, category


@app.get("/api/notices")
def list_active_notices(
    q: Optional[str] = None,
    category: Optional[str] = None,
    priority: Optional[str] = None,
    fromDate: Optional[str] = None,
    toDate: Optional[str] = None,
    unreadOnly: bool = False,
    current_user: dict = Depends(get_current_user),
):
    now_iso = datetime.now(timezone.utc).isoformat()
    docs = list(notices_collection.find({}, {"_id": 0}).sort("createdAt", -1))
    visible = [d for d in docs if is_notice_visible_to_user(d, current_user, now_iso)]
    creator_names = resolve_creator_names(visible)

    notice_ids = [d["noticeId"] for d in visible]
    reads_map = {
        r["noticeId"]: r
        for r in notice_reads_collection.find(
            {"employeeId": current_user["empId"], "noticeId": {"$in": notice_ids}},
            {"_id": 0},
        )
    }

    unread_count = sum(1 for d in visible if not reads_map.get(d["noticeId"], {}).get("isRead"))

    search_lower = q.strip().lower() if q else ""
    from_iso = normalize_iso_boundary(fromDate, end_of_day=False)
    to_iso = normalize_iso_boundary(toDate, end_of_day=True)

    filtered: list[dict] = []
    for d in visible:
        read_doc = reads_map.get(d["noticeId"])
        if unreadOnly and read_doc and read_doc.get("isRead"):
            continue
        if category and category != "ALL" and d.get("category", "General Announcement") != category:
            continue
        if priority and priority != "ALL" and d.get("priority", "Normal") != priority:
            continue
        pub_date = d.get("publicationDate") or d.get("createdAt") or ""
        if from_iso and pub_date < from_iso:
            continue
        if to_iso and pub_date > to_iso:
            continue
        if search_lower:
            haystack = f"{d.get('title', '')} {d.get('message', '')}".lower()
            if search_lower not in haystack:
                continue
        filtered.append(
            serialize_notice_for_client(
                d,
                read_doc=read_doc,
                creator_name=creator_names.get(d.get("createdBy")),
            )
        )

    filtered.sort(
        key=lambda n: n.get("publicationDate") or n.get("createdAt") or "",
        reverse=True,
    )
    return {
        "notices": filtered,
        "unreadCount": unread_count,
        "categories": list(NOTICE_CATEGORIES),
        "priorities": list(NOTICE_PRIORITIES),
    }


@app.get("/api/notices/{notice_id}")
def get_notice_detail(
    notice_id: str,
    current_user: dict = Depends(get_current_user),
):
    doc = notices_collection.find_one({"noticeId": notice_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Notice not found.")
    now_iso = datetime.now(timezone.utc).isoformat()
    can_manage = current_user.get("role") == "admin" or (
        current_user.get("role") == "manager" and doc.get("createdBy") == current_user.get("empId")
    )
    if not can_manage and not is_notice_visible_to_user(doc, current_user, now_iso):
        raise HTTPException(status_code=403, detail="You do not have access to this notice.")
    read_doc = notice_reads_collection.find_one(
        {"noticeId": notice_id, "employeeId": current_user["empId"]},
        {"_id": 0},
    )
    creator_names = resolve_creator_names([doc])
    return {
        "notice": serialize_notice_for_client(
            doc,
            read_doc=read_doc,
            creator_name=creator_names.get(doc.get("createdBy")),
        )
    }


@app.post("/api/notices/{notice_id}/read")
def mark_notice_read(
    notice_id: str,
    current_user: dict = Depends(get_current_user),
):
    doc = notices_collection.find_one({"noticeId": notice_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Notice not found.")
    now_iso = datetime.now(timezone.utc).isoformat()
    if current_user.get("role") != "admin" and not is_notice_visible_to_user(doc, current_user, now_iso):
        raise HTTPException(status_code=403, detail="You do not have access to this notice.")

    updated_read = notice_reads_collection.find_one_and_update(
        {"noticeId": notice_id, "employeeId": current_user["empId"]},
        {
            "$set": {"isRead": True},
            "$setOnInsert": {
                "noticeId": notice_id,
                "employeeId": current_user["empId"],
                "firstReadAt": now_iso,
            },
        },
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    if updated_read:
        updated_read.pop("_id", None)
    return {
        "noticeId": notice_id,
        "isRead": True,
        "firstReadAt": updated_read.get("firstReadAt") if updated_read else now_iso,
    }


@app.get("/api/notices/{notice_id}/attachments/{attachment_id}")
def download_notice_attachment(
    notice_id: str,
    attachment_id: str,
    current_user: dict = Depends(get_current_user),
):
    doc = notices_collection.find_one({"noticeId": notice_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Notice not found.")
    now_iso = datetime.now(timezone.utc).isoformat()
    can_manage = current_user.get("role") == "admin" or (
        current_user.get("role") == "manager" and doc.get("createdBy") == current_user.get("empId")
    )
    if not can_manage and not is_notice_visible_to_user(doc, current_user, now_iso):
        raise HTTPException(status_code=403, detail="You do not have access to this attachment.")

    att = next(
        (a for a in (doc.get("attachments") or []) if a.get("attachmentId") == attachment_id),
        None,
    )
    if not att or not att.get("storedName"):
        raise HTTPException(status_code=404, detail="Attachment not found.")
    full_path = os.path.join(NOTICE_UPLOAD_DIR, att["storedName"])
    if not os.path.isfile(full_path):
        raise HTTPException(status_code=404, detail="Attachment file missing on server.")
    return FileResponse(
        path=full_path,
        media_type=att.get("contentType", "application/octet-stream"),
        filename=att.get("filename", "attachment"),
    )


@app.get("/api/manage/notices")
def list_managed_notices(
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    query: dict = {}
    if current_user.get("role") == "manager":
        query["createdBy"] = current_user["empId"]
    docs = list(notices_collection.find(query, {"_id": 0}).sort("createdAt", -1))
    creator_names = resolve_creator_names(docs)

    result = []
    for d in docs:
        targeted = get_targeted_employees(d)
        targeted_ids = {u["empId"] for u in targeted}
        read_count = notice_reads_collection.count_documents(
            {
                "noticeId": d["noticeId"],
                "employeeId": {"$in": list(targeted_ids)},
                "isRead": True,
            }
        ) if targeted_ids else 0
        result.append(
            serialize_notice_for_client(
                d,
                targeted_count=len(targeted_ids),
                read_count=read_count,
                creator_name=creator_names.get(d.get("createdBy")),
            )
        )
    return {
        "notices": result,
        "teams": get_all_team_names(),
        "categories": list(NOTICE_CATEGORIES),
        "priorities": list(NOTICE_PRIORITIES),
    }


@app.post("/api/manage/notices")
def create_managed_notice_route(
    payload: NoticeCreateRequest,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    return create_managed_notice(
        payload=payload,
        current_user=current_user,
        background_tasks=background_tasks,
    )


def create_managed_notice(
    payload: NoticeCreateRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
    background_tasks: Optional[BackgroundTasks]= None,
):
    title, message, target_teams, category = validate_notice_fields(
        payload.title,
        payload.message,
        payload.audienceType,
        payload.targetTeams,
        payload.category,
        payload.priority,
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    pub_flag = (
        payload.isPublished
        if payload.isPublished is not None
        else (payload.isActive if payload.isActive is not None else True)
    )
    pub_date = normalize_iso_boundary(payload.publicationDate, end_of_day=False) or now_iso
    exp_date = normalize_iso_boundary(payload.expiryDate, end_of_day=True)
    if exp_date and exp_date < pub_date:
        raise HTTPException(
            status_code=400, detail="Expiry date cannot be earlier than publication date."
        )

    saved_attachments = save_notice_attachments(payload.attachments)
    notice_id = f"NOT-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid4().hex[:4]}"
    doc = {
        "noticeId": notice_id,
        "title": title,
        "message": message,
        "audienceType": payload.audienceType,
        "targetTeams": target_teams,
        "category": category,
        "priority": payload.priority,
        "isPublished": bool(pub_flag),
        "isActive": bool(pub_flag),
        "publicationDate": pub_date,
        "expiryDate": exp_date,
        "attachments": saved_attachments,
        "createdBy": current_user["empId"],
        "createdByName": current_user.get("name", current_user["empId"]),
        "createdByRole": current_user.get("role", "manager"),
        "createdAt": now_iso,
        "updatedAt": now_iso,
        "history": [
            {
                "action": "PUBLISHED" if pub_flag else "CREATED_DRAFT",
                "actorId": current_user["empId"],
                "timestamp": now_iso,
                "details": f"audience={payload.audienceType}, priority={payload.priority}",
            }
        ],
    }
    notices_collection.insert_one(doc)
    notice_snapshot = {
        "title": title,
        "audienceType": payload.audienceType,
        "targetTeams": target_teams,
        "category": category,
        "priority": payload.priority,
        "isPublished": bool(pub_flag),
        "publicationDate": pub_date,
        "expiryDate": exp_date,
    }
    log_audit(
        current_user["empId"],
        "CREATE_NOTICE",
        notice_id,
        f"{title} (audience={payload.audienceType}, priority={payload.priority})",
        previous_value=None,
        new_value=notice_snapshot,
    )
    if pub_flag:
        log_audit(
            current_user["empId"],
            "PUBLISH_NOTICE",
            notice_id,
            title,
            previous_value={"isPublished": False},
            new_value={"isPublished": True},
        )
        maybe_send_notice_emails(doc,background_tasks)

    doc.pop("_id", None)
    targeted_count = len(get_targeted_employees(doc))
    return {"notice": serialize_notice_for_client(doc, targeted_count=targeted_count, read_count=0)}


@app.put("/api/manage/notices/{notice_id}")
def update_managed_notice_route(
    notice_id: str,
    payload: NoticeUpdateRequest,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    return update_managed_notice(
        notice_id=notice_id,
        payload=payload,
        current_user=current_user,
        background_tasks=background_tasks,
    )


def update_managed_notice(
    notice_id: str,
    payload: NoticeUpdateRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
    background_tasks: Optional[BackgroundTasks]= None,
):
    existing = notices_collection.find_one({"noticeId": notice_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Notice not found.")
    assert_can_manage_notice(existing, current_user)

    new_title = payload.title if payload.title is not None else existing["title"]
    new_message = payload.message if payload.message is not None else existing["message"]
    new_audience = payload.audienceType if payload.audienceType is not None else existing.get("audienceType", "organization")
    new_teams = payload.targetTeams if payload.targetTeams is not None else existing.get("targetTeams", [])
    new_category = payload.category if payload.category is not None else existing.get("category", "General Announcement")
    new_priority = payload.priority if payload.priority is not None else existing.get("priority", "Normal")

    title, message, target_teams, category = validate_notice_fields(
        new_title, new_message, new_audience, new_teams, new_category, new_priority
    )

    was_published = is_notice_published(existing)
    if payload.isPublished is not None:
        pub_flag = bool(payload.isPublished)
    elif payload.isActive is not None:
        pub_flag = bool(payload.isActive)
    else:
        pub_flag = was_published

    pub_date = (
        normalize_iso_boundary(payload.publicationDate, end_of_day=False)
        if payload.publicationDate is not None
        else (existing.get("publicationDate") or existing.get("createdAt"))
    )
    exp_date = (
        normalize_iso_boundary(payload.expiryDate, end_of_day=True)
        if payload.expiryDate is not None
        else existing.get("expiryDate")
    )
    if exp_date and pub_date and exp_date < pub_date:
        raise HTTPException(
            status_code=400, detail="Expiry date cannot be earlier than publication date."
        )

    current_atts = list(existing.get("attachments") or [])
    remove_ids = set(payload.removeAttachmentIds or [])
    removed_atts = [a for a in current_atts if a.get("attachmentId") in remove_ids]
    kept_atts = [a for a in current_atts if a.get("attachmentId") not in remove_ids]
    added_atts = save_notice_attachments(payload.attachments)
    final_atts = kept_atts + added_atts

    now_iso = datetime.now(timezone.utc).isoformat()
    history = list(existing.get("history") or [])
    history.append(
        {
            "action": "UPDATED",
            "actorId": current_user["empId"],
            "timestamp": now_iso,
            "details": f"audience={new_audience}, priority={new_priority}, published={pub_flag}",
        }
    )

    updated = notices_collection.find_one_and_update(
        {"noticeId": notice_id},
        {
            "$set": {
                "title": title,
                "message": message,
                "audienceType": new_audience,
                "targetTeams": target_teams,
                "category": category,
                "priority": new_priority,
                "isPublished": pub_flag,
                "isActive": pub_flag,
                "publicationDate": pub_date,
                "expiryDate": exp_date,
                "attachments": final_atts,
                "updatedAt": now_iso,
                "history": history,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Notice not found.")
    delete_attachment_files(removed_atts)
    updated.pop("_id", None)

    prev_notice_snapshot = {
        "title": existing.get("title"),
        "category": existing.get("category"),
        "priority": existing.get("priority"),
        "audienceType": existing.get("audienceType"),
        "targetTeams": existing.get("targetTeams", []),
        "isPublished": was_published,
        "expiryDate": existing.get("expiryDate"),
    }
    new_notice_snapshot = {
        "title": title,
        "category": category,
        "priority": new_priority,
        "audienceType": new_audience,
        "targetTeams": target_teams,
        "isPublished": pub_flag,
        "expiryDate": exp_date,
    }
    log_audit(
        current_user["empId"],
        "UPDATE_NOTICE",
        notice_id,
        title,
        previous_value=prev_notice_snapshot,
        new_value=new_notice_snapshot,
    )
    if existing.get("audienceType") != new_audience or existing.get("targetTeams", []) != target_teams:
        log_audit(
            current_user["empId"],
            "UPDATE_NOTICE_AUDIENCE",
            notice_id,
            f"{new_audience}: {','.join(target_teams) or 'ALL'}",
            previous_value={
                "audienceType": existing.get("audienceType", "organization"),
                "targetTeams": existing.get("targetTeams", []),
            },
            new_value={"audienceType": new_audience, "targetTeams": target_teams},
        )
    if existing.get("expiryDate") != exp_date:
        log_audit(
            current_user["empId"],
            "UPDATE_NOTICE_EXPIRY",
            notice_id,
            exp_date or "NONE",
            previous_value={"expiryDate": existing.get("expiryDate")},
            new_value={"expiryDate": exp_date},
        )
    if not was_published and pub_flag:
        log_audit(
            current_user["empId"],
            "PUBLISH_NOTICE",
            notice_id,
            title,
            previous_value={"isPublished": False},
            new_value={"isPublished": True},
        )
        maybe_send_notice_emails(updated,background_tasks)
    elif was_published and not pub_flag:
        log_audit(
            current_user["empId"],
            "UNPUBLISH_NOTICE",
            notice_id,
            title,
            previous_value={"isPublished": True},
            new_value={"isPublished": False},
        )

    targeted_ids = {u["empId"] for u in get_targeted_employees(updated)}
    read_count = notice_reads_collection.count_documents(
        {"noticeId": notice_id, "employeeId": {"$in": list(targeted_ids)}, "isRead": True}
    ) if targeted_ids else 0
    return {
        "notice": serialize_notice_for_client(
            updated, targeted_count=len(targeted_ids), read_count=read_count
        )
    }


@app.patch("/api/manage/notices/{notice_id}/publish")
def toggle_publish_notice_route(
    notice_id: str,
    payload: NoticePublishRequest,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    return toggle_publish_notice(
        notice_id=notice_id,
        payload=payload,
        current_user=current_user,
        background_tasks=background_tasks,
    )


def toggle_publish_notice(
    notice_id: str,
    payload: NoticePublishRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
    background_tasks: Optional[BackgroundTasks]=None,
):
    existing = notices_collection.find_one({"noticeId": notice_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Notice not found.")
    assert_can_manage_notice(existing, current_user)

    now_iso = datetime.now(timezone.utc).isoformat()
    pub_flag = bool(payload.isPublished)
    was_published = is_notice_published(existing)
    history = list(existing.get("history") or [])
    history.append(
        {
            "action": "PUBLISHED" if pub_flag else "UNPUBLISHED",
            "actorId": current_user["empId"],
            "timestamp": now_iso,
            "details": f"isPublished={pub_flag}",
        }
    )
    updated = notices_collection.find_one_and_update(
        {"noticeId": notice_id},
        {
            "$set": {
                "isPublished": pub_flag,
                "isActive": pub_flag,
                "updatedAt": now_iso,
                "history": history,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Notice not found.")
    updated.pop("_id", None)
    log_audit(
        current_user["empId"],
        "PUBLISH_NOTICE" if pub_flag else "UNPUBLISH_NOTICE",
        notice_id,
        updated.get("title", ""),
        previous_value={"isPublished": was_published},
        new_value={"isPublished": pub_flag},
    )
    if not was_published and pub_flag:
        maybe_send_notice_emails(updated,background_tasks)

    targeted_ids = {u["empId"] for u in get_targeted_employees(updated)}
    read_count = notice_reads_collection.count_documents(
        {"noticeId": notice_id, "employeeId": {"$in": list(targeted_ids)}, "isRead": True}
    ) if targeted_ids else 0
    return {
        "notice": serialize_notice_for_client(
            updated, targeted_count=len(targeted_ids), read_count=read_count
        )
    }


@app.delete("/api/manage/notices/{notice_id}")
def delete_managed_notice(
    notice_id: str,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    existing = notices_collection.find_one({"noticeId": notice_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Notice not found.")
    assert_can_manage_notice(existing, current_user)

    notices_collection.delete_one({"noticeId": notice_id})
    notice_reads_collection.delete_many({"noticeId": notice_id})
    delete_attachment_files(existing.get("attachments") or [])
    log_audit(
        current_user["empId"],
        "DELETE_NOTICE",
        notice_id,
        existing.get("title", ""),
        previous_value={
            "title": existing.get("title"),
            "audienceType": existing.get("audienceType", "organization"),
            "targetTeams": existing.get("targetTeams", []),
            "isPublished": is_notice_published(existing),
        },
        new_value=None,
    )
    return {"deleted": notice_id}


@app.get("/api/manage/notices/{notice_id}/reads")
def get_notice_read_stats(
    notice_id: str,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    doc = notices_collection.find_one({"noticeId": notice_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Notice not found.")
    assert_can_manage_notice(doc, current_user)

    targeted = get_targeted_employees(doc)
    reads = {
        r["employeeId"]: r.get("firstReadAt")
        for r in notice_reads_collection.find(
            {"noticeId": notice_id, "isRead": True}, {"_id": 0}
        )
    }
    readers = []
    unread_users = []
    for u in targeted:
        emp_id = u["empId"]
        entry = {"empId": emp_id, "name": u.get("name", emp_id), "team": u.get("team", "")}
        if emp_id in reads:
            entry["firstReadAt"] = reads[emp_id]
            readers.append(entry)
        else:
            unread_users.append(entry)

    return {
        "noticeId": notice_id,
        "targetedCount": len(targeted),
        "readCount": len(readers),
        "unreadCount": len(unread_users),
        "readers": readers,
        "unreadUsers": unread_users,
    }


# Legacy admin notice aliases kept for compatibility
def create_notice(
    payload: NoticeCreateRequest,
    current_user: dict,
):
    return create_managed_notice(payload, current_user)


def update_notice_status(
    notice_id: str,
    payload: NoticeUpdateRequest,
    current_user: dict,
):
    return update_managed_notice(notice_id, payload, current_user)


def delete_notice(
    notice_id: str,
    current_user: dict,
):
    return delete_managed_notice(notice_id, current_user)


@app.get("/api/admin/notices")
def list_all_notices(current_user: dict = Depends(require_roles("admin"))):
    return list_managed_notices(current_user)


@app.post("/api/admin/notices")
def create_notice_legacy(
    payload: NoticeCreateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    return create_managed_notice(payload, current_user)


@app.patch("/api/admin/notices/{notice_id}")
def update_notice_status_legacy(
    notice_id: str,
    payload: NoticeUpdateRequest,
    current_user: dict = Depends(require_roles("admin")),
):
    return update_managed_notice(notice_id, payload, current_user)


@app.delete("/api/admin/notices/{notice_id}")
def delete_notice_legacy(
    notice_id: str,
    current_user: dict = Depends(require_roles("admin")),
):
    return delete_managed_notice(notice_id, current_user)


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


# ---------------------------------------------------------------------------
# Module 3: Team and Project Management & Dashboard Summaries
# ---------------------------------------------------------------------------


def ensure_legacy_teams_migrated() -> None:
    """Ensure legacy teams have teamId, nameLower, status, and initial memberships."""
    now_iso = datetime.now(timezone.utc).isoformat()
    for t in list(teams_collection.find({})):
        updates: dict = {}
        name = (t.get("name") or "").strip()
        if not name:
            continue
        if not t.get("teamId"):
            updates["teamId"] = f"TEAM-{uuid4().hex[:8]}"
        if not t.get("nameLower"):
            updates["nameLower"] = name.lower()
        if not t.get("status"):
            updates["status"] = "Active"
        if "projectName" not in t:
            updates["projectName"] = name
        if "description" not in t:
            updates["description"] = ""
        if updates:
            updates["updatedAt"] = now_iso
            teams_collection.update_one({"_id": t["_id"]}, {"$set": updates})

    teams_by_name = {
        t["name"]: t["teamId"]
        for t in teams_collection.find({}, {"_id": 0, "name": 1, "teamId": 1})
        if t.get("name") and t.get("teamId")
    }
    for u in users_collection.find({"isActive": True}, {"_id": 0, "empId": 1, "team": 1}):
        t_name = (u.get("team") or "").strip()
        t_id = teams_by_name.get(t_name)
        if t_id and u.get("empId"):
            already_recorded = team_memberships_collection.find_one(
                {"teamId": t_id, "employeeId": u["empId"]}
            )
            if not already_recorded:
                team_memberships_collection.insert_one(
                    {
                        "membershipId": f"MEM-{uuid4().hex[:10]}",
                        "teamId": t_id,
                        "employeeId": u["empId"],
                        "isActive": True,
                        "assignedBy": "SYSTEM",
                        "assignedAt": now_iso,
                        "removedBy": None,
                        "removedAt": None,
                    }
                )


def serialize_team_doc(team_doc: dict, member_count: Optional[int] = None) -> dict:
    return {
        "teamId": team_doc.get("teamId") or team_doc.get("name"),
        "name": team_doc.get("name", ""),
        "description": team_doc.get("description", ""),
        "projectName": team_doc.get("projectName", ""),
        "status": team_doc.get("status", "Active"),
        "createdBy": team_doc.get("createdBy", "SYSTEM"),
        "createdAt": team_doc.get("createdAt"),
        "updatedAt": team_doc.get("updatedAt") or team_doc.get("createdAt"),
        "memberCount": member_count if member_count is not None else 0,
    }


def add_team_members_internal(
    team_id: str, employee_ids: list[str], actor_id: str, team_name: str
) -> list[str]:
    now_iso = datetime.now(timezone.utc).isoformat()
    added: list[str] = []
    for raw_id in employee_ids:
        emp_id = raw_id.strip().upper()
        if not emp_id:
            continue
        user_doc = users_collection.find_one({"empId": emp_id, "isActive": True})
        if not user_doc:
            raise HTTPException(
                status_code=404, detail=f"Active employee '{emp_id}' not found."
            )
        existing = team_memberships_collection.find_one(
            {"teamId": team_id, "employeeId": emp_id, "isActive": True}
        )
        if existing:
            continue
        team_memberships_collection.insert_one(
            {
                "membershipId": f"MEM-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid4().hex[:4]}",
                "teamId": team_id,
                "employeeId": emp_id,
                "isActive": True,
                "assignedBy": actor_id,
                "assignedAt": now_iso,
                "removedBy": None,
                "removedAt": None,
            }
        )
        added.append(emp_id)
        log_audit(
            actor_id,
            "ADD_TEAM_MEMBER",
            f"{team_id}:{emp_id}",
            f"Added {emp_id} to {team_name}",
            previous_value={"isActive": False},
            new_value={"teamId": team_id, "teamName": team_name, "employeeId": emp_id, "isActive": True},
        )
    return added


@app.get("/api/teams")
def list_teams(
    status_filter: Optional[str] = Query(None, alias="status"),
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    ensure_legacy_teams_migrated()
    query: dict = {}
    if status_filter in ("Active", "Inactive"):
        query["status"] = status_filter
    docs = list(teams_collection.find(query, {"_id": 0}).sort("name", 1))
    counts = {
        row["_id"]: row["count"]
        for row in team_memberships_collection.aggregate(
            [
                {"$match": {"isActive": True}},
                {"$group": {"_id": "$teamId", "count": {"$sum": 1}}},
            ]
        )
    }
    return {
        "teams": [
            serialize_team_doc(d, member_count=counts.get(d.get("teamId"), 0))
            for d in docs
        ]
    }


@app.get("/api/my-teams")
def list_my_teams(current_user: dict = Depends(get_current_user)):
    ensure_legacy_teams_migrated()
    memberships = list(
        team_memberships_collection.find(
            {"employeeId": current_user["empId"], "isActive": True}, {"_id": 0}
        )
    )
    team_ids = [m["teamId"] for m in memberships if m.get("teamId")]
    if not team_ids:
        return {"teams": []}
    docs = list(
        teams_collection.find(
            {"teamId": {"$in": team_ids}, "status": "Active"}, {"_id": 0}
        ).sort("name", 1)
    )
    mem_map = {m["teamId"]: m for m in memberships}
    result = []
    for d in docs:
        item = serialize_team_doc(d)
        item["assignedAt"] = mem_map.get(d["teamId"], {}).get("assignedAt")
        result.append(item)
    return {"teams": result}


@app.post("/api/teams")
def create_managed_team(
    payload: TeamFullCreateRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    ensure_legacy_teams_migrated()
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Team name is required.")
    if teams_collection.find_one({"nameLower": name.lower()}):
        raise HTTPException(status_code=400, detail=f"Team '{name}' already exists.")

    now_iso = datetime.now(timezone.utc).isoformat()
    team_id = f"TEAM-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid4().hex[:4]}"
    doc = {
        "teamId": team_id,
        "name": name,
        "nameLower": name.lower(),
        "description": payload.description.strip(),
        "projectName": payload.projectName.strip() or name,
        "status": payload.status,
        "createdBy": current_user["empId"],
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    teams_collection.insert_one(doc)
    log_audit(
        current_user["empId"],
        "CREATE_TEAM",
        team_id,
        f"Created team '{name}' (project={doc['projectName']}, status={doc['status']})",
        previous_value=None,
        new_value={"name": name, "projectName": doc["projectName"], "status": doc["status"]},
    )
    added = add_team_members_internal(
        team_id, payload.memberIds, current_user["empId"], name
    )
    doc.pop("_id", None)
    return {"team": serialize_team_doc(doc, member_count=len(added))}


@app.put("/api/teams/{team_id}")
def update_managed_team(
    team_id: str,
    payload: TeamUpdateRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    existing = teams_collection.find_one({"teamId": team_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Team not found.")

    updates: dict = {}
    if payload.name is not None:
        cleaned = payload.name.strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Team name cannot be empty.")
        dup = teams_collection.find_one(
            {"nameLower": cleaned.lower(), "teamId": {"$ne": team_id}}
        )
        if dup:
            raise HTTPException(status_code=400, detail=f"Team '{cleaned}' already exists.")
        updates["name"] = cleaned
        updates["nameLower"] = cleaned.lower()
    if payload.description is not None:
        updates["description"] = payload.description.strip()
    if payload.projectName is not None:
        updates["projectName"] = payload.projectName.strip()

    if not updates:
        raise HTTPException(status_code=400, detail="No changes provided.")

    updates["updatedAt"] = datetime.now(timezone.utc).isoformat()
    updated = teams_collection.find_one_and_update(
        {"teamId": team_id}, {"$set": updates}, return_document=ReturnDocument.AFTER
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Team not found.")
    if existing.get("name") != updated.get("name"):
        notices_collection.update_many(
            {"targetTeams": existing["name"]},
            {"$set": {"targetTeams.$": updated["name"]}},
        )

    log_audit(
        current_user["empId"],
        "UPDATE_TEAM",
        team_id,
        f"Updated {', '.join(k for k in updates if k not in ('nameLower', 'updatedAt'))}",
        previous_value={
            "name": existing.get("name"),
            "description": existing.get("description", ""),
            "projectName": existing.get("projectName", ""),
        },
        new_value={
            "name": updated.get("name"),
            "description": updated.get("description", ""),
            "projectName": updated.get("projectName", ""),
        },
    )
    member_count = team_memberships_collection.count_documents(
        {"teamId": team_id, "isActive": True}
    )
    return {"team": serialize_team_doc(updated, member_count=member_count)}


@app.patch("/api/teams/{team_id}/status")
def update_team_status(
    team_id: str,
    payload: TeamStatusRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    existing_team = teams_collection.find_one({"teamId": team_id})
    if not existing_team:
        raise HTTPException(status_code=404, detail="Team not found.")
    prev_status = existing_team.get("status", "Active")
    updated = teams_collection.find_one_and_update(
        {"teamId": team_id},
        {
            "$set": {
                "status": payload.status,
                "updatedAt": datetime.now(timezone.utc).isoformat(),
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Team not found.")
    action = "REACTIVATE_TEAM" if payload.status == "Active" else "DEACTIVATE_TEAM"
    log_audit(
        current_user["empId"],
        action,
        team_id,
        f"{updated['name']} -> {payload.status}",
        previous_value={"status": prev_status},
        new_value={"status": payload.status},
    )
    member_count = team_memberships_collection.count_documents(
        {"teamId": team_id, "isActive": True}
    )
    return {"team": serialize_team_doc(updated, member_count=member_count)}


@app.delete("/api/teams/{team_id}")
def delete_managed_team(
    team_id: str,
    current_user: dict = Depends(require_roles("admin")),
):
    existing = teams_collection.find_one({"teamId": team_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Team not found.")
    active_members = team_memberships_collection.count_documents(
        {"teamId": team_id, "isActive": True}
    )
    if active_members > 0:
        raise HTTPException(
            status_code=400,
            detail="Remove active members or deactivate the team before deleting it.",
        )
    teams_collection.delete_one({"teamId": team_id})
    log_audit(
        current_user["empId"],
        "DELETE_TEAM",
        team_id,
        existing.get("name", ""),
        previous_value={
            "name": existing.get("name"),
            "projectName": existing.get("projectName", ""),
            "status": existing.get("status", "Active"),
        },
        new_value=None,
    )
    return {"deleted": team_id}


@app.get("/api/teams/{team_id}")
def get_team_detail(
    team_id: str,
    current_user: dict = Depends(get_current_user),
):
    team_doc = teams_collection.find_one({"teamId": team_id}, {"_id": 0})
    if not team_doc:
        raise HTTPException(status_code=404, detail="Team not found.")

    is_privileged = current_user.get("role") in ("manager", "admin")
    is_member = bool(
        team_memberships_collection.find_one(
            {"teamId": team_id, "employeeId": current_user["empId"], "isActive": True}
        )
    )
    if not is_privileged and not is_member:
        raise HTTPException(status_code=403, detail="You do not have access to this team.")

    memberships = list(
        team_memberships_collection.find({"teamId": team_id}, {"_id": 0}).sort("assignedAt", -1)
    )
    active_emp_ids = [m["employeeId"] for m in memberships if m.get("isActive")]
    all_emp_ids = list({m["employeeId"] for m in memberships})
    users_map = {
        u["empId"]: u
        for u in users_collection.find(
            {"empId": {"$in": all_emp_ids}},
            {"_id": 0, "empId": 1, "name": 1, "email": 1, "role": 1, "team": 1, "isActive": 1},
        )
    }

    members = []
    for m in memberships:
        if m.get("isActive"):
            u = users_map.get(m["employeeId"], {})
            members.append(
                {
                    "empId": m["employeeId"],
                    "name": u.get("name", m["employeeId"]),
                    "email": u.get("email", ""),
                    "role": u.get("role", "employee"),
                    "department": u.get("team", ""),
                    "assignedAt": m.get("assignedAt"),
                    "assignedBy": m.get("assignedBy"),
                }
            )

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    upcoming_leaves = []
    currently_on_leave = []
    if active_emp_ids:
        approved_leaves = list(
            leaves_collection.find(
                {
                    "employeeId": {"$in": active_emp_ids},
                    "status": "Approved",
                    "endDate": {"$gte": today_str},
                },
                {"_id": 0},
            ).sort("startDate", 1)
        )
        for lv in approved_leaves:
            serialized = serialize_leave(lv)
            upcoming_leaves.append(serialized)
            if lv.get("startDate", "") <= today_str <= lv.get("endDate", ""):
                currently_on_leave.append(serialized)

    team_notices = [
        serialize_notice_for_client(n)
        for n in notices_collection.find(
            {"audienceType": "teams", "targetTeams": team_doc["name"]}, {"_id": 0}
        ).sort("createdAt", -1)
    ]

    history = [
        {
            "membershipId": m.get("membershipId"),
            "employeeId": m["employeeId"],
            "employeeName": users_map.get(m["employeeId"], {}).get("name", m["employeeId"]),
            "isActive": bool(m.get("isActive")),
            "assignedBy": m.get("assignedBy"),
            "assignedAt": m.get("assignedAt"),
            "removedBy": m.get("removedBy"),
            "removedAt": m.get("removedAt"),
        }
        for m in memberships
    ]

    return {
        "team": serialize_team_doc(team_doc, member_count=len(members)),
        "members": members,
        "upcomingLeaves": upcoming_leaves,
        "currentlyOnLeave": currently_on_leave,
        "teamNotices": team_notices,
        "membershipHistory": history,
    }


@app.post("/api/teams/{team_id}/members")
def add_team_members(
    team_id: str,
    payload: TeamMembersAddRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    team_doc = teams_collection.find_one({"teamId": team_id})
    if not team_doc:
        raise HTTPException(status_code=404, detail="Team not found.")
    added = add_team_members_internal(
        team_id, payload.employeeIds, current_user["empId"], team_doc["name"]
    )
    return {"teamId": team_id, "added": added}


@app.delete("/api/teams/{team_id}/members/{emp_id}")
def remove_team_member(
    team_id: str,
    emp_id: str,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    team_doc = teams_collection.find_one({"teamId": team_id})
    if not team_doc:
        raise HTTPException(status_code=404, detail="Team not found.")
    cleaned_emp = emp_id.strip().upper()
    now_iso = datetime.now(timezone.utc).isoformat()
    updated = team_memberships_collection.find_one_and_update(
        {"teamId": team_id, "employeeId": cleaned_emp, "isActive": True},
        {"$set": {"isActive": False, "removedBy": current_user["empId"], "removedAt": now_iso}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Active team membership not found.")
    log_audit(
        current_user["empId"],
        "REMOVE_TEAM_MEMBER",
        f"{team_id}:{cleaned_emp}",
        f"Removed {cleaned_emp} from {team_doc['name']}",
        previous_value={"teamId": team_id, "teamName": team_doc["name"], "employeeId": cleaned_emp, "isActive": True},
        new_value={"isActive": False},
    )
    return {"removed": cleaned_emp, "teamId": team_id}


@app.post("/api/teams/transfer")
def transfer_team_member(
    payload: TeamTransferRequest,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    emp_id = payload.employeeId.strip().upper()
    if payload.fromTeamId == payload.toTeamId:
        raise HTTPException(status_code=400, detail="Source and destination teams must differ.")
    from_team = teams_collection.find_one({"teamId": payload.fromTeamId})
    to_team = teams_collection.find_one({"teamId": payload.toTeamId})
    if not from_team or not to_team:
        raise HTTPException(status_code=404, detail="Source or destination team not found.")

    now_iso = datetime.now(timezone.utc).isoformat()
    removed = team_memberships_collection.find_one_and_update(
        {"teamId": payload.fromTeamId, "employeeId": emp_id, "isActive": True},
        {"$set": {"isActive": False, "removedBy": current_user["empId"], "removedAt": now_iso}},
    )
    if not removed:
        raise HTTPException(
            status_code=404, detail="Employee is not an active member of the source team."
        )

    existing_dest = team_memberships_collection.find_one(
        {"teamId": payload.toTeamId, "employeeId": emp_id, "isActive": True}
    )
    if not existing_dest:
        team_memberships_collection.insert_one(
            {
                "membershipId": f"MEM-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid4().hex[:4]}",
                "teamId": payload.toTeamId,
                "employeeId": emp_id,
                "isActive": True,
                "assignedBy": current_user["empId"],
                "assignedAt": now_iso,
                "removedBy": None,
                "removedAt": None,
            }
        )

    log_audit(
        current_user["empId"],
        "TRANSFER_TEAM_MEMBER",
        emp_id,
        f"Transferred {emp_id} from {from_team['name']} to {to_team['name']}",
        previous_value={"teamId": payload.fromTeamId, "teamName": from_team["name"]},
        new_value={"teamId": payload.toTeamId, "teamName": to_team["name"]},
    )
    return {"transferred": emp_id, "fromTeamId": payload.fromTeamId, "toTeamId": payload.toTeamId}


@app.get("/api/teams/{team_id}/leaves")
def get_team_leave_calendar(
    team_id: str,
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    team_doc = teams_collection.find_one({"teamId": team_id}, {"_id": 0})
    if not team_doc:
        raise HTTPException(status_code=404, detail="Team not found.")
    member_ids = team_memberships_collection.distinct(
        "employeeId", {"teamId": team_id, "isActive": True}
    )
    if not member_ids:
        return {"team": serialize_team_doc(team_doc, 0), "leaves": []}
    leaves = [
        serialize_leave(lv)
        for lv in leaves_collection.find(
            {"employeeId": {"$in": member_ids}, "status": {"$in": ["Approved", "Pending"]}},
            {"_id": 0},
        ).sort("startDate", 1)
    ]
    return {"team": serialize_team_doc(team_doc, len(member_ids)), "leaves": leaves}


@app.get("/api/employees/search")
def search_employees(
    q: str = Query(""),
    current_user: dict = Depends(require_roles("manager", "admin")),
):
    cleaned = q.strip()
    query: dict = {"isActive": True}
    if cleaned:
        regex = {"$regex": re.escape(cleaned), "$options": "i"}
        query["$or"] = [{"name": regex}, {"empId": regex}, {"team": regex}]
    users = list(
        users_collection.find(
            query, {"_id": 0, "empId": 1, "name": 1, "email": 1, "team": 1, "role": 1}
        ).sort("name", 1)
    )[:50]
    return {"employees": users}


@app.get("/api/dashboard/summary")
def get_dashboard_summary(current_user: dict = Depends(get_current_user)):
    ensure_legacy_teams_migrated()
    now_iso = datetime.now(timezone.utc).isoformat()
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    role = current_user.get("role", "employee")

    all_notices = list(notices_collection.find({}, {"_id": 0}))
    visible_notices = [n for n in all_notices if is_notice_visible_to_user(n, current_user, now_iso)]

    if role in ("admin", "manager"):
        active_teams = list(teams_collection.find({"status": "Active"}, {"_id": 0}))
        active_projects = sorted(
            {t.get("projectName") or t.get("name") for t in active_teams if t.get("projectName") or t.get("name")}
        )
        membership_counts = list(
            team_memberships_collection.aggregate(
                [
                    {"$match": {"isActive": True}},
                    {"$group": {"_id": "$employeeId", "teamCount": {"$sum": 1}}},
                ]
            )
        )
        multi_team_count = sum(1 for row in membership_counts if row["teamCount"] > 1)
        distinct_assigned_employees = len(membership_counts)

        active_notices_all = [
            n
            for n in all_notices
            if is_notice_published(n)
            and (not n.get("expiryDate") or n["expiryDate"] >= now_iso)
        ]
        important_urgent_count = sum(
            1 for n in active_notices_all if n.get("priority") in ("Important", "Urgent")
        )
        total_reads = notice_reads_collection.count_documents({"isRead": True})
        pending_leaves_count = leaves_collection.count_documents({"status": "Pending"})
        on_leave_today_count = leaves_collection.count_documents(
            {
                "status": "Approved",
                "startDate": {"$lte": today_str},
                "endDate": {"$gte": today_str},
            }
        )
        upcoming_leaves_count = leaves_collection.count_documents(
            {"status": "Approved", "startDate": {"$gt": today_str}}
        )

        team_distribution = []
        for t in active_teams:
            m_ids = team_memberships_collection.distinct(
                "employeeId", {"teamId": t["teamId"], "isActive": True}
            )
            team_upcoming = (
                leaves_collection.count_documents(
                    {
                        "employeeId": {"$in": m_ids},
                        "status": "Approved",
                        "endDate": {"$gte": today_str},
                    }
                )
                if m_ids
                else 0
            )
            team_distribution.append(
                {
                    "teamId": t["teamId"],
                    "name": t["name"],
                    "projectName": t.get("projectName", ""),
                    "memberCount": len(m_ids),
                    "upcomingLeaves": team_upcoming,
                }
            )

        on_leave_today = [
            serialize_leave(lv)
            for lv in leaves_collection.find(
                {
                    "status": "Approved",
                    "startDate": {"$lte": today_str},
                    "endDate": {"$gte": today_str},
                },
                {"_id": 0},
            ).sort("startDate", 1)
        ]
        upcoming_team_leaves = [
            serialize_leave(lv)
            for lv in leaves_collection.find(
                {"status": "Approved", "startDate": {"$gt": today_str}},
                {"_id": 0},
            ).sort("startDate", 1)
        ][:8]

        sorted_active_notices = sorted(
            active_notices_all,
            key=lambda n: n.get("publicationDate") or n.get("createdAt") or "",
            reverse=True,
        )[:5]
        recent_notices = []
        for n in sorted_active_notices:
            targeted_ids = {u["empId"] for u in get_targeted_employees(n)}
            r_count = (
                notice_reads_collection.count_documents(
                    {
                        "noticeId": n["noticeId"],
                        "employeeId": {"$in": list(targeted_ids)},
                        "isRead": True,
                    }
                )
                if targeted_ids
                else 0
            )
            recent_notices.append(
                {
                    "noticeId": n["noticeId"],
                    "title": n["title"],
                    "priority": n.get("priority", "Normal"),
                    "category": n.get("category", "General Announcement"),
                    "publicationDate": n.get("publicationDate") or n.get("createdAt"),
                    "targetedCount": len(targeted_ids),
                    "readCount": r_count,
                }
            )

        return {
            "role": role,
            "totalActiveTeams": len(active_teams),
            "totalActiveProjects": len(active_projects),
            "multiTeamEmployees": multi_team_count,
            "distinctAssignedEmployees": distinct_assigned_employees,
            "activeNoticesCount": len(active_notices_all),
            "importantUrgentNoticesCount": important_urgent_count,
            "totalNoticeReads": total_reads,
            "pendingLeavesCount": pending_leaves_count,
            "onLeaveTodayCount": on_leave_today_count,
            "upcomingLeavesCount": upcoming_leaves_count,
            "teamDistribution": team_distribution,
            "onLeaveToday": on_leave_today,
            "upcomingTeamLeaves": upcoming_team_leaves,
            "recentNotices": recent_notices,
        }

    # Employee summary
    read_ids = {
        r["noticeId"]
        for r in notice_reads_collection.find(
            {"employeeId": current_user["empId"], "isRead": True}, {"_id": 0, "noticeId": 1}
        )
    }
    unread_important = sum(
        1
        for n in visible_notices
        if n["noticeId"] not in read_ids and n.get("priority") in ("Important", "Urgent")
    )
    my_team_ids = team_memberships_collection.distinct(
        "teamId", {"employeeId": current_user["empId"], "isActive": True}
    )
    my_upcoming = [
        serialize_leave(lv)
        for lv in leaves_collection.find(
            {
                "employeeId": current_user["empId"],
                "status": "Approved",
                "endDate": {"$gte": today_str},
            },
            {"_id": 0},
        ).sort("startDate", 1)
    ][:5]
    my_pending_count = leaves_collection.count_documents(
        {"employeeId": current_user["empId"], "status": "Pending"}
    )
    return {
        "role": role,
        "assignedTeamsCount": len(my_team_ids),
        "visibleNoticesCount": len(visible_notices),
        "unreadImportantCount": unread_important,
        "upcomingApprovedLeaves": my_upcoming,
        "pendingLeavesCount": my_pending_count,
    }