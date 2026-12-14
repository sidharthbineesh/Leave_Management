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

    def distinct(self, field, query=None):
        seen = []
        for doc in self.docs:
            if self._matches(doc, query or {}) and field in doc:
                val = doc[field]
                if val not in seen:
                    seen.append(val)
        return seen


class AnnualResetTests(unittest.TestCase):
    def setUp(self):
        self.users = FakeCollection(
            [
                {
                    "empId": "ADM001",
                    "name": "HR Admin",
                    "email": "admin@company.com",
                    "role": "admin",
                    "team": "HR",
                    "isActive": True,
                },
                {
                    "empId": "EMP001",
                    "name": "John Doe",
                    "email": "john.doe@company.com",
                    "role": "employee",
                    "team": "Operations",
                    "isActive": True,
                },
            ]
        )
        self.balances = FakeCollection(
            [
                {
                    "employeeId": "ADM001",
                    "year": 2026,
                    "casualEntitlement": 12,
                    "casualApproved": 0,
                    "casualPending": 0,
                    "casualExpired": 0,
                    "sickEntitlement": 6,
                    "sickApproved": 0,
                    "sickPending": 0,
                    "sickExpired": 0,
                    "otherEntitlement": 5,
                    "otherApproved": 0,
                    "otherPending": 0,
                    "otherExpired": 0,
                    "isClosed": False,
                },
                {
                    "employeeId": "EMP001",
                    "year": 2026,
                    "casualEntitlement": 12,
                    "casualApproved": 8,
                    "casualPending": 2,
                    "casualExpired": 0,
                    "sickEntitlement": 6,
                    "sickApproved": 3,
                    "sickPending": 0,
                    "sickExpired": 0,
                    "otherEntitlement": 5,
                    "otherApproved": 1,
                    "otherPending": 0,
                    "otherExpired": 0,
                    "isClosed": False,
                },
            ]
        )
        self.leaves = FakeCollection(
            [
                {
                    "leaveId": "LV-2026-APP",
                    "year": 2026,
                    "employeeId": "EMP001",
                    "employeeName": "John Doe",
                    "employeeEmail": "john.doe@company.com",
                    "leaveType": "Casual Leave",
                    "startDate": "2026-05-04",
                    "endDate": "2026-05-13",
                    "days": 8,
                    "reason": "Annual break",
                    "status": "Approved",
                    "createdAt": "2026-05-01T09:00:00+00:00",
                },
                {
                    "leaveId": "LV-2026-PEN",
                    "year": 2026,
                    "employeeId": "EMP001",
                    "employeeName": "John Doe",
                    "employeeEmail": "john.doe@company.com",
                    "leaveType": "Casual Leave",
                    "startDate": "2026-12-29",
                    "endDate": "2026-12-30",
                    "days": 2,
                    "reason": "Pending year-end leave",
                    "status": "Pending",
                    "createdAt": "2026-12-20T09:00:00+00:00",
                },
            ]
        )
        self.policies = FakeCollection(
            [
                {
                    "configId": "default",
                    "defaultCasualEntitlement": 12,
                    "defaultSickEntitlement": 6,
                    "defaultOtherEntitlement": 5,
                    "otherCategories": [{"name": "Study / Exam", "isActive": True}],
                }
            ]
        )
        self.resets = FakeCollection()
        self.audit = FakeCollection()
        self.schedules = FakeCollection()

        self.patchers = [
            patch.object(main, "users_collection", self.users),
            patch.object(main, "balances_collection", self.balances),
            patch.object(main, "leaves_collection", self.leaves),
            patch.object(main, "policies_collection", self.policies),
            patch.object(main, "resets_collection", self.resets),
            patch.object(main, "audit_collection", self.audit),
            patch("calendar_utils.schedules_collection", self.schedules),
        ]
        for p in self.patchers:
            p.start()

    def tearDown(self):
        for p in self.patchers:
            p.stop()

    def test_annual_reset_closes_prior_year_expires_unused_and_is_idempotent(self):
        first = main.run_annual_reset(2027, actor_id="ADM001")
        self.assertEqual(first["closedBalancesCount"], 2)
        self.assertEqual(first["cancelledPendingCount"], 1)
        self.assertEqual(first["createdAllocationsCount"], 2)

        bal_2026 = self.balances.find_one({"employeeId": "EMP001", "year": 2026})
        self.assertTrue(bal_2026["isClosed"])
        self.assertEqual(bal_2026["casualApproved"], 8)
        self.assertEqual(bal_2026["casualPending"], 0)
        self.assertEqual(bal_2026["casualExpired"], 4)
        self.assertEqual(bal_2026["sickApproved"], 3)
        self.assertEqual(bal_2026["sickExpired"], 3)
        self.assertEqual(bal_2026["otherApproved"], 1)
        self.assertEqual(bal_2026["otherExpired"], 4)

        stale_leave = self.leaves.find_one({"leaveId": "LV-2026-PEN"})
        self.assertEqual(stale_leave["status"], "Cancelled")

        # Historical approved leave record must be retained permanently
        self.assertIsNotNone(self.leaves.find_one({"leaveId": "LV-2026-APP"}))

        bal_2027 = self.balances.find_one({"employeeId": "EMP001", "year": 2027})
        self.assertFalse(bal_2027["isClosed"])
        self.assertEqual(bal_2027["casualEntitlement"], 12)
        self.assertEqual(bal_2027["casualApproved"], 0)
        self.assertEqual(bal_2027["sickEntitlement"], 6)
        self.assertEqual(bal_2027["otherEntitlement"], 5)

        # Simulate 2027 usage, then re-run reset for 2027 to verify idempotency
        self.balances.update_one(
            {"employeeId": "EMP001", "year": 2027}, {"$inc": {"casualApproved": 2}}
        )
        second = main.run_annual_reset(2027, actor_id="ADM001")
        self.assertEqual(second["closedBalancesCount"], 0)
        self.assertEqual(second["cancelledPendingCount"], 0)
        self.assertEqual(second["createdAllocationsCount"], 0)
        self.assertEqual(second["existingAllocationsCount"], 2)

        bal_2027_after = self.balances.find_one({"employeeId": "EMP001", "year": 2027})
        self.assertEqual(bal_2027_after["casualApproved"], 2)
        self.assertEqual(
            len(list(self.balances.find({"employeeId": "EMP001", "year": 2027}))), 1
        )

    def test_yearly_report_and_closed_year_mutation_guard(self):
        main.run_annual_reset(2027, actor_id="SYSTEM")
        admin_user = self.users.find_one({"empId": "ADM001"})
        emp_user = self.users.find_one({"empId": "EMP001"})

        with patch.object(main, "get_current_year", return_value=2027):
            main._last_reset_year = 2027
            report = main.get_yearly_report(year=2026, current_user=admin_user)

        self.assertEqual(report["year"], 2026)
        self.assertTrue(report["isClosed"])
        self.assertIn(2026, report["availableYears"])
        self.assertIn(2027, report["availableYears"])
        self.assertEqual(report["totals"]["cancelledCount"], 1)
        self.assertEqual(report["totals"]["cancelledDays"], 2)

        # Add a synthetic pending leave in closed 2026 to verify guards refuse modification
        self.leaves.insert_one(
            {
                "leaveId": "LV-2026-STALE",
                "year": 2026,
                "employeeId": "EMP001",
                "employeeName": "John Doe",
                "employeeEmail": "john.doe@company.com",
                "leaveType": "Casual Leave",
                "startDate": "2026-12-31",
                "endDate": "2026-12-31",
                "days": 1,
                "reason": "Test",
                "status": "Pending",
            }
        )
        with patch.object(main, "get_current_year", return_value=2027):
            main._last_reset_year = 2027
            with self.assertRaises(HTTPException) as ctx_cancel:
                main.cancel_pending_leave("LV-2026-STALE", current_user=emp_user)
            self.assertEqual(ctx_cancel.exception.status_code, 400)

            with self.assertRaises(HTTPException) as ctx_review:
                main.review_leave(
                    "LV-2026-STALE",
                    main.ReviewLeaveRequest(decision="Approved", comment=""),
                    current_user=admin_user,
                )
            self.assertEqual(ctx_review.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
