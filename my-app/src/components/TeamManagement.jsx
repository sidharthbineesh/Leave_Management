import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    addTeamMembers,
    createManagedTeam,
    deleteManagedTeam,
    fetchManagedTeams,
    fetchTeamDetail,
    fetchTeamLeaves,
    removeTeamMember,
    searchEmployees,
    transferTeamMember,
    updateManagedTeam,
    updateManagedTeamStatus,
} from "../store/leaveSlice";

function TeamManagement({ initialMode = "list", onModeHandled }) {
    const dispatch = useDispatch();
    const {
        currentUser,
        managedTeams,
        selectedTeamDetail,
        teamCalendarData,
        employeeSearchResults,
        managedTeamsLoading,
        managedTeamsError,
    } = useSelector((state) => state.leaves);

    const isAdmin = currentUser?.role === "admin";

    const [viewMode, setViewMode] = useState(initialMode);
    const [statusFilter, setStatusFilter] = useState("ALL");
    const [editingTeamId, setEditingTeamId] = useState(null);
    const [teamName, setTeamName] = useState("");
    const [projectName, setProjectName] = useState("");
    const [description, setDescription] = useState("");
    const [teamStatus, setTeamStatus] = useState("Active");
    const [selectedMemberIds, setSelectedMemberIds] = useState([]);
    const [searchQuery, setSearchQuery] = useState("");
    const [statusMsg, setStatusMsg] = useState("");

    const [activeDetailTeamId, setActiveDetailTeamId] = useState(null);
    const [addMemberSearch, setAddMemberSearch] = useState("");
    const [selectedAddIds, setSelectedAddIds] = useState([]);
    const [transferEmpId, setTransferEmpId] = useState("");
    const [transferToTeamId, setTransferToTeamId] = useState("");
    const [calendarTeamId, setCalendarTeamId] = useState(null);

    useEffect(() => {
        dispatch(fetchManagedTeams(statusFilter));
    }, [dispatch, statusFilter]);

    useEffect(() => {
        dispatch(searchEmployees(searchQuery || addMemberSearch));
    }, [dispatch, searchQuery, addMemberSearch]);

    useEffect(() => {
        if (initialMode === "form") {
            setViewMode("form");
            if (onModeHandled) onModeHandled();
        }
    }, [initialMode, onModeHandled]);

    const resetForm = () => {
        setEditingTeamId(null);
        setTeamName("");
        setProjectName("");
        setDescription("");
        setTeamStatus("Active");
        setSelectedMemberIds([]);
    };

    const startEdit = (team) => {
        setEditingTeamId(team.teamId);
        setTeamName(team.name || "");
        setProjectName(team.projectName || "");
        setDescription(team.description || "");
        setTeamStatus(team.status || "Active");
        setSelectedMemberIds([]);
        setStatusMsg("");
        setViewMode("form");
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setStatusMsg("");
        if (editingTeamId) {
            const res = await dispatch(
                updateManagedTeam({
                    teamId: editingTeamId,
                    name: teamName,
                    projectName,
                    description,
                })
            );
            if (!res.error) {
                setStatusMsg("Team updated.");
                resetForm();
                setViewMode("list");
                dispatch(fetchManagedTeams(statusFilter));
            }
        } else {
            const res = await dispatch(
                createManagedTeam({
                    name: teamName,
                    projectName,
                    description,
                    status: teamStatus,
                    memberIds: selectedMemberIds,
                })
            );
            if (!res.error) {
                setStatusMsg("Team created.");
                resetForm();
                setViewMode("list");
                dispatch(fetchManagedTeams(statusFilter));
            }
        }
    };

    const openTeamDetail = async (teamId) => {
        setActiveDetailTeamId(teamId);
        setSelectedAddIds([]);
        setTransferEmpId("");
        setTransferToTeamId("");
        await dispatch(fetchTeamDetail(teamId));
    };

    const openTeamCalendar = async (teamId) => {
        setCalendarTeamId(teamId);
        await dispatch(fetchTeamLeaves(teamId));
    };

    const handleAddMembers = async () => {
        if (!activeDetailTeamId || selectedAddIds.length === 0) return;
        const res = await dispatch(
            addTeamMembers({ teamId: activeDetailTeamId, employeeIds: selectedAddIds })
        );
        if (!res.error) {
            setSelectedAddIds([]);
            dispatch(fetchTeamDetail(activeDetailTeamId));
            dispatch(fetchManagedTeams(statusFilter));
        }
    };

    const handleRemoveMember = async (empId) => {
        if (!activeDetailTeamId) return;
        const res = await dispatch(
            removeTeamMember({ teamId: activeDetailTeamId, empId })
        );
        if (!res.error) {
            dispatch(fetchTeamDetail(activeDetailTeamId));
            dispatch(fetchManagedTeams(statusFilter));
        }
    };

    const handleTransfer = async (e) => {
        e.preventDefault();
        if (!activeDetailTeamId || !transferEmpId || !transferToTeamId) return;
        const res = await dispatch(
            transferTeamMember({
                employeeId: transferEmpId,
                fromTeamId: activeDetailTeamId,
                toTeamId: transferToTeamId,
            })
        );
        if (!res.error) {
            setTransferEmpId("");
            setTransferToTeamId("");
            dispatch(fetchTeamDetail(activeDetailTeamId));
            dispatch(fetchManagedTeams(statusFilter));
        }
    };

    const activeOtherTeams = managedTeams.filter(
        (t) => t.status === "Active" && t.teamId !== activeDetailTeamId
    );

    return (
        <section className="admin-section">
            <div className="section-header-row">
                <h2>
                    {viewMode === "form"
                        ? editingTeamId
                            ? "Edit Team"
                            : "Create New Team"
                        : `Team & Project Management (${managedTeams.length})`}
                </h2>
                {viewMode === "list" ? (
                    <div className="filter-bar">
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                        >
                            <option value="ALL">All Statuses</option>
                            <option value="Active">Active Only</option>
                            <option value="Inactive">Inactive Only</option>
                        </select>
                        <button
                            type="button"
                            className="btn-primary"
                            onClick={() => {
                                resetForm();
                                setStatusMsg("");
                                setViewMode("form");
                            }}
                        >
                            + Create Team
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                            resetForm();
                            setViewMode("list");
                        }}
                    >
                        ← Back to All Teams
                    </button>
                )}
            </div>

            {managedTeamsError && <p className="error-message">{managedTeamsError}</p>}
            {statusMsg && <p className="success-message">{statusMsg}</p>}

            {viewMode === "form" && (
            <form className="policy-form notice-manage-form" onSubmit={handleSubmit}>
                <div className="form-row-3">
                    <div className="form-group">
                        <label htmlFor="teamNameInput">Team Name *</label>
                        <input
                            id="teamNameInput"
                            type="text"
                            placeholder="e.g., Project Phoenix"
                            value={teamName}
                            onChange={(e) => setTeamName(e.target.value)}
                            required
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="projectNameInput">Project Name / Reference</label>
                        <input
                            id="projectNameInput"
                            type="text"
                            placeholder="e.g., Phoenix Platform v2"
                            value={projectName}
                            onChange={(e) => setProjectName(e.target.value)}
                        />
                    </div>
                    {!editingTeamId && (
                        <div className="form-group">
                            <label htmlFor="teamStatusInput">Initial Status</label>
                            <select
                                id="teamStatusInput"
                                value={teamStatus}
                                onChange={(e) => setTeamStatus(e.target.value)}
                            >
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                            </select>
                        </div>
                    )}
                </div>

                <div className="form-group">
                    <label htmlFor="teamDescInput">Team Description</label>
                    <textarea
                        id="teamDescInput"
                        rows="2"
                        placeholder="Describe project scope or responsibilities..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                    />
                </div>

                {!editingTeamId && (
                    <div className="form-group">
                        <label>Assign Initial Members (search by name, ID, or department)</label>
                        <input
                            type="text"
                            placeholder="Search employees..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        <div className="team-checkbox-grid">
                            {employeeSearchResults.map((emp) => (
                                <label key={emp.empId} className="team-checkbox-pill">
                                    <input
                                        type="checkbox"
                                        checked={selectedMemberIds.includes(emp.empId)}
                                        onChange={() =>
                                            setSelectedMemberIds((prev) =>
                                                prev.includes(emp.empId)
                                                    ? prev.filter((id) => id !== emp.empId)
                                                    : [...prev, emp.empId]
                                            )
                                        }
                                    />
                                    {emp.name} ({emp.empId} · {emp.team || "Unassigned"})
                                </label>
                            ))}
                        </div>
                    </div>
                )}

                <div className="form-actions">
                    <button
                        type="submit"
                        className="btn-primary"
                        disabled={managedTeamsLoading}
                    >
                        {editingTeamId ? "Save Team Changes" : "Create Team"}
                    </button>
                    <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                            resetForm();
                            setViewMode("list");
                        }}
                    >
                        Cancel
                    </button>
                </div>
            </form>
            )}

            {viewMode === "list" && (managedTeams.length === 0 ? (
                <p className="empty-history">No teams found.</p>
            ) : (
                <ul className="compact-list">
                    {managedTeams.map((t) => (
                        <li key={t.teamId} className="compact-item notice-manage-item">
                            <div>
                                <strong>{t.name}</strong>{" "}
                                <span
                                    className={`status-badge ${
                                        t.status === "Active" ? "status-approved" : "status-cancelled"
                                    }`}
                                >
                                    {t.status}
                                </span>{" "}
                                {t.projectName && (
                                    <span className="type-badge">Project: {t.projectName}</span>
                                )}
                                <p className="card-meta">
                                    Members: <strong>{t.memberCount}</strong> · Created{" "}
                                    {t.createdAt?.slice(0, 10)}
                                </p>
                                {t.description && <p className="history-reason">{t.description}</p>}
                            </div>
                            <div className="review-actions">
                                <button
                                    type="button"
                                    className="btn-secondary btn-xs"
                                    onClick={() => openTeamDetail(t.teamId)}
                                >
                                    Members &amp; Info
                                </button>
                                <button
                                    type="button"
                                    className="btn-secondary btn-xs"
                                    onClick={() => openTeamCalendar(t.teamId)}
                                >
                                    Team Calendar
                                </button>
                                <button
                                    type="button"
                                    className="btn-secondary btn-xs"
                                    onClick={() => startEdit(t)}
                                >
                                    Edit
                                </button>
                                <button
                                    type="button"
                                    className="btn-secondary btn-xs"
                                    onClick={() =>
                                        dispatch(
                                            updateManagedTeamStatus({
                                                teamId: t.teamId,
                                                status: t.status === "Active" ? "Inactive" : "Active",
                                            })
                                        )
                                    }
                                >
                                    {t.status === "Active" ? "Deactivate" : "Reactivate"}
                                </button>
                                {isAdmin && (
                                    <button
                                        type="button"
                                        className="btn-cancel-sm"
                                        onClick={() => dispatch(deleteManagedTeam(t.teamId))}
                                    >
                                        Delete
                                    </button>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>
            ))}

            {activeDetailTeamId && selectedTeamDetail && (
                <div className="modal-backdrop" onClick={() => setActiveDetailTeamId(null)}>
                    <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <div>
                                <h3>
                                    {selectedTeamDetail.team.name} —{" "}
                                    {selectedTeamDetail.team.projectName}
                                </h3>
                                <p className="card-meta">
                                    Status: {selectedTeamDetail.team.status} ·{" "}
                                    {selectedTeamDetail.members.length} active members
                                </p>
                            </div>
                            <button
                                type="button"
                                className="btn-secondary btn-xs"
                                onClick={() => setActiveDetailTeamId(null)}
                            >
                                Close
                            </button>
                        </div>

                        <div className="modal-body">
                            <div className="notice-settings-box">
                                <strong>Add Employees to Team</strong>
                                <input
                                    type="text"
                                    placeholder="Search by name, ID, or department..."
                                    value={addMemberSearch}
                                    onChange={(e) => setAddMemberSearch(e.target.value)}
                                />
                                <div className="team-checkbox-grid">
                                    {employeeSearchResults
                                        .filter(
                                            (emp) =>
                                                !selectedTeamDetail.members.some(
                                                    (m) => m.empId === emp.empId
                                                )
                                        )
                                        .map((emp) => (
                                            <label key={emp.empId} className="team-checkbox-pill">
                                                <input
                                                    type="checkbox"
                                                    checked={selectedAddIds.includes(emp.empId)}
                                                    onChange={() =>
                                                        setSelectedAddIds((prev) =>
                                                            prev.includes(emp.empId)
                                                                ? prev.filter((id) => id !== emp.empId)
                                                                : [...prev, emp.empId]
                                                        )
                                                    }
                                                />
                                                {emp.name} ({emp.empId} · {emp.team || "—"})
                                            </label>
                                        ))}
                                </div>
                                <button
                                    type="button"
                                    className="btn-primary btn-xs"
                                    disabled={selectedAddIds.length === 0}
                                    onClick={handleAddMembers}
                                >
                                    Add Selected ({selectedAddIds.length})
                                </button>
                            </div>

                            <div>
                                <strong>Active Members ({selectedTeamDetail.members.length})</strong>
                                {selectedTeamDetail.members.length === 0 ? (
                                    <p className="card-meta">No active members.</p>
                                ) : (
                                    <ul className="compact-list">
                                        {selectedTeamDetail.members.map((m) => (
                                            <li key={m.empId} className="compact-item">
                                                <span>
                                                    <strong>{m.name}</strong> ({m.empId}) ·{" "}
                                                    {m.department || "—"} · {m.role}
                                                </span>
                                                <button
                                                    type="button"
                                                    className="btn-cancel-sm"
                                                    onClick={() => handleRemoveMember(m.empId)}
                                                >
                                                    Remove
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>

                            {selectedTeamDetail.members.length > 0 && activeOtherTeams.length > 0 && (
                                <form className="notice-settings-box" onSubmit={handleTransfer}>
                                    <strong>Transfer Employee to Another Team</strong>
                                    <div className="form-row-3">
                                        <select
                                            value={transferEmpId}
                                            onChange={(e) => setTransferEmpId(e.target.value)}
                                            required
                                        >
                                            <option value="">Select member...</option>
                                            {selectedTeamDetail.members.map((m) => (
                                                <option key={m.empId} value={m.empId}>
                                                    {m.name} ({m.empId})
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            value={transferToTeamId}
                                            onChange={(e) => setTransferToTeamId(e.target.value)}
                                            required
                                        >
                                            <option value="">Select destination team...</option>
                                            {activeOtherTeams.map((ot) => (
                                                <option key={ot.teamId} value={ot.teamId}>
                                                    {ot.name} ({ot.projectName})
                                                </option>
                                            ))}
                                        </select>
                                        <button type="submit" className="btn-secondary btn-xs">
                                            Transfer
                                        </button>
                                    </div>
                                </form>
                            )}

                            <div>
                                <strong>
                                    Currently on Leave ({selectedTeamDetail.currentlyOnLeave.length}) ·
                                    Upcoming Approved ({selectedTeamDetail.upcomingLeaves.length})
                                </strong>
                                {selectedTeamDetail.upcomingLeaves.length === 0 ? (
                                    <p className="card-meta">No upcoming approved leaves.</p>
                                ) : (
                                    <ul className="compact-list">
                                        {selectedTeamDetail.upcomingLeaves.map((lv) => (
                                            <li key={lv.id || lv.leaveId} className="compact-item">
                                                <span>
                                                    <strong>{lv.employeeName}</strong> ({lv.leaveType})
                                                </span>
                                                <span className="card-meta">
                                                    {lv.startDate} → {lv.endDate} ({lv.days ?? lv.totalDays}d)
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>

                            <div>
                                <strong>
                                    Team-Specific Notices ({selectedTeamDetail.teamNotices.length})
                                </strong>
                                {selectedTeamDetail.teamNotices.length === 0 ? (
                                    <p className="card-meta">No notices targeting this team.</p>
                                ) : (
                                    <ul className="compact-list">
                                        {selectedTeamDetail.teamNotices.map((n) => (
                                            <li key={n.noticeId} className="compact-item">
                                                <span>
                                                    <strong>{n.title}</strong> ({n.priority})
                                                </span>
                                                <span className="card-meta">
                                                    {n.createdAt?.slice(0, 10)}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>

                            <div>
                                <strong>
                                    Membership History ({selectedTeamDetail.membershipHistory.length})
                                </strong>
                                <ul className="compact-list">
                                    {selectedTeamDetail.membershipHistory.map((h) => (
                                        <li key={h.membershipId} className="compact-item">
                                            <span>
                                                {h.employeeName} ({h.employeeId}) —{" "}
                                                {h.isActive ? "Active" : "Removed"}
                                            </span>
                                            <span className="card-meta">
                                                Added {h.assignedAt?.slice(0, 10)}
                                                {h.removedAt ? ` · Removed ${h.removedAt.slice(0, 10)}` : ""}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {calendarTeamId && teamCalendarData && (
                <div className="modal-backdrop" onClick={() => setCalendarTeamId(null)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <div>
                                <h3>Team Leave Calendar: {teamCalendarData.team?.name}</h3>
                                <p className="card-meta">
                                    {teamCalendarData.team?.memberCount} active members ·{" "}
                                    {teamCalendarData.leaves?.length || 0} scheduled leaves
                                </p>
                            </div>
                            <button
                                type="button"
                                className="btn-secondary btn-xs"
                                onClick={() => setCalendarTeamId(null)}
                            >
                                Close
                            </button>
                        </div>
                        <div className="modal-body">
                            {(teamCalendarData.leaves || []).length === 0 ? (
                                <p className="empty-history">No approved or pending leaves for this team.</p>
                            ) : (
                                <ul className="compact-list">
                                    {teamCalendarData.leaves.map((lv) => (
                                        <li key={lv.id || lv.leaveId} className="compact-item">
                                            <div>
                                                <strong>{lv.employeeName}</strong> ({lv.employeeId}){" "}
                                                <span className="type-badge">{lv.leaveType}</span>{" "}
                                                <span
                                                    className={`status-badge ${
                                                        lv.status === "Approved"
                                                            ? "status-approved"
                                                            : "status-pending"
                                                    }`}
                                                >
                                                    {lv.status}
                                                </span>
                                            </div>
                                            <span className="card-meta">
                                                {lv.startDate} → {lv.endDate} ({lv.days ?? lv.totalDays}d)
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}

export default TeamManagement;
