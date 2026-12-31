# syntax=docker/dockerfile:1
# BotMother panel: Go binary with the web app embedded. Build from the repo root:
#   docker build -t botmother-panel .

# Build stages run on the builder's own platform ($BUILDPLATFORM) and Go
# cross-compiles, so a multi-arch build never runs a compiler under QEMU.

# 1) Build the frontend. Its output is the same for every platform.
FROM --platform=$BUILDPLATFORM node:22-alpine AS web
# Node's fetch (used by corepack to download pnpm) ignores HTTP(S)_PROXY
# unless told otherwise; a no-op when no proxy build-arg is passed.
ENV NODE_USE_ENV_PROXY=1
RUN corepack enable
WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml web/turbo.json ./
COPY web/apps/web/package.json apps/web/package.json
COPY web/packages/ui/package.json packages/ui/package.json
RUN pnpm install --frozen-lockfile
COPY web/ ./
# Only the panel: the public site (apps/site) is not part of this image.
RUN pnpm build --filter=web

# 2) Build the Go binary with the frontend embedded.
FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/web/apps/web/dist ./panel/internal/web/dist
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /panel ./panel/cmd/panel

# 3) Minimal runtime image, unprivileged.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /panel /panel
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["/panel", "-healthcheck"]
ENTRYPOINT ["/panel"]
