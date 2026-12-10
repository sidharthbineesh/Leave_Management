import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchAdminOverview, logout } from "../store/leaveSlice";

function AdminDashboard() {
    const dispatch = useDispatch();
    const { currentUser, adminEmployees, adminLeaves, adminLoading, adminError } = useSelector((state) => state.leaves);
    const [selectedEmployee, setSelectedEmployee] = useState("ALL");
    const [selectedType, setSelectedType] = useState("ALL");

    useEffect(() => {
        if (currentUser?.id) {
            dispatch(fetchAdminOverview(currentUser.id));
        }
    },
        [dispatch, currentUser?.id]);
    if (!currentUser) return null;
    const filteredLeaves = adminLeaves.filter((item) => {
        const matchesEmployee = selectedEmployee === "ALL" || item.employeeId === selectedEmployee;
        const matchesType = selectedType === "ALL" || item.leaveType === selectedType;
        return matchesEmployee && matchesType;
    });

    return (
        <div className="dashboard-page">
            <header className="dashboard-header">
                <div>
                    <div className="title-row">
                        <h1>{currentUser.name}</h1>
                        <span className="role-badge">Admin</span>
                    </div>
                    <p className="subtitle">
                        {currentUser.id} • {currentUser.email}
                    </p>
                </div>
                <div className="header-actions">
                    <button
                        type="button"
                        className="btn-secondary"
                        disabled={adminLoading}
                        onClick={() => dispatch(fetchAdminOverview(currentUser.id))}
                    >
                        {adminLoading ? "Refreshing..." : "Refresh"}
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

            {adminError && <p className="error-message">{adminError}</p>}

            <section className="admin-section">
                <h2>Employee Leave Balances</h2>
                <div className="table-wrapper">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Employee</th>
                                <th>Email</th>
                                <th>Sick Taken</th>
                                <th>Casual Taken</th>
                                <th>Remaining</th>
                            </tr>
                        </thead>
                        <tbody>
                            {adminEmployees.map((emp) => {
                                const sickLeft = emp.sickLeaveQuota - emp.sickLeavesTaken;
                                const casualLeft = emp.casualLeaveQuota - emp.casualLeavesTaken;
                                const totalLeft = sickLeft + casualLeft;
                                return (
                                    <tr key={emp.id}>
                                        <td>
                                            <strong>{emp.name}</strong> ({emp.id})
                                        </td>
                                        <td>{emp.email}</td>
                                        <td>
                                            {emp.sickLeavesTaken} / {emp.sickLeaveQuota}
                                        </td>
                                        <td>
                                            {emp.casualLeavesTaken} / {emp.casualLeaveQuota}
                                        </td>
                                        <td>
                                            <strong>{totalLeft}</strong>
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
                    <h2>All Employees&apos; Leave History ({filteredLeaves.length})</h2>
                    <div className="filter-bar">
                        <select
                            value={selectedEmployee}
                            onChange={(e) => setSelectedEmployee(e.target.value)}
                        >
                            <option value="ALL">All Employees</option>
                            {adminEmployees.map((emp) => (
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
                            <option value="Sick Leave">Sick Leave</option>
                            <option value="Casual Leave">Casual Leave</option>
                        </select>
                    </div>
                </div>

                {adminLoading && adminLeaves.length === 0 ? (
                    <p className="empty-history">Loading leave records...</p>
                ) : filteredLeaves.length === 0 ? (
                    <p className="empty-history">No matching leave records found.</p>
                ) : (
                    <ul className="history-list">
                        {filteredLeaves.map((item) => (
                            <li key={item.id} className="history-item">
                                <div>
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

export default AdminDashboard;