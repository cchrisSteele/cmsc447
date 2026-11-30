import os
from datetime import timedelta
from flask import Flask, jsonify, request, session
from flask_cors import CORS
from auth import login_account, create_account as register_account

app = Flask(__name__)
app.config.update(
    SECRET_KEY=os.environ.get("SECRET_KEY") or os.urandom(32),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE=os.getenv("SESSION_COOKIE_SAMESITE", "Lax"),
    SESSION_COOKIE_SECURE=os.getenv("SESSION_COOKIE_SECURE", "false").lower() == "true",
    PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
)
CORS(app, resources={r"/api/*": {"origins": os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")}}, supports_credentials=True)

@app.after_request
def prevent_auth_caching(response):
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

@app.get("/api/auth_status")
def auth_status():
    authenticated = bool(session.get("admin_id"))
    return jsonify(success=authenticated), 200 if authenticated else 401

@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(success=True)



@app.route("/")
def home():
    return jsonify(message="Hello, World!")


@app.post("/api/login")
def login():
    session.clear()
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(success=False, message="JSON body required"), 400

    username = data.get("username") or data.get("email")
    password = data.get("password")
    if not isinstance(username, str) or not username.strip() or not isinstance(password, str) or not password:
        return jsonify(success=False, message="Username and password are required"), 400

    try:
        result = login_account(username, password)
    except Exception:
        app.logger.exception("Login database error")
        return jsonify(success=False, message="Authentication service unavailable"), 503

    if result["success"]:
        session["admin_id"] = result["admin_id"]
        session.permanent = True
    return jsonify(result), 200 if result["success"] else 401


@app.post("/api/create_account")
def create_account():
    # Staff accounts must be provisioned by a trusted operator, not public visitors.
    return jsonify(success=False, message="Public staff registration is disabled"), 403


if __name__ == "__main__":
    app.run(debug=False, port=5000)
