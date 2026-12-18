import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";
import AdminDashboard from "./components/AdminDashboard";
import CalendarView from "./components/CalendarView";
import ProfileView from "./components/ProfileView";
import ChangePasswordView from "./components/ChangePasswordView";
import TopBar from "./components/TopBar";
import { fetchCurrentUser, fetchNotifications } from "./store/leaveSlice";
import "./App.css";

function App() {
  const dispatch = useDispatch();
  const { token, currentUser, sessionChecking } = useSelector(
    (state) => state.leaves
  );
  const [activeTab, setActiveTab] = useState(null);
  const [noticeInitialMode, setNoticeInitialMode] = useState("list");
  const [teamInitialMode, setTeamInitialMode] = useState("list");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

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

  useEffect(() => {
    if (!currentUser?.id) return undefined;
    dispatch(fetchNotifications());
    const timer = setInterval(() => {
      dispatch(fetchNotifications());
    }, 60000);
    return () => clearInterval(timer);
  }, [dispatch, currentUser?.id]);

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
  } else if (effectiveTab === "change-password") {
    view = (
      <ChangePasswordView
        onBack={() => goToPage(isReviewer ? "admin-overview" : "emp-overview")}
      />
    );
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

  const pageTitles = {
    "admin-overview": "Overview",
    "admin-approvals": "Approvals & History",
    "admin-balances": isAdmin ? "Employee Leave Overview" : "Team Balances",
    "admin-teams": "Teams & Projects",
    "admin-notice-board": "Notice Board",
    "admin-manage-notices": "Manage Notices",
    "admin-users": "Employees & Depts",
    "admin-policies": "Policies & Annual Reset",
    "admin-audit": "Audit Logs",
    "emp-overview": "Dashboard",
    "emp-notices": "Notice Board",
    "emp-leaves": isReviewer ? "My Leaves" : "Apply & My Leaves",
    "emp-teams": "My Teams / Projects",
    calendar: "Leave Calendar",
    profile: "My Profile",
    "change-password": "Change Password",
  };
  const pageTitle = pageTitles[effectiveTab] || "";

  return (
    <main className="app-shell app-shell-workspace">
      <nav
        className={sidebarCollapsed ? "view-tabs collapsed" : "view-tabs"}
        aria-label="Primary Workspace Navigation"
      >
        <div className="sidebar-toggle-row">
          {!sidebarCollapsed && (
            <div className="sidebar-brand">
              {isReviewer ? "OVERVIEW" : "WORKSPACE"}
            </div>
          )}
          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            title={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}
            aria-expanded={!sidebarCollapsed}
          >
            {sidebarCollapsed ? "»" : "«"}
          </button>
        </div>

        <div className="sidebar-nav-items">
          {isReviewer ? (
            <>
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
              {navBtn("emp-overview", "Dashboard")}
              {navBtn("emp-notices", "Notice Board")}
              {navBtn("emp-leaves", "Apply & My Leaves")}
              {navBtn("emp-teams", "My Teams / Projects")}
              {navBtn("calendar", "Leave Calendar")}
              {navBtn("profile", "My Profile")}
            </>
          )}
        </div>
      </nav>

      <div className="workspace-main">
        <TopBar pageTitle={pageTitle} onNavigate={goToPage} />
        <div className="workspace-content">{view}</div>
      </div>
    </main>
  );
}

export default App;
