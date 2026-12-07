from database.database import execute_query 
from dataclasses import dataclass



ADMIN_SCHEMA = """
CREATE TABLE IF NOT EXISTS admins (
    admin_id TEXT PRIMARY KEY NOT NULL,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff'
);
"""

LOCATIONS_SCHEMA = """
CREATE TABLE IF NOT EXISTS locations (
    location_id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    location_type TEXT NOT NULL,
    admin_id TEXT NOT NULL,
    FOREIGN KEY (admin_id) REFERENCES admins(admin_id)
);
"""

CONSTRUCTION_ZONES_SCHEMA = """
CREATE TABLE IF NOT EXISTS construction_zones (
    zone_id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    geometry_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('planned', 'active', 'completed')),
    start_date TEXT,
    end_date TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES admins(admin_id)
);
"""


@dataclass
class Admin:
    admin_id: str
    username: str
    email: str
    password_hash: str
    role: str = "staff"


@dataclass
class Location:
    location_id: str
    name: str
    description: str
    latitude: float
    longitude: float
    location_type: str
    admin_id: str



def create_tables():
    """Create tables and safely migrate existing schemas."""
    execute_query(ADMIN_SCHEMA)
    admin_columns = execute_query("PRAGMA table_info(admins)")
    if not any(column["name"] == "role" for column in admin_columns):
        execute_query(
            "ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'staff'"
        )
    execute_query(LOCATIONS_SCHEMA)
    execute_query(CONSTRUCTION_ZONES_SCHEMA)

if __name__ == "__main__":
    create_tables()