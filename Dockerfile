# syntax=docker/dockerfile:1
# The studio, server, bots and command line in one image. Base images are pinned; Dependabot moves the digest.

# Runs once, on the machine that builds. Only the last stage runs for each platform.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
# `pnpm build` would otherwise install again, for every platform there is.
ENV pnpm_config_verify_deps_before_run=false
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
# The image renderer has a native part, wanted for both platforms.
RUN pnpm install --frozen-lockfile --os=linux --libc=glibc --cpu=x64 --cpu=arm64
COPY . .
RUN pnpm build
ARG TARGETARCH
# The only package the server bundle leaves outside, with its native part for this platform.
RUN mkdir -p /out/node_modules/@resvg \
 && cp -rL node_modules/@resvg/resvg-js /out/node_modules/@resvg/ \
 && cp -rL "node_modules/@resvg/resvg-js-linux-$([ "$TARGETARCH" = arm64 ] && echo arm64 || echo x64)-gnu" /out/node_modules/@resvg/

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn* /opt/yarn-*
WORKDIR /app
COPY scripts/docker-entrypoint.sh /usr/local/bin/
COPY scripts/docker-command.sh /usr/local/bin/tonestrata
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh /usr/local/bin/tonestrata && mkdir /cache && chown node:node /cache
COPY --from=build /out/node_modules node_modules
COPY --from=build /app/apps/server/package.json apps/server/
COPY --from=build /app/apps/server/assets apps/server/assets
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY LICENSE THIRD_PARTY.md ./
ENV NODE_ENV=production PORT=8787 CACHE_DIR=/cache
VOLUME /cache
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/health`).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "apps/server/dist/main.js"]
