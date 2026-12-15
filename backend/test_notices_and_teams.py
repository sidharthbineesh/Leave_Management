import base64
import re
from copy import deepcopy

import pytest
from fastapi import BackgroundTasks, HTTPException
import main


class FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, field, direction=1):
        self._docs.sort(key=lambda d: d.get(field) or "", reverse=(direction < 0))
        return self

    def __iter__(self):
        return iter(deepcopy(self._docs))


class FakeUpdateResult:
    def __init__(self, upserted_id=None):
        self.upserted_id = upserted_id


class FakeCollection:
    def __init__(self, initial_docs=None):
        self.docs = []
        self._seq = 1
        for doc in initial_docs or []:
            self.insert_one(doc)

    @staticmethod
    def _matches(doc, query):
        if not query:
            return True
        for key, cond in query.items():
            if key == "$or":
                if not any(FakeCollection._matches(doc, sub) for sub in cond):
                    return False
                continue
            val = doc.get(key)
            if isinstance(cond, dict):
                if "$ne" in cond:
                    if isinstance(val, list):
                        if cond["$ne"] in val:
                            return False
                    elif val == cond["$ne"]:
                        return False
                if "$lt" in cond and not (val is not None and val < cond["$lt"]):
                    return False
                if "$lte" in cond and not (val is not None and val <= cond["$lte"]):
                    return False
                if "$gt" in cond and not (val is not None and val > cond["$gt"]):
                    return False
                if "$gte" in cond and not (val is not None and val >= cond["$gte"]):
                    return False
                if "$in" in cond:
                    targets = cond["$in"]
                    if isinstance(val, list):
                        if not any(item in targets for item in val):
                            return False
                    elif val not in targets:
                        return False
                if "$regex" in cond:
                    flags = re.IGNORECASE if "i" in cond.get("$options", "") else 0
                    if not isinstance(val, str) or not re.search(cond["$regex"], val, flags):
                        return False
            else:
                if isinstance(val, list):
                    if cond not in val:
                        return False
                elif val != cond:
                    return False
        return True

    @staticmethod
    def _apply_update(doc, update):
        if "$set" in update:
            for k, v in update["$set"].items():
                doc[k] = deepcopy(v)
        if "$inc" in update:
            for k, v in update["$inc"].items():
                doc[k] = (doc.get(k) or 0) + v

    def find_one(self, query=None, projection=None):
        for doc in self.docs:
            if self._matches(doc, query or {}):
                copy = deepcopy(doc)
                if projection and projection.get("_id") == 0:
                    copy.pop("_id", None)
                return copy
        return None

    def find(self, query=None, projection=None):
        matched = []
        for doc in self.docs:
            if self._matches(doc, query or {}):
                copy = deepcopy(doc)
                if projection and projection.get("_id") == 0:
                    copy.pop("_id", None)
                matched.append(copy)
        return FakeCursor(matched)

    def insert_one(self, doc):
        copy = deepcopy(doc)
        if "_id" not in copy:
            copy["_id"] = f"id-{self._seq}"
            self._seq += 1
        self.docs.append(copy)
        return copy

    def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if self._matches(doc, query):
                self._apply_update(doc, update)
                return FakeUpdateResult(upserted_id=None)
        if upsert:
            new_doc = {}
            for k, v in query.items():
                if not isinstance(v, dict) and not k.startswith("$"):
                    new_doc[k] = deepcopy(v)
            if "$setOnInsert" in update:
                for k, v in update["$setOnInsert"].items():
                    new_doc[k] = deepcopy(v)
            self._apply_update(new_doc, update)
            inserted = self.insert_one(new_doc)
            return FakeUpdateResult(upserted_id=inserted["_id"])
        return FakeUpdateResult(upserted_id=None)

    def update_many(self, query, update):
        count = 0
        for doc in self.docs:
            if self._matches(doc, query):
                self._apply_update(doc, update)
                count += 1
        return count

    def find_one_and_update(self, query, update, upsert=False, return_document=None):
        for doc in self.docs:
            if self._matches(doc, query):
                before = deepcopy(doc)
                self._apply_update(doc, update)
                return deepcopy(doc) if return_document else before
        if upsert:
            new_doc = {}
            for k, v in query.items():
                if not isinstance(v, dict) and not k.startswith("$"):
                    new_doc[k] = deepcopy(v)
            if "$setOnInsert" in update:
                for k, v in update["$setOnInsert"].items():
                    new_doc[k] = deepcopy(v)
            self._apply_update(new_doc, update)
            inserted = self.insert_one(new_doc)
            return deepcopy(inserted)
        return None

    def find_one_and_delete(self, query):
        for idx, doc in enumerate(self.docs):
            if self._matches(doc, query):
                return deepcopy(self.docs.pop(idx))
        return None

    def delete_one(self, query):
        for idx, doc in enumerate(self.docs):
            if self._matches(doc, query):
                self.docs.pop(idx)
                return 1
        return 0

    def delete_many(self, query):
        before = len(self.docs)
        self.docs = [doc for doc in self.docs if not self._matches(doc, query)]
        return before - len(self.docs)

    def count_documents(self, query=None):
        return sum(1 for doc in self.docs if self._matches(doc, query or {}))

    def distinct(self, field, query=None):
        seen = []
        for doc in self.docs:
            if self._matches(doc, query or {}) and field in doc:
                val = doc[field]
                if val not in seen:
                    seen.append(val)
        return seen

    def aggregate(self, pipeline):
        docs = [deepcopy(d) for d in self.docs]
        for stage in pipeline:
            if "$match" in stage:
                docs = [d for d in docs if self._matches(d, stage["$match"])]
            elif "$group" in stage:
                spec = stage["$group"]
                group_key = spec["_id"].lstrip("$")
                buckets = {}
                for d in docs:
                    k = d.get(group_key)
                    if k not in buckets:
                        buckets[k] = {"_id": k}
                        for out_field in spec:
                            if out_field != "_id":
                                buckets[k][out_field] = 0
                    for out_field, expr in spec.items():
                        if out_field == "_id":
                            continue
                        if isinstance(expr, dict) and "$sum" in expr:
                            buckets[k][out_field] += expr["$sum"]
                docs = list(buckets.values())
        return docs


