# syntax=docker/dockerfile:1
# Zero-dependency webhook receiver: no npm install step is required.
FROM node:22.23.5-alpine3.25
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app
COPY package.json ./
COPY src ./src
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "src/server.js"]
