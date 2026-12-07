# cmsc447

DESC NEEDED

# Frontend

DESC NEEDED


# Backend

DESC NEEDED

Our Backend is created in python using flask for http/https communications

A Requirments file is provided to list all python packages needed to develope the backend with.

to install all Requirments, First Navigate to the backend directory of the project, and run the following command:

```
pip install -r requirements.txt
```

## Construction zones

Construction zones are stored in the shared Turso database as GeoJSON polygons. Run the existing table setup after configuring `DB_URL` and `DB_TOKEN` in `backend/.env` (or the process environment):

```sh
cd backend
python3 -m database.tables
```

The table setup is safe to rerun: it creates `construction_zones` and adds the `admins.role` column to older databases only when it is missing. Existing accounts receive the non-privileged `staff` role. To authorize an approved Facilities Management account, explicitly promote its verified `admin_id` in the Turso SQL console:

```sql
UPDATE admins
SET role = 'facilities_manager'
WHERE admin_id = '<approved-admin-id>';
```

The test staff account created by `seed_test_user.py` is not automatically granted this permission. The role is checked from the database for every create, update, and delete request. Public `GET /api/construction-zones` remains available for map display. Accessible directions do not avoid construction or parking zones.

Vite's development server proxies `/api` requests to `http://127.0.0.1:5001`, avoiding local browser CORS and hostname issues and the macOS AirTunes port-5000 conflict. Flask uses port `5001` locally by default; override it with `PORT` if needed. Set `VITE_API_URL` to the backend origin when the deployed frontend and backend use different origins. Configure `FRONTEND_ORIGINS` on Flask for the deployed frontend origin, and set a stable `SECRET_KEY` for session persistence. No additional packages or environment variables are needed.

Run the focused checks from the repository root:

```sh
(cd backend && python3 -m unittest discover -s tests -v)
(cd frontend && npm run build && npm run lint)
```