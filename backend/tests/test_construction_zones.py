import sqlite3
import unittest
from unittest.mock import patch

import app as flask_app
from construction_zones import ZoneValidationError, validate_zone_payload
from database import tables


VALID_GEOMETRY = {
    "type": "Polygon",
    "coordinates": [[
        [-76.715, 39.254],
        [-76.714, 39.254],
        [-76.714, 39.255],
        [-76.715, 39.255],
        [-76.715, 39.254],
    ]],
}

VALID_PAYLOAD = {
    "name": "Library work",
    "description": "Temporary construction",
    "geometry": VALID_GEOMETRY,
    "status": "active",
    "start_date": "2026-01-01",
    "end_date": "2026-02-01",
}


class ConstructionZoneValidationTests(unittest.TestCase):
    def test_accepts_closed_geojson_polygon_and_normalizes_fields(self):
        zone = validate_zone_payload(VALID_PAYLOAD)
        self.assertEqual(zone["geometry_json"], VALID_GEOMETRY)
        self.assertEqual(zone["name"], "Library work")

    def test_rejects_unclosed_and_self_intersecting_polygons(self):
        unclosed = {**VALID_PAYLOAD, "geometry": {
            "type": "Polygon",
            "coordinates": [VALID_GEOMETRY["coordinates"][0][:-1]],
        }}
        with self.assertRaises(ZoneValidationError):
            validate_zone_payload(unclosed)

        crossed = {**VALID_PAYLOAD, "geometry": {
            "type": "Polygon",
            "coordinates": [[
                [0, 0], [1, 1], [1, 0], [0, 1], [0, 0],
            ]],
        }}
        with self.assertRaises(ZoneValidationError):
            validate_zone_payload(crossed)

    def test_rejects_invalid_status_and_date_range(self):
        with self.assertRaises(ZoneValidationError):
            validate_zone_payload({**VALID_PAYLOAD, "status": []})
        with self.assertRaises(ZoneValidationError):
            validate_zone_payload({
                **VALID_PAYLOAD,
                "start_date": "2026-02-01",
                "end_date": "2026-01-01",
            })


class ConstructionZoneMigrationTests(unittest.TestCase):
    def test_migrates_existing_admins_without_readding_role(self):
        connection = sqlite3.connect(":memory:")
        connection.row_factory = sqlite3.Row
        connection.execute(
            """CREATE TABLE admins (
                   admin_id TEXT PRIMARY KEY NOT NULL,
                   username TEXT UNIQUE NOT NULL,
                   email TEXT UNIQUE NOT NULL,
                   password_hash TEXT NOT NULL
               )"""
        )
        connection.execute(
            "INSERT INTO admins VALUES ('old-id', 'existing', 'existing@example.edu', 'hash')"
        )

        def execute(query, values=()):
            cursor = connection.execute(query, values)
            connection.commit()
            return [dict(row) for row in cursor.fetchall()] if cursor.description else []

        with patch.object(tables, "execute_query", side_effect=execute):
            tables.create_tables()
            tables.create_tables()

        admin_columns = {
            row["name"] for row in connection.execute("PRAGMA table_info(admins)")
        }
        zone_columns = {
            row["name"] for row in connection.execute("PRAGMA table_info(construction_zones)")
        }
        self.assertIn("role", admin_columns)
        self.assertTrue({
            "zone_id", "geometry_json", "status", "created_by", "created_at", "updated_at"
        }.issubset(zone_columns))
        existing_role = connection.execute(
            "SELECT role FROM admins WHERE admin_id = 'old-id'"
        ).fetchone()[0]
        self.assertEqual(existing_role, "staff")
        connection.close()


