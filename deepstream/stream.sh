cat > ~/vehicle-analytics/ingest/stream.sh << 'EOF'
#!/bin/bash
# Loops the demo traffic video to MediaMTX as a live RTSP stream
cd "$(dirname "$0")"
ffmpeg -re -stream_loop -1 -i traffic.mp4 -an -vf scale=1280:720 \
  -c:v libx264 -preset veryfast -tune zerolatency -pix_fmt yuv420p -g 30 \
  -f rtsp -rtsp_transport tcp rtsp://127.0.0.1:8554/traffic
EOF