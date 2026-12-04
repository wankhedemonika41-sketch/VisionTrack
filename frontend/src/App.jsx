import { useEffect, useState } from "react";
import "./index.css";

const API = "http://localhost:8000";
const STREAM_URL = "http://localhost:8889/traffic/";

function App() {
  const [stats, setStats] = useState({
    total: 0,
    by_color: [],
    by_direction: [],
  });

  const [recent, setRecent] = useState([]);
  const [connected, setConnected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  // showSpinner is true only when the user clicks "Refresh Data",
  // so the automatic 3-second refresh does not flicker the button.
  async function loadDashboard(showSpinner = false) {
    if (showSpinner) setRefreshing(true);

    try {
      const [statsResponse, recentResponse] = await Promise.all([
        fetch(`${API}/api/stats`),
        fetch(`${API}/api/recent?limit=10`),
      ]);

      if (!statsResponse.ok || !recentResponse.ok) {
        throw new Error("API request failed");
      }

      const statsData = await statsResponse.json();
      const recentData = await recentResponse.json();

      setStats(statsData);
      setRecent(recentData);
      setConnected(true);
      setLastUpdated(new Date());
    } catch (error) {
      setConnected(false);
      console.error("Dashboard API error:", error);
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadDashboard();

    const timer = setInterval(() => loadDashboard(), 3000);

    return () => clearInterval(timer);
  }, []);

  const getPercentage = (count) => {
    if (!stats.total) return 0;
    return Math.round((count / stats.total) * 100);
  };

  // Maps the stored colour name to a dot colour for the detection cards.
  const colorSwatch = (c) => {
    const known = [
      "red",
      "blue",
      "green",
      "yellow",
      "white",
      "black",
      "silver",
      "gray",
      "orange",
    ];
    const v = (c || "").toLowerCase();
    return known.includes(v) ? v : "#9ca3af";
  };

  return (
    <div className="dashboard">
      {/* HEADER */}

      <header className="topbar">
        <div>
          <h1>VEHICLE ANALYTICS</h1>
          <p>Real-Time Traffic Monitoring System</p>
        </div>

        <div className="connection">
          <span className={connected ? "dot online" : "dot offline"} />
          {connected ? "API Connected" : "API Disconnected"}
        </div>
      </header>

      <main>
        {/* PAGE HEADING */}

        <section className="welcome">
          <div>
            <h2>Traffic Overview</h2>
            <p>Live vehicle detection and crossing analytics</p>

            {lastUpdated && (
              <small className="update-time">
                Last updated: {lastUpdated.toLocaleTimeString()}
              </small>
            )}
          </div>

          <button onClick={() => loadDashboard(true)} disabled={refreshing}>
            {refreshing ? "Refreshing..." : "Refresh Data"}
          </button>
        </section>

        {/* STATISTICS */}

        <section className="stats-grid">
          <div className="stat-card">
            <span className="stat-icon">V</span>
            <p>Total Vehicles Detected</p>
            <h2>{stats.total.toLocaleString()}</h2>
            <small>Recorded crossing events</small>
          </div>

          <div className="stat-card">
            <span className="stat-icon">C</span>
            <p>Color Groups Reported</p>
            <h2>{stats.by_color.length}</h2>
            <small>Includes unknown classifications</small>
          </div>

          <div className="stat-card">
            <span className="stat-icon">D</span>
            <p>Movement Directions</p>
            <h2>{stats.by_direction.length}</h2>
            <small>Recorded crossing directions</small>
          </div>
        </section>

        {/* LIVE VIDEO + LIVE DETECTIONS (vertical box) */}

        <section className="live-layout">
          <div className="panel live-camera-panel">
            <div className="panel-heading">
              <div>
                <h3>Live Traffic Camera</h3>
                <p>Real-time video stream from MediaMTX</p>
              </div>

              <span className="live-label">LIVE STREAM</span>
            </div>

            <div className="video-container">
              <iframe
                src={STREAM_URL}
                title="Live Traffic Stream"
                allow="autoplay; fullscreen; picture-in-picture"
                allowFullScreen
              />
            </div>

            <p className="note">Video source: FFmpeg · MediaMTX · WebRTC</p>
          </div>

          <aside className="panel detections-panel">
            <div className="panel-heading">
              <div>
                <h3>Live Detections</h3>
                <p>Latest vehicles crossing the line</p>
              </div>

              <span className="live-label">{connected ? "LIVE" : "OFFLINE"}</span>
            </div>

            <div className="detection-list">
              {recent.slice(0, 8).map((item) => (
                <div className="detection-card" key={item.id}>
                  <div className="detection-top">
                    <strong>ID {item.vehicle_id}</strong>
                    <span className="direction">
                      {item.direction || "Unknown"}
                    </span>
                  </div>

                  <div className="detection-meta">
                    <span>{item.vehicle_type || "Unknown"}</span>

                    <span className="color-chip">
                      <i style={{ background: colorSwatch(item.color) }} />
                      {item.color || "Unknown"}
                    </span>
                  </div>

                  {/* Shown only when the API returns bounding-box fields */}
                  {item.bbox_w != null && (
                    <small>
                      Box: ({item.bbox_x}, {item.bbox_y}) · {item.bbox_w}×
                      {item.bbox_h}px
                    </small>
                  )}

                  <small className="update-time">
                    {item.detected_at
                      ? new Date(item.detected_at).toLocaleTimeString()
                      : "Unknown"}
                  </small>
                </div>
              ))}

              {!recent.length && <p className="empty">No detections yet</p>}
            </div>
          </aside>
        </section>

        {/* VEHICLE ANALYTICS */}

        <section className="content-grid">
          {/* COLOUR DISTRIBUTION */}

          <div className="panel">
            <h3>Vehicle Color Distribution</h3>

            {stats.by_color.length ? (
              stats.by_color.map((item) => {
                const percentage = getPercentage(item.count);

                return (
                  <div className="color-item" key={item.color}>
                    <div className="data-row">
                      <span>{item.color || "Unknown"}</span>

                      <strong>
                        {item.count.toLocaleString()} ({percentage}%)
                      </strong>
                    </div>

                    <div className="color-bar-track">
                      <div
                        className="color-bar-fill"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="empty">No color data available</p>
            )}

            <p className="note">
              Color classification is not yet enabled in the DeepStream
              pipeline. Unknown values are displayed as recorded in the
              database.
            </p>
          </div>

          {/* MOVEMENT DIRECTION */}

          <div className="panel">
            <h3>Vehicle Direction</h3>

            {stats.by_direction.length ? (
              stats.by_direction.map((item) => (
                <div className="data-row" key={item.direction}>
                  <span>{item.direction || "Unknown"}</span>

                  <strong>{item.count.toLocaleString()}</strong>
                </div>
              ))
            ) : (
              <p className="empty">No direction data available</p>
            )}
          </div>
        </section>

        {/* RECENT DATABASE RECORDS */}

        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <h3>Recent Vehicle Detections</h3>
              <p>Latest recorded line-crossing events</p>
            </div>

            <span className="live-label">
              {connected ? "LIVE UPDATES" : "WAITING FOR API"}
            </span>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Event ID</th>
                  <th>Vehicle ID</th>
                  <th>Vehicle Type</th>
                  <th>Color</th>
                  <th>Direction</th>
                  <th>Detected At</th>
                </tr>
              </thead>

              <tbody>
                {recent.map((item) => (
                  <tr key={item.id}>
                    <td>#{item.id}</td>
                    <td>{item.vehicle_id}</td>
                    <td>{item.vehicle_type || "Unknown"}</td>
                    <td>{item.color || "Unknown"}</td>

                    <td>
                      <span className="direction">
                        {item.direction || "Unknown"}
                      </span>
                    </td>

                    <td>
                      {item.detected_at
                        ? new Date(item.detected_at).toLocaleString()
                        : "Unknown"}
                    </td>
                  </tr>
                ))}

                {!recent.length && (
                  <tr>
                    <td colSpan="6" className="empty">
                      No detection records found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* FOOTER */}

        <footer>
          Vehicle Analytics Pipeline | React · FastAPI · PostgreSQL · NVIDIA
          DeepStream · MediaMTX
        </footer>
      </main>
    </div>
  );
}

export default App;