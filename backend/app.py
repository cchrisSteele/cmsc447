import os
import json
import uuid
from datetime import timedelta
from flask import Flask, jsonify, request, session
from flask_cors import CORS
from auth import get_admin_role, login_account
from construction_zones import ZoneValidationError, validate_zone_payload
from database.database import execute_query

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
    admin_id = session.get("admin_id")
    if not admin_id:
        return jsonify(success=False), 401
    try:
        role = get_admin_role(admin_id)
    except Exception:
        app.logger.exception("Unable to check administrator permissions")
        return jsonify(success=False, message="Authentication service unavailable"), 503
    if role is None:
        session.clear()
        return jsonify(success=False), 401
    return jsonify(success=True, facilities_manager=role == "facilities_manager")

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


def _zone_response(row):
    return {
        "zone_id": row["zone_id"],
        "name": row["name"],
        "description": row["description"],
        "geometry": json.loads(row["geometry_json"]),
        "status": row["status"],
        "start_date": row["start_date"],
        "end_date": row["end_date"],
        "created_by": row["created_by"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _authorized_facilities_manager():
    admin_id = session.get("admin_id")
    if not admin_id:
        return None, (jsonify(success=False, message="Authentication required"), 401)
    try:
        role = get_admin_role(admin_id)
    except Exception:
        app.logger.exception("Unable to check construction-zone permissions")
        return None, (jsonify(success=False, message="Authorization service unavailable"), 503)
    if role is None:
        session.clear()
        return None, (jsonify(success=False, message="Authentication required"), 401)
    if role != "facilities_manager":
        return None, (jsonify(success=False, message="Facilities Management permission required"), 403)
    return admin_id, None


@app.get("/api/construction-zones")
def list_construction_zones():
    try:
        rows = execute_query(
            """SELECT zone_id, name, description, geometry_json, status,
                      start_date, end_date, created_by, created_at, updated_at
               FROM construction_zones
               ORDER BY created_at DESC, name"""
        )
        return jsonify(zones=[_zone_response(row) for row in rows])
    except Exception:
        app.logger.exception("Unable to retrieve construction zones")
        return jsonify(success=False, message="Construction zones are unavailable"), 503


@app.post("/api/construction-zones")
def create_construction_zone():
    admin_id, error_response = _authorized_facilities_manager()
    if error_response:
        return error_response
    payload = request.get_json(silent=True)
    try:
        zone = validate_zone_payload(payload)
    except ZoneValidationError as error:
        return jsonify(success=False, message=str(error)), 400

    zone_id = str(uuid.uuid4())
    try:
        execute_query(
            """INSERT INTO construction_zones
               (zone_id, name, description, geometry_json, status, start_date, end_date, created_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                zone_id,
                zone["name"],
                zone["description"],
                json.dumps(zone["geometry_json"], separators=(",", ":")),
                zone["status"],
                zone["start_date"],
                zone["end_date"],
                admin_id,
            ),
        )
        rows = execute_query(
            """SELECT zone_id, name, description, geometry_json, status,
                      start_date, end_date, created_by, created_at, updated_at
               FROM construction_zones WHERE zone_id = ? LIMIT 1""",
            (zone_id,),
        )
        return jsonify(zone=_zone_response(rows[0])), 201
    except Exception:
        app.logger.exception("Unable to save construction zone")
        return jsonify(success=False, message="Construction zone could not be saved"), 503


@app.put("/api/construction-zones/<zone_id>")
def update_construction_zone(zone_id):
    _, error_response = _authorized_facilities_manager()
    if error_response:
        return error_response
    payload = request.get_json(silent=True)
    try:
        zone = validate_zone_payload(payload)
    except ZoneValidationError as error:
        return jsonify(success=False, message=str(error)), 400

    try:
        existing = execute_query(
            "SELECT zone_id FROM construction_zones WHERE zone_id = ? LIMIT 1",
            (zone_id,),
        )
        if not existing:
            return jsonify(success=False, message="Construction zone not found"), 404
        execute_query(
            """UPDATE construction_zones
               SET name = ?, description = ?, geometry_json = ?, status = ?,
                   start_date = ?, end_date = ?, updated_at = CURRENT_TIMESTAMP
               WHERE zone_id = ?""",
            (
                zone["name"],
                zone["description"],
                json.dumps(zone["geometry_json"], separators=(",", ":")),
                zone["status"],
                zone["start_date"],
                zone["end_date"],
                zone_id,
            ),
        )
        rows = execute_query(
            """SELECT zone_id, name, description, geometry_json, status,
                      start_date, end_date, created_by, created_at, updated_at
               FROM construction_zones WHERE zone_id = ? LIMIT 1""",
            (zone_id,),
        )
        return jsonify(zone=_zone_response(rows[0]))
    except Exception:
        app.logger.exception("Unable to update construction zone")
        return jsonify(success=False, message="Construction zone could not be updated"), 503


@app.delete("/api/construction-zones/<zone_id>")
def delete_construction_zone(zone_id):
    _, error_response = _authorized_facilities_manager()
    if error_response:
        return error_response
    try:
        existing = execute_query(
            "SELECT zone_id FROM construction_zones WHERE zone_id = ? LIMIT 1",
            (zone_id,),
        )
        if not existing:
            return jsonify(success=False, message="Construction zone not found"), 404
        execute_query("DELETE FROM construction_zones WHERE zone_id = ?", (zone_id,))
        return jsonify(success=True)
    except Exception:
        app.logger.exception("Unable to delete construction zone")
        return jsonify(success=False, message="Construction zone could not be deleted"), 503


if __name__ == "__main__":
    app.run(debug=False, port=int(os.environ.get("PORT", "5001")))
