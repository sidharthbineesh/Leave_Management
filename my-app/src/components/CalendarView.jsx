import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  addHoliday,
  deleteHoliday,
  fetchAdminCalendarConfig,
  fetchCalendar,
  fetchCurrentUser,
  logout,
  saveSchedule,
} from "../store/leaveSlice";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function getMondayIndex(jsDay) {
  // JS getDay(): 0=Sun .. 6=Sat -> convert to Python weekday(): 0=Mon .. 6=Sun
  return (jsDay + 6) % 7;
}

function getLeavePillClass(leaveType) {
  if (leaveType === "Sick Leave") return "pill-sick";
  if (leaveType === "Other Leave") return "pill-other";
  return "pill-casual";
}

function formatLeaveShort(lv) {
  if (lv.leaveType === "Sick Leave") return "Sick";
  if (lv.leaveType === "Other Leave") {
    return lv.otherCategory ? `Other: ${lv.otherCategory}` : "Other";
  }
  return "Casual";
}

function CalendarView() {
  const dispatch = useDispatch();
  const {
    currentUser,
    calendarData,
    calendarLoading,
    calendarError,
    adminHolidays,
    adminSchedules,
    scheduleUsers,
    scheduleTeams,
    configLoading,
    configError,
  } = useSelector((state) => state.leaves);

  const isAdmin = currentUser?.role === "admin";
  const activeYear = calendarData?.year || currentUser?.year || new Date().getFullYear();

  const [monthIndex, setMonthIndex] = useState(new Date().getMonth());

  // Admin holiday form state
  const [holidayDate, setHolidayDate] = useState("");
  const [holidayName, setHolidayName] = useState("");

  // Admin schedule editor state
  const [scope, setScope] = useState("org");
  const [targetId, setTargetId] = useState("default");
  const [workingWeekdays, setWorkingWeekdays] = useState([0, 1, 2, 3, 4]);
  const [dateExceptions, setDateExceptions] = useState([]);
  const [excDate, setExcDate] = useState("");
  const [excIsWorking, setExcIsWorking] = useState("true");
  const [excReason, setExcReason] = useState("");
  const [saveMessage, setSaveMessage] = useState("");

  useEffect(() => {
    dispatch(fetchCalendar());
    if (isAdmin) {
      dispatch(fetchAdminCalendarConfig());
    }
  }, [dispatch, isAdmin]);

  const uniqueTeams = Array.from(
    new Set([
      ...(scheduleTeams || []),
      ...scheduleUsers.map((u) => u.team).filter(Boolean),
    ])
  ).sort();

  const [scheduleSourceNote, setScheduleSourceNote] = useState("");

  // Sync schedule editor fields when scope/target or loaded schedules change
  useEffect(() => {
    if (!isAdmin) return;
    const orgSched = adminSchedules.find(
      (s) => s.scope === "org" && s.targetId === "default"
    );

    if (scope === "org") {
      setWorkingWeekdays(orgSched?.workingWeekdays || [0, 1, 2, 3, 4]);
      setDateExceptions(orgSched?.dateExceptions || []);
      setScheduleSourceNote("Organization default schedule");
      return;
    }

    if (scope === "team") {
      const teamSched = adminSchedules.find(
        (s) => s.scope === "team" && s.targetId === targetId
      );
      if (teamSched) {
        setWorkingWeekdays(teamSched.workingWeekdays || [0, 1, 2, 3, 4]);
        setDateExceptions(teamSched.dateExceptions || []);
        setScheduleSourceNote(`Custom schedule for ${targetId} team`);
      } else {
        setWorkingWeekdays(orgSched?.workingWeekdays || [0, 1, 2, 3, 4]);
        setDateExceptions([]);
        setScheduleSourceNote(
          `No ${targetId} override yet — inheriting Organization Default`
        );
      }
      return;
    }

    const empSched = adminSchedules.find(
      (s) => s.scope === "employee" && s.targetId === targetId
    );
    if (empSched) {
      setWorkingWeekdays(empSched.workingWeekdays || [0, 1, 2, 3, 4]);
      setDateExceptions(empSched.dateExceptions || []);
      setScheduleSourceNote("Custom employee override active");
      return;
    }

    const selectedUser = scheduleUsers.find((u) => u.empId === targetId);
    const teamSched = selectedUser?.team
      ? adminSchedules.find(
          (s) => s.scope === "team" && s.targetId === selectedUser.team
        )
      : null;

    if (teamSched) {
      setWorkingWeekdays(teamSched.workingWeekdays || [0, 1, 2, 3, 4]);
      setDateExceptions([]);
      setScheduleSourceNote(
        `No employee override yet — inheriting from ${selectedUser.team} team`
      );
    } else {
      setWorkingWeekdays(orgSched?.workingWeekdays || [0, 1, 2, 3, 4]);
      setDateExceptions([]);
      setScheduleSourceNote(
        "No employee override yet — inheriting from Organization Default"
      );
    }
  }, [isAdmin, scope, targetId, adminSchedules, scheduleUsers]);

  if (!currentUser) return null;

  const holidays = calendarData?.holidays || [];
  const approvedLeaves = calendarData?.approvedLeaves || [];
  const mySchedule = calendarData?.mySchedule || {
    workingWeekdays: currentUser.workingWeekdays || [0, 1, 2, 3, 4],
    dateExceptions: {},
  };

  const holidayMap = {};
  holidays.forEach((h) => {
    holidayMap[h.date] = h.name;
  });

  // Build calendar grid cells for activeYear & monthIndex (Monday-first)
  const firstDayOfMonth = new Date(activeYear, monthIndex, 1);
  const daysInMonth = new Date(activeYear, monthIndex + 1, 0).getDate();
  const leadingEmpty = getMondayIndex(firstDayOfMonth.getDay());

  const cells = [];
  for (let i = 0; i < leadingEmpty; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateStr = `${activeYear}-${pad2(monthIndex + 1)}-${pad2(day)}`;
    const weekday = getMondayIndex(new Date(activeYear, monthIndex, day).getDay());
    const exc = mySchedule.dateExceptions?.[dateStr];
    const holidayNameForDay = holidayMap[dateStr];

    let dayKind = "weekend";
    if (exc) {
      dayKind = exc.isWorking
        ? weekday >= 5
          ? "working-weekend"
          : "working"
        : "off-exception";
    } else if (holidayNameForDay) {
      dayKind = "holiday";
    } else if (mySchedule.workingWeekdays.includes(weekday)) {
      dayKind = weekday >= 5 ? "working-weekend" : "working";
    }

    const leavesOnDay = approvedLeaves.filter((lv) => {
      if (lv.countedDates && lv.countedDates.length > 0) {
        return lv.countedDates.includes(dateStr);
      }
      return dateStr >= lv.startDate && dateStr <= (lv.endDate || lv.startDate);
    });

    cells.push({
      day,
      dateStr,
      dayKind,
      holidayName: holidayNameForDay,
      exception: exc,
      leavesOnDay,
    });
  }

  const handleScopeChange = (nextScope) => {
    setScope(nextScope);
    setSaveMessage("");
    if (nextScope === "org") {
      setTargetId("default");
    } else if (nextScope === "team") {
      setTargetId(uniqueTeams[0] || "Operations");
    } else {
      setTargetId(scheduleUsers[0]?.empId || "");
    }
  };

  const toggleWeekday = (dayIdx) => {
    setSaveMessage("");
    setWorkingWeekdays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort()
    );
  };

  const handleAddException = () => {
    if (!excDate) return;
    setSaveMessage("");
    const nextItem = {
      date: excDate,
      isWorking: excIsWorking === "true",
      reason: excReason.trim(),
    };
    setDateExceptions((prev) => [
      ...prev.filter((item) => item.date !== excDate),
      nextItem,
    ]);
    setExcDate("");
    setExcReason("");
  };

  const handleRemoveException = (dateStr) => {
    setSaveMessage("");
    setDateExceptions((prev) => prev.filter((item) => item.date !== dateStr));
  };

  const handleSaveSchedule = async (e) => {
    e.preventDefault();
    setSaveMessage("");
    try {
      await dispatch(
        saveSchedule({
          scope,
          targetId,
          workingWeekdays,
          dateExceptions,
        })
      ).unwrap();
      setSaveMessage("Schedule saved.");
      dispatch(fetchCalendar());
      dispatch(fetchCurrentUser());
    } catch {
      // configError shown in UI
    }
  };

  const handleAddHoliday = async (e) => {
    e.preventDefault();
    try {
      await dispatch(addHoliday({ date: holidayDate, name: holidayName })).unwrap();
      setHolidayDate("");
      setHolidayName("");
      dispatch(fetchCalendar());
    } catch {
      // configError shown in UI
    }
  };

  const handleDeleteHoliday = async (id) => {
    try {
      await dispatch(deleteHoliday(id)).unwrap();
      dispatch(fetchCalendar());
    } catch {
      // configError shown in UI
    }
  };

  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <div>
          <div className="title-row">
            <h1>
              {isAdmin
                ? `Organization Calendar (${activeYear})`
                : currentUser.role === "manager"
                  ? `Team Leave Calendar (${activeYear})`
                  : `My Leave Calendar (${activeYear})`}
            </h1>
            <span className="role-badge">{currentUser.role}</span>
          </div>
          <p className="subtitle">
            {currentUser.name} • Team: {currentUser.team || "Unassigned"} • Working:{" "}
            {mySchedule.workingWeekdays.map((d) => WEEKDAY_LABELS[d]).join(", ")}
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={calendarLoading}
            onClick={() => dispatch(fetchCalendar(activeYear))}
          >
            {calendarLoading ? "Refreshing..." : "Refresh"}
          </button>
          <button
            type="button"
            className="btn-logout"
            onClick={() => dispatch(logout())}
          >
            Logout
          </button>
        </div>
      </header>

      {calendarError && <p className="error-message">{calendarError}</p>}

      <section className="admin-section">
        <div className="section-header-row">
          <div className="month-nav">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                if (monthIndex === 0) {
                  setMonthIndex(11);
                  dispatch(fetchCalendar(activeYear - 1));
                } else {
                  setMonthIndex((m) => m - 1);
                }
              }}
            >
              Prev
            </button>
            <h2>
              {MONTH_NAMES[monthIndex]} {activeYear}
            </h2>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                if (monthIndex === 11) {
                  setMonthIndex(0);
                  dispatch(fetchCalendar(activeYear + 1));
                } else {
                  setMonthIndex((m) => m + 1);
                }
              }}
            >
              Next
            </button>
          </div>

          <div className="calendar-legend">
            <span className="legend-item">
              <i className="legend-dot dot-working" /> Working
            </span>
            <span className="legend-item">
              <i className="legend-dot dot-working-weekend" /> Working Weekend
            </span>
            <span className="legend-item">
              <i className="legend-dot dot-weekend" /> Non-working
            </span>
            <span className="legend-item">
              <i className="legend-dot dot-holiday" /> Holiday
            </span>
            <span className="legend-item">
              <i className="legend-dot dot-casual" /> Casual Leave
            </span>
            <span className="legend-item">
              <i className="legend-dot dot-sick" /> Sick Leave
            </span>
            <span className="legend-item">
              <i className="legend-dot dot-other" /> Other Leave
            </span>
          </div>
        </div>

        <div className="calendar-grid">
          {WEEKDAY_LABELS.map((label) => (
            <div key={label} className="calendar-weekday">
              {label}
            </div>
          ))}

          {cells.map((cell, idx) =>
            !cell ? (
              <div key={`empty-${idx}`} className="calendar-cell empty" />
            ) : (
              <div key={cell.dateStr} className={`calendar-cell cell-${cell.dayKind}`}>
                <div className="cell-top">
                  <span className="cell-day">{cell.day}</span>
                  {cell.dayKind === "working-weekend" && (
                    <span className="cell-tag tag-weekend-work">Work Wknd</span>
                  )}
                  {cell.dayKind === "off-exception" && (
                    <span className="cell-tag tag-off">Off Exc</span>
                  )}
                </div>

                {cell.holidayName && (
                  <div className="cell-pill pill-holiday" title={cell.holidayName}>
                    {cell.holidayName}
                  </div>
                )}

                {cell.leavesOnDay.map((lv) => (
                  <div
                    key={`${cell.dateStr}-${lv.id}`}
                    className={`cell-pill ${getLeavePillClass(lv.leaveType)}`}
                    title={`${lv.employeeName}: ${lv.leaveType}${lv.otherCategory ? ` (${lv.otherCategory})` : ""} — ${lv.reason}`}
                  >
                    {currentUser.role === "employee"
                      ? lv.otherCategory
                        ? `${lv.leaveType} (${lv.otherCategory})`
                        : lv.leaveType
                      : `${lv.employeeName} (${formatLeaveShort(lv)})`}
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </section>

      {isAdmin && (
        <section className="admin-section">
          <h2>Admin Calendar &amp; Working Schedule Settings</h2>
          {configError && <p className="error-message">{configError}</p>}
          {saveMessage && <p className="success-message">{saveMessage}</p>}

          <div className="config-grid">
            <form className="config-card" onSubmit={handleSaveSchedule}>
              <h3>Working Days &amp; Exceptions</h3>

              <div className="form-group">
                <label htmlFor="schedScope">Schedule Scope</label>
                <select
                  id="schedScope"
                  value={scope}
                  onChange={(e) => handleScopeChange(e.target.value)}
                >
                  <option value="org">Organization Default</option>
                  <option value="team">Team Override</option>
                  <option value="employee">Employee Override</option>
                </select>
              </div>

              {scope === "team" && (
                <div className="form-group">
                  <label htmlFor="schedTeam">Team</label>
                  <select
                    id="schedTeam"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                  >
                    {uniqueTeams.map((team) => (
                      <option key={team} value={team}>
                        {team}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {scope === "employee" && (
                <div className="form-group">
                  <label htmlFor="schedEmp">Employee</label>
                  <select
                    id="schedEmp"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                  >
                    {scheduleUsers.map((u) => (
                      <option key={u.empId} value={u.empId}>
                        {u.name} ({u.empId})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-group">
                <label>Working Weekdays</label>
                {scheduleSourceNote && (
                  <span className="card-meta">{scheduleSourceNote}</span>
                )}
                <div className="weekday-picker">
                  {WEEKDAY_LABELS.map((label, idx) => (
                    <button
                      key={label}
                      type="button"
                      className={
                        workingWeekdays.includes(idx)
                          ? "day-chip active"
                          : "day-chip"
                      }
                      onClick={() => toggleWeekday(idx)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <label>Individual Date Exceptions</label>
                <div className="exception-inputs">
                  <input
                    type="date"
                    value={excDate}
                    onChange={(e) => setExcDate(e.target.value)}
                  />
                  <select
                    value={excIsWorking}
                    onChange={(e) => setExcIsWorking(e.target.value)}
                  >
                    <option value="true">Working Day</option>
                    <option value="false">Non-Working Day</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Reason (optional)"
                    value={excReason}
                    onChange={(e) => setExcReason(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleAddException}
                  >
                    Add
                  </button>
                </div>

                {dateExceptions.length > 0 && (
                  <ul className="compact-list">
                    {dateExceptions.map((exc) => (
                      <li key={exc.date} className="compact-item">
                        <span>
                          <strong>{exc.date}</strong> •{" "}
                          {exc.isWorking ? "Working" : "Non-Working"}
                          {exc.reason ? ` (${exc.reason})` : ""}
                        </span>
                        <button
                          type="button"
                          className="btn-cancel-sm"
                          onClick={() => handleRemoveException(exc.date)}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <button
                type="submit"
                className="btn-primary"
                disabled={configLoading}
              >
                Save Schedule
              </button>
            </form>

            <div className="config-card">
              <h3>Public Holidays</h3>
              <form className="holiday-form" onSubmit={handleAddHoliday}>
                <input
                  type="date"
                  value={holidayDate}
                  onChange={(e) => setHolidayDate(e.target.value)}
                  required
                />
                <input
                  type="text"
                  placeholder="Holiday name (e.g., Diwali)"
                  value={holidayName}
                  onChange={(e) => setHolidayName(e.target.value)}
                  required
                />
                <button type="submit" className="btn-primary">
                  Add Holiday
                </button>
              </form>

              {adminHolidays.length === 0 ? (
                <p className="empty-history">No holidays configured yet.</p>
              ) : (
                <ul className="compact-list">
                  {adminHolidays.map((h) => (
                    <li key={h.holidayId} className="compact-item">
                      <span>
                        <strong>{h.date}</strong> — {h.name}
                      </span>
                      <button
                        type="button"
                        className="btn-cancel-sm"
                        onClick={() => handleDeleteHoliday(h.holidayId)}
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default CalendarView;
