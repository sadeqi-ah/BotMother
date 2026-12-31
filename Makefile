.PHONY: build panel-linux test vet sqlc migrate seed dev shopbot web-build site images tools help

GO      ?= go
PNPM    ?= pnpm
BIN     := bin/panel

help:
	@echo "BotMother make targets:"
	@echo "  build      compile the panel binary (embeds web/apps/web/dist)"
	@echo "  test       go test ./..."
	@echo "  vet        go vet ./..."
	@echo "  sqlc       regenerate sqlc code"
	@echo "  migrate    run goose migrations (needs DATABASE_URL)"
	@echo "  seed       create bootstrap admin (needs BOOTSTRAP_ADMIN_* env)"
	@echo "  web-build  build the frontend into web/apps/web/dist"
	@echo "  site       build the landing page and docs into web/apps/site/dist"
	@echo "  dev        run panel locally"
	@echo "  shopbot    run the M7 shop bot locally (SHOPBOT_* in .env)"
	@echo "  panel-linux  static Linux panel binary for install.sh --binary (LINUX_ARCH=amd64|arm64)"
	@echo "  images     build the panel and shopbot Docker images (see deploy/README.md)"
	@echo "  tools      install dev tools (sqlc, goose)"

build: web-build
	$(GO) build -o $(BIN) ./panel/cmd/panel

# Static Linux binary for a server without Docker (deploy/install.sh). The
# frontend is embedded; the tracked placeholder index.html is restored after.
LINUX_ARCH ?= amd64
panel-linux: web-build
	CGO_ENABLED=0 GOOS=linux GOARCH=$(LINUX_ARCH) $(GO) build -trimpath -ldflags="-s -w" \
		-o bin/botmother-panel-linux-$(LINUX_ARCH) ./panel/cmd/panel
	git checkout -- $(EMBED_DIR)/index.html
	@echo "built bin/botmother-panel-linux-$(LINUX_ARCH)"

test:
	$(GO) test ./...

vet:
	$(GO) vet ./...

sqlc:
	sqlc generate

# goose reads GOOSE_DRIVER=postgres GOOSE_DBSTRING=$(DATABASE_URL); migrations
# also run automatically at panel start (embedded). This target is for manual use.
migrate:
	GOOSE_DRIVER=postgres GOOSE_DBSTRING="$(DATABASE_URL)" goose -dir migrations up

seed:
	$(GO) run ./panel/cmd/panel -seed-only

EMBED_DIR := panel/internal/web/dist

web-build:
	$(PNPM) -C web install --frozen-lockfile
	$(PNPM) -C web build --filter=web
	# Sync the Vite output into the Go embed dir (keep the tracked placeholder
	# index.html present; only assets/index.html are refreshed).
	rm -rf $(EMBED_DIR)/assets
	cp -R web/apps/web/dist/. $(EMBED_DIR)/

# The public site: static files for any host. SITE_BASE is the path it is served
# from, e.g. /BotMother/ on GitHub Pages.
SITE_BASE ?= /
site:
	$(PNPM) -C web install --frozen-lockfile
	SITE_BASE=$(SITE_BASE) $(PNPM) -C web/apps/site build

# Start local postgres+redis for development (detached).
dev-deps:
	docker compose -f docker-compose.dev.yml up -d

dev-deps-down:
	docker compose -f docker-compose.dev.yml down

# Run the panel locally, loading .env. Requires `make dev-deps` first.
dev:
	set -a; . ./.env; set +a; $(GO) run ./panel/cmd/panel

# Run the shop bot (M7) against the local panel. State persists in .shopbot/.
shopbot:
	set -a; . ./.env; set +a; $(GO) run ./shopbot/cmd/shopbot -data-dir .shopbot

# Deployable images, tagged like CI's edge build. Extra docker flags go in
# DOCKER_BUILD_FLAGS, e.g. --build-arg HTTPS_PROXY=http://host.docker.internal:6060
IMAGE_PREFIX ?= ghcr.io/sadeqi-ah
images:
	docker build $(DOCKER_BUILD_FLAGS) -t $(IMAGE_PREFIX)/botmother-panel:edge .
	docker build $(DOCKER_BUILD_FLAGS) -f shopbot/Dockerfile -t $(IMAGE_PREFIX)/botmother-shopbot:edge .

tools:
	$(GO) install github.com/sqlc-dev/sqlc/cmd/sqlc@latest
	$(GO) install github.com/pressly/goose/v3/cmd/goose@latest
