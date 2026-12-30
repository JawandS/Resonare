FROM node:24-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.client.json tsconfig.server.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src

RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production
EXPOSE 3000

# Run node directly as PID 1 so SIGTERM is handled gracefully with exit code 0
# instead of npm exiting non-zero and triggering Railway crash alerts.
CMD ["node", "dist/server/index.js"]
