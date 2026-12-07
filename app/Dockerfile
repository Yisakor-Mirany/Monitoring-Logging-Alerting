# syntax=docker/dockerfile:1

# ---- Dependencies stage: install production dependencies only ----
FROM node:22.23.5-alpine3.25 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---- Runtime stage ----
FROM node:22.23.5-alpine3.25
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app

# Application files are owned by root and read-only for the runtime user.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public

# Run as the unprivileged "node" user (uid 1000) shipped with the official image.
USER node

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "src/server.js"]
