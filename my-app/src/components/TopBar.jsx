import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    downloadNoticeAttachment,
    fetchNotifications,
    logout,
    markNoticeAsRead,
} from "../store/leaveSlice";

function getPriorityClass(priority) {
    if (priority === "Urgent") return "notice-priority-urgent";
    if (priority === "Important") return "notice-priority-important";
    return "notice-priority-normal";
}

function TopBar({ pageTitle, onNavigate }) {
    const dispatch = useDispatch();
    const { currentUser, notifications, notificationsLoading } = useSelector(
        (state) => state.leaves
    );
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [selectedNotice, setSelectedNotice] = useState(null);
    const containerRef = useRef(null);

    const unreadCount = notifications.filter((n) => !n.isRead).length;
    const isReviewer =
        currentUser?.role === "admin" || currentUser?.role === "manager";

    useEffect(() => {
        if (!dropdownOpen) return undefined;
        const handleOutsideClick = (event) => {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target)
            ) {
                setDropdownOpen(false);
            }
        };
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                setDropdownOpen(false);
            }
        };
        document.addEventListener("mousedown", handleOutsideClick);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleOutsideClick);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [dropdownOpen]);

    if (!currentUser) return null;

    const handleToggleBell = () => {
        const next = !dropdownOpen;
        setDropdownOpen(next);
        if (next) {
            dispatch(fetchNotifications());
        }
    };

    const handleOpenNotification = (notice) => {
        setDropdownOpen(false);
        setSelectedNotice(notice);
        if (!notice.isRead) {
            dispatch(markNoticeAsRead(notice.noticeId));
        }
    };

    const handleOpenNoticeBoard = () => {
        setDropdownOpen(false);
        if (onNavigate) {
            onNavigate(isReviewer ? "admin-notice-board" : "emp-notices");
        }
    };

    return (
        <>
            <header className="workspace-topbar">
                <div className="topbar-identity">
                    <div className="title-row">
                        <span className="topbar-user-name">{currentUser.name}</span>
                        <span className="role-badge">{currentUser.role}</span>
                        {pageTitle && (
                            <span className="topbar-page-pill">{pageTitle}</span>
                        )}
                    </div>
                    <p className="subtitle topbar-subtitle">
                        {currentUser.id} • {currentUser.email} • Leave Year{" "}
                        {currentUser.year}
                    </p>
                </div>

                <div className="topbar-actions" ref={containerRef}>
                    <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={() => onNavigate && onNavigate("change-password")}
                    >
                        Change Password
                    </button>

                    <div className="topbar-notif-wrapper">
                        <button
                            type="button"
                            className={`topbar-notif-btn${unreadCount > 0 ? " has-unread" : ""}`}
                            aria-label={`Important notifications (${unreadCount} unread)`}
                            aria-expanded={dropdownOpen}
                            onClick={handleToggleBell}
                            title="Important & Urgent Notifications"
                        >
                            <svg
                                width="19"
                                height="19"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                            </svg>
                            {unreadCount > 0 && (
                                <span className="topbar-notif-badge">
                                    {unreadCount > 99 ? "99+" : unreadCount}
                                </span>
                            )}
                        </button>

                        {dropdownOpen && (
                            <div
                                className="topbar-notif-dropdown"
                                role="dialog"
                                aria-label="Important notifications"
                            >
                                <div className="topbar-notif-header">
                                    <div>
                                        <strong>Important Notifications</strong>
                                        <span className="card-meta">
                                            {unreadCount > 0
                                                ? `${unreadCount} unread`
                                                : "All caught up"}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn-link-sm"
                                        onClick={handleOpenNoticeBoard}
                                    >
                                        Notice Board →
                                    </button>
                                </div>

                                {notificationsLoading && notifications.length === 0 ? (
                                    <p className="topbar-notif-empty">
                                        Loading notifications...
                                    </p>
                                ) : notifications.length === 0 ? (
                                    <p className="topbar-notif-empty">
                                        No important or urgent notices right now.
                                    </p>
                                ) : (
                                    <ul className="topbar-notif-list">
                                        {notifications.slice(0, 8).map((n) => (
                                            <li key={n.noticeId}>
                                                <button
                                                    type="button"
                                                    className={`topbar-notif-item${!n.isRead ? " unread" : ""}`}
                                                    onClick={() =>
                                                        handleOpenNotification(n)
                                                    }
                                                >
                                                    <div className="topbar-notif-item-top">
                                                        <span
                                                            className={`notice-priority-badge ${getPriorityClass(n.priority)}`}
                                                        >
                                                            {n.priority}
                                                        </span>
                                                        <span className="card-meta">
                                                            {(
                                                                n.publicationDate ||
                                                                n.createdAt
                                                            )?.slice(0, 10)}
                                                        </span>
                                                    </div>
                                                    <div className="topbar-notif-title-row">
                                                        {!n.isRead && (
                                                            <span
                                                                className="notice-unread-dot"
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                        <span className="topbar-notif-title">
                                                            {n.title}
                                                        </span>
                                                    </div>
                                                    <p className="topbar-notif-preview">
                                                        {n.message}
                                                    </p>
                                                    <span className="card-meta">
                                                        {n.category} ·{" "}
                                                        {n.createdByName ||
                                                            n.createdBy}
                                                    </span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        className="btn-logout"
                        onClick={() => dispatch(logout())}
                    >
                        Logout
                    </button>
                </div>
            </header>

            {selectedNotice && (
                <div
                    className="modal-backdrop"
                    onClick={() => setSelectedNotice(null)}
                >
                    <div
                        className="modal-card"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="modal-header">
                            <div>
                                <h3>{selectedNotice.title}</h3>
                                <p className="card-meta">
                                    {selectedNotice.category} · Priority:{" "}
                                    <strong>{selectedNotice.priority}</strong> · Posted
                                    by{" "}
                                    {selectedNotice.createdByName ||
                                        selectedNotice.createdBy}{" "}
                                    on{" "}
                                    {(
                                        selectedNotice.publicationDate ||
                                        selectedNotice.createdAt
                                    )?.slice(0, 10)}
                                    {selectedNotice.expiryDate && (
                                        <>
                                            {" "}
                                            · Expires{" "}
                                            {selectedNotice.expiryDate.slice(
                                                0,
                                                10
                                            )}
                                        </>
                                    )}
                                </p>
                            </div>
                            <button
                                type="button"
                                className="btn-secondary btn-xs"
                                onClick={() => setSelectedNotice(null)}
                            >
                                Close
                            </button>
                        </div>

                        <div className="modal-body">
                            <p className="notice-full-message">
                                {selectedNotice.message}
                            </p>

                            {(selectedNotice.attachments || []).length > 0 && (
                                <div className="notice-attachments-box">
                                    <strong>Attachments</strong>
                                    <ul>
                                        {selectedNotice.attachments.map(
                                            (att) => (
                                                <li key={att.attachmentId}>
                                                    <button
                                                        type="button"
                                                        className="btn-secondary btn-xs"
                                                        onClick={() =>
                                                            dispatch(
                                                                downloadNoticeAttachment(
                                                                    {
                                                                        noticeId:
                                                                            selectedNotice.noticeId,
                                                                        attachmentId:
                                                                            att.attachmentId,
                                                                        filename:
                                                                            att.filename,
                                                                    }
                                                                )
                                                            )
                                                        }
                                                    >
                                                        Download {att.filename} (
                                                        {Math.max(
                                                            1,
                                                            Math.round(
                                                                (att.sizeBytes ||
                                                                    0) / 1024
                                                            )
                                                        )}{" "}
                                                        KB)
                                                    </button>
                                                </li>
                                            )
                                        )}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

export default TopBar;
