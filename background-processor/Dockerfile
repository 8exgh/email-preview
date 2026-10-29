# The Playwright image ships Chromium and WebKit with every system library
# they need; the tag must match the playwright version in package.json.
FROM mcr.microsoft.com/playwright:v1.64.1-noble AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM mcr.microsoft.com/playwright:v1.64.1-noble
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
ENV NODE_ENV=production
ENV POLLING_INTERVAL_MS=5000
ENV HEARTBEAT_FILE=/tmp/email-preview-processor-heartbeat
ARG GIT_COMMIT=unknown
ARG BUILD_TIME=unknown
ENV GIT_COMMIT=$GIT_COMMIT
ENV BUILD_TIME=$BUILD_TIME
# Browsers run as the unprivileged user the image provides
USER pwuser
CMD ["node", "dist/index.js"]
