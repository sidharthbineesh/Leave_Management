import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { clearMarkError, clearPreview, fetchApprovalsOverview, logout, markEmployeeLeave, previewLeaveDays, reviewLeave } from "../store/leaveSlice";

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
    } = useSelector((state) => state.leaves);
    const [selectedEmployee, setSelectedEmployee] = useState("ALL");
    const [selectedType, setSelectedType] = useState("ALL");
    const [selectedStatus, setSelectedStatus] = useState("ALL");
    const [comments, setComments] = useState({});

    const [isMarkOpen, setIsMarkOpen] = useState(false);
    const [markEmpId, setMarkEmpId] = useState("");
    const [markType, setMarkType] = useState("Casual Leave");
    const [markDate, setMarkDate] = useState("");
    const [markEndDate, setMarkEndDate] = useState("");
    const [markIncludeWeekends, setMarkIncludeWeekends] = useState(false);
    const [markReason, setMarkReason] = useState("");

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
        }
    }, [dispatch, currentUser?.id]);

    if (!currentUser) return null;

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
                        onClick={() => dispatch(fetchApprovalsOverview())}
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
                                            {emp.sickAvailable}S left
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="form-group">
                                <label htmlFor="markType">Leave Type</label>
                                <select
                                    id="markType"
                                    value={markType}
                                    onChange={(e) => setMarkType(e.target.value)}
                                >
                                    <option value="Casual Leave">Casual Leave</option>
                                    <option value="Sick Leave">Sick Leave</option>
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
                                            <span
                                                className={
                                                    item.leaveType === "Sick Leave"
                                                        ? "type-badge badge-sick"
                                                        : "type-badge badge-casual"
                                                }
                                            >
                                                {item.leaveType}
                                            </span>{" "}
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
                <div className="table-wrapper">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Employee</th>
                                <th>Role</th>
                                <th>Casual (App / Pen / Avail)</th>
                                <th>Sick (App / Pen / Avail)</th>
                                <th>Total Available</th>
                            </tr>
                        </thead>
                        <tbody>
                            {approvalEmployees.map((emp) => {
                                const totalAvail = emp.casualAvailable + emp.sickAvailable;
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
                                            <strong>{totalAvail}</strong>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </section>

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
                                        <span
                                            className={
                                                item.leaveType === "Sick Leave"
                                                    ? "type-badge badge-sick"
                                                    : "type-badge badge-casual"
                                            }
                                        >
                                            {item.leaveType}
                                        </span>{" "}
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