@pytest.fixture
def env(monkeypatch, tmp_path):
    admin = {
        "empId": "ADM001",
        "name": "HR Admin",
        "email": "admin@company.com",
        "role": "admin",
        "team": "HR",
        "isActive": True,
    }
    mgr1 = {
        "empId": "MGR001",
        "name": "Sarah Lee",
        "email": "mgr1@company.com",
        "role": "manager",
        "team": "Operations",
        "isActive": True,
    }
    mgr2 = {
        "empId": "MGR002",
        "name": "David Kim",
        "email": "mgr2@company.com",
        "role": "manager",
        "team": "Engineering",
        "isActive": True,
    }
    emp1 = {
        "empId": "EMP001",
        "name": "John Doe",
        "email": "emp1@company.com",
        "role": "employee",
        "team": "Operations",
        "isActive": True,
    }
    emp2 = {
        "empId": "EMP002",
        "name": "Jane Smith",
        "email": "emp2@company.com",
        "role": "employee",
        "team": "Engineering",
        "isActive": True,
    }
    emp3 = {
        "empId": "EMP003",
        "name": "Alex Carter",
        "email": "emp3@company.com",
        "role": "employee",
        "team": "Finance",
        "isActive": True,
    }

    users = FakeCollection([admin, mgr1, mgr2, emp1, emp2, emp3])
    teams = FakeCollection()
    team_memberships = FakeCollection()
    notices = FakeCollection()
    notice_reads = FakeCollection()
    policies = FakeCollection([{"configId": "default"}])
    leaves = FakeCollection()
    audit = FakeCollection()

    monkeypatch.setattr(main, "users_collection", users)
    monkeypatch.setattr(main, "teams_collection", teams)
    monkeypatch.setattr(main, "team_memberships_collection", team_memberships)
    monkeypatch.setattr(main, "notices_collection", notices)
    monkeypatch.setattr(main, "notice_reads_collection", notice_reads)
    monkeypatch.setattr(main, "policies_collection", policies)
    monkeypatch.setattr(main, "leaves_collection", leaves)
    monkeypatch.setattr(main, "audit_collection", audit)
    monkeypatch.setattr(main, "NOTICE_UPLOAD_DIR", str(tmp_path))

    return {
        "admin": admin,
        "mgr1": mgr1,
        "mgr2": mgr2,
        "emp1": emp1,
        "emp2": emp2,
        "emp3": emp3,
        "users": users,
        "teams": teams,
        "team_memberships": team_memberships,
        "notices": notices,
        "notice_reads": notice_reads,
        "leaves": leaves,
        "audit": audit,
    }


