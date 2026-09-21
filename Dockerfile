# syntax=docker/dockerfile:1

# 1) Build the frontend.
FROM node:22-alpine AS web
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
RUN apk add --no-cache git
COPY go.mod go.sum ./
RUN go mod download
COPY . .
# Copy the built frontend into the embed location.
COPY --from=web /src/web/apps/web/dist ./panel/internal/web/dist
RUN CGO_ENABLED=0 go build -o /panel ./panel/cmd/panel

# 3) Minimal runtime image.
FROM gcr.io/distroless/static-debian12
COPY --from=build /panel /panel
EXPOSE 8080
ENTRYPOINT ["/panel"]
