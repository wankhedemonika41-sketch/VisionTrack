#!/bin/bash
# Runs the DeepStream pipeline inside the NVIDIA container (installs missing Python libs first)
docker run --rm -it --gpus all --network=host \
  -e NVIDIA_DRIVER_CAPABILITIES=compute,utility,video \
  -v "$(cd "$(dirname "$0")" && pwd)":/workspace \
  nvcr.io/nvidia/deepstream:9.1-samples-multiarch \
  bash -c "apt-get update -qq; \
    (apt-get install -y -qq libpython3.12t64 || apt-get install -y -qq libpython3.12-dev); \
    apt-get install -y -qq python3-yaml python3-numpy python3-psycopg2; \
    python3 /workspace/deepstream/app.py"
