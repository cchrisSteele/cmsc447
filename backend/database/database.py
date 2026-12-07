import os
import requests
from dotenv import load_dotenv
from dataclasses import dataclass


load_dotenv()

DATABASE_URL = os.getenv("DB_URL")
AUTH_TOKEN = os.getenv("DB_TOKEN")

# Map each table to its primary key column
TABLE_ID_COLUMNS = {
    "admins": "admin_id",
    "locations": "location_id",
    "construction_zones": "zone_id",
}

def get_database_url():
    if not DATABASE_URL:
        raise ValueError("DB_URL is missing from .env")

    if not AUTH_TOKEN:
        raise ValueError("DB_TOKEN is missing from .env")

    url = DATABASE_URL.replace("libsql://", "https://", 1).rstrip("/")
    return url + "/v2/pipeline"

def execute_query(query: str, values: tuple = ()):
    """Execute a parameterized SQL query using Turso."""

    url = get_database_url()

    args = []
    for value in values:
        if value is None:
            args.append({"type": "null"})
        else:
            args.append({
                "type": "text",
                "value": str(value)
            })

    payload = {
        "requests": [
            {
                "type": "execute",
                "stmt": {
                    "sql": query,
                    "args": args
                }
            },
            {
                "type": "close"
            }
        ]
    }

    response = requests.post(
        url,
        headers={
            "Authorization": f"Bearer {AUTH_TOKEN}",
            "Content-Type": "application/json"
        },
        json=payload,
        timeout=15
    )

    response.raise_for_status()

    result = response.json()["results"][0]

    if result["type"] == "error":
        raise RuntimeError(result["error"]["message"])

    data = result["response"]["result"]
    columns = [column["name"] for column in data.get("cols", [])]
    return [dict(zip(columns, (cell.get("value") for cell in row)))
            for row in data.get("rows", [])]


def get_db_value(table, column, filter_column, value):
    allowed = {"admins": {"admin_id", "username", "email", "password_hash"},
               "locations": {"location_id", "name", "description", "latitude", "longitude", "location_type", "admin_id"},
               "construction_zones": {"zone_id", "name", "description", "geometry_json", "status", "start_date", "end_date", "created_by", "created_at", "updated_at"}}
    if column not in allowed.get(table, set()) or filter_column not in allowed.get(table, set()):
        raise ValueError("Invalid table or column")
    rows = execute_query(f"SELECT {column} FROM {table} WHERE {filter_column} = ? LIMIT 1", (value,))
    return rows[0][column] if rows else None
