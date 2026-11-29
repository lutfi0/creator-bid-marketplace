# syntax=docker/dockerfile:1
#
# One file, two images: the application server and the scheduled worker.
#   docker build -f deploy/docker/Dockerfile --target server -t bidbrief-server .
#   docker build -f deploy/docker/Dockerfile --target worker -t bidbrief-worker .

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-alpine AS manifests
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/domain/package.json packages/domain/
COPY packages/infra/package.json packages/infra/
COPY apps/server/package.json apps/server/
COPY apps/worker/package.json apps/worker/
COPY apps/paysim/package.json apps/paysim/
COPY apps/web/package.json apps/web/

# Compiles both programs. Each becomes one bundled file plus its source map.
FROM manifests AS build
RUN --mount=type=cache,target=/root/.npm \
    npm ci -w @bidbrief/server -w @bidbrief/worker -w @bidbrief/paysim --include-workspace-root
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/server apps/server
COPY apps/worker apps/worker
COPY apps/paysim apps/paysim
RUN npm run build -w @bidbrief/server -w @bidbrief/worker -w @bidbrief/paysim

# Runtime dependencies only: no compiler, no test tools.
FROM manifests AS runtime-deps
RUN --mount=type=cache,target=/root/.npm \
    npm ci -w @bidbrief/server -w @bidbrief/worker -w @bidbrief/paysim --omit=dev

FROM node:${NODE_VERSION}-alpine AS base
ENV NODE_ENV=production
WORKDIR /app
COPY --from=runtime-deps /repo/node_modules ./node_modules
# Runs as the image's unprivileged "node" user, given by number so Kubernetes can verify it.
USER 1000:1000

FROM base AS server
# Uploaded videos are written here. The directory belongs to the unprivileged user, and a volume
# mounted on it for the first time takes that ownership over.
USER root
RUN mkdir -p /data/uploads && chown 1000:1000 /data/uploads
USER 1000:1000
ENV UPLOAD_DIR=/data/uploads
COPY --from=build /repo/apps/server/dist ./dist
COPY db/migrations ./db/migrations
# The short videos of a few demo deliveries.
COPY apps/server/demo-media ./demo-media
ENV MIGRATIONS_DIR=/app/db/migrations PORT=3000
EXPOSE 3000
CMD ["node", "--enable-source-maps", "dist/main.js"]

FROM base AS worker
COPY --from=build /repo/apps/worker/dist ./dist
# Runs once and exits. Pass "--every <seconds>" to keep it running.
ENTRYPOINT ["node", "--enable-source-maps", "dist/main.js"]

# The simulated payment provider. It charges nothing; see apps/paysim.
#   docker build -f deploy/docker/Dockerfile --target paysim -t bidbrief-paysim .
FROM base AS paysim
COPY --from=build /repo/apps/paysim/dist ./dist
# Intents are kept in a file, so a restart does not forget payments that are still open.
USER root
RUN mkdir -p /data && chown 1000:1000 /data
USER 1000:1000
ENV PORT=4242 PAYSIM_STATE_FILE=/data/paysim-state.json
EXPOSE 4242
CMD ["node", "--enable-source-maps", "dist/main.js"]
