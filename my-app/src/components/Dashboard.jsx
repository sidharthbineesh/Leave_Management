import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    applyLeave,
    cancelLeave,
    clearLeaveError,
    clearPreview,
    fetchDashboardSummary,
    fetchMyTeams,
    fetchMyYearSummary,
    fetchPolicy,
    logout,
    previewLeaveDays,
} from "../store/leaveSlice";
import NoticeBoard from "./NoticeBoard";

function getLeaveBadgeClass(leaveType) {
    if (leaveType === "Sick Leave") return "type-badge badge-sick";
    if (leaveType === "Other Leave") return "type-badge badge-other";
    return "type-badge badge-casual";
}

function Dashboard({ section = "overview", onNavigate }) {
    const dispatch = useDispatch();
    const {
        currentUser: employee,
        leaveLoading,
        leaveError,
        previewResult,
        previewError,
        policy,
        myYearSummary,
        myYearLoading,
        myTeams,
        dashboardSummary,
    } = useSelector((state) => state.leaves);

    const [selectedYear, setSelectedYear] = useState(null);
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
        if (employee?.id) {
            dispatch(fetchMyTeams());
            dispatch(fetchDashboardSummary());
        }
    }, [dispatch, employee?.id]);

    useEffect(() => {
        if (isFormOpen && startDate && endDate) {
            dispatch(previewLeaveDays({ startDate, endDate, includeWeekends }));
        } else {
            dispatch(clearPreview());
        }
    }, [dispatch, isFormOpen, startDate, endDate, includeWeekends]);

    if (!employee) return null;

    const viewingYear = selectedYear || employee.year;
    const displayEmployee =
        viewingYear !== employee.year && myYearSummary?.year === viewingYear
            ? myYearSummary
            : employee;
    const isViewingClosedYear = Boolean(displayEmployee.isClosed);

    const activeCategories = (policy?.otherCategories || []).filter(
        (cat) => cat.isActive !== false
    );

    const sickRemaining = displayEmployee.sickAvailable ?? 0;
    const casualRemaining = displayEmployee.casualAvailable ?? 0;
    const otherEntitlement = displayEmployee.otherEntitlement ?? 0;
    const otherApproved = displayEmployee.otherApproved ?? 0;
    const otherPending = displayEmployee.otherPending ?? 0;
    const otherRemaining = displayEmployee.otherAvailable ?? 0;

    const totalFixed = displayEmployee.sickEntitlement + displayEmployee.casualEntitlement;
    const totalRemaining = sickRemaining + casualRemaining + otherRemaining;
    const noLeavesLeft = totalRemaining <= 0 || isViewingClosedYear;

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

    const history = displayEmployee.leaveHistory || [];
    const otherHistory = displayEmployee.otherLeaveHistory || [];

    const handleYearChange = (nextYear) => {
        const yr = Number(nextYear);
        setSelectedYear(yr);
        setIsFormOpen(false);
        if (yr !== employee.year) {
            dispatch(fetchMyYearSummary(yr));
        }
    };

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
                        {employee.id} • {employee.email} • Leave Year {displayEmployee.year}
                    </p>
                </div>
                <div className="header-actions">
                    {(employee.availableYears || []).length > 1 && (
                        <select
                            className="year-select"
                            value={viewingYear}
                            onChange={(e) => handleYearChange(e.target.value)}
                            disabled={myYearLoading}
                        >
                            {employee.availableYears.map((yr) => (
                                <option key={yr} value={yr}>
                                    Leave Year {yr}
                                </option>
                            ))}
                        </select>
                    )}
                    <button
                        type="button"
                        className="btn-logout"
                        onClick={() => dispatch(logout())}
                    >
                        Logout
                    </button>
                </div>
            </header>

            {section === "overview" && dashboardSummary?.unreadImportantCount > 0 && (
                <div className="error-message section-header-row">
                    <span>
                        You have {dashboardSummary.unreadImportantCount} unread Important/Urgent notice(s) on your Notice Board.
                    </span>
                    {onNavigate && (
                        <button
                            type="button"
                            className="btn-secondary btn-xs"
                            onClick={() => onNavigate("emp-notices")}
                        >
                            Open Notice Board
                        </button>
                    )}
                </div>
            )}

            {section === "notices" && <NoticeBoard />}

            {section === "teams" && (
            <section className="notices-banner">
                <div className="section-header-row">
                    <h2>My Teams &amp; Projects ({myTeams.length})</h2>
                    <span className="card-meta">Read-only · Assigned by management</span>
                </div>
                {myTeams.length === 0 ? (
                    <p className="empty-history">You are not assigned to any active project teams yet.</p>
                ) : (
                    <div className="my-teams-grid">
                        {myTeams.map((t) => (
                            <div key={t.teamId} className="summary-card">
                                <strong>{t.name}</strong>
                                {t.projectName && (
                                    <span className="card-meta">Project: {t.projectName}</span>
                                )}
                                {t.description && (
                                    <span className="card-meta">{t.description}</span>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </section>
            )}

            {section === "overview" && (
                <>
                    <section className="summary-grid summary-grid-5">
                        <div className="summary-card">
                            <span className="card-label">Casual Available</span>
                            <strong className="card-value">{casualRemaining}</strong>
                            <span className="card-meta">
                                {displayEmployee.casualApproved} used of {displayEmployee.casualEntitlement}
                            </span>
                        </div>
                        <div className="summary-card">
                            <span className="card-label">Sick Available</span>
                            <strong className="card-value">{sickRemaining}</strong>
                            <span className="card-meta">
                                {displayEmployee.sickApproved} used of {displayEmployee.sickEntitlement}
                            </span>
                        </div>
                        <div className="summary-card">
                            <span className="card-label">Assigned Teams</span>
                            <strong className="card-value">{myTeams.length}</strong>
                            <span className="card-meta">
                                {onNavigate && (
                                    <button
                                        type="button"
                                        className="btn-link-sm"
                                        onClick={() => onNavigate("emp-teams")}
                                    >
                                        View teams →
                                    </button>
                                )}
                            </span>
                        </div>
                        <div className="summary-card">
                            <span className="card-label">Pending Leaves</span>
                            <strong className="card-value">
                                {dashboardSummary?.pendingLeavesCount ?? 0}
                            </strong>
                            <span className="card-meta">
                                {onNavigate && (
                                    <button
                                        type="button"
                                        className="btn-link-sm"
                                        onClick={() => onNavigate("emp-leaves")}
                                    >
                                        Apply or view →
                                    </button>
                                )}
                            </span>
                        </div>
                    </section>

                    {dashboardSummary && (
                        <section className="notices-banner">
                            <div className="section-header-row">
                                <h2>Upcoming Approved Leaves</h2>
                                {onNavigate && (
                                    <button
                                        type="button"
                                        className="btn-secondary btn-xs"
                                        onClick={() => onNavigate("emp-leaves")}
                                    >
                                        Apply for Leave
                                    </button>
                                )}
                            </div>
                            {(dashboardSummary.upcomingApprovedLeaves || []).length === 0 ? (
                                <p className="empty-history">No upcoming approved leaves scheduled.</p>
                            ) : (
                                <ul className="compact-list">
                                    {dashboardSummary.upcomingApprovedLeaves.map((lv) => (
                                        <li key={lv.id || lv.leaveId} className="compact-item">
                                            <span>
                                                <strong>{lv.leaveType}</strong>
                                                {lv.otherCategory ? ` (${lv.otherCategory})` : ""}
                                            </span>
                                            <span className="card-meta">
                                                {lv.startDate} → {lv.endDate} ({lv.days ?? lv.totalDays}d)
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}

                    <NoticeBoard />
                </>
            )}

            {section === "leaves" && (
            <>
            <section className="summary-grid summary-grid-5">
                <div className="summary-card">
                    <span className="card-label">Annual Core ({displayEmployee.year})</span>
                    <strong className="card-value">{totalFixed}</strong>
                    <span className="card-meta">
                        {displayEmployee.casualEntitlement} Casual + {displayEmployee.sickEntitlement} Sick
                    </span>
                </div>

                <div className="summary-card card-casual">
                    <span className="card-label">Casual Leave</span>
                    <strong className="card-value">
                        {displayEmployee.casualApproved} / {displayEmployee.casualEntitlement}
                    </strong>
                    <span className="card-meta">
                        {isViewingClosedYear
                            ? `${displayEmployee.casualExpired ?? 0} expired (closed)`
                            : `${displayEmployee.casualPending} pending • ${casualRemaining} available`}
                    </span>
                </div>

                <div className="summary-card card-sick">
                    <span className="card-label">Sick Leave</span>
                    <strong className="card-value">
                        {displayEmployee.sickApproved} / {displayEmployee.sickEntitlement}
                    </strong>
                    <span className="card-meta">
                        {isViewingClosedYear
                            ? `${displayEmployee.sickExpired ?? 0} expired (closed)`
                            : `${displayEmployee.sickPending} pending • ${sickRemaining} available`}
                    </span>
                </div>

                <div className="summary-card card-other">
                    <span className="card-label">Other Leave</span>
                    <strong className="card-value">
                        {otherApproved} / {otherEntitlement}
                    </strong>
                    <span className="card-meta">
                        {isViewingClosedYear
                            ? `${displayEmployee.otherExpired ?? 0} expired (closed)`
                            : `${otherPending} pending • ${otherRemaining} available`}
                    </span>
                </div>

                <div className="summary-card">
                    <span className="card-label">
                        {isViewingClosedYear ? "Total Expired" : "Total Available"}
                    </span>
                    <strong className="card-value">
                        {isViewingClosedYear
                            ? (displayEmployee.casualExpired ?? 0) +
                              (displayEmployee.sickExpired ?? 0) +
                              (displayEmployee.otherExpired ?? 0)
                            : totalRemaining}
                    </strong>
                    <span className="card-meta">
                        {isViewingClosedYear
                            ? "Year closed (no carry-forward)"
                            : noLeavesLeft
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
                    {isViewingClosedYear && (
                        <span className="info-note">
                            Leave year {displayEmployee.year} is closed. Switch to {employee.year} to
                            apply for leave.
                        </span>
                    )}
                    {!isViewingClosedYear && noLeavesLeft && (
                        <span className="no-leaves-note">
                            You have used or reserved all allocated leaves for {displayEmployee.year}.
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
                <h2>My Leave History — Casual &amp; Sick ({displayEmployee.year})</h2>
                {renderHistoryList(history, "No Casual or Sick leaves requested yet.")}
            </section>

            <section className="history-section">
                <h2>My Other Leave History ({displayEmployee.year})</h2>
                {renderHistoryList(otherHistory, "No Other Leaves requested yet.")}
            </section>
            </>
            )}
        </div>
    );
}

export default Dashboard;