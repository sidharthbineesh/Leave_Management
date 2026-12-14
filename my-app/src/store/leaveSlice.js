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
            localStorage.setItem(TOKEN_KEY, data.token);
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
            localStorage.removeItem(TOKEN_KEY);
            return rejectWithValue(err.message || "Session expired");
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
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/notices`, { token });
            return data.notices || [];
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load notices.");
        }
    }
);

export const fetchAdminNotices = createAsyncThunk(
    "leaves/fetchAdminNotices",
    async (_, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/admin/notices`, { token });
            return data.notices || [];
        } catch (err) {
            return rejectWithValue(err.message || "Unable to load admin notices.");
        }
    }
);

export const createNotice = createAsyncThunk(
    "leaves/createNotice",
    async ({ title, message, isActive = true }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(`${API_BASE_URL}/admin/notices`, {
                method: "POST",
                token,
                body: JSON.stringify({ title, message, isActive }),
            });
            return data.notice;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to create notice.");
        }
    }
);

export const updateNoticeStatus = createAsyncThunk(
    "leaves/updateNoticeStatus",
    async ({ noticeId, isActive }, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            const data = await requestJson(
                `${API_BASE_URL}/admin/notices/${encodeURIComponent(noticeId)}`,
                {
                    method: "PATCH",
                    token,
                    body: JSON.stringify({ isActive }),
                }
            );
            return data.notice;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to update notice.");
        }
    }
);

export const deleteNotice = createAsyncThunk(
    "leaves/deleteNotice",
    async (noticeId, { getState, rejectWithValue }) => {
        try {
            const token = getState().leaves.token;
            await requestJson(
                `${API_BASE_URL}/admin/notices/${encodeURIComponent(noticeId)}`,
                { method: "DELETE", token }
            );
            return noticeId;
        } catch (err) {
            return rejectWithValue(err.message || "Unable to delete notice.");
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


const initialState = {
    token: localStorage.getItem(TOKEN_KEY) || null,
    currentUser: null,
    sessionChecking: Boolean(localStorage.getItem(TOKEN_KEY)),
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
    adminNotices: [],
    noticesLoading: false,
    noticesError: null,
    auditLogs: [],
    auditActions: [],
    auditActors: [],
    auditLoading: false,
    auditError: null,
};

const leaveSlice = createSlice({
    name: "leaves",
    initialState,
    reducers: {
        logout: (state) => {
            localStorage.removeItem(TOKEN_KEY);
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
            state.adminNotices = [];
            state.noticesError = null;
            state.auditLogs = [];
            state.auditActions = [];
            state.auditActors = [];
            state.auditError = null;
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
                state.notices = action.payload;
            })
            .addCase(fetchAdminNotices.pending, (state) => {
                state.noticesLoading = true;
                state.noticesError = null;
            })
            .addCase(fetchAdminNotices.fulfilled, (state, action) => {
                state.noticesLoading = false;
                state.adminNotices = action.payload;
            })
            .addCase(fetchAdminNotices.rejected, (state, action) => {
                state.noticesLoading = false;
                state.noticesError = action.payload || "Failed to load notices.";
            })
            .addCase(createNotice.fulfilled, (state, action) => {
                state.adminNotices.unshift(action.payload);
                if (action.payload.isActive) {
                    state.notices.unshift(action.payload);
                }
                state.noticesError = null;
            })
            .addCase(createNotice.rejected, (state, action) => {
                state.noticesError = action.payload || "Failed to create notice.";
            })
            .addCase(updateNoticeStatus.fulfilled, (state, action) => {
                const updated = action.payload;
                state.adminNotices = state.adminNotices.map((n) =>
                    n.noticeId === updated.noticeId ? updated : n
                );
                state.notices = state.adminNotices.filter((n) => n.isActive);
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
            });
    },
});

export const { logout, clearLeaveError, clearMarkError, clearPreview } = leaveSlice.actions;

export default leaveSlice.reducer;