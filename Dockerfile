# NEXORA — single-service image for Render (API + built frontend).
# Build context: repo root.  Build:  docker build -f Dockerfile .
# The backend serves frontend/dist at "/" (see backend/app/main.py);
# /api/* routes take priority. Secrets come from Render env (never baked in),
# EXCEPT VITE_GOOGLE_CLIENT_ID which Vite needs at BUILD time (public ID, safe).
FROM node:22-alpine AS frontend-build
WORKDIR /fe
ARG VITE_GOOGLE_CLIENT_ID=
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/ ./
# Same-origin deployment: no VITE_API_URL needed (relative /api).
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 FRONTEND_DIST=/app/frontend-dist
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend-build /fe/dist ./frontend-dist
EXPOSE 8000
CMD ["sh", "-c", "python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
