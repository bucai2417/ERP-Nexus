FROM node:24-bookworm-slim AS build
WORKDIR /build
RUN npm install --global pnpm@11.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts
RUN pnpm run build \
    && pnpm --filter @nexus/api deploy --prod --legacy /runtime/apps/api \
    && mkdir -p /runtime/apps/web /runtime/scripts \
    && cp -a apps/api/dist /runtime/apps/api/ \
    && cp -a apps/api/migrations /runtime/apps/api/ \
    && cp -a apps/web/dist /runtime/apps/web/ \
    && cp scripts/bootstrap-production.cjs /runtime/scripts/

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3001
WORKDIR /app/apps/api
COPY --from=build --chown=node:node /runtime /app
RUN mkdir -p .data && chown node:node .data
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]
