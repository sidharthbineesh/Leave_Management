import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";
import AdminDashboard from "./components/AdminDashboard";
import CalendarView from "./components/CalendarView";
import ProfileView from "./components/ProfileView";
import { fetchCurrentUser } from "./store/leaveSlice";
import "./App.css";

function App() {
  const dispatch = useDispatch();
  const { token, currentUser, sessionChecking } = useSelector(
    (state) => state.leaves
  );
  const [activeTab, setActiveTab] = useState(null);
  const [noticeInitialMode, setNoticeInitialMode] = useState("list");
  const [teamInitialMode, setTeamInitialMode] = useState("list");

  useEffect(() => {
    if (token && !currentUser) {
      dispatch(fetchCurrentUser());
    }
  }, [dispatch, token, currentUser]);

  useEffect(() => {
    setActiveTab(null);
    setNoticeInitialMode("list");
    setTeamInitialMode("list");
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

  const isAdmin = currentUser.role === "admin";
  const isReviewer = isAdmin || currentUser.role === "manager";
  const effectiveTab = activeTab || (isReviewer ? "admin-overview" : "emp-overview");

  const goToPage = (pageId, opts = {}) => {
    setNoticeInitialMode(opts.noticeMode || "list");
    setTeamInitialMode(opts.teamMode || "list");
    setActiveTab(pageId);
  };

  let view = (
    <Dashboard
      section="overview"
      onNavigate={goToPage}
    />
  );
  if (effectiveTab === "calendar") {
    view = <CalendarView />;
  } else if (effectiveTab === "profile") {
    view = <ProfileView />;
  } else if (effectiveTab === "emp-overview") {
    view = <Dashboard section="overview" onNavigate={goToPage} />;
  } else if (effectiveTab === "emp-notices") {
    view = <Dashboard section="notices" onNavigate={goToPage} />;
  } else if (effectiveTab === "emp-leaves") {
    view = <Dashboard section="leaves" onNavigate={goToPage} />;
  } else if (effectiveTab === "emp-teams") {
    view = <Dashboard section="teams" onNavigate={goToPage} />;
  } else if (isReviewer && effectiveTab.startsWith("admin-")) {
    const section = effectiveTab.replace("admin-", "");
    view = (
      <AdminDashboard
        section={section}
        noticeInitialMode={noticeInitialMode}
        teamInitialMode={teamInitialMode}
        onNavigate={goToPage}
        onConsumeModes={() => {
          setNoticeInitialMode("list");
          setTeamInitialMode("list");
        }}
      />
    );
  }

  const navBtn = (id, label) => (
    <button
      key={id}
      type="button"
      className={effectiveTab === id ? "tab-btn active" : "tab-btn"}
      onClick={() => goToPage(id)}
    >
      {label}
    </button>
  );

  return (
    <main className="app-shell app-shell-workspace">
      <nav className="view-tabs" aria-label="Primary Workspace Navigation">
        {isReviewer ? (
          <>
            <div className="sidebar-brand">OVERVIEW</div>
            {navBtn("admin-overview", "Overview")}

            <div className="sidebar-brand sidebar-group-label">LEAVE MANAGEMENT</div>
            {navBtn("admin-approvals", "Approvals & History")}
            {navBtn("admin-balances", isAdmin ? "Employee Leave Overview" : "Team Balances")}
            {navBtn("calendar", "Leave Calendar")}

            <div className="sidebar-brand sidebar-group-label">TEAMS & NOTICES</div>
            {navBtn("admin-teams", "Teams & Projects")}
            {navBtn("admin-notice-board", "Notice Board")}
            {navBtn("admin-manage-notices", "Manage Notices")}

            {isAdmin && (
              <>
                <div className="sidebar-brand sidebar-group-label">ADMINISTRATION</div>
                {navBtn("admin-users", "Employees & Depts")}
                {navBtn("admin-policies", "Policies & Annual Reset")}
                {navBtn("admin-audit", "Audit Logs")}
              </>
            )}

            <div className="sidebar-brand sidebar-group-label">PERSONAL</div>
            {navBtn("emp-leaves", "My Leaves")}
            {navBtn("profile", "My Profile")}
          </>
        ) : (
          <>
            <div className="sidebar-brand">WORKSPACE</div>
            {navBtn("emp-overview", "Dashboard")}
            {navBtn("emp-notices", "Notice Board")}
            {navBtn("emp-leaves", "Apply & My Leaves")}
            {navBtn("emp-teams", "My Teams / Projects")}
            {navBtn("calendar", "Leave Calendar")}
            {navBtn("profile", "My Profile")}
          </>
        )}

        <div className="sidebar-footer">
          <div className="sidebar-user-name">{currentUser.name}</div>
          <div className="sidebar-user-role">
            {currentUser.id} · {currentUser.role}
          </div>
        </div>
      </nav>

      <div className="workspace-content">{view}</div>
    </main>
  );
}

export default App;
