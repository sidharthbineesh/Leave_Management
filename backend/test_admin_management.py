import unittest
from copy import deepcopy
from unittest.mock import patch

from fastapi import HTTPException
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
                if "$ne" in cond and val == cond["$ne"]:
                    return False
                if "$lt" in cond and not (val is not None and val < cond["$lt"]):
                    return False
                if "$in" in cond and val not in cond["$in"]:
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

    def find_one_and_update(self, query, update, return_document=None):
        for doc in self.docs:
            if self._matches(doc, query):
                before = deepcopy(doc)
                self._apply_update(doc, update)
                return deepcopy(doc) if return_document else before
        return None

    def find_one_and_delete(self, query):
        for idx, doc in enumerate(self.docs):
            if self._matches(doc, query):
                return deepcopy(self.docs.pop(idx))
        return None

    def distinct(self, field, query=None):
        seen = []
        for doc in self.docs:
            if self._matches(doc, query or {}) and field in doc:
                val = doc[field]
                if val not in seen:
                    seen.append(val)
        return seen


class AdminManagementTests(unittest.TestCase):
    def setUp(self):
        self.admin = {
            "empId": "ADM001",
            "name": "HR Admin",
            "email": "admin@company.com",
            "role": "admin",
            "team": "HR",
            "isActive": True,
        }
        self.users = FakeCollection([self.admin])
        self.balances = FakeCollection()
        self.policies = FakeCollection(
            [
                {
                    "configId": "default",
                    "defaultCasualEntitlement": 12,
                    "defaultSickEntitlement": 6,
                    "defaultOtherEntitlement": 5,
                    "otherCategories": [{"name": "Special Leave", "isActive": True}],
                }
            ]
        )
        self.teams = FakeCollection([{"name": "HR"}])
        self.notices = FakeCollection()
        self.audit = FakeCollection()
        self.resets = FakeCollection()
        self.leaves = FakeCollection()
        self.schedules = FakeCollection()

        self.patchers = [
            patch.object(main, "users_collection", self.users),
            patch.object(main, "balances_collection", self.balances),
            patch.object(main, "policies_collection", self.policies),
            patch.object(main, "teams_collection", self.teams),
            patch.object(main, "notices_collection", self.notices),
            patch.object(main, "audit_collection", self.audit),
            patch.object(main, "resets_collection", self.resets),
            patch.object(main, "leaves_collection", self.leaves),
            patch.object(main, "schedules_collection", self.schedules),
        ]
        for p in self.patchers:
            p.start()

    def tearDown(self):
        for p in self.patchers:
            p.stop()

    def test_user_and_team_crud_and_self_guard(self):
        created = main.create_admin_user(
            main.AdminUserCreateRequest(
                empId="emp010",
                name="Taylor Brooks",
                email="Taylor.Brooks@company.com",
                password="password123",
                role="employee",
                team="Finance",
            ),
            current_user=self.admin,
        )
        self.assertEqual(created["user"]["id"], "EMP010")
        self.assertIn("Finance", created["teams"])
        self.assertIsNotNone(
            self.balances.find_one({"employeeId": "EMP010", "year": main.get_current_year()})
        )

        # Cannot delete team while an active user belongs to it
        with self.assertRaises(HTTPException) as ctx:
            main.delete_team("Finance", current_user=self.admin)
        self.assertEqual(ctx.exception.status_code, 400)

        # Promote and move user to HR, then delete empty Finance team
        updated = main.update_admin_user(
            "EMP010",
            main.AdminUserUpdateRequest(role="manager", team="HR", isActive=False),
            current_user=self.admin,
        )
        self.assertEqual(updated["user"]["role"], "manager")
        self.assertFalse(updated["user"]["isActive"])

        deleted_team = main.delete_team("Finance", current_user=self.admin)
        self.assertNotIn("Finance", deleted_team["teams"])

        # Admin cannot deactivate or demote themselves
        with self.assertRaises(HTTPException):
            main.update_admin_user(
                "ADM001",
                main.AdminUserUpdateRequest(isActive=False),
                current_user=self.admin,
            )
        with self.assertRaises(HTTPException):
            main.update_admin_user(
                "ADM001",
                main.AdminUserUpdateRequest(role="employee"),
                current_user=self.admin,
            )

    def test_notices_and_audit_logs(self):
        n1 = main.create_notice(
            main.NoticeCreateRequest(title="Holiday Notice", message="Office closed", isActive=True),
            current_user=self.admin,
        )["notice"]
        n2 = main.create_notice(
            main.NoticeCreateRequest(title="Draft Notice", message="Hidden", isActive=False),
            current_user=self.admin,
        )["notice"]

        active_list = main.list_active_notices(current_user=self.admin)["notices"]
        self.assertEqual(len(active_list), 1)
        self.assertEqual(active_list[0]["noticeId"], n1["noticeId"])

        main.update_notice_status(
            n2["noticeId"], main.NoticeUpdateRequest(isActive=True), current_user=self.admin
        )
        self.assertEqual(len(main.list_active_notices(current_user=self.admin)["notices"]), 2)

        main.delete_notice(n1["noticeId"], current_user=self.admin)
        self.assertEqual(len(main.list_all_notices(current_user=self.admin)["notices"]), 1)

        logs_res = main.get_audit_logs(action="CREATE_NOTICE", actorId="ALL", limit=50, current_user=self.admin)
        self.assertEqual(len(logs_res["logs"]), 2)
        self.assertIn("CREATE_NOTICE", logs_res["actions"])
        self.assertIn("ADM001", logs_res["actors"])


if __name__ == "__main__":
    unittest.main()
