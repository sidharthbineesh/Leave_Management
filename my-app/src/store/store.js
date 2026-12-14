import { configureStore } from "@reduxjs/toolkit";
import leaveReducer from "./leaveSlice";

export const store = configureStore({
    reducer: {
        leaves: leaveReducer,
    },
});