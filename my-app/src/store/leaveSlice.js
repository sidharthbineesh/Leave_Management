import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
const API_BASE_URL = "http://127.0.0.1:8000/api";
const TOKEN_KEY = "leave_mgmt_token";

async function requestJson(url, { token, headers, ...options } = {}) {
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    const response = await fetch(url, {
        headers: {
            "Content-Type": "application/json",
            ...authHeaders,
            ...headers,
        },
        ...options,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data.detail || "Something went wrong");
    }
    return data;
}

export const loginUser = createAsyncThunk(
    "leaves/loginUser",
    async ({ email, password }, { rejectWithValue }) => {
        try {
            const data = await requestJson(`${API_BASE_URL}/login`, {
                method: "POST",
                body: JSON.stringify({ email, password }),
            });
            sessionStorage.setItem(TOKEN_KEY, data.token);
            return data;
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to connect to server.");
        }
    }
);


export const fetchCurrentUser = createAsyncThunk(
    "leaves/fetchCurrentUser",
    async (_, { getState, rejectWithValue }) => {
        const token = getState().leaves.token;
        if (!token) return rejectWithValue("No session token.");
        try {
            const data = await requestJson(`${API_BASE_URL}/me`, { token });
            return data.user;
        }
        catch (err) {
            sessionStorage.removeItem(TOKEN_KEY);
            return rejectWithValue(err.message || "Session expired");
        }
    }
);

export const changePassword = createAsyncThunk(
    "leaves/changePassword",
    async ({ currentPassword, newPassword },
        { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/change-password`, {
                method: "POST",
                token,
                body: JSON.stringify({ currentPassword, newPassword }),
            });
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to change password");
        }
    }
);

export const applyLeave = createAsyncThunk(
    "leaves/applyLeave",
    async (
        { leaveType, startDate, endDate, includeWeekends = false, reason, otherCategory = null },
        { getState, rejectWithValue }
    ) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/leaves`, {
                method: "POST",
                token,
                body: JSON.stringify({
                    leaveType,
                    startDate,
                    endDate,
                    includeWeekends,
                    reason,
                    otherCategory,
                }),
            });
            return data.user;
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to submit leave request.");
        }
    }
);


export const cancelLeave = createAsyncThunk(
    "leaves/cancelLeave",
    async (leaveId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/leaves/${encodeURIComponent(leaveId)}/cancel`, {
                method: "POST",
                token,
            });
            return data.user;
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to cancel leave request");
        }
    }
);


export const fetchApprovalsOverview = createAsyncThunk(
    "leaves/fetchApprovalsOverview",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/approvals`, { token }
            );
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to load approvals.");
        }
    }
);

export const reviewLeave = createAsyncThunk(
    "leaves/reviewLeave",
    async ({ leaveId, decision, comment = "" }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/approvals/${encodeURIComponent(leaveId)}`, {
                method: "PATCH",
                token,
                body: JSON.stringify({ decision, comment }),
            }
            );
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to review leave request.");
        }
    }
);

export const markEmployeeLeave = createAsyncThunk(
    "leaves/markEmployeeLeave",
    async ({ employeeId, leaveType, startDate, endDate, includeWeekends = false, reason, otherCategory = null }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/approvals/mark`, {
                method: "POST",
                token,
                body: JSON.stringify({
                    employeeId,
                    leaveType,
                    startDate,
                    endDate,
                    includeWeekends,
                    reason,
                    otherCategory,
                }),
            }
            );
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to mark employee leave.");
        }
    }
);


export const previewLeaveDays = createAsyncThunk(
    "leaves/previewLeaveDays",
    async ({ startDate, endDate, includeWeekends = false, employeeId = "" }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const params = new URLSearchParams({
                startDate,
                endDate,
                includeWeekends: String(includeWeekends)
            });
            if (employeeId) params.set("employeeId", employeeId);
            return await requestJson(
                `${API_BASE_URL}/calendar/preview?${params.toString()}`, {
                token
            }
            );
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to preview leave days.");
        }
    }
);

export const fetchCalendar = createAsyncThunk(
    "leaves/fetchCalendar",
    async (year = null, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const suffix = year ? `?year=${year}` : "";
            return await requestJson(`${API_BASE_URL}/calendar${suffix}`, { token });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load calendar.");
        }
    }
);

export const fetchAdminCalendarConfig = createAsyncThunk(
    "leaves/fetchAdminCalendarConfig",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const [holidayRes, scheduleRes] = await Promise.all([
                requestJson(`${API_BASE_URL}/admin/holidays`, { token }),
                requestJson(`${API_BASE_URL}/admin/schedules`, { token }),
            ]);
            return {
                holidays: holidayRes.holidays || [],
                schedules: scheduleRes.schedules || [],
                scheduleUsers: scheduleRes.users || [],
                scheduleTeams: scheduleRes.teams || [],
            };
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load calendar config.");
        }
    }
);