def _create_team(actor, name, project_name, member_ids):
    return main.create_managed_team(
        main.TeamFullCreateRequest(
            name=name,
            projectName=project_name,
            description=f"{name} description",
            status="Active",
            memberIds=member_ids,
        ),
        current_user=actor,
    )["team"]


def test_scenario_5_org_wide_notice_and_date_filtering(env):
    mgr1 = env["mgr1"]
    pub = main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Annual Town Hall",
            message="All-hands meeting on Friday",
            audienceType="organization",
            category="Meeting",
            priority="Normal",
            isPublished=True,
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )["notice"]

    # Expired and unpublished notices must not appear in active list
    main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Expired Notice",
            message="Old notice",
            audienceType="organization",
            isPublished=True,
            publicationDate="2020-01-01",
            expiryDate="2020-01-02",
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )
    main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Draft Notice",
            message="Not published yet",
            audienceType="organization",
            isPublished=False,
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )

    for emp in (env["emp1"], env["emp2"], env["emp3"]):
        res = main.list_active_notices(current_user=emp)
        assert [n["noticeId"] for n in res["notices"]] == [pub["noticeId"]]
        assert res["notices"][0]["createdByName"] == "Sarah Lee"


def test_scenario_6_and_7_team_notice_and_multi_team_deduplication(env):
    mgr1, mgr2 = env["mgr1"], env["mgr2"]
    emp1, emp2, emp3 = env["emp1"], env["emp2"], env["emp3"]

    proj_a = _create_team(mgr1, "Project A", "Alpha", ["EMP001"])
    proj_b = _create_team(mgr2, "Project B", "Beta", ["EMP001", "EMP002"])

    # Duplicate add to Project A must be ignored without creating duplicate memberships
    main.add_team_members(
        proj_a["teamId"],
        main.TeamMembersAddRequest(employeeIds=["EMP001"]),
        current_user=mgr1,
    )
    assert (
        env["team_memberships"].count_documents(
            {"teamId": proj_a["teamId"], "employeeId": "EMP001", "isActive": True}
        )
        == 1
    )

    # Scenario 6: Project A-only notice
    notice_a = main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Project A Deploy",
            message="Deploy window tonight",
            audienceType="teams",
            targetTeams=["Project A"],
            category="Project Update",
            priority="Important",
            isPublished=True,
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )["notice"]

    assert [n["noticeId"] for n in main.list_active_notices(current_user=emp1)["notices"]] == [
        notice_a["noticeId"]
    ]
    assert main.list_active_notices(current_user=emp2)["notices"] == []
    assert main.list_active_notices(current_user=emp3)["notices"] == []
    with pytest.raises(HTTPException) as ctx:
        main.get_notice_detail(notice_a["noticeId"], current_user=emp2)
    assert ctx.value.status_code == 403

    # Scenario 7: Notice targeting BOTH Project A & Project B appears only once for EMP001
    notice_ab = main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Cross-Project Sync",
            message="Project A + B joint review",
            audienceType="teams",
            targetTeams=["Project A", "Project B"],
            isPublished=True,
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )["notice"]

    emp1_ids = [n["noticeId"] for n in main.list_active_notices(current_user=emp1)["notices"]]
    assert emp1_ids.count(notice_ab["noticeId"]) == 1
    assert [n["noticeId"] for n in main.list_active_notices(current_user=emp2)["notices"]] == [
        notice_ab["noticeId"]
    ]
    assert proj_b["memberCount"] == 2


