# syntax=docker/dockerfile:1
# BotMother panel: Go binary with the web app embedded. Build from the repo root:
#   docker build -t botmother-panel .

# 1) Build the frontend.
FROM node:22-alpine AS web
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
RUN pnpm build

# 2) Build the Go binary with the frontend embedded.
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/web/apps/web/dist ./panel/internal/web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /panel ./panel/cmd/panel

# 3) Minimal runtime image, unprivileged.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /panel /panel
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["/panel", "-healthcheck"]
ENTRYPOINT ["/panel"]
