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
        { leaveType, startDate, days, reason },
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
                    days: Number(days),
                    reason,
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
    async ({ employeeId, leaveType, startDate, days, reason }, { getState, rejectWithValue }) => {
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
                    days: Number(days),
                    reason,
                }),
            }
            );
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to mark employee leave.");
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
        },
        clearLeaveError: (state) => {
            state.leaveError = null;
        },
        clearMarkError: (state) => {
            state.markError = null;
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
            });
    },
});

export const { logout, clearLeaveError, clearMarkError } = leaveSlice.actions;

export default leaveSlice.reducer;