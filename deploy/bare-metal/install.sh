#!/usr/bin/env bash
# install.sh — install or upgrade the BotMother panel on a Debian/Ubuntu server
# without Docker: a static binary under systemd, Redis from apt, and Postgres
# wherever you already run it (see db-setup.sh).
#
#   1. On your laptop:   make panel-linux                 (LINUX_ARCH=arm64 for ARM)
#   2. Copy:             scp bin/botmother-panel-linux-amd64 deploy/bare-metal/* root@SERVER:/root/botmother/
#   3. On the server:    bash /root/botmother/install.sh /root/botmother/botmother-panel-linux-amd64
#
# Safe to re-run: an upgrade is the same three steps with a new binary. The
# env file is written once and never overwritten; the unit is always refreshed.
#
# First run asks for DATABASE_URL and the first admin. To run unattended, set
# DATABASE_URL, BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (and
# optionally PANEL_ADDR) in the environment instead.
set -euo pipefail

BIN_SRC="${1:-}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_USER=botmother
BIN_DST=/usr/local/bin/botmother-panel
ENV_DIR=/etc/botmother
ENV_FILE="$ENV_DIR/panel.env"
UNIT=/etc/systemd/system/botmother-panel.service
PANEL_ADDR="${PANEL_ADDR:-127.0.0.1:8090}"

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die()  { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root"
[[ -n "$BIN_SRC" && -f "$BIN_SRC" ]] || die "usage: $0 /path/to/botmother-panel-linux-<arch>"
[[ -f "$DIR/botmother-panel.service" ]] || die "botmother-panel.service must sit next to this script"
command -v systemctl >/dev/null || die "systemd is required"

# A binary for the wrong architecture fails later with a confusing exec error.
case "$(uname -m)" in
    x86_64)  want=x86-64 ;;
    aarch64) want=aarch64 ;;
    *)       want="" ;;
esac
if [[ -n "$want" ]] && command -v file >/dev/null && ! file -L "$BIN_SRC" | grep -qi "$want"; then
    die "$BIN_SRC is not built for $(uname -m); rebuild with LINUX_ARCH=$([[ $want == aarch64 ]] && echo arm64 || echo amd64)"
fi

# ── Redis ──────────────────────────────────────────────────
log "Redis"
if ! command -v redis-server >/dev/null; then
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq redis-server >/dev/null
    ok "installed redis-server"
else
    ok "redis-server already installed"
fi
# Debian's package binds to loopback by default; BotMother only uses it as a
# cache and rate-limit store, so nothing here needs persistence tuning.
systemctl enable --now redis-server >/dev/null 2>&1 || true
redis-cli -h 127.0.0.1 ping 2>/dev/null | grep -q PONG || die "redis is not answering on 127.0.0.1:6379"
ok "redis answers on 127.0.0.1:6379"

# ── user + binary ──────────────────────────────────────────
log "Service user and binary"
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
    useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$SERVICE_USER"
    ok "created user $SERVICE_USER"
else
    ok "user $SERVICE_USER exists"
fi
install -m 0755 -o root -g root "$BIN_SRC" "$BIN_DST.new"
mv -f "$BIN_DST.new" "$BIN_DST"
ok "installed $BIN_DST"

# ── env file (written once) ────────────────────────────────
log "Configuration"
install -d -m 0700 -o root -g root "$ENV_DIR"
if [[ -f "$ENV_FILE" ]]; then
    ok "$ENV_FILE exists — keeping it"
else
    if [[ -z "${DATABASE_URL:-}" ]]; then
        echo "  Postgres URL. Run db-setup.sh on the database server to get one."
        read -rp "  DATABASE_URL: " DATABASE_URL
    fi
    [[ "$DATABASE_URL" == postgres://* || "$DATABASE_URL" == postgresql://* ]] || die "DATABASE_URL must start with postgres://"
    if [[ -z "${BOOTSTRAP_ADMIN_EMAIL:-}" ]]; then
        read -rp "  First admin email: " BOOTSTRAP_ADMIN_EMAIL
    fi
    if [[ -z "${BOOTSTRAP_ADMIN_PASSWORD:-}" ]]; then
        read -rsp "  First admin password (min 8 chars): " BOOTSTRAP_ADMIN_PASSWORD; echo
    fi
    [[ ${#BOOTSTRAP_ADMIN_PASSWORD} -ge 8 ]] || die "password too short"
    # systemd's EnvironmentFile parser treats quotes and backslashes specially.
    [[ "$BOOTSTRAP_ADMIN_PASSWORD" != *[\'\"\\]* ]] || die "password must not contain quotes or backslashes"

    # 24 random bytes → exactly 32 base64 characters, the AES-256 key size.
    ENC_KEY=$(openssl rand -base64 24)
    [[ ${#ENC_KEY} -eq 32 ]] || die "could not generate a 32-byte key"

    # systemd reads EnvironmentFile as root, so the service user needs no access.
    (umask 077; cat >"$ENV_FILE") <<EOF
# Written by deploy/bare-metal/install.sh. See panel.env.example for every key.
HTTP_ADDR=$PANEL_ADDR
DATABASE_URL=$DATABASE_URL
REDIS_URL=redis://127.0.0.1:6379
# Encrypts every stored bot secret. KEEP A COPY OFF THIS SERVER.
ENC_KEY_1=$ENC_KEY
# Reached over an SSH tunnel on http://localhost. Set true behind TLS.
COOKIE_SECURE=false
SESSION_TTL=24h
# Remove both lines after the first sign-in.
BOOTSTRAP_ADMIN_EMAIL=$BOOTSTRAP_ADMIN_EMAIL
BOOTSTRAP_ADMIN_PASSWORD='$BOOTSTRAP_ADMIN_PASSWORD'
EOF
    chown root:root "$ENV_FILE"
    chmod 0600 "$ENV_FILE"
    ok "wrote $ENV_FILE"
    printf '  \033[33m!\033[0m back up ENC_KEY_1 from %s now — losing it locks every stored bot secret\n' "$ENV_FILE"
fi

# ── systemd ────────────────────────────────────────────────
log "systemd"
install -m 0644 "$DIR/botmother-panel.service" "$UNIT"
systemctl daemon-reload
systemctl enable botmother-panel >/dev/null 2>&1
systemctl restart botmother-panel
ok "botmother-panel (re)started"

# Wait for /healthz on the configured address (migrations run first).
addr=$(sed -n 's/^HTTP_ADDR=//p' "$ENV_FILE" | tail -1)
for _ in $(seq 1 30); do
    if HTTP_ADDR="$addr" "$BIN_DST" -healthcheck >/dev/null 2>&1; then
        ok "healthy on $addr"
        port=${addr##*:}
        cat <<EOF

Done. From your laptop:
  ssh -N -L $port:127.0.0.1:$port root@$(hostname -f 2>/dev/null || hostname)
then open http://localhost:$port

Logs: journalctl -u botmother-panel -f
EOF
        exit 0
    fi
    sleep 1
done
journalctl -u botmother-panel -n 30 --no-pager || true
die "panel did not become healthy within 30s (logs above)"
