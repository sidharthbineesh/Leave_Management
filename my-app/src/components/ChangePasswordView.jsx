import { useDispatch } from "react-redux";
import { useState } from "react";
import { changePassword } from "../store/leaveSlice";

function ChangePasswordView({ onBack }) {
    const dispatch = useDispatch();
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState("");
    const [successMsg, setSuccessMsg] = useState("");

    const handleSubmit = async (e) => {
        e.preventDefault();
        setErrorMsg("");
        setSuccessMsg("");
        if (newPassword.trim().length < 6) {
            setErrorMsg("New password must be at least 6 characters long.");
            return;
        }
        if (newPassword !== confirmPassword) {
            setErrorMsg("New password and confirm password do not match.");
            return;
        }

        setSubmitting(true);
        try {
            const res = await dispatch(
                changePassword({ currentPassword, newPassword })
            ).unwrap();
            setSuccessMsg(res.message || "Password changed successfully.");
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
        }
        catch (err) {
            setErrorMsg(
                typeof err === "string" ? err : err?.message || "Failed to change password"
            );
        }
        finally {
            setSubmitting(false);
        }
    };
    return (
        <div className="dashboard-shell">
            <section className="admin-section" style={{ maxWidth: "520px" }}>
                <div className="section-header-row">
                    <div>
                        <h2>Change Password</h2>
                        <p className="subtitle">
                            Enter your current password to set a new password
                        </p>
                    </div>
                    {onBack && (
                        <button
                            type="button"
                            className="btn-secondary btn-xs"
                            onClick={onBack}
                        >
                            Back
                        </button>
                    )}
                </div>

                <form className="leave-form" onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label htmlFor="currentPassword">Current Password</label>
                        <input
                            id="currentPassword"
                            type="password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            required
                            autoComplete="current-password"
                        />
                    </div>

                    <div className="form-group">
                        <label htmlFor="newPassword">New Password</label>
                        <input
                            id="newPassword"
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            required
                            minLength={6}
                            autoComplete="new-password"
                        />
                    </div>

                    <div className="form-group">
                        <label htmlFor="confirmPassword">Confirm New Password</label>
                        <input
                            id="confirmPassword"
                            type="password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            required
                            minLength={6}
                            autoComplete="new-password"
                        />
                    </div>

                    {errorMsg && <p className="error-message">{errorMsg}</p>}
                    {successMsg && <p className="info-note">{successMsg}</p>}

                    <div>
                        <button
                            type="submit"
                            className="btn-primary"
                            disabled={submitting}
                        >
                            {submitting ? "Updating..." : "Update Password"}
                        </button>
                    </div>
                </form>
            </section>
        </div>
    );
}

export default ChangePasswordView;