export const addHoliday = createAsyncThunk(
    "leaves/addHoliday",
    async ({ date, name }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/admin/holidays`, {
                method: "POST",
                token,
                body: JSON.stringify({ date, name }),
            });
            return data.holiday;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to add holiday.");
        }
    }
);


export const deleteHoliday = createAsyncThunk(
    "leaves/deleteHoliday",
    async (holidayId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            await requestJson(
                `${API_BASE_URL}/admin/holidays/${encodeURIComponent(holidayId)}`,
                { method: "DELETE", token }
            );
            return holidayId;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to delete holiday.");
        }
    }
);


export const saveSchedule = createAsyncThunk(
    "leaves/saveSchedule",
    async (
        { scope, targetId, workingWeekdays, dateExceptions = [] },
        { getState, rejectWithValue }
    ) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/admin/schedules`, {
                method: "PUT",
                token,
                body: JSON.stringify({
                    scope,
                    targetId,
                    workingWeekdays,
                    dateExceptions,
                }),
            });
            return data.schedule;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to save schedule.");
        }
    }
);


export const fetchPolicy = createAsyncThunk(
    "leaves/fetchPolicy",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/policies`, { token });
            return data.policy;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load leave policy.");
        }
    }
);

export const updatePolicy = createAsyncThunk(
    "leaves/updatePolicy",
    async (
        {
            defaultCasualEntitlement,
            defaultSickEntitlement,
            defaultOtherEntitlement,
            otherCategories,
        },
        { getState, rejectWithValue }
    ) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/admin/policies`, {
                method: "PUT",
                token,
                body: JSON.stringify({
                    defaultCasualEntitlement: Number(defaultCasualEntitlement),
                    defaultSickEntitlement: Number(defaultSickEntitlement),
                    defaultOtherEntitlement: Number(defaultOtherEntitlement),
                    otherCategories,
                }),
            });
            return data.policy;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to update policy.");
        }
    }
);

export const updateEmployeeOtherEntitlement = createAsyncThunk(
    "leaves/updateEmployeeOtherEntitlement",
    async ({ empId, otherEntitlement }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(
                `${API_BASE_URL}/admin/employees/${encodeURIComponent(empId)}/other-entitlement`,
                {
                    method: "PATCH",
                    token,
                    body: JSON.stringify({ otherEntitlement: Number(otherEntitlement) }),
                }
            );
            return data.employee;
        } catch (err) {
            return rejectWithValue(
                err.message || "Unable to update Other Leave entitlement."
            );
        }
    }
);


export const fetchMyYearSummary = createAsyncThunk(
    "leaves/fetchMyYearSummary",
    async (year, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const suffix = year ? `?year=${year}` : "";
            const data = await requestJson(`${API_BASE_URL}/me${suffix}`, { token });
            return data.user;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load year summary.");
        }
    }
);

export const fetchYearlyReport = createAsyncThunk(
    "leaves/fetchYearlyReport",
    async (year = null, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const suffix = year ? `?year=${year}` : "";
            return await requestJson(`${API_BASE_URL}/admin/reports/yearly${suffix}`, {
                token,
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load yearly report.");
        }
    }
);

export const triggerAnnualReset = createAsyncThunk(
    "leaves/triggerAnnualReset",
    async (targetYear = null, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/admin/annual-reset`, {
                method: "POST",
                token,
                body: JSON.stringify(targetYear ? { targetYear } : {}),
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to run annual leave reset.");
        }
    }
);

export const fetchAdminUsers = createAsyncThunk(
    "leaves/fetchAdminUsers",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/admin/users`, { token });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load users.");
        }
    }
);

export const createAdminUser = createAsyncThunk(
    "leaves/createAdminUser",
    async ({ empId, name, email, password, role, team }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/admin/users`, {
                method: "POST",
                token,
                body: JSON.stringify({ empId, name, email, password, role, team }),
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to create user.");
        }
    }
);

export const updateAdminUser = createAsyncThunk(
    "leaves/updateAdminUser",
    async ({ empId, updates }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/admin/users/${encodeURIComponent(empId)}`,
                {
                    method: "PATCH",
                    token,
                    body: JSON.stringify(updates),
                }
            );
        } catch (err) {
            return rejectWithValue(err.message || "Unable to update user.");
        }
    }
);

export const createTeam = createAsyncThunk(
    "leaves/createTeam",
    async (name, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/admin/teams`, {
                method: "POST",
                token,
                body: JSON.stringify({ name }),
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to create team.");
        }
    }
);

export const deleteTeam = createAsyncThunk(
    "leaves/deleteTeam",
    async (teamName, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/admin/teams/${encodeURIComponent(teamName)}`,
                { method: "DELETE", token }
            );
        } catch (err) {
            return rejectWithValue(err.message || "Unable to delete team.");
        }
    }
);

