.PHONY: build test vet sqlc migrate seed dev shopbot web-build tools help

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
	@echo "  dev        run panel locally"
	@echo "  shopbot    run the M7 shop bot locally (SHOPBOT_* in .env)"
	@echo "  tools      install dev tools (sqlc, goose)"

build: web-build
	$(GO) build -o $(BIN) ./panel/cmd/panel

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
	$(PNPM) -C web build
	# Sync the Vite output into the Go embed dir (keep the tracked placeholder
	# index.html present; only assets/index.html are refreshed).
	rm -rf $(EMBED_DIR)/assets
	cp -R web/apps/web/dist/. $(EMBED_DIR)/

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

tools:
	$(GO) install github.com/sqlc-dev/sqlc/cmd/sqlc@latest
	$(GO) install github.com/pressly/goose/v3/cmd/goose@latest
