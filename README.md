# VisionTrack

A real-time vehicle analytics pipeline built with NVIDIA DeepStream, MediaMTX, PostgreSQL, FastAPI and React. It ingests a live RTSP video stream, detects and tracks vehicles on the GPU, counts every vehicle that crosses a virtual line, stores each count event in a relational database, and shows live analytics on a web dashboard.

## 📋 Table of Contents

- [Overview](#overview)
- [Why This Project](#why-this-project)
- [Architecture & Data Flow](#architecture--data-flow)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Folder Structure](#folder-structure)
- [How It Works](#how-it-works)
- [Database](#database)
- [API Reference](#api-reference)
- [Prerequisites](#prerequisites)
- [Installation & Setup](#installation--setup)
- [Running the Project](#running-the-project)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)
- [Screenshots](#screenshots)
- [Current Status & Known Limitations](#current-status--known-limitations)
- [Future Improvements](#future-improvements)
- [License](#license)

---

## Overview

VisionTrack turns a traffic video stream into structured, queryable data. A looped traffic video is published as a live RTSP "camera" through MediaMTX. A DeepStream pipeline (written in Python) reads the stream, runs an AI vehicle detector, assigns every vehicle a persistent ID with a multi-object tracker, and detects when a tracked vehicle crosses a counting line. Each crossing is saved as one row in PostgreSQL. A FastAPI backend exposes the data, and a React dashboard displays totals, a colour breakdown, a live table of recent vehicles and the live video feed.

## Why This Project

Traffic monitoring, toll plazas, parking systems and smart-city dashboards all need the same thing: turning raw camera video into numbers that people can act on. This project was built to demonstrate the full path of an applied computer-vision system, not just a model in a notebook:

- **Ingestion:** handling a live video stream (RTSP) through a stream broker
- **Inference:** GPU-accelerated detection, tracking and classification with a production-grade framework (DeepStream)
- **Persistence:** logging every event with precise timestamps in a relational database
- **Visualisation:** a responsive dashboard that updates in real time

It was developed as an academic and recruitment case study for a Computer Vision Intern role.

## Architecture & Data Flow

```
Demo MP4 video
      │  FFmpeg (loops the file as a live camera)
      ▼
MediaMTX  ──────────────►  RTSP / HLS / WebRTC for any viewer (VLC, browser)
      │  rtsp://127.0.0.1:8554/traffic
      ▼
NVIDIA DeepStream pipeline (Python, pyservicemaker)
   nvurisrcbin ─► nvstreammux ─► nvinfer (TrafficCamNet detector)
                                   ─► nvtracker (NvDCF)
                                   ─► [nvinfer secondary: colour classifier]
                                   ─► probe: line-crossing logic ─► count event
      │  queue + background thread (asynchronous)
      ▼
PostgreSQL  (table: detections)
      │
      ▼
FastAPI backend  (/api/stats, /api/recent)
      │  polled every few seconds
      ▼
React dashboard  (live metrics, recent-vehicles table, live video)
```

Data moves in one direction only, and each component talks only to its neighbour. A thin API layer sits between PostgreSQL and React because a browser cannot connect to a database directly.

## Features

### 🎥 Video Ingestion
- Loops a traffic MP4 and publishes it to an RTSP endpoint with FFmpeg
- MediaMTX serves the same stream over RTSP, HLS and WebRTC
- Stream can be verified in VLC at `rtsp://localhost:8554/traffic`

### 🧠 Computer Vision Pipeline
- **Primary detector:** TrafficCamNet (ResNet18, ONNX) detects vehicles on the GPU through `nvinfer`
- **Multi-object tracker:** NvDCF (`nvtracker`) assigns a unique, persistent ID to every vehicle
- **Line-crossing counter:** a custom probe function counts a vehicle exactly once when its tracker ID crosses the counting line, and records the direction (up or down)
- **Secondary classifier slot:** the pipeline is structured so a colour classifier runs only on vehicle crops (see [Known Limitations](#current-status--known-limitations))

### 💾 Data Persistence
- One row per counted vehicle: vehicle ID, type, colour, direction and timestamp
- Inserts are asynchronous: the probe pushes events onto a queue and a background thread writes them with automatic retry, so a slow database never slows down video processing

### 📊 Dashboard
- Live metrics panel: total vehicle count and breakdown by colour
- Live table of the most recent database entries
- Embedded live video player served by MediaMTX
- Polls the API every few seconds

### 🛠️ Developer Experience
- Docker Compose for MediaMTX and PostgreSQL
- One-command scripts to start the camera stream and the DeepStream container
- Auto-generated API documentation at `/docs`

## Tech Stack

| Layer | Technology |
|---|---|
| Environment | Windows 11 with WSL2 (Ubuntu 22.04), Docker Desktop |
| GPU | NVIDIA RTX 3050 (6 GB), CUDA via WSL2 |
| Video source | FFmpeg, demo traffic MP4 (scaled to 720p) |
| Stream broker | MediaMTX (RTSP / HLS / WebRTC) |
| Vision engine | NVIDIA DeepStream SDK 9.1 (GStreamer based), Python API `pyservicemaker` |
| Detector | TrafficCamNet (ResNet18, ONNX, FP16 TensorRT engine) |
| Tracker | NvDCF (`libnvds_nvmultiobjecttracker`) |
| Database | PostgreSQL 16 (Docker), pgAdmin for inspection |
| Backend | Python, FastAPI, Uvicorn, psycopg2 |
| Frontend | React.js (Node.js) |
| Version control | Git / GitHub |

## Folder Structure

```
VisionTrack/
├── docker-compose.yml          # MediaMTX + PostgreSQL services
├── run_deepstream.sh           # Runs the DeepStream container and starts app.py
├── .gitignore
├── README.md
│
├── ingest/
│   ├── stream.sh               # FFmpeg: loops traffic.mp4 -> rtsp://127.0.0.1:8554/traffic
│   └── traffic.mp4             # Demo video (not committed, see Installation)
│
├── deepstream/
│   ├── app.py                  # Pipeline + tracker + line-crossing probe + async DB writer
│   ├── configs/
│   │   └── pgie_trafficcamnet.txt   # nvinfer config for the TrafficCamNet detector
│   └── models/
│       └── trafficcamnet/      # ONNX model, labels, calibration file (engine file is generated)
│
├── db/
│   └── schema.sql              # detections table, applied automatically on first start
│
├── backend/
│   ├── main.py                 # FastAPI app: /api/stats, /api/recent
│   └── requirements.txt
│
└── frontend/                   # React dashboard
    ├── package.json
    └── src/                    # Components: metrics panel, recent table, live player
```

| Folder / file | Role |
|---|---|
| `ingest/` | Simulates a live camera by looping a video file to RTSP |
| `deepstream/` | All computer-vision logic: detection, tracking, counting and event creation |
| `db/` | Database schema |
| `backend/` | Reads PostgreSQL and serves JSON to the dashboard |
| `frontend/` | The user interface |
| `docker-compose.yml` | Starts the infrastructure services (broker and database) |
| `run_deepstream.sh` | Starts the DeepStream container with GPU access and installs its missing Python libraries |

## How It Works

### 1. Detection
`nvinfer` runs TrafficCamNet on every frame. The model detects four classes: `car`, `bicycle`, `person`, `road_sign`. Vehicles such as vans, buses and trucks are usually reported as `car`. Detector settings (thresholds, clustering) live in `deepstream/configs/pgie_trafficcamnet.txt`.

### 2. Tracking
The detector has no memory between frames, so the same car looks "new" in every frame. `nvtracker` (NvDCF) links detections across frames and gives each vehicle a persistent `object_id`. This is what prevents one vehicle from being counted many times.

### 3. Line-crossing logic
A horizontal counting line sits at `LINE_Y = 360` (middle of the 1280x720 frame). For every tracked vehicle the probe:

1. Takes the vertical centre of its bounding box
2. Compares it with the position in the previous frame
3. If the vehicle moved from one side of the line to the other, it is a crossing: direction is `down` or `up`
4. Stores the ID in a "already counted" set so the vehicle can never be counted twice
5. Creates a count event: `vehicle_id`, `vehicle_type`, `color`, `direction`, `timestamp`

The assignment allowed either the `nvdsanalytics` plugin or a custom probe. A custom probe was chosen because the logic is explicit, easy to test and easy to explain.

### 4. Asynchronous persistence
The probe runs inside the video pipeline and must never wait. Each count event is placed on a `queue.Queue`; a daemon thread takes events off the queue and inserts them into PostgreSQL, reconnecting and retrying if the database is unavailable.

### 5. Serving and display
FastAPI runs aggregate queries over the `detections` table. The React dashboard polls the API and renders the metrics, the recent-vehicles table and the live video.

## Database

```sql
CREATE TABLE IF NOT EXISTS detections (
    id           SERIAL PRIMARY KEY,
    vehicle_id   INTEGER NOT NULL,        -- tracker ID from DeepStream
    vehicle_type VARCHAR(30),             -- e.g. car
    color        VARCHAR(30),             -- from the secondary classifier
    direction    VARCHAR(20),             -- up / down
    detected_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_detections_time ON detections (detected_at DESC);
```

PostgreSQL runs in Docker and is exposed on **host port 5433** (container port 5432) so it does not clash with a PostgreSQL server that may already be installed on the machine. `schema.sql` is applied automatically the first time the container starts.

Inspect the data:

```bash
docker exec -it postgres psql -U vehicle -d vehicles \
  -c "SELECT id, vehicle_id, color, direction, detected_at FROM detections ORDER BY id DESC LIMIT 15;"
```

Reset the table before a demo:

```bash
docker exec -it postgres psql -U vehicle -d vehicles -c "TRUNCATE detections RESTART IDENTITY;"
```

## API Reference

Base URL: `http://localhost:8000`

| Endpoint | Description |
|---|---|
| `GET /api/stats` | Total vehicles, breakdown by colour and breakdown by direction |
| `GET /api/recent?limit=20` | Most recent detection rows, newest first (limit 1 to 100) |
| `GET /docs` | Interactive API documentation |

Example response from `/api/stats`:

```json
{
  "total": 261,
  "by_color": [{ "color": "unknown", "count": 261 }],
  "by_direction": [{ "direction": "down", "count": 261 }]
}
```

## Prerequisites

| Requirement | Notes |
|---|---|
| NVIDIA GPU with a recent driver | Tested on RTX 3050 Laptop GPU, driver 591.66 |
| Windows 11 with WSL2 and Ubuntu 22.04 (or a native Ubuntu machine) | DeepStream is Linux based |
| Docker Desktop with the WSL2 backend and GPU support | Runs MediaMTX, PostgreSQL and DeepStream |
| FFmpeg (inside Ubuntu) | `sudo apt update && sudo apt install ffmpeg -y` |
| Python 3.10+ and `python3-venv` (inside Ubuntu) | For the backend |
| Node.js (LTS) and npm | For the React dashboard |
| VLC (optional) | To check the RTSP stream |
| pgAdmin (optional) | To inspect the database |

DeepStream is **not installed natively**. It runs from NVIDIA's official Docker image, so no manual DeepStream installation is needed.

## Installation & Setup

### 1. WSL2 and Ubuntu (Windows)

In PowerShell as Administrator:

```powershell
wsl --install -d Ubuntu-22.04
```

Restart, create the Ubuntu username and password, then install Docker Desktop with "Use the WSL 2 based engine" enabled. Verify GPU access inside Docker:

```bash
docker run --rm --gpus all nvidia/cuda:12.2.0-base-ubuntu22.04 nvidia-smi
```

If you get `permission denied ... docker.sock`:

```bash
sudo usermod -aG docker $USER
# then in PowerShell: wsl --shutdown, and reopen Ubuntu
```

### 2. Clone the repository

```bash
git clone https://github.com/wankhedemonika41-sketch/VisionTrack.git
cd VisionTrack
```

### 3. Pull the DeepStream image (about 11 GB download)

```bash
docker pull nvcr.io/nvidia/deepstream:9.1-samples-multiarch
```

### 4. Add a demo traffic video

Download any free traffic clip (fixed camera, clear road view, daylight, 720p or 1080p) from a site such as Pexels and save it as:

```
ingest/traffic.mp4
```

The video is not committed to the repository because of its size.

### 5. Copy the TrafficCamNet model files

The detector ships inside the DeepStream image. Copy it into the project:

```bash
mkdir -p deepstream/models/trafficcamnet
docker run --rm -v "$(pwd)":/workspace nvcr.io/nvidia/deepstream:9.1-samples-multiarch \
  bash -c "cp /opt/nvidia/deepstream/deepstream/samples/models/Primary_Detector/* /workspace/deepstream/models/trafficcamnet/"
```

The TensorRT engine is built automatically on the first run (1 to 3 minutes) and cached afterwards.

### 6. Start MediaMTX and PostgreSQL

```bash
docker compose up -d
docker ps        # mediamtx and postgres should show "Up"
```

### 7. Backend dependencies

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cd ..
```

### 8. Frontend dependencies

```bash
cd frontend
npm install
cd ..
```

## Running the Project

Open **four terminals** (Ubuntu) from the project root. Make sure Docker Desktop shows "Engine running" first.

**Terminal 1: live camera (leave running)**

```bash
docker compose up -d
bash ingest/stream.sh
```

Verify in VLC: Media, Open Network Stream, `rtsp://localhost:8554/traffic`.

**Terminal 2: DeepStream pipeline**

```bash
bash run_deepstream.sh
```

The script starts the DeepStream container with GPU access, installs the few Python libraries the image lacks, and runs `deepstream/app.py`. You should see `COUNT #1: {...}` lines as vehicles cross the line.

**Terminal 3: backend API**

```bash
cd backend
source venv/bin/activate
uvicorn main:app --host 0.0.0.0 --port 8000
```

Check `http://localhost:8000/api/stats` and `http://localhost:8000/docs`.

**Terminal 4: React dashboard**

```bash
cd frontend
npm run dev
```

Open the address printed in the terminal (for Vite projects this is usually `http://localhost:5173`).

### Stopping

Press `Ctrl+C` in each terminal, then `docker compose down` to stop the containers (the database volume is kept).

## Configuration

| Setting | Where | Default |
|---|---|---|
| Counting line height | `LINE_Y` in `deepstream/app.py` | `360` (frame is 1280x720) |
| Input stream | `RTSP_IN` in `deepstream/app.py` | `rtsp://127.0.0.1:8554/traffic` |
| Detector thresholds, clustering, top-k | `deepstream/configs/pgie_trafficcamnet.txt` | `pre-cluster-threshold=0.4` for cars, `topk=20` |
| Tracker profile | `TRACKER_CONFIG` in `deepstream/app.py` | `config_tracker_NvDCF_perf.yml` (also available: accuracy and max-perf) |
| Database connection | `DB_CONFIG` in `deepstream/app.py` and `backend/main.py` | host `127.0.0.1`, port `5433`, db `vehicles` |
| Stream resolution and frame rate | `ingest/stream.sh` | 1280x720 |

The database credentials in `docker-compose.yml` (`vehicle` / `vehicle123`) are development defaults. Change them for any real deployment.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| FFmpeg: `Connection refused` on port 8554 | Docker Desktop or the MediaMTX container is not running. Start Docker Desktop and run `docker compose up -d` |
| `failed to connect to the docker API ... dockerDesktopLinuxEngine` | Docker Desktop is closed. Open it and wait for "Engine running" |
| `permission denied ... docker.sock` | Add your user to the docker group (see Installation, step 1) |
| pgAdmin: `password authentication failed for user "vehicle"` | pgAdmin is connecting to port 5432 (a local PostgreSQL). Use port **5433** |
| First DeepStream run looks frozen for 1 to 3 minutes | TensorRT is building the engine. This only happens once |
| `ImportError: libpython3.12.so.1.0` or `No module named 'yaml'` | The container lost its extra libraries. `run_deepstream.sh` reinstalls them on every run |
| `Could not import module "main"` (uvicorn) | Run the command from inside the `backend` folder |
| Dashboard shows colour `unknown` | Expected until the colour classifier is added (see below) |
| `gst-launch-1.0: command not found` | You are in the Ubuntu terminal, not inside the DeepStream container. DeepStream tools exist only inside the container |

## Screenshots

> Add screenshots to a `docs/` folder and reference them here.

| View | Image |
|---|---|
| Dashboard | `docs/dashboard.png` |
| Live stream in VLC | `docs/vlc-stream.png` |
| DeepStream console output with COUNT events | `docs/deepstream-console.png` |

## Current Status & Known Limitations

| Component | Status |
|---|---|
| Video ingestion (FFmpeg, MediaMTX, VLC check) | Done |
| TrafficCamNet detection and NvDCF tracking | Done |
| Line-crossing count with direction, once per vehicle | Done |
| Asynchronous PostgreSQL inserts | Done |
| FastAPI backend | Done |
| React dashboard (metrics, recent table, live player) | Done |
| Colour classification | **Not enabled yet.** DeepStream 9.1 ships no vehicle-colour model, so the `color` column is empty and the dashboard shows `unknown`. The pipeline has a slot for a secondary `nvinfer` classifier; a small ONNX colour model still needs to be added |
| Bounding boxes with labels on the video | **In progress.** Publishing an annotated stream back to MediaMTX was not stable, so it is switched off. Detections are verified through the console output and the database |
| Vehicle types | TrafficCamNet reports all vehicles as `car` |

## Future Improvements

- Add a secondary colour classifier (ONNX, ResNet18) running only on vehicle crops
- Add the DeepStream `Secondary_VehicleTypes` classifier for sedan, SUV etc
- Support multiple counting lines and zones, configurable from the dashboard
- Charts for counts over time and colour distribution
- Run DeepStream as a service in `docker-compose.yml`
- Authentication for the API and dashboard

## License

This project was developed as an academic and recruitment case study.