export const fetchNotices = createAsyncThunk(
    "leaves/fetchNotices",
    async (filters = {}, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const params = new URLSearchParams();
            if (filters.q) params.set("q", filters.q);
            if (filters.category && filters.category !== "ALL") params.set("category", filters.category);
            if (filters.priority && filters.priority !== "ALL") params.set("priority", filters.priority);
            if (filters.fromDate) params.set("fromDate", filters.fromDate);
            if (filters.toDate) params.set("toDate", filters.toDate);
            if (filters.unreadOnly) params.set("unreadOnly", "true");
            const qs = params.toString();
            return await requestJson(`${API_BASE_URL}/notices${qs ? `?${qs}` : ""}`, { token });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load notices.");
        }
    }
);

export const fetchNotifications = createAsyncThunk(
    "leaves/fetchNotifications",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/notices`, { token });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load notifications.");
        }
    }
);

export const markNoticeAsRead = createAsyncThunk(
    "leaves/markNoticeAsRead",
    async (noticeId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/notices/${encodeURIComponent(noticeId)}/read`,
                { method: "POST", token }
            );
        } catch (err) {
            return rejectWithValue(err.message || "Unable to mark notice as read.");
        }
    }
);

export const downloadNoticeAttachment = createAsyncThunk(
    "leaves/downloadNoticeAttachment",
    async ({ noticeId, attachmentId, filename }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const res = await fetch(
                `${API_BASE_URL}/notices/${encodeURIComponent(noticeId)}/attachments/${encodeURIComponent(attachmentId)}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            if (!res.ok) {
                throw new Error("Unable to download attachment.");
            }
            const blob = await res.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename || "attachment";
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
            return attachmentId;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to download attachment.");
        }
    }
);

export const fetchManageNotices = createAsyncThunk(
    "leaves/fetchManageNotices",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/manage/notices`, { token });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load managed notices.");
        }
    }
);

export const fetchAdminNotices = fetchManageNotices;

export const createNotice = createAsyncThunk(
    "leaves/createNotice",
    async (payload, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/manage/notices`, {
                method: "POST",
                token,
                body: JSON.stringify(payload),
            });
            return data.notice;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to create notice.");
        }
    }
);

export const updateNotice = createAsyncThunk(
    "leaves/updateNotice",
    async ({ noticeId, ...payload }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(
                `${API_BASE_URL}/manage/notices/${encodeURIComponent(noticeId)}`,
                {
                    method: "PUT",
                    token,
                    body: JSON.stringify(payload),
                }
            );
            return data.notice;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to update notice.");
        }
    }
);

export const updateNoticeStatus = createAsyncThunk(
    "leaves/updateNoticeStatus",
    async ({ noticeId, isPublished, isActive }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const flag = isPublished !== undefined ? isPublished : isActive;
            const data = await requestJson(
                `${API_BASE_URL}/manage/notices/${encodeURIComponent(noticeId)}/publish`,
                {
                    method: "PATCH",
                    token,
                    body: JSON.stringify({ isPublished: Boolean(flag) }),
                }
            );
            return data.notice;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to update notice status.");
        }
    }
);

export const deleteNotice = createAsyncThunk(
    "leaves/deleteNotice",
    async (noticeId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            await requestJson(
                `${API_BASE_URL}/manage/notices/${encodeURIComponent(noticeId)}`,
                { method: "DELETE", token }
            );
            return noticeId;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to delete notice.");
        }
    }
);

export const fetchNoticeReads = createAsyncThunk(
    "leaves/fetchNoticeReads",
    async (noticeId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/manage/notices/${encodeURIComponent(noticeId)}/reads`,
                { token }
            );
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load read statistics.");
        }
    }
);

export const fetchAuditLogs = createAsyncThunk(
    "leaves/fetchAuditLogs",
    async ({ action = "ALL", actorId = "ALL", limit = 100 } = {}, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const params = new URLSearchParams({ limit: String(limit) });
            if (action && action !== "ALL") params.set("action", action);
            if (actorId && actorId !== "ALL") params.set("actorId", actorId);
            return await requestJson(`${API_BASE_URL}/admin/audit-logs?${params.toString()}`, {
                token,
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load audit logs.");
        }
    }
);

export const fetchManagedTeams = createAsyncThunk(
    "leaves/fetchManagedTeams",
    async (statusFilter = "ALL", { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const qs = statusFilter && statusFilter !== "ALL" ? `?status=${encodeURIComponent(statusFilter)}` : "";
            const data = await requestJson(`${API_BASE_URL}/teams${qs}`, { token });
            return data.teams || [];
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load teams.");
        }
    }
);

export const fetchMyTeams = createAsyncThunk(
    "leaves/fetchMyTeams",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/my-teams`, { token });
            return data.teams || [];
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load your teams.");
        }
    }
);

export const createManagedTeam = createAsyncThunk(
    "leaves/createManagedTeam",
    async (payload, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/teams`, {
                method: "POST",
                token,
                body: JSON.stringify(payload),
            });
            return data.team;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to create team.");
        }
    }
);

