# Single-container Render deployment: React client + Express API + Python FastAPI

# --- 1. Build React client -------------------------------------------------
FROM node:22-bookworm-slim AS client-build
WORKDIR /app/client
# `client/.env` is excluded by .dockerignore, so the build-time base URL is
# supplied here. Override with `--build-arg VITE_API_BASE=...` when needed.
ARG VITE_API_BASE=/api/v1
ENV VITE_API_BASE=$VITE_API_BASE
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

# --- 2. Build Express server & production dependencies ---------------------
FROM node:22-bookworm-slim AS server-build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build
RUN npm prune --omit=dev

# --- 3. Final runtime (Python 3.12 + Node 22) ------------------------------
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    NODE_ENV=production \
    CLIENT_DIST=/app/client/dist \
    UPLOAD_DIR=/app/storage/uploads \
    PYTHON_SERVICE_URL=http://127.0.0.1:8001

# Copy Node.js binary from official node image
COPY --from=server-build /usr/local/bin/node /usr/local/bin/node

WORKDIR /app/python-service
COPY python-service/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY python-service/ ./

WORKDIR /app/server
COPY server/package.json ./
COPY --from=server-build /app/server/node_modules ./node_modules
COPY --from=server-build /app/server/dist ./dist

COPY --from=client-build /app/client/dist /app/client/dist
COPY infra/start-all.sh /app/start-all.sh
RUN sed -i 's/\r$//' /app/start-all.sh && chmod +x /app/start-all.sh

RUN mkdir -p /app/storage/uploads && \
    useradd --create-home --uid 10001 marketlens && \
    chown -R marketlens:marketlens /app

USER marketlens
WORKDIR /app

EXPOSE 5000
CMD ["/app/start-all.sh"]
