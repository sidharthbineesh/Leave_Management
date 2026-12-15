import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
    createNotice,
    deleteNotice,
    downloadNoticeAttachment,
    fetchManageNotices,
    fetchNoticeReads,
    fetchNoticeSettings,
    updateNotice,
    updateNoticeSettings,
    updateNoticeStatus,
} from "../store/leaveSlice";

function getNoticeDisplayStatus(notice) {
    if (!notice.isPublished) return { label: "Draft / Unpublished", cls: "status-cancelled" };
    const nowIso = new Date().toISOString();
    if (notice.expiryDate && notice.expiryDate < nowIso) {
        return { label: "Expired", cls: "status-rejected" };
    }
    if (notice.publicationDate && notice.publicationDate > nowIso) {
        return { label: "Scheduled", cls: "status-pending" };
    }
    return { label: "Published", cls: "status-approved" };
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
            resolve({
                filename: file.name,
                contentType: file.type || "application/octet-stream",
                dataBase64: reader.result,
            });
        reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
        reader.readAsDataURL(file);
    });
}

function NoticeManagement({ initialMode = "list", onModeHandled }) {
    const dispatch = useDispatch();
    const {
        currentUser,
        adminNotices,
        manageTeams,
        noticeCategories,
        noticePriorities,
        noticeReadStats,
        noticeSettings,
        noticesLoading,
        noticesError,
    } = useSelector((state) => state.leaves);

    const isAdmin = currentUser?.role === "admin";

    const [viewMode, setViewMode] = useState(initialMode);
    const [editingId, setEditingId] = useState(null);
    const [title, setTitle] = useState("");
    const [message, setMessage] = useState("");
    const [audienceType, setAudienceType] = useState("organization");
    const [targetTeams, setTargetTeams] = useState([]);
    const [category, setCategory] = useState("General Announcement");
    const [priority, setPriority] = useState("Normal");
    const [publicationDate, setPublicationDate] = useState("");
    const [expiryDate, setExpiryDate] = useState("");
    const [isPublished, setIsPublished] = useState(true);
    const [newAttachments, setNewAttachments] = useState([]);
    const [existingAttachments, setExistingAttachments] = useState([]);
    const [removeAttachmentIds, setRemoveAttachmentIds] = useState([]);
    const [statusMsg, setStatusMsg] = useState("");
    const [localError, setLocalError] = useState("");

    const [readsModalOpen, setReadsModalOpen] = useState(false);
    const [detailNotice, setDetailNotice] = useState(null);

    useEffect(() => {
        dispatch(fetchManageNotices());
        if (isAdmin) {
            dispatch(fetchNoticeSettings());
        }
    }, [dispatch, isAdmin]);

    useEffect(() => {
        if (initialMode === "form") {
            setViewMode("form");
            if (onModeHandled) onModeHandled();
        }
    }, [initialMode, onModeHandled]);

    const resetForm = () => {
        setEditingId(null);
        setTitle("");
        setMessage("");
        setAudienceType("organization");
        setTargetTeams([]);
        setCategory("General Announcement");
        setPriority("Normal");
        setPublicationDate("");
        setExpiryDate("");
        setIsPublished(true);
        setNewAttachments([]);
        setExistingAttachments([]);
        setRemoveAttachmentIds([]);
    };

    const startEdit = (notice) => {
        setEditingId(notice.noticeId);
        setTitle(notice.title || "");
        setMessage(notice.message || "");
        setAudienceType(notice.audienceType || "organization");
        setTargetTeams(notice.targetTeams || []);
        setCategory(notice.category || "General Announcement");
        setPriority(notice.priority || "Normal");
        setPublicationDate(notice.publicationDate ? notice.publicationDate.slice(0, 10) : "");
        setExpiryDate(notice.expiryDate ? notice.expiryDate.slice(0, 10) : "");
        setIsPublished(Boolean(notice.isPublished));
        setNewAttachments([]);
        setExistingAttachments(notice.attachments || []);
        setRemoveAttachmentIds([]);
        setStatusMsg("");
        setLocalError("");
        setViewMode("form");
    };

    const handleTeamToggle = (teamName) => {
        setTargetTeams((prev) =>
            prev.includes(teamName) ? prev.filter((t) => t !== teamName) : [...prev, teamName]
        );
    };

    const handleFileSelect = async (e) => {
        setLocalError("");
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;
        try {
            const encoded = await Promise.all(files.map(readFileAsBase64));
            setNewAttachments((prev) => [...prev, ...encoded]);
        } catch (err) {
            setLocalError(err.message);
        }
        e.target.value = "";
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setStatusMsg("");
        setLocalError("");
        const payload = {
            title,
            message,
            audienceType,
            targetTeams: audienceType === "teams" ? targetTeams : [],
            category,
            priority,
            isPublished,
            publicationDate: publicationDate || null,
            expiryDate: expiryDate || null,
            attachments: newAttachments,
        };
        if (editingId) {
            const res = await dispatch(
                updateNotice({ noticeId: editingId, ...payload, removeAttachmentIds })
            );
            if (!res.error) {
                setStatusMsg("Notice updated.");
                resetForm();
                setViewMode("list");
                dispatch(fetchManageNotices());
            }
        } else {
            const res = await dispatch(createNotice(payload));
            if (!res.error) {
                setStatusMsg(isPublished ? "Notice published." : "Notice saved as draft.");
                resetForm();
                setViewMode("list");
                dispatch(fetchManageNotices());
            }
        }
    };

    const handleOpenReads = async (noticeId) => {
        await dispatch(fetchNoticeReads(noticeId));
        setReadsModalOpen(true);
    };

    const handleToggleEmailEnabled = () => {
        dispatch(
            updateNoticeSettings({
                enabled: !noticeSettings.enabled,
                notifyOnPriorities: noticeSettings.notifyOnPriorities || ["Important", "Urgent"],
            })
        );
    };

    const handleToggleEmailPriority = (prio) => {
        const current = noticeSettings.notifyOnPriorities || [];
        const next = current.includes(prio)
            ? current.filter((p) => p !== prio)
            : [...current, prio];
        dispatch(
            updateNoticeSettings({
                enabled: Boolean(noticeSettings.enabled),
                notifyOnPriorities: next,
            })
        );
    };

    return (
        <section className="admin-section">
            <div className="section-header-row">
                <h2>
                    {viewMode === "form"
                        ? editingId
                            ? "Edit Notice"
                            : "Create New Notice"
                        : isAdmin
                            ? `All Notices (${adminNotices.length})`
                            : `My Notices (${adminNotices.length})`}
                </h2>
                {viewMode === "list" ? (
                    <button
                        type="button"
                        className="btn-primary"
                        onClick={() => {
                            resetForm();
                            setStatusMsg("");
                            setLocalError("");
                            setViewMode("form");
                        }}
                    >
                        + Create Notice
                    </button>
                ) : (
                    <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                            resetForm();
                            setViewMode("list");
                        }}
                    >
                        ← Back to All Notices
                    </button>
                )}
            </div>

            {(noticesError || localError) && (
                <p className="error-message">{localError || noticesError}</p>
            )}
            {statusMsg && <p className="success-message">{statusMsg}</p>}

            {viewMode === "list" && isAdmin && (
                <div className="notice-settings-box">
                    <strong>Email Notification Settings</strong>
                    <div className="notice-settings-controls">
                        <label>
                            <input
                                type="checkbox"
                                checked={Boolean(noticeSettings?.enabled)}
                                onChange={handleToggleEmailEnabled}
                            />
                            Enable email notifications
                        </label>
                        {noticePriorities.map((p) => (
                            <label key={p}>
                                <input
                                    type="checkbox"
                                    disabled={!noticeSettings?.enabled}
                                    checked={(noticeSettings?.notifyOnPriorities || []).includes(p)}
                                    onChange={() => handleToggleEmailPriority(p)}
                                />
                                {p}
                            </label>
                        ))}
                    </div>
                </div>
            )}

            {viewMode === "form" && (
            <form className="policy-form notice-manage-form" onSubmit={handleSubmit}>
                <div className="form-row-2">
                    <div className="form-group">
                        <label htmlFor="noticeTitle">Notice Title *</label>
                        <input
                            id="noticeTitle"
                            type="text"
                            placeholder="e.g., Q4 Release Freeze"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            required
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="noticeCategory">Category</label>
                        <select
                            id="noticeCategory"
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                        >
                            {noticeCategories.map((cat) => (
                                <option key={cat} value={cat}>
                                    {cat}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="form-group">
                    <label htmlFor="noticeMessage">Description / Content *</label>
                    <textarea
                        id="noticeMessage"
                        rows="3"
                        placeholder="Share announcement details..."
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        required
                    />
                </div>

                <div className="form-row-3">
                    <div className="form-group">
                        <label htmlFor="noticePriority">Priority</label>
                        <select
                            id="noticePriority"
                            value={priority}
                            onChange={(e) => setPriority(e.target.value)}
                        >
                            {noticePriorities.map((p) => (
                                <option key={p} value={p}>
                                    {p}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="form-group">
                        <label htmlFor="noticePubDate">Publication Date (optional)</label>
                        <input
                            id="noticePubDate"
                            type="date"
                            value={publicationDate}
                            onChange={(e) => setPublicationDate(e.target.value)}
                        />
                    </div>
                    <div className="form-group">
                        <label htmlFor="noticeExpDate">Expiry Date (optional)</label>
                        <input
                            id="noticeExpDate"
                            type="date"
                            value={expiryDate}
                            onChange={(e) => setExpiryDate(e.target.value)}
                        />
                    </div>
                </div>

                <div className="form-group">
                    <label>Target Audience *</label>
                    <div className="audience-radio-row">
                        <label>
                            <input
                                type="radio"
                                name="audienceType"
                                value="organization"
                                checked={audienceType === "organization"}
                                onChange={() => setAudienceType("organization")}
                            />
                            Entire Organization
                        </label>
                        <label>
                            <input
                                type="radio"
                                name="audienceType"
                                value="teams"
                                checked={audienceType === "teams"}
                                onChange={() => setAudienceType("teams")}
                            />
                            Selected Team(s)
                        </label>
                    </div>
                    {audienceType === "teams" && (
                        <div className="team-checkbox-grid">
                            {manageTeams.length === 0 ? (
                                <span className="card-meta">No teams configured yet.</span>
                            ) : (
                                manageTeams.map((t) => (
                                    <label key={t} className="team-checkbox-pill">
                                        <input
                                            type="checkbox"
                                            checked={targetTeams.includes(t)}
                                            onChange={() => handleTeamToggle(t)}
                                        />
                                        {t}
                                    </label>
                                ))
                            )}
                        </div>
                    )}
                </div>

                <div className="form-row-2">
                    <div className="form-group">
                        <label htmlFor="noticeAttachment">Attachments (max 5 MB each)</label>
                        <input
                            id="noticeAttachment"
                            type="file"
                            multiple
                            onChange={handleFileSelect}
                        />
                        {existingAttachments.length > 0 && (
                            <div className="attachment-chips">
                                {existingAttachments.map((att) => {
                                    const marked = removeAttachmentIds.includes(att.attachmentId);
                                    return (
                                        <span key={att.attachmentId} className="chip-item">
                                            {att.filename}
                                            <button
                                                type="button"
                                                className="btn-xs"
                                                onClick={() =>
                                                    setRemoveAttachmentIds((prev) =>
                                                        marked
                                                            ? prev.filter((id) => id !== att.attachmentId)
                                                            : [...prev, att.attachmentId]
                                                    )
                                                }
                                            >
                                                {marked ? "Undo Remove" : "Remove"}
                                            </button>
                                        </span>
                                    );
                                })}
                            </div>
                        )}
                        {newAttachments.length > 0 && (
                            <div className="attachment-chips">
                                {newAttachments.map((att, idx) => (
                                    <span key={`${att.filename}-${idx}`} className="chip-item">
                                        + {att.filename}
                                        <button
                                            type="button"
                                            className="btn-xs"
                                            onClick={() =>
                                                setNewAttachments((prev) =>
                                                    prev.filter((_, i) => i !== idx)
                                                )
                                            }
                                        >
                                            ×
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="form-group">
                        <label className="notice-unread-toggle">
                            <input
                                type="checkbox"
                                checked={isPublished}
                                onChange={(e) => setIsPublished(e.target.checked)}
                            />
                            Publish immediately
                        </label>
                    </div>
                </div>

                <div className="form-actions">
                    <button
                        type="submit"
                        className="btn-primary"
                        disabled={noticesLoading}
                    >
                        {editingId ? "Save Changes" : isPublished ? "Publish Notice" : "Save Draft"}
                    </button>
                    <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                            resetForm();
                            setViewMode("list");
                        }}
                    >
                        Cancel
                    </button>
                </div>
            </form>
            )}

            {viewMode === "list" && (adminNotices.length === 0 ? (
                <p className="empty-history">No notices created yet.</p>
            ) : (
                <ul className="compact-list">
                    {adminNotices.map((n) => {
                        const st = getNoticeDisplayStatus(n);
                        return (
                            <li key={n.noticeId} className="compact-item notice-manage-item">
                                <div>
                                    <strong>{n.title}</strong>{" "}
                                    <span className={`status-badge ${st.cls}`}>{st.label}</span>{" "}
                                    <span className={`type-badge priority-pill-${(n.priority || "normal").toLowerCase()}`}>
                                        {n.priority}
                                    </span>{" "}
                                    <span className="type-badge">{n.category}</span>
                                    <p className="card-meta">
                                        Audience:{" "}
                                        {n.audienceType === "teams"
                                            ? `Teams (${(n.targetTeams || []).join(", ")})`
                                            : "Entire Organization"}{" "}
                                        · By {n.createdByName || n.createdBy} · Created{" "}
                                        {n.createdAt?.slice(0, 10)}
                                        {n.expiryDate ? ` · Expires ${n.expiryDate.slice(0, 10)}` : ""}
                                        {typeof n.targetedCount === "number" && (
                                            <> · Target: {n.targetedCount} · Read: {n.readCount || 0}</>
                                        )}
                                    </p>
                                    <p className="history-reason">{n.message}</p>
                                </div>
                                <div className="review-actions">
                                    <button
                                        type="button"
                                        className="btn-secondary btn-xs"
                                        onClick={() => setDetailNotice(n)}
                                    >
                                        Details
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-secondary btn-xs"
                                        onClick={() => handleOpenReads(n.noticeId)}
                                    >
                                        Reads ({n.readCount || 0}/{n.targetedCount || 0})
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-secondary btn-xs"
                                        onClick={() => startEdit(n)}
                                    >
                                        Edit
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-secondary btn-xs"
                                        onClick={() =>
                                            dispatch(
                                                updateNoticeStatus({
                                                    noticeId: n.noticeId,
                                                    isPublished: !n.isPublished,
                                                })
                                            )
                                        }
                                    >
                                        {n.isPublished ? "Unpublish" : "Publish"}
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-cancel-sm"
                                        onClick={() => dispatch(deleteNotice(n.noticeId))}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            ))}

            {readsModalOpen && noticeReadStats && (
                <div className="modal-backdrop" onClick={() => setReadsModalOpen(false)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3>
                                Read Tracking ({noticeReadStats.readCount} /{" "}
                                {noticeReadStats.targetedCount})
                            </h3>
                            <button
                                type="button"
                                className="btn-secondary btn-xs"
                                onClick={() => setReadsModalOpen(false)}
                            >
                                Close
                            </button>
                        </div>
                        <div className="modal-body">
                            <h4>Read ({noticeReadStats.readers?.length || 0})</h4>
                            {noticeReadStats.readers?.length === 0 ? (
                                <p className="card-meta">No employees have read this notice yet.</p>
                            ) : (
                                <ul className="compact-list">
                                    {noticeReadStats.readers.map((r) => (
                                        <li key={r.empId} className="compact-item">
                                            <span>
                                                {r.name} ({r.empId}) · {r.team}
                                            </span>
                                            <span className="card-meta">
                                                {r.firstReadAt?.slice(0, 16).replace("T", " ")}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <h4>Unread ({noticeReadStats.unreadUsers?.length || 0})</h4>
                            {noticeReadStats.unreadUsers?.length === 0 ? (
                                <p className="card-meta">All targeted employees have read this notice.</p>
                            ) : (
                                <ul className="compact-list">
                                    {noticeReadStats.unreadUsers.map((u) => (
                                        <li key={u.empId} className="compact-item">
                                            <span>
                                                {u.name} ({u.empId}) · {u.team}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {detailNotice && (
                <div className="modal-backdrop" onClick={() => setDetailNotice(null)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3>{detailNotice.title}</h3>
                            <button
                                type="button"
                                className="btn-secondary btn-xs"
                                onClick={() => setDetailNotice(null)}
                            >
                                Close
                            </button>
                        </div>
                        <div className="modal-body">
                            <p className="notice-full-message">{detailNotice.message}</p>
                            {(detailNotice.attachments || []).length > 0 && (
                                <div className="notice-attachments-box">
                                    <strong>Attachments</strong>
                                    <ul>
                                        {detailNotice.attachments.map((att) => (
                                            <li key={att.attachmentId}>
                                                <button
                                                    type="button"
                                                    className="btn-secondary btn-xs"
                                                    onClick={() =>
                                                        dispatch(
                                                            downloadNoticeAttachment({
                                                                noticeId: detailNotice.noticeId,
                                                                attachmentId: att.attachmentId,
                                                                filename: att.filename,
                                                            })
                                                        )
                                                    }
                                                >
                                                    Download {att.filename}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {(detailNotice.history || []).length > 0 && (
                                <div className="notice-history-box">
                                    <strong>Publication &amp; Modification History</strong>
                                    <ul className="compact-list">
                                        {detailNotice.history.map((h, idx) => (
                                            <li key={idx} className="compact-item">
                                                <span>
                                                    <strong>{h.action}</strong> by {h.actorId} — {h.details}
                                                </span>
                                                <span className="card-meta">
                                                    {h.timestamp?.slice(0, 16).replace("T", " ")}
                                                </span>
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

export default NoticeManagement;
