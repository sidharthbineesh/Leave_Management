import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
const API_BASE_URL = "http://127.0.0.1:8000/api";

async function requestJson(url, options = {}) {
    const response = await fetch(url, {
        headers: { "Content-Type": "application/json" },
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
            return data.user;
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to connect to server.");
        }
    }
);

export const applyLeave = createAsyncThunk(
    "leaves/applyLeave",
    async (
        { employeeId, leaveType, startDate, days, reason },
        { rejectWithValue }
    ) => {
        try {
            const data = await requestJson(`${API_BASE_URL}/leaves`, {
                method: "POST",
                body: JSON.stringify({
                    employeeId,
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

export const fetchAdminOverview = createAsyncThunk(
    "leaves/fetchAdminOverview",
    async (adminId, { rejectWithValue }) => {
        try {
            return await requestJson(
                `${API_BASE_URL}/admin/leaves?adminId=${encodeURIComponent(adminId)}`
            );
        }
        catch (err) {
            return rejectWithValue(err.message || "Unable to load admin leave data.");
        }
    }
);

const initialState = {
    currentUser: null,
    adminEmployees: [],
    adminLeaves: [],
    authLoading: false,
    leaveLoading: false,
    adminLoading: false,
    loginError: null,
    leaveError: null,
    adminError: null,
};

const leaveSlice = createSlice({
    name: "leaves",
    initialState,
    reducers: {
        logout: (state) => {
            state.currentUser = null;
            state.adminEmployees = [];
            state.adminLeaves = [];
            state.loginError = null;
            state.leaveError = null;
            state.adminError = null;
        },
        clearLeaveError: (state) => {
            state.leaveError = null;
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
                state.currentUser = action.payload;
                state.loginError = null;
                state.leaveError = null;
            })
            .addCase(loginUser.rejected, (state, action) => {
                state.authLoading = false;
                state.loginError = action.payload || "Invalid email or password.";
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
            .addCase(fetchAdminOverview.pending, (state) => {
                state.adminLoading = true;
                state.adminError = null;
            })
            .addCase(fetchAdminOverview.fulfilled, (state, action) => {
                state.adminLoading = false;
                state.adminEmployees = action.payload.employees || [];
                state.adminLeaves = action.payload.leaves || [];
                state.adminError = null;
            })
            .addCase(fetchAdminOverview.rejected, (state, action) => {
                state.adminLoading = false;
                state.adminError = action.payload || "Failed to load admin overview.";
            });
    },
});

export const { logout, clearLeaveError } = leaveSlice.actions;

export default leaveSlice.reducer;