def test_scenario_8_membership_change_preserves_history_and_updates_visibility(env):
    mgr1, mgr2 = env["mgr1"], env["mgr2"]
    emp1, emp2 = env["emp1"], env["emp2"]

    proj_a = _create_team(mgr1, "Project A", "Alpha", ["EMP001"])
    proj_b = _create_team(mgr1, "Project B", "Beta", [])

    notice_a = main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Project A Secret",
            message="Alpha milestone",
            audienceType="teams",
            targetTeams=["Project A"],
            isPublished=True,
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )["notice"]

    # EMP001 reads the notice before removal
    main.mark_notice_read(notice_a["noticeId"], current_user=emp1)

    # Manager removes EMP001 from Project A
    main.remove_team_member(proj_a["teamId"], "EMP001", current_user=mgr1)

    # EMP001 no longer sees Project A notice
    assert main.list_active_notices(current_user=emp1)["notices"] == []

    # Historical read record and soft-removed membership remain intact
    read_rec = env["notice_reads"].find_one(
        {"noticeId": notice_a["noticeId"], "employeeId": "EMP001"}
    )
    assert read_rec is not None
    assert read_rec["isRead"] is True

    hist_mem = env["team_memberships"].find_one(
        {"teamId": proj_a["teamId"], "employeeId": "EMP001"}
    )
    assert hist_mem is not None
    assert hist_mem["isActive"] is False
    assert hist_mem["removedBy"] == "MGR001"

    # Transfer EMP002 from Project B -> Project A via add + transfer
    main.add_team_members(
        proj_b["teamId"],
        main.TeamMembersAddRequest(employeeIds=["EMP002"]),
        current_user=mgr2,
    )
    main.transfer_team_member(
        main.TeamTransferRequest(
            employeeId="EMP002",
            fromTeamId=proj_b["teamId"],
            toTeamId=proj_a["teamId"],
        ),
        current_user=mgr2,
    )
    assert [n["noticeId"] for n in main.list_active_notices(current_user=emp2)["notices"]] == [
        notice_a["noticeId"]
    ]

    # Multi-team leave reflection in team calendar
    env["leaves"].insert_one(
        {
            "leaveId": "LV-100",
            "employeeId": "EMP002",
            "employeeName": "Jane Smith",
            "employeeEmail": "emp2@company.com",
            "leaveType": "Casual Leave",
            "startDate": "2026-12-20",
            "endDate": "2026-12-21",
            "days": 2,
            "reason": "Trip",
            "status": "Approved",
            "createdAt": "2026-12-10T00:00:00+00:00",
        }
    )
    cal = main.get_team_leave_calendar(proj_a["teamId"], current_user=mgr1)
    assert len(cal["leaves"]) == 1
    assert cal["leaves"][0]["id"] == "LV-100"


def test_scenario_9_multi_manager_and_admin_override(env):
    admin, mgr1, mgr2 = env["admin"], env["mgr1"], env["mgr2"]

    team = _create_team(mgr1, "Shared Squad", "Core", ["EMP001"])
    main.add_team_members(
        team["teamId"],
        main.TeamMembersAddRequest(employeeIds=["EMP002"]),
        current_user=mgr2,
    )
    detail = main.get_team_detail(team["teamId"], current_user=mgr1)
    assert {m["empId"] for m in detail["members"]} == {"EMP001", "EMP002"}

    # Manager 1 creates org-wide notice; Manager 2 sees it on dashboard but cannot edit/delete it
    notice = main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Policy Reminder",
            message="Submit timesheets",
            audienceType="organization",
            isPublished=True,
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )["notice"]

    assert [n["noticeId"] for n in main.list_active_notices(current_user=mgr2)["notices"]] == [
        notice["noticeId"]
    ]
    with pytest.raises(HTTPException) as ctx:
        main.update_managed_notice(
            notice["noticeId"],
            main.NoticeUpdateRequest(title="Hijacked"),
            background_tasks=BackgroundTasks(),
            current_user=mgr2,
        )
    assert ctx.value.status_code == 403

    # Admin can edit and unpublish any manager's notice
    updated = main.update_managed_notice(
        notice["noticeId"],
        main.NoticeUpdateRequest(title="Updated by Admin", isPublished=False),
        background_tasks=BackgroundTasks(),
        current_user=admin,
    )["notice"]
    assert updated["title"] == "Updated by Admin"
    assert updated["isPublished"] is False


