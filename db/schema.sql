-- One row per vehicle counted at the line
CREATE TABLE IF NOT EXISTS detections (
    id           SERIAL PRIMARY KEY,
    vehicle_id   INTEGER NOT NULL,          -- tracker ID from DeepStream
    vehicle_type VARCHAR(30),               -- e.g. car
    color        VARCHAR(30),               -- from the secondary classifier
    direction    VARCHAR(20),               -- direction of line crossing
    detected_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_detections_time ON detections (detected_at DESC);