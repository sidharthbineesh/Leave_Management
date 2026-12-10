import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { applyLeave, clearLeaveError, logout } from "../store/leaveSlice";

function Dashboard() {
    const dispatch = useDispatch();
    const { currentUser: employee, leaveLoading, leaveError } = useSelector(
        (state) => state.leaves
    );

    const [isFormOpen, setIsFormOpen] = useState(false);
    const [leaveType, setLeaveType] = useState("Sick Leave");
    const [startDate, setStartDate] = useState("");
    const [days, setDays] = useState(1);
    const [reason, setReason] = useState("");

    if (!employee) return null;

    const sickRemaining = employee.sickLeaveQuota - employee.sickLeavesTaken;
    const casualRemaining =
        employee.casualLeaveQuota - employee.casualLeavesTaken;
    const totalFixed = employee.sickLeaveQuota + employee.casualLeaveQuota;
    const totalRemaining = sickRemaining + casualRemaining;
    const noLeavesLeft = totalRemaining <= 0;

    const selectedPoolRemaining =
        leaveType === "Sick Leave" ? sickRemaining : casualRemaining;

    const handleOpenForm = () => {
        if (noLeavesLeft) return;
        dispatch(clearLeaveError());
        setLeaveType(sickRemaining > 0 ? "Sick Leave" : "Casual Leave");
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
                    employeeId: employee.id,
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

    return (
        <div className="dashboard-page">
            <header className="dashboard-header">
                <div>
                    <h1>Welcome, {employee.name}</h1>
                    <p className="subtitle">
                        {employee.id} • {employee.email}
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
                    <span className="card-label">Total Fixed Leaves</span>
                    <strong className="card-value">{totalFixed}</strong>
                    <span className="card-meta">
                        {employee.sickLeaveQuota} Sick + {employee.casualLeaveQuota} Casual
                    </span>
                </div>

                <div className="summary-card">
                    <span className="card-label">Sick Leaves Taken</span>
                    <strong className="card-value">
                        {employee.sickLeavesTaken} / {employee.sickLeaveQuota}
                    </strong>
                    <span className="card-meta">{sickRemaining} remaining</span>
                </div>

                <div className="summary-card">
                    <span className="card-label">Casual Leaves Taken</span>
                    <strong className="card-value">
                        {employee.casualLeavesTaken} / {employee.casualLeaveQuota}
                    </strong>
                    <span className="card-meta">{casualRemaining} remaining</span>
                </div>

                <div className="summary-card">
                    <span className="card-label">Total Leaves Remaining</span>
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
                            You have used all your allocated leaves and cannot apply for more.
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
                                    <option value="Sick Leave" disabled={sickRemaining <= 0}>
                                        Sick Leave ({sickRemaining} left)
                                    </option>
                                    <option value="Casual Leave" disabled={casualRemaining <= 0}>
                                        Casual Leave ({casualRemaining} left)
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
                            <button type="submit" className="btn-primary" disabled={leaveLoading}>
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
                <h2>Leave History</h2>
                {employee.leaveHistory.length === 0 ? (
                    <p className="empty-history">No leaves taken yet.</p>
                ) : (
                    <ul className="history-list">
                        {employee.leaveHistory.map((item) => (
                            <li key={item.id} className="history-item">
                                <div>
                                    <strong>{item.leaveType}</strong> • {item.days} day(s)
                                    <p className="history-reason">{item.reason}</p>
                                </div>
                                <span className="history-date">{item.startDate}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
}

export default Dashboard;