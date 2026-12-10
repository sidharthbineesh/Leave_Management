import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";
import AdminDashboard from "./components/AdminDashboard";
import { fetchCurrentUser } from "./store/leaveSlice";
import "./App.css";

function App() {
  const dispatch = useDispatch();
  const { token, currentUser, sessionChecking } = useSelector(
    (state) => state.leaves
  );
  const [activeTab, setActiveTab] = useState("approvals");

  useEffect(() => {
    if (sessionChecking) {
      return (
        <main className="app-shell">
          <div className="session-loading">
            Restoring your session...</div>
        </main>);
    }
    if (token && !currentUser) {
      dispatch(fetchCurrentUser());
    }
  }, [dispatch, token, currentUser]);

  if (!currentUser) {
    return (
      <main className="app-shell">
        <Login />
      </main>
    );
  }
  const isReviewer = currentUser.role === "admin" || currentUser.role === "manager";
  return (
    <main className="app-shell">
      {isReviewer && (
        <nav className="view-tabs">
          <button
            type="button"
            className={activeTab === "approvals" ? "tab-btn active" : "tab-btn"}
            onClick={() => setActiveTab("approvals")}
          >
            Team Approvals
          </button>
          <button
            type="button"
            className={activeTab === "my-leaves" ? "tab-btn active" : "tab-btn"}
            onClick={() => setActiveTab("my-leaves")}
          >
            My Leaves
          </button>
        </nav>
      )}

      {isReviewer && activeTab === "approvals" ? (
        <AdminDashboard />
      ) : (
        <Dashboard />
      )}
    </main>
  );
}

export default App;