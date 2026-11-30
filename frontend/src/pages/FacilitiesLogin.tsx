
import { useState } from "react";
import type { FormEvent } from "react";
import umbcLogo from "../assets/UMBCretrievers_LOGO.jpg";
import "./FacilitiesLogin.css";
import { authRequest } from "../auth";

function FacilitiesLogin() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);
    try {
      const response = await authRequest("login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await response.json();
      if (!response.ok || data.success !== true) {
        setError(response.status === 401 ? "Invalid username or password." : "Unable to log in. Please try again.");
        return;
      }
      window.location.replace("/facilities/dashboard");
    } catch {
      setError("Cannot connect to the login server. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <img
            src={umbcLogo}
            alt="UMBC Retrievers Logo"
            className="login-logo"
          />

          <h2>Facilities Login</h2>
          <p>UMBC Facilities Management Portal</p>
        </div>

        <form onSubmit={handleLogin} className="login-form">
          <div className="login-field">
            <label htmlFor="username">Username</label>
            <input
              id="username"
              type="text"
              placeholder="Enter your username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          <div className="login-field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              placeholder="Enter your password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {error && <p className="login-error" role="alert">{error}</p>}
          <button type="submit" className="login-submit" disabled={loading}>
            {loading ? "Logging in..." : "Log In"}
          </button>
        </form>

        <p className="login-footer">
          Authorized facilities personnel only
        </p>
      </div>
    </div>
  );
}

export default FacilitiesLogin;
