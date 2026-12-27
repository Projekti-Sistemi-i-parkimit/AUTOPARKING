# syntax=docker/dockerfile:1
# Imazhi i backend-it. Shërben dy faqe në dy porta:
#   3000  faqja publike e shoferëve (frontend/public)
#   3100  paneli i adminit (frontend/admin) — server më vete
# Ndërtohet nga rrënja e repo-s:  docker build -f backend/Dockerfile .
# Përdoret node:22-slim (glibc) që better-sqlite3 të marrë binarë të parandërtuar.

# ---------- Faza 1: varësitë e prodhimit ----------
FROM node:22-slim AS deps
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# ---------- Faza 2: imazhi final ----------
FROM node:22-slim
ENV NODE_ENV=production PUBLIC_BIND=0.0.0.0
WORKDIR /app/backend

COPY --from=deps /app/backend/node_modules ./node_modules
COPY backend/package.json ./
COPY backend/src ./src
# Të dy faqet shërbehen nga backend-i (shih src/sites.js)
COPY frontend /app/frontend

# Databaza jeton në /data (volum i qëndrueshëm në docker-compose.yml)
ENV DB_PATH=/data/parking.db
RUN mkdir -p /data && chown -R node:node /data /app

# Ekzekutohet si përdorues pa privilegje
USER node

EXPOSE 3000 3100

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Seed-i është idempotent: krijon adminin/çelësin API vetëm nëse mungojnë,
# pastaj niset serveri. Çelësi i ri API shfaqet VETËM një herë në logje.
CMD ["sh", "-c", "node src/db/seed.js && exec node src/server.js"]