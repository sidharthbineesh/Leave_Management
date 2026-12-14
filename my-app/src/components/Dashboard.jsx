import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    applyLeave,
    cancelLeave,
    clearLeaveError,
    clearPreview,
    fetchPolicy,
    logout,
    previewLeaveDays,
} from "../store/leaveSlice";

function getLeaveBadgeClass(leaveType) {
    if (leaveType === "Sick Leave") return "type-badge badge-sick";
    if (leaveType === "Other Leave") return "type-badge badge-other";
    return "type-badge badge-casual";
}

function Dashboard() {
    const dispatch = useDispatch();
    const {
        currentUser: employee,
        leaveLoading,
        leaveError,
        previewResult,
        previewError,
        policy,
    } = useSelector((state) => state.leaves);

    const [isFormOpen, setIsFormOpen] = useState(false);
    const [leaveType, setLeaveType] = useState("Casual Leave");
    const [otherCategory, setOtherCategory] = useState("");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [includeWeekends, setIncludeWeekends] = useState(false);
    const [reason, setReason] = useState("");

    useEffect(() => {
        if (employee?.id && !policy) {
            dispatch(fetchPolicy());
        }
    }, [dispatch, employee?.id, policy]);

    useEffect(() => {
        if (isFormOpen && startDate && endDate) {
            dispatch(previewLeaveDays({ startDate, endDate, includeWeekends }));
        } else {
            dispatch(clearPreview());
        }
    }, [dispatch, isFormOpen, startDate, endDate, includeWeekends]);

    if (!employee) return null;

    const activeCategories = (policy?.otherCategories || []).filter(
        (cat) => cat.isActive !== false
    );

    const sickRemaining = employee.sickAvailable ?? 0;
    const casualRemaining = employee.casualAvailable ?? 0;
    const otherEntitlement = employee.otherEntitlement ?? 0;
    const otherApproved = employee.otherApproved ?? 0;
    const otherPending = employee.otherPending ?? 0;
    const otherRemaining = employee.otherAvailable ?? 0;

    const totalFixed = employee.sickEntitlement + employee.casualEntitlement;
    const totalRemaining = sickRemaining + casualRemaining + otherRemaining;
    const noLeavesLeft = totalRemaining <= 0;

    const handleOpenForm = () => {
        if (noLeavesLeft) return;
        dispatch(clearLeaveError());
        dispatch(clearPreview());
        const initialType =
            casualRemaining > 0
                ? "Casual Leave"
                : sickRemaining > 0
                    ? "Sick Leave"
                    : "Other Leave";
        setLeaveType(initialType);
        setOtherCategory(activeCategories[0]?.name || "");
        setStartDate("");
        setEndDate("");
        setIncludeWeekends(false);
        setReason("");
        setIsFormOpen(true);
    };

    const handleCloseForm = () => {
        dispatch(clearLeaveError());
        dispatch(clearPreview());
        setIsFormOpen(false);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            await dispatch(
                applyLeave({
                    leaveType,
                    startDate,
                    endDate,
                    includeWeekends,
                    reason,
                    otherCategory: leaveType === "Other Leave" ? otherCategory : null,
                })
            ).unwrap();
            dispatch(clearPreview());
            setIsFormOpen(false);
        } catch {
            // leaveError is stored in Redux state
        }
    };

    const history = employee.leaveHistory || [];
    const otherHistory = employee.otherLeaveHistory || [];

    const renderHistoryList = (items, emptyText) => {
        if (items.length === 0) {
            return <p className="empty-history">{emptyText}</p>;
        }
        return (
            <ul className="history-list">
                {items.map((item) => (
                    <li key={item.id} className="history-item">
                        <div>
                            <div className="history-title-row">
                                <span className={getLeaveBadgeClass(item.leaveType)}>
                                    {item.leaveType}
                                </span>
                                {item.otherCategory && (
                                    <span className="category-chip">{item.otherCategory}</span>
                                )}
                                <span>• {item.days} day(s)</span>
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

                        <div className="history-right">
                            <span className="history-date">
                                {item.startDate === item.endDate
                                    ? item.startDate
                                    : `${item.startDate} → ${item.endDate}`}
                            </span>
                            {item.status === "Pending" && (
                                <button
                                    type="button"
                                    className="btn-cancel-sm"
                                    disabled={leaveLoading}
                                    onClick={() => dispatch(cancelLeave(item.id))}
                                >
                                    Cancel
                                </button>
                            )}
                        </div>
                    </li>
                ))}
            </ul>
        );
    };

    return (
        <div className="dashboard-page">
            <header className="dashboard-header">
                <div>
                    <div className="title-row">
                        <h1>Welcome, {employee.name}</h1>
                        <span className="role-badge">{employee.role}</span>
                    </div>
                    <p className="subtitle">
                        {employee.id} • {employee.email} • Leave Year {employee.year}
                    </p>
                </div>
                <button
                    type="button"
                    className="btn-logout"
                    onClick={() => dispatch(logout())}
                >
                    Logout
                </button>
            </header>

            <section className="summary-grid summary-grid-5">
                <div className="summary-card">
                    <span className="card-label">Annual Core ({employee.year})</span>
                    <strong className="card-value">{totalFixed}</strong>
                    <span className="card-meta">
                        {employee.casualEntitlement} Casual + {employee.sickEntitlement} Sick
                    </span>
                </div>

                <div className="summary-card card-casual">
                    <span className="card-label">Casual Leave</span>
                    <strong className="card-value">
                        {employee.casualApproved} / {employee.casualEntitlement}
                    </strong>
                    <span className="card-meta">
                        {employee.casualPending} pending • {casualRemaining} available
                    </span>
                </div>

                <div className="summary-card card-sick">
                    <span className="card-label">Sick Leave</span>
                    <strong className="card-value">
                        {employee.sickApproved} / {employee.sickEntitlement}
                    </strong>
                    <span className="card-meta">
                        {employee.sickPending} pending • {sickRemaining} available
                    </span>
                </div>

                <div className="summary-card card-other">
                    <span className="card-label">Other Leave</span>
                    <strong className="card-value">
                        {otherApproved} / {otherEntitlement}
                    </strong>
                    <span className="card-meta">
                        {otherPending} pending • {otherRemaining} available
                    </span>
                </div>

                <div className="summary-card">
                    <span className="card-label">Total Available</span>
                    <strong className="card-value">{totalRemaining}</strong>
                    <span className="card-meta">
                        {noLeavesLeft
                            ? "No leaves available"
                            : `Core: ${casualRemaining + sickRemaining} • Other: ${otherRemaining}`}
                    </span>
                </div>
            </section>

            <section className="apply-section">
                <div className="apply-bar">
                    <button
                        type="button"
                        className="btn-primary"
                        disabled={noLeavesLeft}
                        onClick={handleOpenForm}
                    >
                        Apply for Leave
                    </button>
                    {noLeavesLeft && (
                        <span className="no-leaves-note">
                            You have used or reserved all allocated leaves for {employee.year}.
                        </span>
                    )}
                    {!noLeavesLeft && employee.role === "admin" && (
                        <span className="info-note">
                            Admin leave requests are auto-approved immediately.
                        </span>
                    )}
                </div>

                {isFormOpen && (
                    <form className="leave-form" onSubmit={handleSubmit}>
                        <h2>New Leave Request</h2>

                        <div className="form-row">
                            <div className="form-group">
                                <label htmlFor="leaveType">Leave Type</label>
                                <select
                                    id="leaveType"
                                    value={leaveType}
                                    onChange={(e) => {
                                        const nextType = e.target.value;
                                        setLeaveType(nextType);
                                        if (nextType === "Other Leave" && !otherCategory) {
                                            setOtherCategory(activeCategories[0]?.name || "");
                                        }
                                    }}
                                >
                                    <option value="Casual Leave" disabled={casualRemaining <= 0}>
                                        Casual Leave ({casualRemaining} available)
                                    </option>
                                    <option value="Sick Leave" disabled={sickRemaining <= 0}>
                                        Sick Leave ({sickRemaining} available)
                                    </option>
                                    <option
                                        value="Other Leave"
                                        disabled={otherRemaining <= 0 || activeCategories.length === 0}
                                    >
                                        Other Leave ({otherRemaining} available)
                                    </option>
                                </select>
                            </div>

                            <div className="form-group">
                                <label htmlFor="startDate">Start Date</label>
                                <input
                                    id="startDate"
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setStartDate(val);
                                        if (!endDate || endDate < val) setEndDate(val);
                                    }}
                                    required
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="endDate">End Date</label>
                                <input
                                    id="endDate"
                                    type="date"
                                    min={startDate || undefined}
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

                        {leaveType === "Other Leave" && (
                            <div className="form-row">
                                <div className="form-group">
                                    <label htmlFor="otherCategory">Other Leave Category</label>
                                    <select
                                        id="otherCategory"
                                        value={otherCategory}
                                        onChange={(e) => setOtherCategory(e.target.value)}
                                        required
                                    >
                                        {activeCategories.length === 0 ? (
                                            <option value="">No active categories configured</option>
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

                        {startDate && endDate && startDate !== endDate && (
                            <label className="checkbox-row">
                                <input
                                    type="checkbox"
                                    checked={includeWeekends}
                                    onChange={(e) => setIncludeWeekends(e.target.checked)}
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

                        <div className="form-group">
                            <label htmlFor="reason">Reason</label>
                            <textarea
                                id="reason"
                                rows="3"
                                placeholder="Briefly describe the reason for leave..."
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                required
                            />
                        </div>

                        {leaveError && <p className="error-message">{leaveError}</p>}

                        <div className="form-actions">
                            <button
                                type="submit"
                                className="btn-primary"
                                disabled={leaveLoading}
                            >
                                {leaveLoading ? "Submitting..." : "Submit Request"}
                            </button>
                            <button
                                type="button"
                                className="btn-secondary"
                                onClick={handleCloseForm}
                            >
                                Cancel
                            </button>
                        </div>
                    </form>
                )}
            </section>

            <section className="history-section">
                <h2>My Leave History — Casual &amp; Sick ({employee.year})</h2>
                {renderHistoryList(history, "No Casual or Sick leaves requested yet.")}
            </section>

            <section className="history-section">
                <h2>My Other Leave History ({employee.year})</h2>
                {renderHistoryList(otherHistory, "No Other Leaves requested yet.")}
            </section>
        </div>
    );
}

export default Dashboard;