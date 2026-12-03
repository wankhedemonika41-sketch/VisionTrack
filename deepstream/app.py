"""
Real-time vehicle analytics: RTSP camera -> TrafficCamNet -> NvDCF tracker
-> line-crossing probe -> queue -> background thread -> PostgreSQL.
"""
import queue
import threading
import time
from multiprocessing import Process

import psycopg2
from pyservicemaker import Pipeline, Probe, BatchMetadataOperator

RTSP_IN = "rtsp://127.0.0.1:8554/traffic"
PGIE_CONFIG = "/workspace/deepstream/configs/pgie_trafficcamnet.txt"
TRACKER_CONFIG = "/opt/nvidia/deepstream/deepstream/samples/configs/deepstream-app/config_tracker_NvDCF_perf.yml"
TRACKER_LIB = "/opt/nvidia/deepstream/deepstream/lib/libnvds_nvmultiobjecttracker.so"

LINE_Y = 360  # counting line height in pixels (frame is 1280x720)

# Matches docker-compose.yml (host port 5433 -> container 5432)
DB_CONFIG = dict(host="127.0.0.1", port=5433, dbname="vehicles",
                 user="vehicle", password="vehicle123")


class DBWriter:
    """Receives count events and inserts them into PostgreSQL in a background thread."""

    def __init__(self):
        self.q = queue.Queue(maxsize=10000)
        threading.Thread(target=self._run, daemon=True).start()

    def put(self, event):
        try:
            self.q.put_nowait(event)           # never blocks the video pipeline
        except queue.Full:
            print("DB queue full, dropping event")

    def _run(self):
        conn = None
        while True:
            event = self.q.get()
            while True:                        # retry until the insert succeeds
                try:
                    if conn is None:
                        conn = psycopg2.connect(**DB_CONFIG)
                        conn.autocommit = True
                    with conn.cursor() as cur:
                        cur.execute(
                            "INSERT INTO detections "
                            "(vehicle_id, vehicle_type, color, direction, detected_at) "
                            "VALUES (%s, %s, %s, %s, to_timestamp(%s))",
                            (event["vehicle_id"], event["vehicle_type"], event["color"],
                             event["direction"], event["timestamp"]))
                    break
                except Exception as e:
                    print("DB error, retrying:", e)
                    conn = None
                    time.sleep(2)


class LineCounter(BatchMetadataOperator):
    """Probe after the tracker: counts each tracked vehicle once when it crosses LINE_Y."""

    def __init__(self, writer):
        super().__init__()
        self.writer = writer
        self.last_y = {}        # tracker ID -> previous vertical center
        self.counted = set()    # IDs already counted (never count twice)
        self.total = 0

    def handle_metadata(self, batch_meta):
        for frame_meta in batch_meta.frame_items:
            for obj in frame_meta.object_items:
                if obj.class_id != 0:                      # 0 = car in TrafficCamNet
                    continue
                tid = obj.object_id
                if tid is None or tid > 1_000_000_000:     # no tracker ID yet
                    continue

                r = obj.rect_params
                cy = r.top + r.height / 2                  # vertical center of the box

                prev = self.last_y.get(tid)
                if prev is not None and tid not in self.counted:
                    direction = None
                    if prev < LINE_Y <= cy:
                        direction = "down"
                    elif prev > LINE_Y >= cy:
                        direction = "up"
                    if direction:
                        self.counted.add(tid)
                        self.total += 1
                        event = {"vehicle_id": int(tid), "vehicle_type": "car",
                                 "color": None,            # color classifier comes later
                                 "direction": direction, "timestamp": time.time()}
                        print(f"COUNT #{self.total}: {event}", flush=True)
                        self.writer.put(event)
                self.last_y[tid] = cy


def main():
    writer = DBWriter()
    (Pipeline("vehicle-analytics")
        .add("nvurisrcbin", "src", {"uri": RTSP_IN})
        .add("nvstreammux", "mux", {"batch-size": 1, "width": 1280, "height": 720,
                                    "live-source": 1, "batched-push-timeout": 40000})
        .add("nvinfer", "pgie", {"config-file-path": PGIE_CONFIG})
        .add("nvtracker", "tracker", {"ll-config-file": TRACKER_CONFIG,
                                      "ll-lib-file": TRACKER_LIB})
        .add("fakesink", "sink", {"sync": False})
        .link(("src", "mux"), ("", "sink_%u"))
        .link("mux", "pgie", "tracker", "sink")
        .attach("tracker", Probe("line_counter", LineCounter(writer)))
        .start().wait())


if __name__ == "__main__":
    p = Process(target=main)   # child process so Ctrl+C stops it immediately
    try:
        p.start()
        p.join()
    except KeyboardInterrupt:
        print("\nStopping...")
        p.terminate()