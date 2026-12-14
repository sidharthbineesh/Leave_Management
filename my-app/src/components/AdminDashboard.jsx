import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    clearMarkError,
    clearPreview,
    fetchApprovalsOverview,
    fetchPolicy,
    logout,
    markEmployeeLeave,
    previewLeaveDays,
    reviewLeave,
    updateEmployeeOtherEntitlement,
    updatePolicy,
} from "../store/leaveSlice";

function getLeaveBadgeClass(leaveType) {
    if (leaveType === "Sick Leave") return "type-badge badge-sick";
    if (leaveType === "Other Leave") return "type-badge badge-other";
    return "type-badge badge-casual";
}

function AdminDashboard() {
    const dispatch = useDispatch();
    const {
        currentUser,
        approvalEmployees,
        approvalLeaves,
        approvalsLoading,
        reviewingId,
        markLoading,
        approvalsError,
        markError,
        previewResult,
        previewError,
        policy,
        policyLoading,
        policyError,
    } = useSelector((state) => state.leaves);
    const [selectedEmployee, setSelectedEmployee] = useState("ALL");
    const [selectedType, setSelectedType] = useState("ALL");
    const [selectedStatus, setSelectedStatus] = useState("ALL");
    const [comments, setComments] = useState({});

    const [isMarkOpen, setIsMarkOpen] = useState(false);
    const [markEmpId, setMarkEmpId] = useState("");
    const [markType, setMarkType] = useState("Casual Leave");
    const [markCategory, setMarkCategory] = useState("");
    const [markDate, setMarkDate] = useState("");
    const [markEndDate, setMarkEndDate] = useState("");
    const [markIncludeWeekends, setMarkIncludeWeekends] = useState(false);
    const [markReason, setMarkReason] = useState("");

    // Admin inline Other Leave quota editor
    const [editingQuotaId, setEditingQuotaId] = useState(null);
    const [quotaDraft, setQuotaDraft] = useState("");
    const [quotaMessage, setQuotaMessage] = useState("");

    // Admin Leave Policy & Other Categories form
    const [casualDefault, setCasualDefault] = useState(12);
    const [sickDefault, setSickDefault] = useState(6);
    const [otherDefault, setOtherDefault] = useState(5);
    const [categories, setCategories] = useState([]);
    const [newCategoryName, setNewCategoryName] = useState("");
    const [policySavedMsg, setPolicySavedMsg] = useState("");

    useEffect(() => {
        if (isMarkOpen && markEmpId && markDate && markEndDate) {
            dispatch(
                previewLeaveDays({
                    startDate: markDate,
                    endDate: markEndDate,
                    includeWeekends: markIncludeWeekends,
                    employeeId: markEmpId,
                })
            );
        } else {
            dispatch(clearPreview());
        }
    }, [dispatch, isMarkOpen, markEmpId, markDate, markEndDate, markIncludeWeekends]);

    useEffect(() => {
        if (currentUser?.id) {
            dispatch(fetchApprovalsOverview());
            dispatch(fetchPolicy());
        }
    }, [dispatch, currentUser?.id]);

    useEffect(() => {
        if (policy) {
            setCasualDefault(policy.defaultCasualEntitlement ?? 12);
            setSickDefault(policy.defaultSickEntitlement ?? 6);
            setOtherDefault(policy.defaultOtherEntitlement ?? 5);
            setCategories(policy.otherCategories || []);
        }
    }, [policy]);

    if (!currentUser) return null;

    const isAdmin = currentUser.role === "admin";
    const activeCategories = (policy?.otherCategories || []).filter(
        (cat) => cat.isActive !== false
    );

    const markableEmployees = approvalEmployees.filter(
        (emp) => emp.id !== currentUser.id
    );

    const pendingLeaves = approvalLeaves.filter(
        (item) => item.status === "Pending" && item.employeeId !== currentUser.id
    );

    const filteredLeaves = approvalLeaves.filter((item) => {
        const matchesEmployee =
            selectedEmployee === "ALL" || item.employeeId === selectedEmployee;
        const matchesType =
            selectedType === "ALL" || item.leaveType === selectedType;
        const matchesStatus =
            selectedStatus === "ALL" || item.status === selectedStatus;
        return matchesEmployee && matchesType && matchesStatus;
    });

    const handleOpenMark = () => {
        dispatch(clearMarkError());
        dispatch(clearPreview());
        setMarkEmpId(markableEmployees[0]?.id || "");
        setMarkType("Casual Leave");
        setMarkCategory(activeCategories[0]?.name || "");
        setMarkDate("");
        setMarkEndDate("");
        setMarkIncludeWeekends(false);
        setMarkReason("");
        setIsMarkOpen(true);
    };

    const handleMarkSubmit = async (e) => {
        e.preventDefault();
        try {
            await dispatch(
                markEmployeeLeave({
                    employeeId: markEmpId,
                    leaveType: markType,
                    startDate: markDate,
                    endDate: markEndDate,
                    includeWeekends: markIncludeWeekends,
                    reason: markReason,
                    otherCategory: markType === "Other Leave" ? markCategory : null,
                })
            ).unwrap();
            dispatch(clearPreview());
            setIsMarkOpen(false);
        } catch {
            // markError is stored in Redux state
        }
    };

    const handleReview = (leaveId, decision) => {
        dispatch(
            reviewLeave({
                leaveId,
                decision,
                comment: comments[leaveId] || "",
            })
        );
    };

    const handleSaveOtherQuota = async (empId) => {
        setQuotaMessage("");
        try {
            await dispatch(
                updateEmployeeOtherEntitlement({
                    empId,
                    otherEntitlement: Number(quotaDraft),
                })
            ).unwrap();
            setEditingQuotaId(null);
            setQuotaMessage(`Updated Other Leave entitlement for ${empId}.`);
        } catch {
            // policyError shown in UI
        }
    };

    const handleAddCategory = () => {
        const trimmed = newCategoryName.trim();
        if (!trimmed) return;
        if (categories.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
            return;
        }
        setPolicySavedMsg("");
        setCategories((prev) => [...prev, { name: trimmed, isActive: true }]);
        setNewCategoryName("");
    };

    const handleToggleCategory = (name) => {
        setPolicySavedMsg("");
        setCategories((prev) =>
            prev.map((c) => (c.name === name ? { ...c, isActive: !c.isActive } : c))
        );
    };

    const handleRemoveCategory = (name) => {
        setPolicySavedMsg("");
        setCategories((prev) => prev.filter((c) => c.name !== name));
    };

    const handleSavePolicy = async (e) => {
        e.preventDefault();
        setPolicySavedMsg("");
        try {
            await dispatch(
                updatePolicy({
                    defaultCasualEntitlement: Number(casualDefault),
                    defaultSickEntitlement: Number(sickDefault),
                    defaultOtherEntitlement: Number(otherDefault),
                    otherCategories: categories,
                })
            ).unwrap();
            setPolicySavedMsg("Leave policy and Other Leave categories saved.");
        } catch {
            // policyError shown in UI
        }
    };

    return (
        <div className="dashboard-page">
            <header className="dashboard-header">
                <div>
                    <div className="title-row">
                        <h1>{currentUser.name}</h1>
                        <span className="role-badge">{currentUser.role}</span>
                    </div>
                    <p className="subtitle">
                        {currentUser.id} • {currentUser.email} • Leave Year {currentUser.year}
                    </p>
                </div>
                <div className="header-actions">
                    <button
                        type="button"
                        className="btn-secondary"
                        disabled={approvalsLoading}
                        onClick={() => {
                            dispatch(fetchApprovalsOverview());
                            dispatch(fetchPolicy());
                        }}
                    >
                        {approvalsLoading ? "Refreshing..." : "Refresh"}
                    </button>
                    <button
                        type="button"
                        className="btn-logout"
                        onClick={() => dispatch(logout())}
                    >
                        Logout
                    </button>
                </div>
            </header>

            {approvalsError && <p className="error-message">{approvalsError}</p>}

            <section className="admin-section">
                <div className="section-header-row">
                    <h2>Pending Approvals ({pendingLeaves.length})</h2>
                    <button
                        type="button"
                        className="btn-primary"
                        disabled={markableEmployees.length === 0}
                        onClick={handleOpenMark}
                    >
                        Mark Employee Leave
                    </button>
                </div>

                {isMarkOpen && (
                    <form className="leave-form" onSubmit={handleMarkSubmit}>
                        <h3>Mark Leave on Behalf of Employee</h3>

                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="markEmpId">Employee</label>
                                <select
                                    id="markEmpId"
                                    value={markEmpId}
                                    onChange={(e) => setMarkEmpId(e.target.value)}
                                    required
                                >
                                    {markableEmployees.map((emp) => (
                                        <option key={emp.id} value={emp.id}>
                                            {emp.name} ({emp.id}) — {emp.casualAvailable}C /{" "}
                                            {emp.sickAvailable}S / {emp.otherAvailable ?? 0}O left
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="form-group">
                                <label htmlFor="markType">Leave Type</label>
                                <select
                                    id="markType"
                                    value={markType}
                                    onChange={(e) => {
                                        const next = e.target.value;
                                        setMarkType(next);
                                        if (next === "Other Leave" && !markCategory) {
                                            setMarkCategory(activeCategories[0]?.name || "");
                                        }
                                    }}
                                >
                                    <option value="Casual Leave">Casual Leave</option>
                                    <option value="Sick Leave">Sick Leave</option>
                                    <option
                                        value="Other Leave"
                                        disabled={activeCategories.length === 0}
                                    >
                                        Other Leave
                                    </option>
                                </select>
                            </div>

                            <div className="form-group">
                                <label htmlFor="markDate">Start Date</label>
                                <input
                                    id="markDate"
                                    type="date"
                                    value={markDate}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setMarkDate(val);
                                        if (!markEndDate || markEndDate < val) {
                                            setMarkEndDate(val);
                                        }
                                    }}
                                    required
                                />
                            </div>
                        </div>

                        {markType === "Other Leave" && (
                            <div className="form-row">
                                <div className="form-group">
                                    <label htmlFor="markCategory">Other Leave Category</label>
                                    <select
                                        id="markCategory"
                                        value={markCategory}
                                        onChange={(e) => setMarkCategory(e.target.value)}
                                        required
                                    >
                                        {activeCategories.length === 0 ? (
                                            <option value="">No active categories</option>
                                        ) : (
                                            activeCategories.map((cat) => (
                                                <option key={cat.name} value={cat.name}>
                                                    {cat.name}
                                                </option>
                                            ))
                                        )}
                                    </select>
                                </div>
                            </div>
                        )}

                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="markEndDate">End Date</label>
                                <input
                                    id="markEndDate"
                                    type="date"
                                    min={markDate || undefined}
                                    value={markEndDate}
                                    onChange={(e) => setMarkEndDate(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-group form-span-2">
                                <label htmlFor="markReason">Reason</label>
                                <input
                                    id="markReason"
                                    type="text"
                                    placeholder="e.g., Unreported absence / forgot to apply"
                                    value={markReason}
                                    onChange={(e) => setMarkReason(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

                        {markDate && markEndDate && markDate !== markEndDate && (
                            <label className="checkbox-row">
                                <input
                                    type="checkbox"
                                    checked={markIncludeWeekends}
                                    onChange={(e) => setMarkIncludeWeekends(e.target.checked)}
                                />
                                <span>Explicitly count weekend days in this range</span>
                            </label>
                        )}

                        {previewResult && (
                            <div className="preview-box">
                                <strong>{previewResult.days} working leave day(s)</strong> will be
                                counted ({previewResult.countedDates.join(", ")}).
                                {previewResult.skippedWeekends.length > 0 && (
                                    <span className="preview-skipped">
                                        {" "}• Skipped non-working days:{" "}
                                        {previewResult.skippedWeekends.join(", ")}
                                    </span>
                                )}
                                {previewResult.skippedHolidays.length > 0 && (
                                    <span className="preview-skipped">
                                        {" "}• Skipped holidays:{" "}
                                        {previewResult.skippedHolidays
                                            .map((h) => `${h.date} (${h.name})`)
                                            .join(", ")}
                                    </span>
                                )}
                            </div>
                        )}

                        {previewError && <p className="error-message">{previewError}</p>}

                        {markError && <p className="error-message">{markError}</p>}

                        <div className="form-actions">
                            <button
                                type="submit"
                                className="btn-primary"
                                disabled={markLoading}
                            >
                                {markLoading ? "Saving..." : "Save & Approve"}
                            </button>
                            <button
                                type="button"
                                className="btn-secondary"
                                onClick={() => {
                                    dispatch(clearMarkError());
                                    dispatch(clearPreview());
                                    setIsMarkOpen(false);
                                }}
                            >
                                Cancel
                            </button>
                        </div>
                    </form>
                )}

                {pendingLeaves.length === 0 ? (
                    <p className="empty-history">No pending requests waiting for approval.</p>
                ) : (
                    <ul className="history-list">
                        {pendingLeaves.map((item) => {
                            const isBusy = reviewingId === item.id;
                            return (
                                <li key={item.id} className="history-item pending-card">
                                    <div className="pending-info">
                                        <div className="history-title-row">
                                            <strong>{item.employeeName}</strong> ({item.employeeId}) •{" "}
                                            <span className={getLeaveBadgeClass(item.leaveType)}>
                                                {item.leaveType}
                                            </span>
                                            {item.otherCategory && (
                                                <span className="category-chip">
                                                    {item.otherCategory}
                                                </span>
                                            )}
                                            • {item.days} day(s) (
                                            <strong>
                                                {item.startDate === item.endDate
                                                    ? item.startDate
                                                    : `${item.startDate} → ${item.endDate}`}
                                            </strong>
                                            )
                                        </div>
                                        <p className="history-reason">{item.reason}</p>
                                        <input
                                            type="text"
                                            className="comment-input"
                                            placeholder="Optional approval/rejection note..."
                                            value={comments[item.id] || ""}
                                            onChange={(e) =>
                                                setComments((prev) => ({
                                                    ...prev,
                                                    [item.id]: e.target.value,
                                                }))
                                            }
                                        />
                                    </div>

                                    <div className="review-actions">
                                        <button
                                            type="button"
                                            className="btn-approve"
                                            disabled={isBusy}
                                            onClick={() => handleReview(item.id, "Approved")}
                                        >
                                            {isBusy ? "..." : "Approve"}
                                        </button>
                                        <button
                                            type="button"
                                            className="btn-reject"
                                            disabled={isBusy}
                                            onClick={() => handleReview(item.id, "Rejected")}
                                        >
                                            {isBusy ? "..." : "Reject"}
                                        </button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>

            <section className="admin-section">
                <h2>Employee Leave Balances ({currentUser.year})</h2>
                {quotaMessage && <p className="success-message">{quotaMessage}</p>}
                {policyError && <p className="error-message">{policyError}</p>}
                <div className="table-wrapper">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Employee</th>
                                <th>Role</th>
                                <th>Casual (App / Pen / Avail)</th>
                                <th>Sick (App / Pen / Avail)</th>
                                <th>Other (App / Pen / Avail)</th>
                                <th>Total Avail</th>
                            </tr>
                        </thead>
                        <tbody>
                            {approvalEmployees.map((emp) => {
                                const otherEnt = emp.otherEntitlement ?? 0;
                                const otherApp = emp.otherApproved ?? 0;
                                const otherPen = emp.otherPending ?? 0;
                                const otherAvail = emp.otherAvailable ?? 0;
                                const totalAvail =
                                    emp.casualAvailable + emp.sickAvailable + otherAvail;
                                const isEditing = editingQuotaId === emp.id;
                                return (
                                    <tr key={emp.id}>
                                        <td>
                                            <strong>{emp.name}</strong> ({emp.id})
                                        </td>
                                        <td>
                                            <span className="role-badge">{emp.role}</span>
                                        </td>
                                        <td>
                                            {emp.casualApproved} / {emp.casualPending} /{" "}
                                            <strong>{emp.casualAvailable}</strong>
                                        </td>
                                        <td>
                                            {emp.sickApproved} / {emp.sickPending} /{" "}
                                            <strong>{emp.sickAvailable}</strong>
                                        </td>
                                        <td>
                                            <div className="other-quota-cell">
                                                <span>
                                                    {otherApp} / {otherPen} /{" "}
                                                    <strong>{otherAvail}</strong>{" "}
                                                    <span className="quota-cap">(of {otherEnt})</span>
                                                </span>
                                                {isAdmin && !isEditing && (
                                                    <button
                                                        type="button"
                                                        className="btn-link-sm"
                                                        onClick={() => {
                                                            setQuotaMessage("");
                                                            setEditingQuotaId(emp.id);
                                                            setQuotaDraft(String(otherEnt));
                                                        }}
                                                    >
                                                        Edit
                                                    </button>
                                                )}
                                                {isAdmin && isEditing && (
                                                    <div className="inline-quota-edit">
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            value={quotaDraft}
                                                            onChange={(e) => setQuotaDraft(e.target.value)}
                                                        />
                                                        <button
                                                            type="button"
                                                            className="btn-save-sm"
                                                            onClick={() => handleSaveOtherQuota(emp.id)}
                                                        >
                                                            Save
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn-cancel-sm"
                                                            onClick={() => setEditingQuotaId(null)}
                                                        >
                                                            ✕
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                        <td>
                                            <strong>{totalAvail}</strong>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </section>

            {isAdmin && (
                <section className="admin-section">
                    <h2>Leave Policy &amp; Other Leave Categories</h2>
                    {policySavedMsg && <p className="success-message">{policySavedMsg}</p>}
                    <form className="policy-form" onSubmit={handleSavePolicy}>
                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="casualDefault">Default Casual Entitlement</label>
                                <input
                                    id="casualDefault"
                                    type="number"
                                    min="0"
                                    value={casualDefault}
                                    onChange={(e) => {
                                        setPolicySavedMsg("");
                                        setCasualDefault(e.target.value);
                                    }}
                                    required
                                />
                            </div>
                            <div className="form-group">
                                <label htmlFor="sickDefault">Default Sick Entitlement</label>
                                <input
                                    id="sickDefault"
                                    type="number"
                                    min="0"
                                    value={sickDefault}
                                    onChange={(e) => {
                                        setPolicySavedMsg("");
                                        setSickDefault(e.target.value);
                                    }}
                                    required
                                />
                            </div>
                            <div className="form-group">
                                <label htmlFor="otherDefault">Default Other Leave Entitlement</label>
                                <input
                                    id="otherDefault"
                                    type="number"
                                    min="0"
                                    value={otherDefault}
                                    onChange={(e) => {
                                        setPolicySavedMsg("");
                                        setOtherDefault(e.target.value);
                                    }}
                                    required
                                />
                            </div>
                        </div>

                        <div className="form-group">
                            <label>Other Leave Categories</label>
                            <div className="holiday-form">
                                <input
                                    type="text"
                                    placeholder="Add new category (e.g., Sabbatical)"
                                    value={newCategoryName}
                                    onChange={(e) => setNewCategoryName(e.target.value)}
                                />
                                <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={handleAddCategory}
                                >
                                    Add Category
                                </button>
                            </div>

                            {categories.length > 0 && (
                                <ul className="compact-list">
                                    {categories.map((cat) => (
                                        <li key={cat.name} className="compact-item">
                                            <span>
                                                <strong>{cat.name}</strong>{" "}
                                                <span
                                                    className={`status-badge ${
                                                        cat.isActive ? "status-approved" : "status-cancelled"
                                                    }`}
                                                >
                                                    {cat.isActive ? "Active" : "Inactive"}
                                                </span>
                                            </span>
                                            <div className="review-actions">
                                                <button
                                                    type="button"
                                                    className="btn-secondary btn-xs"
                                                    onClick={() => handleToggleCategory(cat.name)}
                                                >
                                                    {cat.isActive ? "Disable" : "Enable"}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn-cancel-sm"
                                                    onClick={() => handleRemoveCategory(cat.name)}
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        <div className="form-actions">
                            <button
                                type="submit"
                                className="btn-primary"
                                disabled={policyLoading}
                            >
                                {policyLoading ? "Saving..." : "Save Policy"}
                            </button>
                        </div>
                    </form>
                </section>
            )}

            <section className="history-section">
                <div className="section-header-row">
                    <h2>Team Leave History ({filteredLeaves.length})</h2>
                    <div className="filter-bar">
                        <select
                            value={selectedEmployee}
                            onChange={(e) => setSelectedEmployee(e.target.value)}
                        >
                            <option value="ALL">All Employees</option>
                            {approvalEmployees.map((emp) => (
                                <option key={emp.id} value={emp.id}>
                                    {emp.name} ({emp.id})
                                </option>
                            ))}
                        </select>

                        <select
                            value={selectedType}
                            onChange={(e) => setSelectedType(e.target.value)}
                        >
                            <option value="ALL">All Leave Types</option>
                            <option value="Casual Leave">Casual Leave</option>
                            <option value="Sick Leave">Sick Leave</option>
                            <option value="Other Leave">Other Leave</option>
                        </select>

                        <select
                            value={selectedStatus}
                            onChange={(e) => setSelectedStatus(e.target.value)}
                        >
                            <option value="ALL">All Statuses</option>
                            <option value="Pending">Pending</option>
                            <option value="Approved">Approved</option>
                            <option value="Rejected">Rejected</option>
                            <option value="Cancelled">Cancelled</option>
                        </select>
                    </div>
                </div>

                {approvalsLoading && approvalLeaves.length === 0 ? (
                    <p className="empty-history">Loading leave records...</p>
                ) : filteredLeaves.length === 0 ? (
                    <p className="empty-history">No matching leave records found.</p>
                ) : (
                    <ul className="history-list">
                        {filteredLeaves.map((item) => (
                            <li key={item.id} className="history-item">
                                <div>
                                    <div className="history-title-row">
                                        <strong>{item.employeeName}</strong> ({item.employeeId}) •{" "}
                                        <span className={getLeaveBadgeClass(item.leaveType)}>
                                            {item.leaveType}
                                        </span>
                                        {item.otherCategory && (
                                            <span className="category-chip">
                                                {item.otherCategory}
                                            </span>
                                        )}
                                        • {item.days} day(s)
                                        <span
                                            className={`status-badge status-${item.status.toLowerCase()}`}
                                        >
                                            {item.status}
                                        </span>
                                    </div>
                                    <p className="history-reason">{item.reason}</p>
                                    {item.reviewComment && (
                                        <p className="history-note">Note: {item.reviewComment}</p>
                                    )}
                                </div>
                                <span className="history-date">
                                    {item.startDate === item.endDate
                                        ? item.startDate
                                        : `${item.startDate} → ${item.endDate}`}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

export default AdminDashboard;