# ==============================================================================
# Dockerfile for Honda FCRI Benchmarking API
# ==============================================================================
# Build the React dashboard; the API serves it from /app/static
FROM node:22-slim AS dashboard
WORKDIR /dashboard
COPY Frontend/Search_Dashboard/package.json Frontend/Search_Dashboard/package-lock.json ./
RUN npm ci
COPY Frontend/Search_Dashboard/ ./
RUN npm run build

FROM python:3.12-slim

# Prevent Python from writing .pyc files and enable unbuffered logging
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000

WORKDIR /app

# Install system dependencies:
# - curl: for container healthchecks
# - libgl1 & libglib2.0-0: required by OpenCV and Ultralytics
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Upgrade pip and install CPU-only PyTorch first
# Keeps the final Docker image lightweight (~600MB vs ~4GB with CUDA) and speeds up CI builds
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu

# Install project Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Playwright's Chromium and its OS dependencies, for scraping with a local browser (Render). The AWS image builds with
# INSTALL_CHROMIUM=false: it browses with AgentCore (BROWSER_BACKEND=agentcore) and needs only the Python library.
ARG INSTALL_CHROMIUM=true
RUN if [ "$INSTALL_CHROMIUM" = "true" ]; then playwright install --with-deps chromium; fi

# Pre-download YOLO-World weights into the image layer
# Guarantees zero cold-start delay and offline inference capability
RUN python -c "from ultralytics import YOLOWorld; YOLOWorld('yolov8s-world.pt')"

# Copy project source code into container
COPY . .
COPY --from=dashboard /dashboard/dist ./static

# Expose API port
EXPOSE 8000

# Health check to monitor container liveness
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -f http://localhost:${PORT:-8000}/health || exit 1

# Start FastAPI application with signal-preserving exec for graceful shutdowns
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]

