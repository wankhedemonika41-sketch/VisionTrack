"""
Backend API: reads detection events from PostgreSQL and serves them to the React dashboard.
"""
import psycopg2
import psycopg2.extras
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Matches docker-compose.yml (host port 5433 -> container 5432)
DB_CONFIG = dict(host="127.0.0.1", port=5433, dbname="vehicles",
                 user="vehicle", password="vehicle123")

app = FastAPI(title="Vehicle Analytics API")

# Allow the React dev server (another port) to call this API
app.add_middleware(CORSMiddleware, allow_origins=["*"],
                   allow_methods=["*"], allow_headers=["*"])


def run_query(sql, params=None):
    """Open a connection, run one query, return rows as dictionaries."""
    conn = psycopg2.connect(**DB_CONFIG)
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(sql, params)
            return cur.fetchall()
    finally:
        conn.close()


@app.get("/api/stats")
def stats():
    """Total count plus breakdowns by color and by direction."""
    total = run_query("SELECT COUNT(*) AS total FROM detections")[0]["total"]
    by_color = run_query(
        "SELECT COALESCE(color, 'unknown') AS color, COUNT(*) AS count "
        "FROM detections GROUP BY 1 ORDER BY count DESC")
    by_direction = run_query(
        "SELECT COALESCE(direction, 'unknown') AS direction, COUNT(*) AS count "
        "FROM detections GROUP BY 1 ORDER BY count DESC")
    return {"total": total, "by_color": by_color, "by_direction": by_direction}


@app.get("/api/recent")
def recent(limit: int = 20):
    """The most recent detection rows (newest first)."""
    limit = max(1, min(limit, 100))
    rows = run_query(
        "SELECT id, vehicle_id, vehicle_type, color, direction, detected_at "
        "FROM detections ORDER BY id DESC LIMIT %s", (limit,))
    for row in rows:
        row["detected_at"] = row["detected_at"].isoformat()
    return rows
