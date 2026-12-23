# syntax=docker/dockerfile:1
# BotMother Shop bot. Build from the repo root (it needs pkg/botsdk):
#   docker build -f shopbot/Dockerfile -t botmother-shopbot .
# Build stages run on the builder's own platform ($BUILDPLATFORM) and Go
# cross-compiles, so a multi-arch build never runs a compiler under QEMU.
FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY pkg/ pkg/
COPY shopbot/ shopbot/
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /shopbot ./shopbot/cmd/shopbot \
 && mkdir -p /data

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /shopbot /shopbot
# State (orders, catalog) and the config cache live here; mount a volume.
COPY --from=build --chown=nonroot:nonroot /data /data
ENV SHOPBOT_ADDR=:8082 SHOPBOT_DATA_DIR=/data
EXPOSE 8082
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD ["/shopbot", "-healthcheck"]
ENTRYPOINT ["/shopbot"]
