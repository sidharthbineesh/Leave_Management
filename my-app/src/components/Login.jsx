import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { loginUser } from "../store/leaveSlice";

function Login() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");

    const dispatch = useDispatch();
    const { loginError, authLoading } = useSelector((state) => state.leaves);
    const handleSubmit = (e) => {
        e.preventDefault();
        dispatch(loginUser({ email, password }));
    };

    return (
        <div className="login-page">
            <div className="login-card">
                <h1>Leave Management</h1>
                <p className="subtitle">Sign in with your company email</p>
                <form onSubmit={handleSubmit} className="login-form">
                    <div className="form-group">
                        <label htmlFor="email">Email</label>
                        <input
                            id="email"
                            type="email"
                            placeholder="sidharthbineesh@gmail.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>

                    <div className="form-group">
                        <label htmlFor="password">Password</label>
                        <input
                            id="password"
                            type="password"
                            placeholder="Enter your password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />
                    </div>

                    {loginError && <p className="error-message">{loginError}</p>}

                    <button type="submit" className="btn-primary" disabled={authLoading}>
                        {authLoading ? "Signing in..." : "Sign In"}
                    </button>
                </form>

                <div className="demo-accounts">
                    <p><strong>Test Accounts</strong> (password: <code>password123</code>)</p>
                    <ul>
                        <li><code>sidharthbineesh@gmail.com</code> — leaves available</li>
                        <li><code>jane.smith@company.com</code> — 0 sick leaves left</li>
                        <li><code>alex.carter@company.com</code> — 0 total leaves left</li>
                        <li><code>admin@company.com</code> — Admin (password: <code>admin123</code>)</li>
                        <li><code>manager@company.com</code> — Manager 1 (password: <code>manager123</code>)</li>
                        <li><code>manager2@company.com</code> — Manager 2 (password: <code>manager123</code>)</li>
                    </ul>
                </div>
            </div>
        </div>
    );

}
export default Login;