#!/usr/bin/env bash
# Build command for Render's native Python runtime: set the service's Build Command to
#     bash render-build.sh
# Render's native runtimes include Node and npm at build time, so one build installs the Python
# dependencies and produces frontend/dist, which the API serves at /react.
set -euo pipefail

pip install -r requirements.txt

cd frontend
npm ci
npm run build
