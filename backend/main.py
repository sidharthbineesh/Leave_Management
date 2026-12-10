from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, Depends, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pymongo.errors import PyMongoError
from pymongo import ReturnDocument
from typing import Literal, Optional

from auth import (
    create_access_token,
    get_current_user,
    require_roles,
    verify_password,
)


from db import (
    audit_collection,
    balances_collection,
    client,
    users_collection,
    leaves_collection,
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
    leaveType: Literal["Casual Leave", "Sick Leave"]
    startDate:str
    days:int
    reason:str

class ReviewLeaveRequest(BaseModel):
    decision:Literal["Approved", "Rejected"]
    comment:Optional[str]=""

class MarkLeaveRequest(BaseModel):
    employeeId: str
    leaveType: Literal["Casual Leave", "Sick Leave"]
    startDate: str
    days: int
    reason: str

def get_current_year()->int:
    return datetime.now(timezone.utc).year

def get_or_create_balance(emp_id:str, year:int)->dict:
    balance=balances_collection.find_one({"employeeId":emp_id, "year":year})
    if balance:
        return balance

    new_balance={
        "employeeId": emp_id,
        "year": year,
        "casualEntitlement": 12,
        "casualApproved": 0,
        "casualPending": 0,
        "casualExpired": 0,
        "sickEntitlement": 6,
        "sickApproved": 0,
        "sickPending": 0,
        "sickExpired": 0,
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
        "startDate": doc["startDate"],
        "days": doc["days"],
        "reason": doc["reason"],
        "status":doc.get("status", "Approved"),
        "reviewedBy": doc.get("reviewedBy"),
        "reviewedAt": doc.get("reviewedAt"),
        "reviewComment": doc.get("reviewComment", ""),
        "createdAt": doc.get("createdAt", ""),
    }

def serialize_user(user_doc: dict, year:int, include_history: bool = True) -> dict:
    bal=get_or_create_balance(user_doc["empId"],year)
    casual_available=(
        bal["casualEntitlement"]- bal["casualApproved"] - bal["casualPending"]
    )

    sick_available=(
        bal["sickEntitlement"]- bal["sickApproved"] - bal["sickPending"]
    )

    user_data = {
        "id": user_doc["empId"],
        "name": user_doc["name"],
        "email": user_doc["email"],
        "role": user_doc.get("role", "employee"),
        "year": year,
        "casualEntitlement": bal["casualEntitlement"],
        "casualApproved": bal["casualApproved"],
        "casualPending": bal["casualPending"],
        "casualAvailable": max(0, casual_available),
        "sickEntitlement": bal["sickEntitlement"],
        "sickApproved": bal["sickApproved"],
        "sickPending": bal["sickPending"],
        "sickAvailable": max(0, sick_available),
    }

    if include_history:
        history_cursor=leaves_collection.find(
            {"employeeId":user_doc['empId'], "year":year}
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
    target_user:dict,
    actor_user: dict,
    leave_type:str,
    start_date:str,
    days:int,
    reason:str,
    auto_approve:bool,
    audit_action:str,
    review_comment: str = "",
) ->dict:
    if days<=0:
        raise HTTPException(
            status_code=400, detail= "Please enter at least 1 leave day."
        )
    
    start_date_clean= start_date.strip()
    reason_clean=reason.strip()
    if not start_date_clean:
        raise HTTPException(status_code=400, detail="Start date is required.")
    if not reason_clean:
        raise HTTPException(status_code=400, detail="Reason is required.")
    
    current_year= get_current_year()
    try:
        leave_year=datetime.strptime(start_date_clean, "%Y-%m-%d").year
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid start date format.")

    if leave_year!=current_year:
        raise HTTPException(
            status_code=400, detail=f"Leave requests must be within the active calendar year ({current_year}).",
        )
    
    emp_id = target_user["empId"]
    get_or_create_balance(emp_id, current_year)

    prefix= "casual" if leave_type=="Casual Leave" else "sick"
    target_field=f"{prefix}Approved" if auto_approve else f"{prefix}Pending"
    updated_balance= balances_collection.find_one_and_update({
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
        bal= get_or_create_balance(emp_id, current_year)
        available= (
            bal[f"{prefix}Entitlement"]
            - bal[f"{prefix}Approved"]
            - bal[f"{prefix}Pending"]
        )
        raise HTTPException(
            status_code=400,
            detail=f"Only {max(0, available)} {prefix} leave(s) available for {target_user['name']}.",
        )
    
    now_iso= datetime.now(timezone.utc).isoformat()
    status= "Approved" if auto_approve else "Pending"
    leave_doc= {
        "leaveId": f"LV-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
        "year": current_year,
        "employeeId": emp_id,
        "employeeName": target_user["name"],
        "employeeEmail": target_user["email"],
        "leaveType": leave_type,
        "startDate": start_date_clean,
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
def apply_leave(payload: ApplyLeaveRequest, current_user: dict = Depends(get_current_user)):
    is_admin= current_user.get("role")=="admin"
    leave_doc = create_leave_record(
        target_user=current_user,
        actor_user= current_user,
        leave_type=payload.leaveType,
        start_date= payload.startDate,
        days= payload.days,
        reason=payload.reason,
        auto_approve=is_admin,
        audit_action="APPLY_LEAVE",
        review_comment="Auto-approved (Admin)" if is_admin else "",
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
    
    prefix="casual" if cancelled_leave["leaveType"]=="Casual Leave" else "sick"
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
        days=payload.days,
        reason=payload.reason,
        auto_approve=True,
        audit_action="MARK_LEAVE",
        review_comment=f"Marked by {current_user['name']}",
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

    prefix = "casual" if updated_leave["leaveType"] == "Casual Leave" else "sick"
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
