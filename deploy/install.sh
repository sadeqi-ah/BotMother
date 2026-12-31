#!/usr/bin/env bash
# BotMother panel installer, with Docker or as a systemd service.
#
#   curl -fsSL https://github.com/sadeqi-ah/BotMother/releases/latest/download/install.sh | sudo bash
#
# It installs itself as `botmother` for later upgrades and backups; see
# `botmother help`. Safe to re-run: configuration and keys are written once.
set -euo pipefail

REPO=sadeqi-ah/BotMother
GITHUB="https://github.com/$REPO"
RAW="https://raw.githubusercontent.com/$REPO"

CONF_DIR=/etc/botmother
CONF="$CONF_DIR/install.conf"      # how it was installed
ENV_FILE="$CONF_DIR/panel.env"     # settings of the systemd service
DOCKER_DIR=/opt/botmother          # compose.yml and .env of the Docker setup
BACKUP_DIR=/var/backups/botmother
CLI=/usr/local/bin/botmother
BIN=/usr/local/bin/botmother-panel
UNIT=/etc/systemd/system/botmother-panel.service
SERVICE_USER=botmother
LOCAL_PORT=8090                    # with Docker, PANEL_PORT in .env wins

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die()  { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
    cat <<EOF
usage: botmother [command] [options]

commands:
  install     install the panel (default); run again to repair it
  upgrade     back up, then move to the latest or the given version
  backup      save the database and the settings to $BACKUP_DIR
  status      show what is running
  logs        follow the panel's logs
  uninstall   remove the panel; keeps data unless --purge is given

options:
  --mode docker|native   default: docker if it is installed, else native
  --domain NAME          serve HTTPS on this hostname; default: localhost only
  --email ADDRESS        the first owner
  --version X.Y.Z        a release, or "edge" (Docker only); default: latest
  --database-url URL     native: use this Postgres instead of installing one
  --binary PATH          native: install this binary, do not download
  --no-backup            upgrade without backing up first
  --purge                uninstall: also delete the data and the settings
  --yes                  never ask; use the options and the defaults
EOF
}

# ── helpers ────────────────────────────────────────────────

# Questions go to the terminal, since stdin is the script under `curl | bash`.
has_tty() { [[ -z "$ASSUME_YES" ]] && { : </dev/tty; } 2>/dev/null; }

ask() { # ask VARIABLE "question" [default]
    local answer=""
    [[ -n "${!1:-}" ]] && return
    if has_tty; then
        read -rp "  $2${3:+ [$3]}: " answer </dev/tty
    fi
    printf -v "$1" '%s' "${answer:-${3:-}}"
}

random_hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# The last value of KEY in a KEY=value file, without surrounding quotes.
get() { # get KEY FILE
    [[ -f "$2" ]] || return 0
    sed -n "s/^$1=//p" "$2" | tail -1 | sed -e "s/^'\(.*\)'$/\1/" -e 's/^"\(.*\)"$/\1/'
}

set_key() { # set_key KEY VALUE FILE
    local tmp
    tmp=$(mktemp "$3.XXXXXX")
    { grep -v "^$1=" "$3" || true; printf '%s=%s\n' "$1" "$2"; } >"$tmp"
    mv -f "$tmp" "$3"
}

apt_install() {
    command -v apt-get >/dev/null || die "only Debian and Ubuntu are supported without Docker"
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@" >/dev/null
}

