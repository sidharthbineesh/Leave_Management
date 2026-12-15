import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    clearMarkError,
    clearPreview,
    createAdminUser,
    createTeam,
    deleteTeam,
    fetchAdminUsers,
    fetchApprovalsOverview,
    fetchAuditLogs,
    fetchDashboardSummary,
    fetchPolicy,
    fetchYearlyReport,
    logout,
    markEmployeeLeave,
    previewLeaveDays,
    reviewLeave,
    triggerAnnualReset,
    updateAdminUser,
    updateEmployeeOtherEntitlement,
    updatePolicy,
} from "../store/leaveSlice";
import NoticeBoard from "./NoticeBoard";
import NoticeManagement from "./NoticeManagement";
import TeamManagement from "./TeamManagement";

function getLeaveBadgeClass(leaveType) {
    if (leaveType === "Sick Leave") return "type-badge badge-sick";
    if (leaveType === "Other Leave") return "type-badge badge-other";
    return "type-badge badge-casual";
}

function AdminDashboard({
    section = "overview",
    noticeInitialMode = "list",
    teamInitialMode = "list",
    onNavigate,
    onConsumeModes,
}) {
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
        yearlyReport,
        yearlyReportLoading,
        yearlyReportError,
        resetLoading,
        resetResult,
        resetError,
        adminUsers,
        teams,
        usersLoading,
        usersError,
        adminNotices,
        noticesLoading,
        noticesError,
        auditLogs,
        auditActions,
        auditActors,
        auditLoading,
        auditError,
        dashboardSummary,
    } = useSelector((state) => state.leaves);
    const [adminTab, setAdminTab] = useState("approvals");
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
    const [reportYear, setReportYear] = useState(null);

    // Admin Users & Teams CRUD state
    const [newEmpId, setNewEmpId] = useState("");
    const [newUserName, setNewUserName] = useState("");
    const [newUserEmail, setNewUserEmail] = useState("");
    const [newUserPassword, setNewUserPassword] = useState("");
    const [newUserRole, setNewUserRole] = useState("employee");
    const [newUserTeam, setNewUserTeam] = useState("");
    const [newTeamName, setNewTeamName] = useState("");
    const [userMsg, setUserMsg] = useState("");
    const [editingUserId, setEditingUserId] = useState(null);
    const [editUserDraft, setEditUserDraft] = useState({
        name: "",
        email: "",
        role: "employee",
        team: "",
        password: "",
    });

    // Admin Notices & Audit Log state
    const [noticeTitle, setNoticeTitle] = useState("");
    const [noticeMessage, setNoticeMessage] = useState("");
    const [noticeMsg, setNoticeMsg] = useState("");
    const [auditActionFilter, setAuditActionFilter] = useState("ALL");
    const [auditActorFilter, setAuditActorFilter] = useState("ALL");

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
            dispatch(fetchDashboardSummary());
            if (currentUser.role === "admin") {
                dispatch(fetchYearlyReport());
                dispatch(fetchAdminUsers());
                dispatch(fetchAuditLogs());
            }
        }
    }, [dispatch, currentUser?.id, currentUser?.role]);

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

    const handleSelectReportYear = (yearVal) => {
        const parsed = Number(yearVal);
        setReportYear(parsed);
        dispatch(fetchYearlyReport(parsed));
    };

    const handleRunAnnualReset = async () => {
        try {
            await dispatch(triggerAnnualReset(currentUser.year)).unwrap();
            dispatch(fetchApprovalsOverview());
            dispatch(fetchYearlyReport(reportYear || currentUser.year));
        } catch {
            // resetError shown in UI
        }
    };

    const handleCreateUser = async (e) => {
        e.preventDefault();
        setUserMsg("");
        try {
            await dispatch(
                createAdminUser({
                    empId: newEmpId,
                    name: newUserName,
                    email: newUserEmail,
                    password: newUserPassword,
                    role: newUserRole,
                    team: newUserTeam,
                })
            ).unwrap();
            setNewEmpId("");
            setNewUserName("");
            setNewUserEmail("");
            setNewUserPassword("");
            setNewUserRole("employee");
            setNewUserTeam("");
            setUserMsg("Employee account created.");
            dispatch(fetchApprovalsOverview());
        } catch {
            // usersError shown in UI
        }
    };

    const handleStartEditUser = (u) => {
        setUserMsg("");
        setEditingUserId(u.id);
        setEditUserDraft({
            name: u.name,
            email: u.email,
            role: u.role,
            team: u.team || "",
            password: "",
        });
    };

    const handleSaveEditUser = async (empId) => {
        setUserMsg("");
        try {
            const updates = {
                name: editUserDraft.name,
                email: editUserDraft.email,
                role: editUserDraft.role,
                team: editUserDraft.team,
            };
            if (editUserDraft.password.trim()) {
                updates.password = editUserDraft.password.trim();
            }
            await dispatch(updateAdminUser({ empId, updates })).unwrap();
            setEditingUserId(null);
            setUserMsg(`Updated ${empId}.`);
            dispatch(fetchApprovalsOverview());
        } catch {
            // usersError shown in UI
        }
    };

    const handleToggleUserActive = async (u) => {
        setUserMsg("");
        try {
            await dispatch(
                updateAdminUser({ empId: u.id, updates: { isActive: !u.isActive } })
            ).unwrap();
            setUserMsg(`${u.id} marked ${!u.isActive ? "active" : "inactive"}.`);
            dispatch(fetchApprovalsOverview());
        } catch {
            // usersError shown in UI
        }
    };

    const handleCreateTeam = async (e) => {
        e.preventDefault();
        if (!newTeamName.trim()) return;
        setUserMsg("");
        try {
            await dispatch(createTeam(newTeamName.trim())).unwrap();
            setNewTeamName("");
            setUserMsg("Team created.");
        } catch {
            // usersError shown in UI
        }
    };

    const handleDeleteTeam = async (teamName) => {
        setUserMsg("");
        try {
            await dispatch(deleteTeam(teamName)).unwrap();
            setUserMsg(`Removed team "${teamName}".`);
        } catch {
            // usersError shown in UI
        }
    };

    const handleCreateNotice = async (e) => {
        e.preventDefault();
        setNoticeMsg("");
        try {
            await dispatch(
                createNotice({ title: noticeTitle, message: noticeMessage, isActive: true })
            ).unwrap();
            setNoticeTitle("");
            setNoticeMessage("");
            setNoticeMsg("Notice published.");
        } catch {
            // noticesError shown in UI
        }
    };

    const effectiveAdminTab = isAdmin
        ? section
        : ["overview", "approvals", "balances", "teams", "notice-board", "manage-notices"].includes(section)
            ? section
            : "overview";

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
                            dispatch(fetchDashboardSummary());
                            if (isAdmin) {
                                dispatch(fetchYearlyReport(reportYear || currentUser.year));
                                dispatch(fetchAdminUsers());
                                dispatch(
                                    fetchAuditLogs({
                                        action: auditActionFilter,
                                        actorId: auditActorFilter,
                                    })
                                );
                            }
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

            <div className="admin-vscode-main">
            {dashboardSummary && effectiveAdminTab === "overview" && (
                <section className="admin-section">
                    <div className="section-header-row">
                        <h2>{isAdmin ? "Organization Overview" : "Manager Overview"}</h2>
                        <div className="review-actions">
                            <button
                                type="button"
                                className="btn-primary btn-xs"
                                onClick={() =>
                                    onNavigate
                                        ? onNavigate("admin-manage-notices", { noticeMode: "form" })
                                        : setAdminTab("manage-notices")
                                }
                            >
                                + Create Notice
                            </button>
                            <button
                                type="button"
                                className="btn-secondary btn-xs"
                                onClick={() =>
                                    onNavigate
                                        ? onNavigate("admin-teams", { teamMode: "form" })
                                        : setAdminTab("teams")
                                }
                            >
                                + Create Team
                            </button>
                            <button
                                type="button"
                                className="btn-secondary btn-xs"
                                onClick={() =>
                                    onNavigate
                                        ? onNavigate("admin-approvals")
                                        : setAdminTab("approvals")
                                }
                            >
                                Pending Approvals ({pendingLeaves.length})
                            </button>
                        </div>
                    </div>
                    <div className="summary-grid summary-grid-5">
                        <div className="summary-card">
                            <span className="card-label">Active Teams / Projects</span>
                            <strong className="card-value">
                                {dashboardSummary.totalActiveTeams} / {dashboardSummary.totalActiveProjects}
                            </strong>
                            <span className="card-meta">
                                {dashboardSummary.distinctAssignedEmployees} assigned ({dashboardSummary.multiTeamEmployees} multi-team)
                            </span>
                        </div>
                        <div className="summary-card">
                            <span className="card-label">Pending / On Leave Today</span>
                            <strong className="card-value">
                                {dashboardSummary.pendingLeavesCount} / {dashboardSummary.onLeaveTodayCount}
                            </strong>
                            <span className="card-meta">
                                {dashboardSummary.upcomingLeavesCount} upcoming approved
                            </span>
                        </div>
                        <div className="summary-card">
                            <span className="card-label">Active Notices</span>
                            <strong className="card-value">
                                {dashboardSummary.activeNoticesCount}
                            </strong>
                            <span className="card-meta">
                                {dashboardSummary.importantUrgentNoticesCount} Important/Urgent · {dashboardSummary.totalNoticeReads} reads
                            </span>
                        </div>
                    </div>

                    <div className="overview-widgets-grid">
                        <div className="overview-widget-box">
                            <h3>Team Distribution ({(dashboardSummary.teamDistribution || []).length})</h3>
                            <p className="card-meta">Active members &amp; upcoming leaves per team</p>
                            {(dashboardSummary.teamDistribution || []).length === 0 ? (
                                <p className="card-meta">No active teams configured.</p>
                            ) : (
                                <ul className="compact-list">
                                    {dashboardSummary.teamDistribution.map((td) => (
                                        <li key={td.teamId} className="compact-item">
                                            <span>
                                                <strong>{td.name}</strong>
                                                {td.projectName && td.projectName !== td.name
                                                    ? ` (${td.projectName})`
                                                    : ""}
                                            </span>
                                            <span className="card-meta">
                                                {td.memberCount} members · {td.upcomingLeaves} upcoming
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        <div className="overview-widget-box">
                            <h3>
                                On Leave Today ({(dashboardSummary.onLeaveToday || []).length}) &amp; Upcoming
                            </h3>
                            {(dashboardSummary.onLeaveToday || []).length === 0 &&
                            (dashboardSummary.upcomingTeamLeaves || []).length === 0 ? (
                                <p className="card-meta">No active or upcoming approved leaves.</p>
                            ) : (
                                <ul className="compact-list">
                                    {(dashboardSummary.onLeaveToday || []).map((lv) => (
                                        <li key={`today-${lv.id || lv.leaveId}`} className="compact-item">
                                            <span>
                                                <strong>{lv.employeeName}</strong>{" "}
                                                <span className="status-badge status-approved">Today</span>
                                            </span>
                                            <span className="card-meta">
                                                {lv.leaveType} · {lv.startDate} → {lv.endDate}
                                            </span>
                                        </li>
                                    ))}
                                    {(dashboardSummary.upcomingTeamLeaves || []).slice(0, 5).map((lv) => (
                                        <li key={`up-${lv.id || lv.leaveId}`} className="compact-item">
                                            <span>
                                                <strong>{lv.employeeName}</strong>
                                            </span>
                                            <span className="card-meta">
                                                {lv.leaveType} · {lv.startDate} ({lv.days ?? lv.totalDays}d)
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        <div className="overview-widget-box">
                            <h3>Recent Notices &amp; Read Stats</h3>
                            {(dashboardSummary.recentNotices || []).length === 0 ? (
                                <p className="card-meta">No active published notices.</p>
                            ) : (
                                <ul className="compact-list">
                                    {dashboardSummary.recentNotices.map((rn) => (
                                        <li key={rn.noticeId} className="compact-item">
                                            <span>
                                                <strong>{rn.title}</strong>{" "}
                                                <span
                                                    className={`type-badge priority-pill-${(
                                                        rn.priority || "normal"
                                                    ).toLowerCase()}`}
                                                >
                                                    {rn.priority}
                                                </span>
                                            </span>
                                            <span className="card-meta">
                                                {rn.readCount} / {rn.targetedCount} read
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </section>
            )}

            {approvalsError && <p className="error-message">{approvalsError}</p>}

            {effectiveAdminTab === "approvals" && (
            <>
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
            </>
            )}

            {effectiveAdminTab === "balances" && (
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
            )}

            {isAdmin && effectiveAdminTab === "policies" && (
                <>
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

                <section className="admin-section">
                    <div className="section-header-row">
                        <div>
                            <h2>Annual Leave Reset &amp; Historical Reports</h2>
                            <p className="card-meta">
                                Calendar year resets automatically on Jan 1 (unused leaves expire;
                                historical records are permanently retained).
                            </p>
                        </div>
                        <div className="header-actions">
                            <select
                                className="year-select"
                                value={reportYear || yearlyReport?.year || currentUser.year}
                                onChange={(e) => handleSelectReportYear(e.target.value)}
                            >
                                {(yearlyReport?.availableYears || [currentUser.year]).map((yr) => (
                                    <option key={yr} value={yr}>
                                        Leave Year {yr}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                className="btn-secondary"
                                disabled={resetLoading}
                                onClick={handleRunAnnualReset}
                            >
                                {resetLoading
                                    ? "Running Reset..."
                                    : `Run / Verify ${currentUser.year} Reset`}
                            </button>
                        </div>
                    </div>

                    {resetError && <p className="error-message">{resetError}</p>}
                    {yearlyReportError && <p className="error-message">{yearlyReportError}</p>}

                    {resetResult && (
                        <div className="success-message">
                            Annual reset verified for <strong>{resetResult.targetYear}</strong>: closed{" "}
                            <strong>{resetResult.closedBalancesCount}</strong> prior balance(s),
                            auto-cancelled <strong>{resetResult.cancelledPendingCount}</strong> stale
                            pending request(s), created{" "}
                            <strong>{resetResult.createdAllocationsCount}</strong> new allocation(s),{" "}
                            <strong>{resetResult.existingAllocationsCount}</strong> already existed
                            (idempotent).
                        </div>
                    )}

                    {yearlyReportLoading && !yearlyReport ? (
                        <p className="empty-history">Loading historical year report...</p>
                    ) : (
                        yearlyReport && (
                            <>
                                <div className="year-status-bar">
                                    <span
                                        className={`status-badge ${
                                            yearlyReport.isClosed
                                                ? "status-cancelled"
                                                : "status-approved"
                                        }`}
                                    >
                                        {yearlyReport.year} —{" "}
                                        {yearlyReport.isClosed ? "Closed Year" : "Active Year"}
                                    </span>
                                    {yearlyReport.resetInfo && (
                                        <span className="card-meta">
                                            Reset executed {yearlyReport.resetInfo.executionCount} time(s) •
                                            Last checked:{" "}
                                            {yearlyReport.resetInfo.lastExecutedAt?.slice(0, 10)}
                                        </span>
                                    )}
                                </div>

                                <div className="summary-grid">
                                    <div className="summary-card card-casual">
                                        <span className="card-label">
                                            Casual ({yearlyReport.year})
                                        </span>
                                        <strong className="card-value">
                                            {yearlyReport.totals.casualApproved} /{" "}
                                            {yearlyReport.totals.casualEntitlement}
                                        </strong>
                                        <span className="card-meta">
                                            {yearlyReport.totals.casualExpired} expired
                                        </span>
                                    </div>
                                    <div className="summary-card card-sick">
                                        <span className="card-label">
                                            Sick ({yearlyReport.year})
                                        </span>
                                        <strong className="card-value">
                                            {yearlyReport.totals.sickApproved} /{" "}
                                            {yearlyReport.totals.sickEntitlement}
                                        </strong>
                                        <span className="card-meta">
                                            {yearlyReport.totals.sickExpired} expired
                                        </span>
                                    </div>
                                    <div className="summary-card card-other">
                                        <span className="card-label">
                                            Other ({yearlyReport.year})
                                        </span>
                                        <strong className="card-value">
                                            {yearlyReport.totals.otherApproved} /{" "}
                                            {yearlyReport.totals.otherEntitlement}
                                        </strong>
                                        <span className="card-meta">
                                            {yearlyReport.totals.otherExpired} expired
                                        </span>
                                    </div>
                                    <div className="summary-card">
                                        <span className="card-label">
                                            Cancellations ({yearlyReport.year})
                                        </span>
                                        <strong className="card-value">
                                            {yearlyReport.totals.cancelledCount}
                                        </strong>
                                        <span className="card-meta">
                                            {yearlyReport.totals.cancelledDays} cancelled day(s)
                                        </span>
                                    </div>
                                </div>

                                <div className="table-wrapper">
                                    <table className="data-table">
                                        <thead>
                                            <tr>
                                                <th>Employee</th>
                                                <th>Casual (Ent / Taken / Exp)</th>
                                                <th>Sick (Ent / Taken / Exp)</th>
                                                <th>Other (Ent / Taken / Exp)</th>
                                                <th>Cancelled</th>
                                                <th>Year Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {yearlyReport.employees.map((row) => (
                                                <tr key={`${yearlyReport.year}-${row.id}`}>
                                                    <td>
                                                        <strong>{row.name}</strong> ({row.id})
                                                    </td>
                                                    <td>
                                                        {row.casualEntitlement} / {row.casualApproved} /{" "}
                                                        <strong>{row.casualExpired}</strong>
                                                    </td>
                                                    <td>
                                                        {row.sickEntitlement} / {row.sickApproved} /{" "}
                                                        <strong>{row.sickExpired}</strong>
                                                    </td>
                                                    <td>
                                                        {row.otherEntitlement} / {row.otherApproved} /{" "}
                                                        <strong>{row.otherExpired}</strong>
                                                    </td>
                                                    <td>
                                                        {row.cancelledCount} ({row.cancelledDays}d)
                                                    </td>
                                                    <td>
                                                        <span
                                                            className={`status-badge ${
                                                                row.isClosed
                                                                    ? "status-cancelled"
                                                                    : "status-approved"
                                                            }`}
                                                        >
                                                            {row.isClosed ? "Closed" : "Open"}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                {yearlyReport.year !== currentUser.year && (
                                    <div className="historical-leaves-block">
                                        <h3>
                                            Historical Leave Records — {yearlyReport.year} (
                                            {yearlyReport.leaves.length})
                                        </h3>
                                        {yearlyReport.leaves.length === 0 ? (
                                            <p className="empty-history">
                                                No leave records recorded in {yearlyReport.year}.
                                            </p>
                                        ) : (
                                            <ul className="history-list">
                                                {yearlyReport.leaves.map((item) => (
                                                    <li key={item.id} className="history-item">
                                                        <div>
                                                            <div className="history-title-row">
                                                                <strong>{item.employeeName}</strong> (
                                                                {item.employeeId}) •{" "}
                                                                <span
                                                                    className={getLeaveBadgeClass(
                                                                        item.leaveType
                                                                    )}
                                                                >
                                                                    {item.leaveType}
                                                                </span>
                                                                {item.otherCategory && (
                                                                    <span className="category-chip">
                                                                        {item.otherCategory}
                                                                    </span>
                                                                )}
                                                                <span>• {item.days} day(s)</span>
                                                                <span
                                                                    className={`status-badge status-${item.status.toLowerCase()}`}
                                                                >
                                                                    {item.status}
                                                                </span>
                                                            </div>
                                                            <p className="history-reason">
                                                                {item.reason}
                                                            </p>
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
                                    </div>
                                )}
                            </>
                        )
                    )}
                </section>
            </>
            )}

            {effectiveAdminTab === "approvals" && (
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
            )}

            {isAdmin && effectiveAdminTab === "users" && (
                <>
                    <section className="admin-section">
                        <h2>Teams Structure</h2>
                        {usersError && <p className="error-message">{usersError}</p>}
                        {userMsg && <p className="success-message">{userMsg}</p>}
                        <form className="holiday-form" onSubmit={handleCreateTeam}>
                            <input
                                type="text"
                                placeholder="New team name (e.g., Finance)"
                                value={newTeamName}
                                onChange={(e) => setNewTeamName(e.target.value)}
                                required
                            />
                            <button type="submit" className="btn-primary" disabled={usersLoading}>
                                Add Team
                            </button>
                        </form>
                        {teams.length > 0 && (
                            <div className="team-chip-list">
                                {teams.map((teamName) => (
                                    <span key={teamName} className="team-chip">
                                        {teamName}
                                        <button
                                            type="button"
                                            className="chip-delete-btn"
                                            title={`Delete ${teamName}`}
                                            onClick={() => handleDeleteTeam(teamName)}
                                        >
                                            ×
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </section>

                    <section className="admin-section">
                        <h2>Create Employee / Manager Account</h2>
                        <form className="policy-form" onSubmit={handleCreateUser}>
                            <div className="form-row">
                                <div className="form-group">
                                    <label htmlFor="newEmpId">Employee ID</label>
                                    <input
                                        id="newEmpId"
                                        type="text"
                                        placeholder="e.g., EMP004"
                                        value={newEmpId}
                                        onChange={(e) => setNewEmpId(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="newUserName">Full Name</label>
                                    <input
                                        id="newUserName"
                                        type="text"
                                        placeholder="Alex Morgan"
                                        value={newUserName}
                                        onChange={(e) => setNewUserName(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="newUserEmail">Email</label>
                                    <input
                                        id="newUserEmail"
                                        type="email"
                                        placeholder="alex.morgan@company.com"
                                        value={newUserEmail}
                                        onChange={(e) => setNewUserEmail(e.target.value)}
                                        required
                                    />
                                </div>
                            </div>

                            <div className="form-row">
                                <div className="form-group">
                                    <label htmlFor="newUserPassword">Initial Password</label>
                                    <input
                                        id="newUserPassword"
                                        type="password"
                                        placeholder="Min 6 characters"
                                        value={newUserPassword}
                                        onChange={(e) => setNewUserPassword(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="newUserRole">Role</label>
                                    <select
                                        id="newUserRole"
                                        value={newUserRole}
                                        onChange={(e) => setNewUserRole(e.target.value)}
                                    >
                                        <option value="employee">Employee</option>
                                        <option value="manager">Manager</option>
                                        <option value="admin">Admin</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label htmlFor="newUserTeam">Team</label>
                                    <input
                                        id="newUserTeam"
                                        list="team-options"
                                        placeholder="Select or type team"
                                        value={newUserTeam}
                                        onChange={(e) => setNewUserTeam(e.target.value)}
                                    />
                                    <datalist id="team-options">
                                        {teams.map((t) => (
                                            <option key={t} value={t} />
                                        ))}
                                    </datalist>
                                </div>
                            </div>

                            <div className="form-actions">
                                <button type="submit" className="btn-primary" disabled={usersLoading}>
                                    {usersLoading ? "Saving..." : "Create User"}
                                </button>
                            </div>
                        </form>
                    </section>

                    <section className="admin-section">
                        <h2>All Accounts ({adminUsers.length})</h2>
                        <div className="table-wrapper">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>ID</th>
                                        <th>Name</th>
                                        <th>Email</th>
                                        <th>Role</th>
                                        <th>Team</th>
                                        <th>Status</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {adminUsers.map((u) => {
                                        const isEditing = editingUserId === u.id;
                                        return (
                                            <tr key={u.id}>
                                                <td>
                                                    <strong>{u.id}</strong>
                                                </td>
                                                <td>
                                                    {isEditing ? (
                                                        <input
                                                            className="table-input"
                                                            value={editUserDraft.name}
                                                            onChange={(e) =>
                                                                setEditUserDraft((prev) => ({
                                                                    ...prev,
                                                                    name: e.target.value,
                                                                }))
                                                            }
                                                        />
                                                    ) : (
                                                        u.name
                                                    )}
                                                </td>
                                                <td>
                                                    {isEditing ? (
                                                        <input
                                                            className="table-input"
                                                            type="email"
                                                            value={editUserDraft.email}
                                                            onChange={(e) =>
                                                                setEditUserDraft((prev) => ({
                                                                    ...prev,
                                                                    email: e.target.value,
                                                                }))
                                                            }
                                                        />
                                                    ) : (
                                                        u.email
                                                    )}
                                                </td>
                                                <td>
                                                    {isEditing ? (
                                                        <select
                                                            className="table-input"
                                                            value={editUserDraft.role}
                                                            onChange={(e) =>
                                                                setEditUserDraft((prev) => ({
                                                                    ...prev,
                                                                    role: e.target.value,
                                                                }))
                                                            }
                                                        >
                                                            <option value="employee">employee</option>
                                                            <option value="manager">manager</option>
                                                            <option value="admin">admin</option>
                                                        </select>
                                                    ) : (
                                                        <span className="role-badge">{u.role}</span>
                                                    )}
                                                </td>
                                                <td>
                                                    {isEditing ? (
                                                        <input
                                                            className="table-input"
                                                            list="team-options"
                                                            value={editUserDraft.team}
                                                            onChange={(e) =>
                                                                setEditUserDraft((prev) => ({
                                                                    ...prev,
                                                                    team: e.target.value,
                                                                }))
                                                            }
                                                        />
                                                    ) : (
                                                        u.team || "—"
                                                    )}
                                                </td>
                                                <td>
                                                    <span
                                                        className={`status-badge ${
                                                            u.isActive
                                                                ? "status-approved"
                                                                : "status-cancelled"
                                                        }`}
                                                    >
                                                        {u.isActive ? "Active" : "Inactive"}
                                                    </span>
                                                </td>
                                                <td>
                                                    {isEditing ? (
                                                        <div className="review-actions">
                                                            <input
                                                                className="table-input"
                                                                type="password"
                                                                placeholder="New pwd (opt)"
                                                                value={editUserDraft.password}
                                                                onChange={(e) =>
                                                                    setEditUserDraft((prev) => ({
                                                                        ...prev,
                                                                        password: e.target.value,
                                                                    }))
                                                                }
                                                            />
                                                            <button
                                                                type="button"
                                                                className="btn-save-sm"
                                                                onClick={() => handleSaveEditUser(u.id)}
                                                            >
                                                                Save
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn-cancel-sm"
                                                                onClick={() => setEditingUserId(null)}
                                                            >
                                                                Cancel
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div className="review-actions">
                                                            <button
                                                                type="button"
                                                                className="btn-secondary btn-xs"
                                                                onClick={() => handleStartEditUser(u)}
                                                            >
                                                                Edit
                                                            </button>
                                                            {u.id !== currentUser.id && (
                                                                <button
                                                                    type="button"
                                                                    className="btn-cancel-sm"
                                                                    onClick={() =>
                                                                        handleToggleUserActive(u)
                                                                    }
                                                                >
                                                                    {u.isActive
                                                                        ? "Deactivate"
                                                                        : "Activate"}
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                </>
            )}

            {effectiveAdminTab === "teams" && (
                <TeamManagement
                    initialMode={teamInitialMode}
                    onModeHandled={onConsumeModes}
                />
            )}

            {effectiveAdminTab === "notice-board" && <NoticeBoard />}

            {effectiveAdminTab === "manage-notices" && (
                <NoticeManagement
                    initialMode={noticeInitialMode}
                    onModeHandled={onConsumeModes}
                />
            )}

            {isAdmin && effectiveAdminTab === "audit" && (
                    <section className="admin-section">
                        <div className="section-header-row">
                            <h2>Audit Log Viewer ({auditLogs.length})</h2>
                            <div className="filter-bar">
                                <select
                                    value={auditActionFilter}
                                    onChange={(e) => {
                                        const next = e.target.value;
                                        setAuditActionFilter(next);
                                        dispatch(
                                            fetchAuditLogs({
                                                action: next,
                                                actorId: auditActorFilter,
                                            })
                                        );
                                    }}
                                >
                                    <option value="ALL">All Actions</option>
                                    {auditActions.map((act) => (
                                        <option key={act} value={act}>
                                            {act}
                                        </option>
                                    ))}
                                </select>
                                <select
                                    value={auditActorFilter}
                                    onChange={(e) => {
                                        const next = e.target.value;
                                        setAuditActorFilter(next);
                                        dispatch(
                                            fetchAuditLogs({
                                                action: auditActionFilter,
                                                actorId: next,
                                            })
                                        );
                                    }}
                                >
                                    <option value="ALL">All Actors</option>
                                    {auditActors.map((actor) => (
                                        <option key={actor} value={actor}>
                                            {actor}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {auditError && <p className="error-message">{auditError}</p>}
                        {auditLoading && auditLogs.length === 0 ? (
                            <p className="empty-history">Loading audit logs...</p>
                        ) : auditLogs.length === 0 ? (
                            <p className="empty-history">No audit entries match the filters.</p>
                        ) : (
                            <div className="table-wrapper">
                                <table className="data-table">
                                    <thead>
                                        <tr>
                                            <th>Timestamp</th>
                                            <th>Actor</th>
                                            <th>Action</th>
                                            <th>Target</th>
                                            <th>Details</th>
                                            <th>Changes (Previous → New)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {auditLogs.map((log, idx) => (
                                            <tr key={`${log.createdAt}-${log.targetId}-${idx}`}>
                                                <td className="history-date">
                                                    {log.createdAt?.slice(0, 19).replace("T", " ")}
                                                </td>
                                                <td>
                                                    <strong>{log.actorId}</strong>
                                                </td>
                                                <td>
                                                    <span className="role-badge">{log.action}</span>
                                                </td>
                                                <td>{log.targetId}</td>
                                                <td className="audit-details">{log.details}</td>
                                                <td className="audit-diff-cell">
                                                    {log.previousValue !== undefined || log.newValue !== undefined ? (
                                                        <div className="audit-diff-stack">
                                                            {log.previousValue !== undefined && (
                                                                <span className="audit-prev">
                                                                    <strong>Prev:</strong>{" "}
                                                                    {typeof log.previousValue === "object"
                                                                        ? JSON.stringify(log.previousValue)
                                                                        : String(log.previousValue)}
                                                                </span>
                                                            )}
                                                            {log.newValue !== undefined && (
                                                                <span className="audit-next">
                                                                    <strong>New:</strong>{" "}
                                                                    {typeof log.newValue === "object"
                                                                        ? JSON.stringify(log.newValue)
                                                                        : String(log.newValue)}
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="card-meta">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>
            )}
            </div>
        </div>
    );
}

export default AdminDashboard;