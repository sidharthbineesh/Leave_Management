import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { applyLeave, cancelLeave, clearLeaveError, logout } from "../store/leaveSlice";

function Dashboard() {
    const dispatch = useDispatch();
    const { currentUser: employee, leaveLoading, leaveError } = useSelector(
        (state) => state.leaves
    );

    const [isFormOpen, setIsFormOpen] = useState(false);
    const [leaveType, setLeaveType] = useState("Casual Leave");
    const [startDate, setStartDate] = useState("");
    const [days, setDays] = useState(1);
    const [reason, setReason] = useState("");

    if (!employee) return null;

    const sickRemaining = employee.sickAvailable;
    const casualRemaining = employee.casualAvailable;
    const totalFixed = employee.sickEntitlement + employee.casualEntitlement;
    const totalRemaining = sickRemaining + casualRemaining;
    const noLeavesLeft = totalRemaining <= 0;

    const selectedPoolRemaining =
        leaveType === "Casual Leave" ? casualRemaining : sickRemaining;

    const handleOpenForm = () => {
        if (noLeavesLeft) return;
        dispatch(clearLeaveError());
        setLeaveType(casualRemaining > 0 ? "Casual Leave" : "Sick Leave");
        setStartDate("");
        setDays(1);
        setReason("");
        setIsFormOpen(true);
    };

    const handleCloseForm = () => {
        dispatch(clearLeaveError());
        setIsFormOpen(false);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const requestedDays = Number(days);
        try {
            await dispatch(
                applyLeave({
                    leaveType,
                    startDate,
                    days: requestedDays,
                    reason,
                })
            ).unwrap();
            setIsFormOpen(false);
        }
        catch {

        }
    };
    const history = employee.leaveHistory || [];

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

            <section className="summary-grid">
                <div className="summary-card">
                    <span className="card-label">Annual Entitlement ({employee.year})</span>
                    <strong className="card-value">{totalFixed}</strong>
                    <span className="card-meta">
                        {employee.casualEntitlement} Casual + {employee.sickEntitlement} Sick
                    </span>
                </div>

                <div className="summary-card">
                    <span className="card-label">Casual Leave</span>
                    <strong className="card-value">
                        {employee.casualApproved} / {employee.casualEntitlement}
                    </strong>
                    <span className="card-meta">
                        {employee.casualPending} pending • {casualRemaining} available
                    </span>
                </div>

                <div className="summary-card">
                    <span className="card-label">Sick Leave</span>
                    <strong className="card-value">
                        {employee.sickApproved} / {employee.sickEntitlement}
                    </strong>
                    <span className="card-meta">
                        {employee.sickPending} pending • {sickRemaining} available
                    </span>
                </div>

                <div className="summary-card">
                    <span className="card-label">Total Available</span>
                    <strong className="card-value">{totalRemaining}</strong>
                    <span className="card-meta">
                        {noLeavesLeft ? "No leaves available" : "Available to apply"}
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
                                    onChange={(e) => setLeaveType(e.target.value)}
                                >
                                    <option value="Casual Leave" disabled={casualRemaining <= 0}>
                                        Casual Leave ({casualRemaining} available)
                                    </option>
                                    <option value="Sick Leave" disabled={sickRemaining <= 0}>
                                        Sick Leave ({sickRemaining} available)
                                    </option>
                                </select>
                            </div>

                            <div className="form-group">
                                <label htmlFor="startDate">Start Date</label>
                                <input
                                    id="startDate"
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    required
                                />
                            </div>

                            <div className="form-group">
                                <label htmlFor="days">Number of Days</label>
                                <input
                                    id="days"
                                    type="number"
                                    min="1"
                                    max={selectedPoolRemaining}
                                    value={days}
                                    onChange={(e) => setDays(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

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
                <h2>My Leave History ({employee.year})</h2>
                {history.length === 0 ? (
                    <p className="empty-history">No leaves requested yet.</p>
                ) : (
                    <ul className="history-list">
                        {history.map((item) => (
                            <li key={item.id} className="history-item">
                                <div>
                                    <div className="history-title-row">
                                        <strong>{item.leaveType}</strong> • {item.days} day(s)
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
                                    <span className="history-date">{item.startDate}</span>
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
                )}
            </section>
        </div>
    );
}

export default Dashboard;