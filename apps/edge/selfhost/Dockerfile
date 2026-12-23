# Incursion, self-hosted: the Cloudflare Worker running on workerd, Cloudflare's open-source
# Workers runtime. Build from the repository root:
#   docker build -f apps/edge/selfhost/Dockerfile -t incursion .
# Published as ghcr.io/champion19007/incursion (amd64 and arm64). See docs/self-hosting.md.

# Built once, on the builder's own CPU, for every platform: apart from workerd the output is
# JavaScript and static files, and the web build often hangs under QEMU emulation.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY . .
# Both CPUs, so the workerd binary for the target platform is there to copy below. The flag is
# repeated because pnpm 11.10 takes "x64,arm64" as one unknown CPU and installs neither.
RUN pnpm install --frozen-lockfile --cpu=x64 --cpu=arm64
# The web app, talking to this same server (no separate API host).
RUN VITE_BACKEND=edge VITE_API_BASE_URL= pnpm turbo run build --filter=web
# The Worker bundle, from selfhost/entry.ts.
RUN cd apps/edge/selfhost && ../node_modules/.bin/wrangler deploy --dry-run --outdir dist --config wrangler.jsonc
# workerd's Linux binary for the target platform (packages workerd-linux-64 and workerd-linux-arm64),
# the version wrangler was installed with. ARG stays down here so the steps above are shared.
ARG TARGETARCH
RUN cp node_modules/.pnpm/@cloudflare+workerd-linux-${TARGETARCH#amd}@*/node_modules/@cloudflare/workerd-linux-*/bin/workerd /workerd

FROM debian:bookworm-slim
# curl: health checks. openssl: first-start keys. sqlite3: online backups.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl openssl sqlite3 tini \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 10001 --home-dir /app incursion \
  && mkdir -p /data /backups && chown incursion /data /backups
COPY --from=build /workerd /usr/local/bin/workerd
COPY --from=build /src/apps/edge/selfhost/workerd.capnp /app/workerd.capnp
COPY --from=build /src/apps/edge/selfhost/dist/entry.js /app/dist/entry.js
COPY --from=build /src/apps/web/build/client /app/static
COPY --chmod=755 apps/edge/selfhost/bin/ /usr/local/bin/
USER incursion
VOLUME ["/data", "/backups"]
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD curl -fsS http://127.0.0.1:8080/api/health || exit 1
ENTRYPOINT ["tini", "--", "incursion-entrypoint"]
CMD ["serve"]
