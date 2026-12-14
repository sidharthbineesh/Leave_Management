import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";
import AdminDashboard from "./components/AdminDashboard";
import CalendarView from "./components/CalendarView";
import { fetchCurrentUser } from "./store/leaveSlice";
import "./App.css";

function App() {
  const dispatch = useDispatch();
  const { token, currentUser, sessionChecking } = useSelector(
    (state) => state.leaves
  );
  const [activeTab, setActiveTab] = useState(null);

  useEffect(() => {
    if (token && !currentUser) {
      dispatch(fetchCurrentUser());
    }
  }, [dispatch, token, currentUser]);

  useEffect(() => {
    setActiveTab(null);
  }, [currentUser?.id]);

  if (sessionChecking) {
    return (
      <main className="app-shell">
        <div className="session-loading">Restoring your session...</div>
      </main>
    );
  }

  if (!currentUser) {
    return (
      <main className="app-shell">
        <Login />
      </main>
    );
  }

  const isReviewer =
    currentUser.role === "admin" || currentUser.role === "manager";
  const effectiveTab = activeTab || (isReviewer ? "approvals" : "my-leaves");

  let view = <Dashboard />;
  if (effectiveTab === "calendar") {
    view = <CalendarView />;
  } else if (isReviewer && effectiveTab === "approvals") {
    view = <AdminDashboard />;
  }

  return (
    <main className="app-shell">
      <nav className="view-tabs">
        {isReviewer && (
          <button
            type="button"
            className={effectiveTab === "approvals" ? "tab-btn active" : "tab-btn"}
            onClick={() => setActiveTab("approvals")}
          >
            Team Approvals
          </button>
        )}
        <button
          type="button"
          className={effectiveTab === "my-leaves" ? "tab-btn active" : "tab-btn"}
          onClick={() => setActiveTab("my-leaves")}
        >
          My Leaves
        </button>
        <button
          type="button"
          className={effectiveTab === "calendar" ? "tab-btn active" : "tab-btn"}
          onClick={() => setActiveTab("calendar")}
        >
          Calendar
        </button>
      </nav>

      {view}
    </main>
  );
}

export default App;
