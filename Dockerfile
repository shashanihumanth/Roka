# syntax=docker/dockerfile:1

FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /app
RUN npm install --global pnpm@12.30.1

FROM base AS build
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
RUN pnpm --filter @roka/server deploy --prod /prod/server

FROM node:24-slim AS runtime
ENV NODE_ENV=production
ENV ROKA_DATA_DIR=/data
ENV ROKA_HOST=0.0.0.0
ENV ROKA_PORT=3000
ENV ROKA_WEB_DIR=/app/web/dist
WORKDIR /app
COPY --chown=node:node --from=build /prod/server ./
COPY --chown=node:node --from=build /app/apps/web/dist ./web/dist
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "dist/index.js"]