def test_scenario_10_urgent_read_tracking_attachments_and_audit_diffs(env):
    admin, mgr1 = env["admin"], env["mgr1"]
    emp1, emp2, emp3 = env["emp1"], env["emp2"], env["emp3"]

    _create_team(mgr1, "Ops", "Ops", ["EMP001", "EMP002"])
    raw_b64 = base64.b64encode(b"urgent attachment content").decode("ascii")

    urgent = main.create_managed_notice(
        main.NoticeCreateRequest(
            title="Security Patch Tonight",
            message="Please reboot laptops before 9 PM.",
            audienceType="teams",
            targetTeams=["Ops"],
            category="Important Instruction",
            priority="Urgent",
            isPublished=True,
            attachments=[
                main.AttachmentUpload(
                    filename="guide.txt",
                    contentType="text/plain",
                    dataBase64=raw_b64,
                )
            ],
        ),
        background_tasks=BackgroundTasks(),
        current_user=mgr1,
    )["notice"]

    # EMP001 reads twice -> firstReadAt preserved, readCount = 1 / 2
    first_read = main.mark_notice_read(urgent["noticeId"], current_user=emp1)
    second_read = main.mark_notice_read(urgent["noticeId"], current_user=emp1)
    assert first_read["firstReadAt"] == second_read["firstReadAt"]

    stats = main.get_notice_read_stats(urgent["noticeId"], current_user=mgr1)
    assert stats["targetedCount"] == 2
    assert stats["readCount"] == 1
    assert stats["unreadCount"] == 1
    assert [r["empId"] for r in stats["readers"]] == ["EMP001"]
    assert [u["empId"] for u in stats["unreadUsers"]] == ["EMP002"]

    # Attachment download allowed for EMP001, blocked for EMP003
    att_id = urgent["attachments"][0]["attachmentId"]
    resp = main.download_notice_attachment(urgent["noticeId"], att_id, current_user=emp1)
    assert resp.filename == "guide.txt"
    with pytest.raises(HTTPException) as ctx:
        main.download_notice_attachment(urgent["noticeId"], att_id, current_user=emp3)
    assert ctx.value.status_code == 403

    # Dashboard summary reflects unread important/urgent for EMP002 & teamDistribution for Admin
    emp2_sum = main.get_dashboard_summary(current_user=emp2)
    assert emp2_sum["unreadImportantCount"] == 1

    adm_sum = main.get_dashboard_summary(current_user=admin)
    assert adm_sum["importantUrgentNoticesCount"] == 1
    assert any(td["name"] == "Ops" and td["memberCount"] == 2 for td in adm_sum["teamDistribution"])
    assert adm_sum["recentNotices"][0]["readCount"] == 1

    # Verify structured previousValue / newValue in audit logs
    create_audit = env["audit"].find_one({"action": "CREATE_NOTICE", "targetId": urgent["noticeId"]})
    assert create_audit is not None
    assert create_audit["newValue"]["priority"] == "Urgent"
    pub_audit = env["audit"].find_one({"action": "PUBLISH_NOTICE", "targetId": urgent["noticeId"]})
    assert pub_audit["previousValue"] == {"isPublished": False}
    assert pub_audit["newValue"] == {"isPublished": True}