port_busy() {
    if command -v ss >/dev/null; then
        [[ -n "$(ss -Htln "sport = :$1")" ]]
    else
        (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
    fi
}

fetch() { curl -fsSL --retry 3 -o "$2" "$1" || die "could not download $1"; }

latest_version() {
    local url
    url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$GITHUB/releases/latest") ||
        die "could not reach GitHub"
    [[ "$url" == */tag/v* ]] ||
        die "there is no release yet; pass --version edge (Docker) or --binary PATH (native)"
    printf '%s\n' "${url##*/tag/v}"
}

resolve_version() {
    VERSION="${VERSION#v}"
    if [[ "$MODE" == native && -n "$BINARY" ]]; then
        VERSION=local
    elif [[ -z "$VERSION" || "$VERSION" == latest ]]; then
        VERSION=$(latest_version)
    fi
    [[ "$MODE" != native || "$VERSION" != edge ]] || die "there is no edge binary; use Docker or --binary"
}

git_ref() { if [[ "$VERSION" == edge ]]; then echo main; else echo "v$VERSION"; fi; }

# Keeps a copy of this script as the `botmother` command.
install_cli() {
    local tmp self="${BASH_SOURCE[0]:-}" url
    tmp=$(mktemp)
    if [[ -f "$self" && "${1:-}" != download ]]; then
        cp "$self" "$tmp"
    else
        url="$GITHUB/releases/download/v$VERSION/install.sh"
        [[ "$VERSION" == edge || "$VERSION" == local ]] && url="$RAW/main/deploy/install.sh"
        if ! curl -fsSL --retry 3 -o "$tmp" "$url"; then
            warn "could not download the botmother command from $url"
            rm -f "$tmp"
            return 0
        fi
    fi
    install -m 0755 "$tmp" "$CLI.new"
    mv -f "$CLI.new" "$CLI"
    rm -f "$tmp"
}

save_conf() {
    install -d -m 0700 "$CONF_DIR"
    (umask 077; printf 'MODE=%s\nVERSION=%s\nPROXY=%s\nDOMAIN=%s\n' \
        "$MODE" "$VERSION" "$PROXY" "$DOMAIN" >"$CONF")
}

# Sets MODE, PROXY and DOMAIN from an earlier install. Also knows the installs
# made before this script wrote install.conf.
load_conf() {
    INSTALLED=""
    if [[ -f "$CONF" ]]; then
        INSTALLED=$(get MODE "$CONF")
        PROXY=$(get PROXY "$CONF")
        DOMAIN=$(get DOMAIN "$CONF")
        CURRENT=$(get VERSION "$CONF")
    elif [[ -f "$ENV_FILE" ]]; then
        INSTALLED=native PROXY=none DOMAIN="" CURRENT=""
    fi
}

# ── first-install questions ────────────────────────────────

choose_mode() {
    if [[ -z "$MODE" ]]; then
        local default=native
        docker compose version >/dev/null 2>&1 && default=docker
        ask MODE "Install with docker or native (systemd)?" "$default"
    fi
    [[ "$MODE" == docker || "$MODE" == native ]] || die "mode must be docker or native"
}

# PROXY: caddy (we run it), external (the server has its own), none (localhost).
choose_address() {
    ask DOMAIN "Domain for HTTPS (empty: localhost only)"
    if [[ -z "$DOMAIN" ]]; then
        PROXY=none
        return
    fi
    [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || die "not a hostname: $DOMAIN"
    PROXY=caddy
    if port_busy 80 || port_busy 443; then
        PROXY=external
        warn "port 80 or 443 is taken; the panel will sit behind your own proxy"
    fi
}

choose_owner() {
    ask EMAIL "First owner's email" "${BOOTSTRAP_ADMIN_EMAIL:-}"
    [[ "$EMAIL" =~ ^[^[:space:]\'\"\\@]+@[^[:space:]\'\"\\@]+$ ]] || die "a valid --email is required"
    PASSWORD="${BOOTSTRAP_ADMIN_PASSWORD:-}"
    GENERATED=""
    if [[ -z "$PASSWORD" ]]; then
        PASSWORD=$(random_hex 12)
        GENERATED=1
    fi
    [[ ${#PASSWORD} -ge 8 && "$PASSWORD" != *[\'\"\\\$]* ]] ||
        die "the password needs 8 characters and no quotes, backslashes or \$"
}

# ── Docker ─────────────────────────────────────────────────

compose() { (cd "$DOCKER_DIR" && docker compose "$@"); }

docker_check() {
    command -v docker >/dev/null || die "Docker is not installed: https://docs.docker.com/engine/install/"
    docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is missing"
    docker info >/dev/null 2>&1 || die "the Docker daemon is not running"
}

# compose.yml and Caddyfile of the chosen version.
docker_files() {
    local name tmp
    install -d -m 0700 "$DOCKER_DIR"
    for name in compose.yml Caddyfile; do
        tmp=$(mktemp)
        if [[ -n "${BOTMOTHER_SRC_DIR:-}" ]]; then
            cp "$BOTMOTHER_SRC_DIR/$name" "$tmp"
        else
            fetch "$RAW/$(git_ref)/deploy/panel/$name" "$tmp"
        fi
        install -m 0644 "$tmp" "$DOCKER_DIR/$name"
        rm -f "$tmp"
    done
    if [[ "$PROXY" == caddy ]]; then
        rm -f "$DOCKER_DIR/compose.override.yml"
    else
        # No Caddy: the panel stays on loopback.
        cat >"$DOCKER_DIR/compose.override.yml" <<EOF
# Written by the installer; it is rewritten on every upgrade.
services:
  panel:
    environment:
      COOKIE_SECURE: "$([[ "$PROXY" == external ]] && echo true || echo false)"
  caddy:
    profiles: ["disabled"]
EOF
    fi
}

# The panel listens on the server itself, so its port has to be free. Keeps the
# port of an earlier install; else takes the first free one from 8090.
docker_port() {
    local env="$DOCKER_DIR/.env" port
    port=$(get PANEL_PORT "$env")
    if [[ -z "$port" ]]; then
        for port in $(seq "$LOCAL_PORT" $((LOCAL_PORT + 20))); do
            if ! port_busy "$port" || panel_uses "$port"; then break; fi
        done
        [[ "$port" == "$LOCAL_PORT" ]] || warn "port $LOCAL_PORT is taken; the panel uses $port"
        set_key PANEL_PORT "$port" "$env"
    fi
    LOCAL_PORT=$port
}

# Whether the running panel, of any version, is what listens on the port.
panel_uses() {
    local id env
    id=$(docker ps -q --filter label=com.docker.compose.project=botmother-panel \
        --filter label=com.docker.compose.service=panel) || return 1
    [[ -n "$id" ]] || return 1
    [[ "$(docker port "$id" 2>/dev/null)" == *":$1"* ]] && return 0
    env=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$id") || return 1
    grep -q "^HTTP_ADDR=127.0.0.1:$1\$" <<<"$env"
}

docker_start() {
    compose pull --quiet
    compose up -d --no-build --remove-orphans --wait --wait-timeout 180 || {
        compose logs --tail 30 panel
        die "the panel did not become healthy (logs above)"
    }
}

docker_install() {
    docker_check
    local env="$DOCKER_DIR/.env"
    if [[ -f "$env" ]]; then
        ok "$env exists — keeping it"
        DOMAIN=$(get PANEL_DOMAIN "$env")
        [[ "$DOMAIN" == localhost ]] && DOMAIN=""
        if [[ -z "$PROXY" ]]; then
            if [[ -n "$DOMAIN" ]]; then PROXY=caddy; else PROXY=none; fi
        fi
    else
        ! docker volume inspect botmother-panel_pgdata >/dev/null 2>&1 ||
            die "a BotMother database volume exists but $env does not. Copy the .env you used before to $env and run this again."
        choose_address
        choose_owner
        install -d -m 0700 "$DOCKER_DIR"
        (umask 077; cat >"$env") <<EOF
# Written by the installer. Every key is described in deploy/panel.
PANEL_DOMAIN=${DOMAIN:-localhost}
POSTGRES_PASSWORD=$(random_hex 24)
# Encrypts every stored bot secret. KEEP A COPY OFF THIS SERVER.
ENC_KEY_1=$(random_hex 16)
# Remove both lines after the first sign-in.
BOOTSTRAP_ADMIN_EMAIL=$EMAIL
BOOTSTRAP_ADMIN_PASSWORD=$PASSWORD
EOF
        ok "wrote $env"
        NEW_INSTALL=1
    fi
    set_key BOTMOTHER_TAG "$VERSION" "$env"
    docker_port
    chmod 0600 "$env"
    docker_files
    save_conf
    log "Starting the containers"
    docker_start
    ok "the panel is healthy"
}

# ── native ─────────────────────────────────────────────────

local_database() {
    log "PostgreSQL"
    command -v pg_ctlcluster >/dev/null || apt_install postgresql
    systemctl enable --now postgresql >/dev/null 2>&1 || true
    local i
    for i in $(seq 1 30); do
        runuser -u postgres -- psql -tAc 'SELECT 1' >/dev/null 2>&1 && break
        [[ $i -lt 30 ]] || die "PostgreSQL did not start"
        sleep 1
    done
    pg() { runuser -u postgres -- psql -v ON_ERROR_STOP=1 -tAq "$@"; }

    local pass role_sql=CREATE
    pass=$(random_hex 24)
    if [[ "$(pg -c "SELECT 1 FROM pg_database WHERE datname='botmother'")" == 1 ]]; then
        [[ "$(pg -d botmother -c "SELECT to_regclass('public.users') IS NULL")" == t ]] ||
            die "the botmother database has data but $ENV_FILE is gone. Restore that file (it holds ENC_KEY_1) and run this again."
    fi
    [[ "$(pg -c "SELECT 1 FROM pg_roles WHERE rolname='botmother'")" != 1 ]] || role_sql=ALTER
    # Through stdin, so the password does not show in the process list.
    echo "$role_sql ROLE botmother LOGIN PASSWORD '$pass'" | pg
    [[ "$(pg -c "SELECT 1 FROM pg_database WHERE datname='botmother'")" == 1 ]] ||
        pg -c "CREATE DATABASE botmother OWNER botmother"
    DATABASE_URL="postgres://botmother:$pass@127.0.0.1:5432/botmother?sslmode=disable"
    ok "database botmother is ready"
}

native_env() {
    if [[ -f "$ENV_FILE" ]]; then
        ok "$ENV_FILE exists — keeping it"
        return
    fi
    choose_address
    choose_owner
    ask DATABASE_URL "Postgres URL (empty: install Postgres here)"
    if [[ -z "$DATABASE_URL" ]]; then
        local_database
    fi
    [[ "$DATABASE_URL" == postgres://* || "$DATABASE_URL" == postgresql://* ]] ||
        die "the database URL must start with postgres://"
    install -d -m 0700 "$CONF_DIR"
    # systemd reads EnvironmentFile as root, so the service user needs no access.
    (umask 077; cat >"$ENV_FILE") <<EOF
# Written by the installer. See deploy/bare-metal/panel.env.example for every key.
HTTP_ADDR=127.0.0.1:$LOCAL_PORT
DATABASE_URL=$DATABASE_URL
REDIS_URL=redis://127.0.0.1:6379
# Encrypts every stored bot secret. KEEP A COPY OFF THIS SERVER.
ENC_KEY_1=$(random_hex 16)
# false only while the panel is reached on http://localhost.
COOKIE_SECURE=$([[ "$PROXY" == none ]] && echo false || echo true)
SESSION_TTL=24h
# Remove both lines after the first sign-in.
BOOTSTRAP_ADMIN_EMAIL=$EMAIL
BOOTSTRAP_ADMIN_PASSWORD='$PASSWORD'
EOF
    ok "wrote $ENV_FILE"
    save_conf
    NEW_INSTALL=1
}

native_binary() {
    log "Panel binary"
    local arch tmp name
    case "$(uname -m)" in
        x86_64)  arch=amd64 ;;
        aarch64) arch=arm64 ;;
        *)       die "unsupported processor: $(uname -m)" ;;
    esac
    tmp=$(mktemp -d)
    if [[ -n "$BINARY" ]]; then
        cp "$BINARY" "$tmp/panel"
    else
        name="botmother-panel-linux-$arch"
        fetch "$GITHUB/releases/download/v$VERSION/$name" "$tmp/$name"
        fetch "$GITHUB/releases/download/v$VERSION/SHA256SUMS" "$tmp/SHA256SUMS"
        (cd "$tmp" && grep " $name\$" SHA256SUMS | sha256sum -c --quiet -) ||
            die "the download does not match its checksum"
        mv "$tmp/$name" "$tmp/panel"
    fi
    chmod 0755 "$tmp/panel"
    # Fails now, not at service start, if it is built for another processor.
    "$tmp/panel" -h >/dev/null 2>&1 || die "this binary does not run on $(uname -m)"
    install -m 0755 "$tmp/panel" "$BIN.new"
    mv -f "$BIN.new" "$BIN"
    rm -rf "$tmp"
    ok "installed $BIN ($VERSION)"
}

native_unit() {
    cat >"$UNIT" <<'EOF'
# Written by the BotMother installer; edits are lost on the next upgrade.
[Unit]
Description=BotMother panel
Documentation=https://github.com/sadeqi-ah/BotMother/blob/main/deploy/README.md
After=network-online.target redis-server.service postgresql.service
Wants=network-online.target
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=simple
User=botmother
Group=botmother
EnvironmentFile=/etc/botmother/panel.env
ExecStart=/usr/local/bin/botmother-panel
Restart=always
RestartSec=5
TimeoutStopSec=20

StandardOutput=journal
StandardError=journal
SyslogIdentifier=botmother-panel

# The panel keeps all state in Postgres and Redis and never writes to disk,
# so the whole filesystem can be read-only for it.
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
ProtectClock=yes
RestrictSUIDSGID=yes
RestrictRealtime=yes
RestrictNamespaces=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
EOF
}

native_start() {
    systemctl daemon-reload
    systemctl enable botmother-panel >/dev/null 2>&1
    systemctl restart botmother-panel
    local addr i
    addr=$(get HTTP_ADDR "$ENV_FILE")
    for i in $(seq 1 30); do
        if HTTP_ADDR="$addr" "$BIN" -healthcheck >/dev/null 2>&1; then
            ok "the panel is healthy on $addr"
            return
        fi
        sleep 1
    done
    journalctl -u botmother-panel -n 30 --no-pager || true
    die "the panel did not become healthy within 30s (logs above)"
}

native_caddy() {
    [[ "$PROXY" == caddy ]] || return 0
    ! grep -qs "reverse_proxy 127.0.0.1:$LOCAL_PORT" /etc/caddy/Caddyfile || return 0
    log "Caddy"
    if command -v caddy >/dev/null || ! apt_install caddy; then
        PROXY=external
        warn "add the panel to your web server yourself (see below)"
    else
        cat >/etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode zstd gzip
	reverse_proxy 127.0.0.1:$LOCAL_PORT
}
EOF
        systemctl enable caddy >/dev/null 2>&1
        systemctl restart caddy
        ok "HTTPS for $DOMAIN"
    fi
    save_conf
}

native_install() {
    command -v systemctl >/dev/null || die "systemd is required"
    command -v curl >/dev/null || apt_install curl ca-certificates

    log "Redis"
    command -v redis-server >/dev/null || apt_install redis-server
    systemctl enable --now redis-server >/dev/null 2>&1 || true
    ok "redis-server is installed"

    log "Configuration"
    native_env
    if ! id "$SERVICE_USER" >/dev/null 2>&1; then
        useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$SERVICE_USER"
    fi
    native_binary
    save_conf
    log "Service"
    native_unit
    native_start
    native_caddy
}

# ── commands ───────────────────────────────────────────────

summary() {
    echo
    log "Done"
    case "$PROXY" in
        caddy)    echo "  Open https://$DOMAIN (its DNS must point at this server, ports 80 and 443 open)." ;;
        external) echo "  Point your web server for $DOMAIN at 127.0.0.1:$LOCAL_PORT. In Caddy:"
                  echo "    $DOMAIN { reverse_proxy 127.0.0.1:$LOCAL_PORT }" ;;
        *)        echo "  From your computer:  ssh -N -L $LOCAL_PORT:127.0.0.1:$LOCAL_PORT root@$(hostname -f 2>/dev/null || hostname)"
                  echo "  then open http://localhost:$LOCAL_PORT" ;;
    esac
    if [[ -n "$NEW_INSTALL" ]]; then
        echo
        echo "  Sign in as: $EMAIL"
        [[ -z "$GENERATED" ]] || echo "  Password:   $PASSWORD   (shown once; change it after signing in)"
        echo
        local file="$ENV_FILE"
        [[ "$MODE" == docker ]] && file="$DOCKER_DIR/.env"
        warn "copy ENC_KEY_1 from $file to a safe place: without it no stored bot secret can be read"
        warn "after the first sign-in, remove the BOOTSTRAP_ADMIN lines from that file"
    fi
    echo
    echo "  Later: sudo botmother upgrade | backup | status | logs"
}

cmd_install() {
    load_conf
    if [[ -n "$INSTALLED" ]]; then
        [[ -z "$MODE" || "$MODE" == "$INSTALLED" ]] ||
            die "already installed in $INSTALLED mode; uninstall first to switch"
        MODE=$INSTALLED
        # Only `upgrade` changes the version, because it backs up first.
        [[ -n "$CURRENT" ]] || die "an earlier install is here: use the upgrade command"
        if [[ -z "$VERSION" ]]; then
            [[ -n "$BINARY" || "$CURRENT" == local ]] || VERSION=$CURRENT
        elif [[ "${VERSION#v}" != "$CURRENT" ]]; then
            die "$CURRENT is installed: use the upgrade command to change the version"
        fi
        [[ -z "$OPT_DOMAIN" ]] || warn "already installed: --domain is ignored"
    else
        choose_mode
        # A compose setup copied by hand is kept, not asked about again.
        DOMAIN=$OPT_DOMAIN PROXY=""
        # A .env brought over from a manual setup names its own version.
        [[ -n "$VERSION" || "$MODE" != docker ]] || VERSION=$(get BOTMOTHER_TAG "$DOCKER_DIR/.env")
    fi
    resolve_version
    if [[ "$MODE" == docker ]]; then docker_install; else native_install; fi
    install_cli
    summary
}

require_installed() {
    load_conf
    [[ -n "$INSTALLED" ]] || die "BotMother is not installed here"
    MODE=$INSTALLED
}

cmd_backup() {
    require_installed
    local tmp out
    tmp=$(mktemp -d)
    out="$BACKUP_DIR/botmother-$(date +%Y%m%d-%H%M%S).tar.gz"
    if [[ "$MODE" == docker ]]; then
        compose exec -T postgres pg_dump -U botmother botmother >"$tmp/botmother.sql" || die "pg_dump failed"
        cp "$DOCKER_DIR/.env" "$tmp/env"
    else
        command -v pg_dump >/dev/null || die "pg_dump is missing: apt install postgresql-client, or upgrade with --no-backup"
        pg_dump "$(get DATABASE_URL "$ENV_FILE")" >"$tmp/botmother.sql" || die "pg_dump failed"
        cp "$ENV_FILE" "$tmp/env"
    fi
    install -d -m 0700 "$BACKUP_DIR"
    (umask 077; tar -czf "$out" -C "$tmp" botmother.sql env)
    rm -rf "$tmp"
    ok "saved $out"
    warn "it contains ENC_KEY_1; keep it private and copy it off this server"
}

cmd_upgrade() {
    require_installed
    [[ -n "$VERSION" || -n "$BINARY" || "$CURRENT" != edge ]] || VERSION=edge
    resolve_version
    if [[ -z "$NO_BACKUP" ]]; then
        log "Backup"
        cmd_backup
    fi
    log "Upgrading ${CURRENT:-?} → $VERSION"
    if [[ "$MODE" == docker ]]; then
        docker_check
        set_key BOTMOTHER_TAG "$VERSION" "$DOCKER_DIR/.env"
        docker_port
        chmod 0600 "$DOCKER_DIR/.env"
        docker_files
        docker_start
    else
        native_binary
        native_unit
        native_start
    fi
    save_conf
    install_cli download
    ok "now on $VERSION"
}

cmd_status() {
    require_installed
    echo "mode: $MODE   version: ${CURRENT:-unknown}   domain: ${DOMAIN:-localhost}"
    if [[ "$MODE" == docker ]]; then
        compose ps
    else
        systemctl --no-pager status botmother-panel || true
    fi
}

cmd_logs() {
    require_installed
    if [[ "$MODE" == docker ]]; then
        compose logs -f --tail 100 panel
    else
        journalctl -u botmother-panel -n 100 -f
    fi
}

cmd_uninstall() {
    require_installed
    local answer=""
    if [[ -z "$ASSUME_YES" ]]; then
        has_tty || die "pass --yes to uninstall without a terminal"
        if [[ -n "$PURGE" ]]; then
            read -rp "  This DELETES the database and ENC_KEY_1. Type 'delete': " answer </dev/tty
            [[ "$answer" == delete ]] || die "cancelled"
        else
            read -rp "  Remove the panel? Data is kept. [y/N]: " answer </dev/tty
            [[ "$answer" == [yY] ]] || die "cancelled"
        fi
    fi
    if [[ "$MODE" == docker ]]; then
        if [[ -n "$PURGE" ]]; then
            compose down --volumes
            rm -rf "$DOCKER_DIR" "$CONF_DIR"
        else
            compose down
        fi
    else
        systemctl disable --now botmother-panel >/dev/null 2>&1 || true
        rm -f "$UNIT" "$BIN"
        systemctl daemon-reload
        if [[ -n "$PURGE" ]]; then
            # Only a database on this server is dropped.
            if [[ "$(get DATABASE_URL "$ENV_FILE")" == *@127.0.0.1:* ]] && command -v psql >/dev/null; then
                runuser -u postgres -- psql -qc 'DROP DATABASE IF EXISTS botmother'
                runuser -u postgres -- psql -qc 'DROP ROLE IF EXISTS botmother'
            fi
            rm -rf "$CONF_DIR"
        fi
    fi
    if [[ -n "$PURGE" ]]; then
        rm -f "$CLI"
        ok "removed, with its data. Backups in $BACKUP_DIR are kept."
    else
        ok "removed. Data and settings are kept; install again to bring it back."
    fi
}

main() {
    local command=install
    MODE="" OPT_DOMAIN="" DOMAIN="" EMAIL="" VERSION="" BINARY="" PROXY="" CURRENT=""
    DATABASE_URL="${DATABASE_URL:-}"
    NO_BACKUP="" PURGE="" ASSUME_YES="" NEW_INSTALL="" GENERATED=""

    if [[ $# -gt 0 && "$1" != -* ]]; then
        command=$1
        shift
    fi
    while [[ $# -gt 0 ]]; do
        case "$1" in
            --mode|--domain|--email|--version|--database-url|--binary)
                [[ $# -ge 2 ]] || die "$1 needs a value"
                case "$1" in
                    --mode)         MODE=$2 ;;
                    --domain)       OPT_DOMAIN=$2 ;;
                    --email)        EMAIL=$2 ;;
                    --version)      VERSION=$2 ;;
                    --database-url) DATABASE_URL=$2 ;;
                    --binary)       BINARY=$2 ;;
                esac
                shift 2 ;;
            --no-backup) NO_BACKUP=1; shift ;;
            --purge)     PURGE=1; shift ;;
            --yes|-y)    ASSUME_YES=1; shift ;;
            --help|-h)   command=help; shift ;;
            *)           die "unknown option: $1" ;;
        esac
    done
    [[ "$command" != help ]] || { usage; return; }
    [[ $EUID -eq 0 ]] || die "run as root (sudo)"
    [[ -z "$BINARY" || -f "$BINARY" ]] || die "no such file: $BINARY"

    case "$command" in
        install|upgrade|backup|status|logs|uninstall) "cmd_$command" ;;
        *) usage >&2; die "unknown command: $command" ;;
    esac
}

# Everything is inside main so that a cut-off download runs nothing, and stdin is
# closed so that no child process can eat the rest of a piped script.
main "$@" </dev/null