export const updateManagedTeam = createAsyncThunk(
    "leaves/updateManagedTeam",
    async ({ teamId, ...payload }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/teams/${encodeURIComponent(teamId)}`, {
                method: "PUT",
                token,
                body: JSON.stringify(payload),
            });
            return data.team;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to update team.");
        }
    }
);

export const updateManagedTeamStatus = createAsyncThunk(
    "leaves/updateManagedTeamStatus",
    async ({ teamId, status: newStatus }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(
                `${API_BASE_URL}/teams/${encodeURIComponent(teamId)}/status`,
                {
                    method: "PATCH",
                    token,
                    body: JSON.stringify({ status: newStatus }),
                }
            );
            return data.team;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to update team status.");
        }
    }
);

export const deleteManagedTeam = createAsyncThunk(
    "leaves/deleteManagedTeam",
    async (teamId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            await requestJson(`${API_BASE_URL}/teams/${encodeURIComponent(teamId)}`, {
                method: "DELETE",
                token,
            });
            return teamId;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to delete team.");
        }
    }
);

export const fetchTeamDetail = createAsyncThunk(
    "leaves/fetchTeamDetail",
    async (teamId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/teams/${encodeURIComponent(teamId)}`, {
                token,
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load team details.");
        }
    }
);

export const addTeamMembers = createAsyncThunk(
    "leaves/addTeamMembers",
    async ({ teamId, employeeIds }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/teams/${encodeURIComponent(teamId)}/members`,
                {
                    method: "POST",
                    token,
                    body: JSON.stringify({ employeeIds }),
                }
            );
        } catch (err) {
            return rejectWithValue(err.message || "Unable to add team members.");
        }
    }
);

export const removeTeamMember = createAsyncThunk(
    "leaves/removeTeamMember",
    async ({ teamId, empId }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(
                `${API_BASE_URL}/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(empId)}`,
                { method: "DELETE", token }
            );
        } catch (err) {
            return rejectWithValue(err.message || "Unable to remove team member.");
        }
    }
);

export const transferTeamMember = createAsyncThunk(
    "leaves/transferTeamMember",
    async (payload, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/teams/transfer`, {
                method: "POST",
                token,
                body: JSON.stringify(payload),
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to transfer employee.");
        }
    }
);

