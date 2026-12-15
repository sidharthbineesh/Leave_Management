import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchMyTeams, logout } from "../store/leaveSlice";

const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function ProfileView() {
    const dispatch = useDispatch();
    const { currentUser, myTeams } = useSelector((state) => state.leaves);

    useEffect(() => {
        if (currentUser?.id) {
            dispatch(fetchMyTeams());
        }
    }, [dispatch, currentUser?.id]);

    if (!currentUser) return null;

    const workingDaysText = (currentUser.workingWeekdays || [0, 1, 2, 3, 4])
        .map((idx) => WEEKDAY_NAMES[idx] || idx)
        .join(", ");

    return (
        <div className="dashboard-shell">
            <header className="dashboard-header">
                <div>
                    <h1>My Profile</h1>
                    <p className="subtitle">
                        Account details, working schedule, and assigned project teams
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

            <section className="admin-section">
                <h2>Identity &amp; Role</h2>
                <div className="summary-grid summary-grid-5">
                    <div className="summary-card">
                        <span className="card-label">Employee ID</span>
                        <strong className="card-value">{currentUser.id}</strong>
                        <span className="card-meta">{currentUser.name}</span>
                    </div>
                    <div className="summary-card">
                        <span className="card-label">Email</span>
                        <strong className="profile-detail-val">{currentUser.email}</strong>
                        <span className="card-meta">
                            Role: <span className="role-badge">{currentUser.role}</span>
                        </span>
                    </div>
                    <div className="summary-card">
                        <span className="card-label">Department / Primary Team</span>
                        <strong className="profile-detail-val">
                            {currentUser.team || "Unassigned"}
                        </strong>
                        <span className="card-meta">Schedule: {workingDaysText}</span>
                    </div>
                </div>
            </section>

            <section className="admin-section">
                <h2>Leave Balances ({currentUser.year})</h2>
                <div className="summary-grid summary-grid-5">
                    <div className="summary-card">
                        <span className="card-label">Casual Leave</span>
                        <strong className="card-value">
                            {currentUser.casualAvailable} / {currentUser.casualEntitlement}
                        </strong>
                        <span className="card-meta">
                            Approved: {currentUser.casualApproved} · Pending:{" "}
                            {currentUser.casualPending}
                        </span>
                    </div>
                    <div className="summary-card">
                        <span className="card-label">Sick Leave</span>
                        <strong className="card-value">
                            {currentUser.sickAvailable} / {currentUser.sickEntitlement}
                        </strong>
                        <span className="card-meta">
                            Approved: {currentUser.sickApproved} · Pending:{" "}
                            {currentUser.sickPending}
                        </span>
                    </div>
                    <div className="summary-card">
                        <span className="card-label">Other Leave</span>
                        <strong className="card-value">
                            {currentUser.otherAvailable} / {currentUser.otherEntitlement}
                        </strong>
                        <span className="card-meta">
                            Approved: {currentUser.otherApproved} · Pending:{" "}
                            {currentUser.otherPending}
                        </span>
                    </div>
                </div>
            </section>

            <section className="admin-section">
                <h2>Assigned Teams &amp; Projects ({myTeams.length})</h2>
                {myTeams.length === 0 ? (
                    <p className="empty-history">
                        You are not assigned to any active project teams yet.
                    </p>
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
                                {t.assignedAt && (
                                    <span className="card-meta">
                                        Assigned: {t.assignedAt.slice(0, 10)}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}

export default ProfileView;
