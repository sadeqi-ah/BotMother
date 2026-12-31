#!/usr/bin/env bash
# db-setup.sh — create the BotMother database on an existing PostgreSQL server
# (13 or newer) and print the DATABASE_URL for
# `install.sh --database-url`.
#
#   Separate DB server:  bash db-setup.sh APP_SERVER_IP [DB_HOST]
#   Same server:         bash db-setup.sh 127.0.0.1
#
# A separate server gets one pg_hba line: SSL + scram-sha-256, only from the
# app server's IP, only to this database. It does not touch any other
# database on the server (an existing bot's DB keeps its own rules).
# Safe to re-run: an existing role keeps its password.
set -euo pipefail

APP_IP="${1:-}"
DB_HOST="${2:-}"
DB_NAME=botmother
DB_USER=botmother

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root"
[[ -n "$APP_IP" ]] || die "usage: $0 APP_SERVER_IP [DB_HOST]   (127.0.0.1 when Postgres is on the app server)"
command -v psql >/dev/null || die "PostgreSQL is not installed here (apt install postgresql)"
psql_su() { sudo -u postgres psql -v ON_ERROR_STOP=1 -tAq "$@"; }

local_db=false
[[ "$APP_IP" == 127.0.0.1 || "$APP_IP" == localhost ]] && local_db=true
if [[ -z "$DB_HOST" ]]; then
    if $local_db; then DB_HOST=127.0.0.1; else DB_HOST=$(hostname -I | awk '{print $1}'); fi
fi

log "Role and database"
PASS=""
if [[ "$(psql_su -c "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'")" == 1 ]]; then
    ok "role $DB_USER exists — keeping its password"
else
    # Hex, so the password needs no escaping inside a URL.
    PASS=$(openssl rand -hex 24)
    psql_su -c "CREATE ROLE $DB_USER LOGIN PASSWORD '$PASS'"
    ok "created role $DB_USER"
fi
if [[ "$(psql_su -c "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'")" == 1 ]]; then
    ok "database $DB_NAME exists"
else
    psql_su -c "CREATE DATABASE $DB_NAME OWNER $DB_USER"
    ok "created database $DB_NAME"
fi

SSLMODE=disable
if ! $local_db; then
    log "Remote access from $APP_IP"
    [[ "$(psql_su -c "SHOW ssl")" == on ]] || die "ssl is off on this server; enable it before allowing remote access"
    HBA=$(psql_su -c "SHOW hba_file")
    LINE="hostssl $DB_NAME $DB_USER $APP_IP/32 scram-sha-256"
    if grep -qxF "$LINE" "$HBA"; then
        ok "pg_hba already allows $APP_IP"
    else
        printf '# botmother panel (deploy/bare-metal/db-setup.sh)\n%s\n' "$LINE" >>"$HBA"
        ok "pg_hba: allowed $APP_IP (SSL + scram-sha-256)"
    fi
    listen=$(psql_su -c "SHOW listen_addresses")
    [[ "$listen" == "*" || "$listen" == *"$DB_HOST"* ]] ||
        printf '  \033[33m!\033[0m listen_addresses is %s; the app server cannot connect until it includes %s\n' "$listen" "$DB_HOST"
    psql_su -c "SELECT pg_reload_conf()" >/dev/null
    ok "reloaded config"
    SSLMODE=require
fi

echo
if [[ -n "$PASS" ]]; then
    echo "DATABASE_URL=postgres://$DB_USER:$PASS@$DB_HOST:5432/$DB_NAME?sslmode=$SSLMODE"
    echo "(shown once — pass it to install.sh as --database-url)"
else
    echo "DATABASE_URL=postgres://$DB_USER:<existing password>@$DB_HOST:5432/$DB_NAME?sslmode=$SSLMODE"
fi
