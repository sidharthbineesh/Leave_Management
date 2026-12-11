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
    configLoading: false,
    configError: null,
    policy: null,
    policyLoading: false,
    policyError: null,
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
            state.configError = null;
            state.policy = null;
            state.policyError = null;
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
            });
    },
});

export const { logout, clearLeaveError, clearMarkError, clearPreview } = leaveSlice.actions;

export default leaveSlice.reducer;