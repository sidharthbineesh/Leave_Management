import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    downloadNoticeAttachment,
    fetchNotices,
    markNoticeAsRead,
} from "../store/leaveSlice";

function getPriorityClass(priority) {
    if (priority === "Urgent") return "notice-priority-urgent";
    if (priority === "Important") return "notice-priority-important";
    return "notice-priority-normal";
}

function NoticeBoard() {
    const dispatch = useDispatch();
    const {
        notices,
        unreadNoticeCount,
        noticeCategories,
        noticePriorities,
    } = useSelector((state) => state.leaves);

    const [searchText, setSearchText] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("ALL");
    const [priorityFilter, setPriorityFilter] = useState("ALL");
    const [fromDate, setFromDate] = useState("");
    const [toDate, setToDate] = useState("");
    const [unreadOnly, setUnreadOnly] = useState(false);
    const [showAll, setShowAll] = useState(false);
    const [selectedNotice, setSelectedNotice] = useState(null);

    useEffect(() => {
        dispatch(
            fetchNotices({
                q: searchText,
                category: categoryFilter,
                priority: priorityFilter,
                fromDate,
                toDate,
                unreadOnly,
            })
        );
    }, [dispatch, searchText, categoryFilter, priorityFilter, fromDate, toDate, unreadOnly]);

    const handleOpenNotice = (notice) => {
        setSelectedNotice(notice);
        if (!notice.isRead) {
            dispatch(markNoticeAsRead(notice.noticeId));
        }
    };

    const displayedNotices = showAll ? notices : notices.slice(0, 4);

    return (
        <section className="notices-banner notice-board-section">
            <div className="section-header-row">
                <div className="notice-board-title-row">
                    <h2>Notice Board</h2>
                    {unreadNoticeCount > 0 && (
                        <span className="status-badge status-pending">
                            {unreadNoticeCount} Unread
                        </span>
                    )}
                </div>
                {notices.length > 4 && (
                    <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={() => setShowAll((prev) => !prev)}
                    >
                        {showAll ? "Show Latest 4" : `View All (${notices.length})`}
                    </button>
                )}
            </div>

            <div className="notice-filters-bar">
                <input
                    type="text"
                    placeholder="Search notices by title or content..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    className="notice-search-input"
                />
                <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                >
                    <option value="ALL">All Categories</option>
                    {noticeCategories.map((cat) => (
                        <option key={cat} value={cat}>
                            {cat}
                        </option>
                    ))}
                </select>
                <select
                    value={priorityFilter}
                    onChange={(e) => setPriorityFilter(e.target.value)}
                >
                    <option value="ALL">All Priorities</option>
                    {noticePriorities.map((p) => (
                        <option key={p} value={p}>
                            {p}
                        </option>
                    ))}
                </select>
                <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    title="From date"
                />
                <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    title="To date"
                />
                <label className="notice-unread-toggle">
                    <input
                        type="checkbox"
                        checked={unreadOnly}
                        onChange={(e) => setUnreadOnly(e.target.checked)}
                    />
                    Unread only
                </label>
            </div>

            {displayedNotices.length === 0 ? (
                <p className="empty-history">No notices match your current filters.</p>
            ) : (
                <ul className="notices-list">
                    {displayedNotices.map((notice) => (
                        <li
                            key={notice.noticeId}
                            className={`notice-card ${getPriorityClass(notice.priority)} ${
                                !notice.isRead ? "notice-card-unread" : ""
                            }`}
                            onClick={() => handleOpenNotice(notice)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    handleOpenNotice(notice);
                                }
                            }}
                        >
                            <div className="notice-header">
                                <div className="notice-title-group">
                                    {!notice.isRead && (
                                        <span className="notice-unread-dot" title="Unread" />
                                    )}
                                    <strong>{notice.title}</strong>
                                    <span className={`type-badge priority-pill-${(notice.priority || "normal").toLowerCase()}`}>
                                        {notice.priority || "Normal"}
                                    </span>
                                    <span className="type-badge">{notice.category}</span>
                                    {notice.audienceType === "teams" && (
                                        <span className="card-meta">
                                            Teams: {(notice.targetTeams || []).join(", ")}
                                        </span>
                                    )}
                                </div>
                                <span className="card-meta">
                                    {(notice.publicationDate || notice.createdAt)?.slice(0, 10)} ·{" "}
                                    {notice.createdByName || notice.createdBy}
                                    {(notice.attachments || []).length > 0 && (
                                        <> · 📎 {notice.attachments.length}</>
                                    )}
                                </span>
                            </div>
                            <p className="notice-message notice-preview">{notice.message}</p>
                        </li>
                    ))}
                </ul>
            )}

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
                                    <strong>{selectedNotice.priority}</strong> · Posted by{" "}
                                    {selectedNotice.createdByName || selectedNotice.createdBy} on{" "}
                                    {(selectedNotice.publicationDate || selectedNotice.createdAt)?.slice(0, 10)}
                                    {selectedNotice.expiryDate && (
                                        <> · Expires {selectedNotice.expiryDate.slice(0, 10)}</>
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
                            <p className="notice-full-message">{selectedNotice.message}</p>

                            {(selectedNotice.attachments || []).length > 0 && (
                                <div className="notice-attachments-box">
                                    <strong>Attachments</strong>
                                    <ul>
                                        {selectedNotice.attachments.map((att) => (
                                            <li key={att.attachmentId}>
                                                <button
                                                    type="button"
                                                    className="btn-secondary btn-xs"
                                                    onClick={() =>
                                                        dispatch(
                                                            downloadNoticeAttachment({
                                                                noticeId: selectedNotice.noticeId,
                                                                attachmentId: att.attachmentId,
                                                                filename: att.filename,
                                                            })
                                                        )
                                                    }
                                                >
                                                    Download {att.filename} (
                                                    {Math.max(1, Math.round((att.sizeBytes || 0) / 1024))} KB)
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}

export default NoticeBoard;