export const fetchTeamLeaves = createAsyncThunk(
    "leaves/fetchTeamLeaves",
    async (teamId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/teams/${encodeURIComponent(teamId)}/leaves`, {
                token,
            });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load team leave calendar.");
        }
    }
);

export const searchEmployees = createAsyncThunk(
    "leaves/searchEmployees",
    async (q = "", { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(
                `${API_BASE_URL}/employees/search?q=${encodeURIComponent(q)}`,
                { token }
            );
            return data.employees || [];
        } catch (err) {
            return rejectWithValue(err.message || "Unable to search employees.");
        }
    }
);

export const fetchDashboardSummary = createAsyncThunk(
    "leaves/fetchDashboardSummary",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            return await requestJson(`${API_BASE_URL}/dashboard/summary`, { token });
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load dashboard summary.");
        }
    }
);


const initialState = {
    token: sessionStorage.getItem(TOKEN_KEY) || null,
    currentUser: null,
    sessionChecking: Boolean(sessionStorage.getItem(TOKEN_KEY)),
    approvalEmployees: [],
    approvalLeaves: [],
    authLoading: false,
    leaveLoading: false,
    approvalsLoading: false,
    reviewingId: null,
    markLoading: false,
    loginError: null,
    leaveError: null,
    approvalsError: null,
    markError: null,
    previewResult: null,
    previewError: null,
    calendarData: null,
    calendarLoading: false,
    calendarError: null,
    adminHolidays: [],
    adminSchedules: [],
    scheduleUsers: [],
    scheduleTeams: [],
    configLoading: false,
    configError: null,
    policy: null,
    policyLoading: false,
    policyError: null,
    myYearSummary: null,
    myYearLoading: false,
    myYearError: null,
    yearlyReport: null,
    yearlyReportLoading: false,
    yearlyReportError: null,
    resetLoading: false,
    resetResult: null,
    resetError: null,
    adminUsers: [],
    teams: [],
    usersLoading: false,
    usersError: null,
    notices: [],
    unreadNoticeCount: 0,
    notifications: [],
    notificationsLoading: false,
    noticeCategories: [
        "General Announcement",
        "Project Update",
        "Meeting",
        "Holiday Announcement",
        "Office Policy",
        "Important Instruction",
        "Other",
    ],
    noticePriorities: ["Normal", "Important", "Urgent"],
    adminNotices: [],
    manageTeams: [],
    noticeReadStats: null,
    noticesLoading: false,
    noticesError: null,
    auditLogs: [],
    auditActions: [],
    auditActors: [],
    auditLoading: false,
    auditError: null,
    managedTeams: [],
    myTeams: [],
    selectedTeamDetail: null,
    teamCalendarData: null,
    employeeSearchResults: [],
    dashboardSummary: null,
    managedTeamsLoading: false,
    managedTeamsError: null,
};

const leaveSlice = createSlice({
    name: "leaves",
    initialState,
    reducers: {
        logout: (state) => {
            sessionStorage.removeItem(TOKEN_KEY);
            state.token = null;
            state.currentUser = null;
            state.sessionChecking = false;
            state.approvalEmployees = [];
            state.approvalLeaves = [];
            state.loginError = null;
            state.leaveError = null;
            state.approvalsError = null;
            state.markError = null;
            state.previewResult = null;
            state.previewError = null;
            state.calendarData = null;
            state.adminHolidays = [];
            state.adminSchedules = [];
            state.scheduleUsers = [];
            state.scheduleTeams = [];
            state.configError = null;
            state.policy = null;
            state.policyError = null;
            state.myYearSummary = null;
            state.myYearError = null;
            state.yearlyReport = null;
            state.yearlyReportError = null;
            state.resetResult = null;
            state.resetError = null;
            state.adminUsers = [];
            state.teams = [];
            state.usersError = null;
            state.notices = [];
            state.unreadNoticeCount = 0;
            state.notifications = [];
            state.notificationsLoading = false;
            state.adminNotices = [];
            state.manageTeams = [];
            state.noticeReadStats = null;
            state.noticesError = null;
            state.auditLogs = [];
            state.auditActions = [];
            state.auditActors = [];
            state.auditError = null;
            state.managedTeams = [];
            state.myTeams = [];
            state.selectedTeamDetail = null;
            state.teamCalendarData = null;
            state.employeeSearchResults = [];
            state.dashboardSummary = null;
            state.managedTeamsError = null;
        },
        clearLeaveError: (state) => {
            state.leaveError = null;
        },
        clearMarkError: (state) => {
            state.markError = null;
        },
        clearPreview: (state) => {
            state.previewResult = null;
            state.previewError = null;
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(loginUser.pending, (state) => {
                state.authLoading = true;
                state.loginError = null;
            })
            .addCase(loginUser.fulfilled, (state, action) => {
                state.authLoading = false;
                state.token = action.payload.token;
                state.currentUser = action.payload.user;
                state.loginError = null;
                state.leaveError = null;
            })
            .addCase(loginUser.rejected, (state, action) => {
                state.authLoading = false;
                state.loginError = action.payload || "Invalid email or password.";
            })
            .addCase(fetchCurrentUser.pending, (state) => {
                state.sessionChecking = true;
            })
            .addCase(fetchCurrentUser.fulfilled, (state, action) => {
                state.sessionChecking = false;
                state.currentUser = action.payload;
            })
            .addCase(fetchCurrentUser.rejected, (state) => {
                state.sessionChecking = false;
                state.token = null;
                state.currentUser = null;
            })
            .addCase(applyLeave.pending, (state) => {
                state.leaveLoading = true;
                state.leaveError = null;
            })
            .addCase(applyLeave.fulfilled, (state, action) => {
                state.leaveLoading = false;
                state.currentUser = action.payload;
                state.leaveError = null;
            })
            .addCase(applyLeave.rejected, (state, action) => {
                state.leaveLoading = false;
                state.leaveError = action.payload || "Failed to apply for leave.";
            })
            .addCase(cancelLeave.pending, (state) => {
                state.leaveLoading = true;
                state.leaveError = null;
            })
            .addCase(cancelLeave.fulfilled, (state, action) => {
                state.leaveLoading = false;
                state.currentUser = action.payload;
                state.leaveError = null;
            })
            .addCase(cancelLeave.rejected, (state, action) => {
                state.leaveLoading = false;
                state.leaveError = action.payload || "Failed to cancel leave.";
            })
            .addCase(fetchApprovalsOverview.pending, (state) => {
                state.approvalsLoading = true;
                state.approvalsError = null;
            })
            .addCase(fetchApprovalsOverview.fulfilled, (state, action) => {
                state.approvalsLoading = false;
                state.approvalEmployees = action.payload.employees || [];
                state.approvalLeaves = action.payload.leaves || [];
                state.approvalsError = null;
            })
            .addCase(fetchApprovalsOverview.rejected, (state, action) => {
                state.approvalsLoading = false;
                state.approvalsError = action.payload || "Failed to load approvals.";
            })
            .addCase(reviewLeave.pending, (state, action) => {
                state.reviewingId = action.meta.arg.leaveId;
                state.approvalsError = null;
            })
            .addCase(reviewLeave.fulfilled, (state, action) => {
                state.reviewingId = null;
                const { leave, employee } = action.payload;
                state.approvalLeaves = state.approvalLeaves.map((item) =>
                    item.id === leave.id ? leave : item
                );
                state.approvalEmployees = state.approvalEmployees.map((emp) =>
                    emp.id === employee.id ? employee : emp
                );
            })
            .addCase(reviewLeave.rejected, (state, action) => {
                state.reviewingId = null;
                state.approvalsError = action.payload || "Failed to review leave.";
            })
            .addCase(markEmployeeLeave.pending, (state) => {
                state.markLoading = true;
                state.markError = null;
            })
            .addCase(markEmployeeLeave.fulfilled, (state, action) => {
                state.markLoading = false;
                const { leave, employee } = action.payload;
                state.approvalLeaves.unshift(leave);
                state.approvalEmployees = state.approvalEmployees.map((emp) =>
                    emp.id === employee.id ? employee : emp
                );
            })
            .addCase(markEmployeeLeave.rejected, (state, action) => {
                state.markLoading = false;
                state.markError = action.payload || "Failed to mark employee leave.";
            })
            .addCase(previewLeaveDays.pending, (state) => {
                state.previewError = null;
            })
            .addCase(previewLeaveDays.fulfilled, (state, action) => {
                state.previewResult = action.payload;
                state.previewError = null;
            })
            .addCase(previewLeaveDays.rejected, (state, action) => {
                state.previewResult = null;
                state.previewError = action.payload || "Invalid date range.";
            })
            .addCase(fetchCalendar.pending, (state) => {
                state.calendarLoading = true;
                state.calendarError = null;
            })
            .addCase(fetchCalendar.fulfilled, (state, action) => {
                state.calendarLoading = false;
                state.calendarData = action.payload;
            })
            .addCase(fetchCalendar.rejected, (state, action) => {
                state.calendarLoading = false;
                state.calendarError = action.payload || "Failed to load calendar.";
            })
            .addCase(fetchAdminCalendarConfig.pending, (state) => {
                state.configLoading = true;
                state.configError = null;
            })
            .addCase(fetchAdminCalendarConfig.fulfilled, (state, action) => {
                state.configLoading = false;
                state.adminHolidays = action.payload.holidays;
                state.adminSchedules = action.payload.schedules;
                state.scheduleUsers = action.payload.scheduleUsers;
                state.scheduleTeams = action.payload.scheduleTeams || [];
            })
            .addCase(fetchAdminCalendarConfig.rejected, (state, action) => {
                state.configLoading = false;
                state.configError = action.payload || "Failed to load calendar settings.";
            })
            .addCase(addHoliday.fulfilled, (state, action) => {
                state.adminHolidays.push(action.payload);
                state.adminHolidays.sort((a, b) => a.date.localeCompare(b.date));
                state.configError = null;
            })
            .addCase(addHoliday.rejected, (state, action) => {
                state.configError = action.payload || "Failed to add holiday.";
            })
            .addCase(deleteHoliday.fulfilled, (state, action) => {
                state.adminHolidays = state.adminHolidays.filter(
                    (h) => h.holidayId !== action.payload
                );
            })
            .addCase(saveSchedule.fulfilled, (state, action) => {
                const updated = action.payload;
                const idx = state.adminSchedules.findIndex(
                    (s) => s.scope === updated.scope && s.targetId === updated.targetId
                );
                if (idx >= 0) state.adminSchedules[idx] = updated;
                else state.adminSchedules.push(updated);
                state.configError = null;
            })
            .addCase(saveSchedule.rejected, (state, action) => {
                state.configError = action.payload || "Failed to save schedule.";
            })
            .addCase(fetchPolicy.fulfilled, (state, action) => {
                state.policy = action.payload;
                state.policyError = null;
            })
            .addCase(fetchPolicy.rejected, (state, action) => {
                state.policyError = action.payload || "Failed to load policy.";
            })
            .addCase(updatePolicy.pending, (state) => {
                state.policyLoading = true;
                state.policyError = null;
            })
            .addCase(updatePolicy.fulfilled, (state, action) => {
                state.policyLoading = false;
                state.policy = action.payload;
                state.policyError = null;
            })
            .addCase(updatePolicy.rejected, (state, action) => {
                state.policyLoading = false;
                state.policyError = action.payload || "Failed to update policy.";
            })
            .addCase(updateEmployeeOtherEntitlement.fulfilled, (state, action) => {
                const updated = action.payload;
                state.approvalEmployees = state.approvalEmployees.map((emp) =>
                    emp.id === updated.id ? updated : emp
                );
                if (state.currentUser?.id === updated.id) {
                    state.currentUser = { ...state.currentUser, ...updated };
                }
                state.policyError = null;
            })
            .addCase(updateEmployeeOtherEntitlement.rejected, (state, action) => {
                state.policyError =
                    action.payload || "Failed to update employee Other Leave quota.";
            })
            .addCase(fetchMyYearSummary.pending, (state) => {
                state.myYearLoading = true;
                state.myYearError = null;
            })
            .addCase(fetchMyYearSummary.fulfilled, (state, action) => {
                state.myYearLoading = false;
                state.myYearSummary = action.payload;
            })
            .addCase(fetchMyYearSummary.rejected, (state, action) => {
                state.myYearLoading = false;
                state.myYearError = action.payload || "Failed to load historical year.";
            })
            .addCase(fetchYearlyReport.pending, (state) => {
                state.yearlyReportLoading = true;
                state.yearlyReportError = null;
            })
            .addCase(fetchYearlyReport.fulfilled, (state, action) => {
                state.yearlyReportLoading = false;
                state.yearlyReport = action.payload;
            })
            .addCase(fetchYearlyReport.rejected, (state, action) => {
                state.yearlyReportLoading = false;
                state.yearlyReportError = action.payload || "Failed to load yearly report.";
            })
            .addCase(triggerAnnualReset.pending, (state) => {
                state.resetLoading = true;
                state.resetError = null;
            })
            .addCase(triggerAnnualReset.fulfilled, (state, action) => {
                state.resetLoading = false;
                state.resetResult = action.payload;
            })
            .addCase(triggerAnnualReset.rejected, (state, action) => {
                state.resetLoading = false;
                state.resetError = action.payload || "Annual reset failed.";
            })
            .addCase(fetchAdminUsers.pending, (state) => {
                state.usersLoading = true;
                state.usersError = null;
            })
            .addCase(fetchAdminUsers.fulfilled, (state, action) => {
                state.usersLoading = false;
                state.adminUsers = action.payload.users || [];
                state.teams = action.payload.teams || [];
            })
            .addCase(fetchAdminUsers.rejected, (state, action) => {
                state.usersLoading = false;
                state.usersError = action.payload || "Failed to load users.";
            })
            .addCase(createAdminUser.pending, (state) => {
                state.usersLoading = true;
                state.usersError = null;
            })
            .addCase(createAdminUser.fulfilled, (state, action) => {
                state.usersLoading = false;
                state.adminUsers.push(action.payload.user);
                state.adminUsers.sort((a, b) => a.id.localeCompare(b.id));
                state.teams = action.payload.teams || state.teams;
            })
            .addCase(createAdminUser.rejected, (state, action) => {
                state.usersLoading = false;
                state.usersError = action.payload || "Failed to create user.";
            })
            .addCase(updateAdminUser.pending, (state) => {
                state.usersLoading = true;
                state.usersError = null;
            })
            .addCase(updateAdminUser.fulfilled, (state, action) => {
                state.usersLoading = false;
                const updated = action.payload.user;
                state.adminUsers = state.adminUsers.map((u) =>
                    u.id === updated.id ? updated : u
                );
                state.teams = action.payload.teams || state.teams;
                if (state.currentUser?.id === updated.id) {
                    state.currentUser = { ...state.currentUser, ...updated };
                }
            })
            .addCase(updateAdminUser.rejected, (state, action) => {
                state.usersLoading = false;
                state.usersError = action.payload || "Failed to update user.";
            })
            .addCase(createTeam.fulfilled, (state, action) => {
                state.teams = action.payload.teams || state.teams;
                state.usersError = null;
            })
            .addCase(createTeam.rejected, (state, action) => {
                state.usersError = action.payload || "Failed to create team.";
            })
            .addCase(deleteTeam.fulfilled, (state, action) => {
                state.teams = action.payload.teams || state.teams;
                state.usersError = null;
            })
            .addCase(deleteTeam.rejected, (state, action) => {
                state.usersError = action.payload || "Failed to delete team.";
            })
            .addCase(fetchNotices.fulfilled, (state, action) => {
                state.notices = action.payload.notices || [];
                state.unreadNoticeCount = action.payload.unreadCount ?? 0;
                if (action.payload.categories) state.noticeCategories = action.payload.categories;
                if (action.payload.priorities) state.noticePriorities = action.payload.priorities;
            })
            .addCase(fetchNotifications.pending, (state) => {
                state.notificationsLoading = true;
            })
            .addCase(fetchNotifications.fulfilled, (state, action) => {
                state.notificationsLoading = false;
                state.notifications = (action.payload.notices || []).filter(
                    (n) => n.priority === "Important" || n.priority === "Urgent"
                );
            })
            .addCase(fetchNotifications.rejected, (state) => {
                state.notificationsLoading = false;
            })
            .addCase(markNoticeAsRead.fulfilled, (state, action) => {
                const { noticeId, firstReadAt } = action.payload;
                let wasUnread = false;
                state.notices = state.notices.map((n) => {
                    if (n.noticeId === noticeId) {
                        if (!n.isRead) wasUnread = true;
                        return { ...n, isRead: true, firstReadAt: n.firstReadAt || firstReadAt };
                    }
                    return n;
                });
                state.notifications = state.notifications.map((n) =>
                    n.noticeId === noticeId
                        ? { ...n, isRead: true, firstReadAt: n.firstReadAt || firstReadAt }
                        : n
                );
                if (wasUnread && state.unreadNoticeCount > 0) {
                    state.unreadNoticeCount -= 1;
                }
            })
            .addCase(fetchManageNotices.pending, (state) => {
                state.noticesLoading = true;
                state.noticesError = null;
            })
            .addCase(fetchManageNotices.fulfilled, (state, action) => {
                state.noticesLoading = false;
                state.adminNotices = action.payload.notices || [];
                if (action.payload.teams) state.manageTeams = action.payload.teams;
                if (action.payload.categories) state.noticeCategories = action.payload.categories;
                if (action.payload.priorities) state.noticePriorities = action.payload.priorities;
            })
            .addCase(fetchManageNotices.rejected, (state, action) => {
                state.noticesLoading = false;
                state.noticesError = action.payload || "Failed to load notices.";
            })
            .addCase(createNotice.fulfilled, (state, action) => {
                state.adminNotices.unshift(action.payload);
                state.noticesError = null;
            })
            .addCase(createNotice.rejected, (state, action) => {
                state.noticesError = action.payload || "Failed to create notice.";
            })
            .addCase(updateNotice.fulfilled, (state, action) => {
                const updated = action.payload;
                state.adminNotices = state.adminNotices.map((n) =>
                    n.noticeId === updated.noticeId ? updated : n
                );
                state.notices = state.notices.map((n) =>
                    n.noticeId === updated.noticeId ? { ...n, ...updated } : n
                );
                state.noticesError = null;
            })
            .addCase(updateNotice.rejected, (state, action) => {
                state.noticesError = action.payload || "Failed to update notice.";
            })
            .addCase(updateNoticeStatus.fulfilled, (state, action) => {
                const updated = action.payload;
                state.adminNotices = state.adminNotices.map((n) =>
                    n.noticeId === updated.noticeId ? updated : n
                );
                state.noticesError = null;
            })
            .addCase(updateNoticeStatus.rejected, (state, action) => {
                state.noticesError = action.payload || "Failed to update notice.";
            })
            .addCase(deleteNotice.fulfilled, (state, action) => {
                state.adminNotices = state.adminNotices.filter(
                    (n) => n.noticeId !== action.payload
                );
                state.notices = state.notices.filter(
                    (n) => n.noticeId !== action.payload
                );
                state.notifications = state.notifications.filter(
                    (n) => n.noticeId !== action.payload
                );
            })
            .addCase(fetchNoticeReads.fulfilled, (state, action) => {
                state.noticeReadStats = action.payload;
            })
            .addCase(fetchAuditLogs.pending, (state) => {
                state.auditLoading = true;
                state.auditError = null;
            })
            .addCase(fetchAuditLogs.fulfilled, (state, action) => {
                state.auditLoading = false;
                state.auditLogs = action.payload.logs || [];
                state.auditActions = action.payload.actions || [];
                state.auditActors = action.payload.actors || [];
            })
            .addCase(fetchAuditLogs.rejected, (state, action) => {
                state.auditLoading = false;
                state.auditError = action.payload || "Failed to load audit logs.";
            })
            .addCase(fetchManagedTeams.pending, (state) => {
                state.managedTeamsLoading = true;
                state.managedTeamsError = null;
            })
            .addCase(fetchManagedTeams.fulfilled, (state, action) => {
                state.managedTeamsLoading = false;
                state.managedTeams = action.payload;
            })
            .addCase(fetchManagedTeams.rejected, (state, action) => {
                state.managedTeamsLoading = false;
                state.managedTeamsError = action.payload || "Failed to load teams.";
            })
            .addCase(fetchMyTeams.fulfilled, (state, action) => {
                state.myTeams = action.payload;
            })
            .addCase(createManagedTeam.fulfilled, (state, action) => {
                if (action.payload) state.managedTeams.push(action.payload);
                state.managedTeamsError = null;
            })
            .addCase(createManagedTeam.rejected, (state, action) => {
                state.managedTeamsError = action.payload || "Failed to create team.";
            })
            .addCase(updateManagedTeam.fulfilled, (state, action) => {
                const updated = action.payload;
                state.managedTeams = state.managedTeams.map((t) =>
                    t.teamId === updated.teamId ? updated : t
                );
                state.managedTeamsError = null;
            })
            .addCase(updateManagedTeamStatus.fulfilled, (state, action) => {
                const updated = action.payload;
                state.managedTeams = state.managedTeams.map((t) =>
                    t.teamId === updated.teamId ? updated : t
                );
            })
            .addCase(deleteManagedTeam.fulfilled, (state, action) => {
                state.managedTeams = state.managedTeams.filter(
                    (t) => t.teamId !== action.payload
                );
            })
            .addCase(fetchTeamDetail.fulfilled, (state, action) => {
                state.selectedTeamDetail = action.payload;
            })
            .addCase(fetchTeamLeaves.fulfilled, (state, action) => {
                state.teamCalendarData = action.payload;
            })
            .addCase(searchEmployees.fulfilled, (state, action) => {
                state.employeeSearchResults = action.payload;
            })
            .addCase(fetchDashboardSummary.fulfilled, (state, action) => {
                state.dashboardSummary = action.payload;
            });
    },
});

export const { logout, clearLeaveError, clearMarkError, clearPreview } = leaveSlice.actions;

export default leaveSlice.reducer;