class InMemoryZoneDatabase:
    def __init__(self):
        self.zones = {}

    def execute(self, query, values=()):
        if query.startswith("INSERT INTO construction_zones"):
            zone_id, name, description, geometry, status, start_date, end_date, created_by = values
            self.zones[zone_id] = {
                "zone_id": zone_id,
                "name": name,
                "description": description,
                "geometry_json": geometry,
                "status": status,
                "start_date": start_date,
                "end_date": end_date,
                "created_by": created_by,
                "created_at": "2026-01-01 00:00:00",
                "updated_at": "2026-01-01 00:00:00",
            }
            return []
        if query.startswith("SELECT zone_id FROM construction_zones"):
            return [{"zone_id": values[0]}] if values[0] in self.zones else []
        if query.startswith("SELECT zone_id, name, description, geometry_json"):
            if "WHERE zone_id" in query:
                row = self.zones.get(values[0])
                return [dict(row)] if row else []
            return [dict(row) for row in self.zones.values()]
        if query.startswith("UPDATE construction_zones"):
            name, description, geometry, status, start_date, end_date, zone_id = values
            if zone_id in self.zones:
                self.zones[zone_id].update({
                    "name": name,
                    "description": description,
                    "geometry_json": geometry,
                    "status": status,
                    "start_date": start_date,
                    "end_date": end_date,
                    "updated_at": "2026-01-02 00:00:00",
                })
            return []
        if query.startswith("DELETE FROM construction_zones"):
            self.zones.pop(values[0], None)
            return []
        raise AssertionError(f"Unexpected SQL: {query}")


class ConstructionZoneApiTests(unittest.TestCase):
    def setUp(self):
        self.client = flask_app.app.test_client()
        self.database = InMemoryZoneDatabase()
        self.database_patch = patch.object(
            flask_app, "execute_query", side_effect=self.database.execute
        )
        self.database_patch.start()
        self.addCleanup(self.database_patch.stop)

    def authenticate(self):
        with self.client.session_transaction() as session:
            session["admin_id"] = "facilities-id"

    def test_public_get_and_authorized_create_update_delete(self):
        response = self.client.get("/api/construction-zones")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["zones"], [])

        self.authenticate()
        with patch.object(flask_app, "get_admin_role", return_value="facilities_manager"):
            created = self.client.post("/api/construction-zones", json=VALID_PAYLOAD)
            self.assertEqual(created.status_code, 201)
            zone_id = created.json["zone"]["zone_id"]
            self.assertEqual(created.json["zone"]["geometry"], VALID_GEOMETRY)

            updated = self.client.put(
                f"/api/construction-zones/{zone_id}",
                json={**VALID_PAYLOAD, "name": "Updated zone"},
            )
            self.assertEqual(updated.status_code, 200)
            self.assertEqual(updated.json["zone"]["name"], "Updated zone")

            refreshed = self.client.get("/api/construction-zones")
            self.assertEqual(refreshed.json["zones"][0]["geometry"], VALID_GEOMETRY)
            deleted = self.client.delete(f"/api/construction-zones/{zone_id}")
            self.assertEqual(deleted.status_code, 200)
            self.assertEqual(self.client.get("/api/construction-zones").json["zones"], [])

    def test_unauthenticated_and_non_manager_writes_are_denied(self):
        self.assertEqual(
            self.client.post("/api/construction-zones", json=VALID_PAYLOAD).status_code,
            401,
        )
        self.authenticate()
        with patch.object(flask_app, "get_admin_role", return_value="staff"):
            self.assertEqual(
                self.client.post("/api/construction-zones", json=VALID_PAYLOAD).status_code,
                403,
            )
            self.assertEqual(
                self.client.put("/api/construction-zones/missing", json=VALID_PAYLOAD).status_code,
                403,
            )
            self.assertEqual(
                self.client.delete("/api/construction-zones/missing").status_code,
                403,
            )

    def test_invalid_geojson_is_rejected_by_api(self):
        self.authenticate()
        invalid = {**VALID_PAYLOAD, "geometry": {"type": "Point", "coordinates": [0, 0]}}
        with patch.object(flask_app, "get_admin_role", return_value="facilities_manager"):
            response = self.client.post("/api/construction-zones", json=invalid)
        self.assertEqual(response.status_code, 400)
        self.assertFalse(self.database.zones)


if __name__ == "__main__":
    unittest.main()
