# Deploying BotMother

The panel and each bot are separate deployments. They can share a server or
sit on different servers, in different countries, behind different
providers. The only requirement is that each side can reach the other over
HTTP(S):

```
             signed requests (list, detail, actions, writes, schema)
   panel  ───────────────────────────────────────────────────────▶  bot
 (deploy/panel)  ◀───────────────────────────────────────────────  (deploy/shopbot)
             signed events, heartbeats, config pull
```

Every call in both directions is HMAC-signed with the bot's secret, so a
bot never needs a database connection, a VPN to the panel's network, or any
other shared infrastructure.

| Directory | Runs | Where |
|---|---|---|
| `deploy/panel` | panel + Postgres + Redis + Caddy (TLS) | one server |
| `deploy/shopbot` | the shop bot (+ Caddy for TLS, optional) | any server, one per bot |
| `deploy/bare-metal` | the panel as a systemd service, no Docker | a server that already runs a bot |
| `docker-compose.yml` (repo root) | everything together over plain HTTP | your laptop, for trying it out |

## Images

CI publishes images to GHCR (`.github/workflows/images.yml`), so servers
pull them and don't need the source:

- `ghcr.io/sadeqi-ah/botmother-panel`
- `ghcr.io/sadeqi-ah/botmother-shopbot`

Tags: `edge` and `sha-<commit>` from `main`; `X.Y.Z`, `X.Y` and `latest` from
a `vX.Y.Z` git tag. The compose files default to `latest`, so until the first
release is tagged set `BOTMOTHER_TAG=edge`. Pin an exact version in production.
The packages are private until you make them public on GitHub. Otherwise
run `docker login ghcr.io` on each server.

To build on the server instead, clone the repo and run
`docker compose up -d --build` from the same directory.

The images are distroless and run as a non-root user. `HEALTHCHECK` runs the
binary itself (`-healthcheck`), because there is no shell or curl inside.

## 1. Panel server

DNS: point `PANEL_DOMAIN` (e.g. `panel.example.com`) at the server. Ports 80
and 443 must be open: Caddy uses them to get and renew the certificate.

```bash
cd deploy/panel
cp .env.example .env
$EDITOR .env    # PANEL_DOMAIN, POSTGRES_PASSWORD, ENC_KEY_1, BOOTSTRAP_ADMIN_*
docker compose up -d
```

- `ENC_KEY_1` encrypts the bot secrets at rest and must be exactly 32 bytes
  (`openssl rand -hex 16`). Back it up: without it, every bot has to be
  re-connected.
- The bootstrap admin is created only while the database has no users. After
  the first login, change the password in the UI and remove both lines.
- Back up the `pgdata` volume. Redis holds only caches and sessions.

## 2. Each bot server

1. In the panel, use **Connect bot**. Set the base URL to the address the
   panel will use for this bot, e.g. `https://shop-bot.example.com`. Copy the
   bot id and the secret; the secret is shown only once.
2. On the bot's server:

   ```bash
   cd deploy/shopbot
   cp .env.example .env
   $EDITOR .env    # SHOPBOT_BOT_ID, SHOPBOT_SECRET, SHOPBOT_PANEL_URL, BOT_DOMAIN
   docker compose up -d
   ```

3. Back in the panel: **Fetch schema → Dry run → Activate**.

### Public or private network

- **Public (default, `COMPOSE_PROFILES=tls`):** Caddy serves `BOT_DOMAIN`
  with its own certificate. Use this when the two servers talk over the
  internet.
- **Private network:** when the servers share a VPN or VPC, drop the `tls`
  profile. Publish the bot on its private address (`BOT_BIND`, `BOT_PORT`)
  and use `http://<private-ip>:8082` as the base URL. Requests are still
  signed, but without TLS the row data travels unencrypted, so use this only
  on a network you trust.

`BOT_BIND` defaults to `127.0.0.1`, so a bot is never exposed by accident.

### Moving a bot to another server

The bot's identity is its id and secret, not its address.

1. Stop the bot. Copy its data volume (`shopdata`: orders, catalog and the
   config cache) and its `.env` to the new server.
2. Start it there. If the address changes, set `BOT_DOMAIN` and
   `SHOPBOT_BASE_URL` to the new one first.
3. Point the panel at it. Either move the DNS of the old hostname, or open
   **Settings → Connection** and enter the new base URL. The panel switches
   only after the bot answers a signed `/health` at the new address, so a
   typo, or a server that doesn't hold this bot's secret, is refused and the
   old address stays in place.

A hostname per bot (rather than a raw IP) still makes moves the simplest:
they then only touch DNS.

## Without Docker (bare metal)

For a server where Docker is not wanted, typically one that already runs a
bot under systemd, `deploy/bare-metal` installs the panel as a single static
binary. Redis comes from apt; Postgres is any server you already run, 13 or
newer.

1. **Database.** On the Postgres server (copy `db-setup.sh` there first):

   ```bash
   bash db-setup.sh APP_SERVER_IP        # or 127.0.0.1 if Postgres is local
   ```

   It creates a `botmother` role and database, allows only the app server over
   SSL, and prints the `DATABASE_URL`. Other databases on that server are not
   touched.

2. **Binary.** On your laptop (`LINUX_ARCH=arm64` for an ARM server):

   ```bash
   make panel-linux
   scp bin/botmother-panel-linux-amd64 deploy/bare-metal/* root@SERVER:/root/botmother/
   ```

3. **Install.** On the app server:

   ```bash
   bash /root/botmother/install.sh /root/botmother/botmother-panel-linux-amd64
   ```

   It installs Redis, a `botmother` system user, `/usr/local/bin/botmother-panel`,
   `/etc/botmother/panel.env` (asks for `DATABASE_URL` and the first admin,
   generates `ENC_KEY_1`) and the hardened `botmother-panel.service`, then waits
   for `/healthz`. **Copy `ENC_KEY_1` somewhere off the server**: it encrypts
   every stored bot secret.

The panel listens on `127.0.0.1:8090`, so nothing is exposed. Open it through
an SSH tunnel (`ssh -N -L 8090:127.0.0.1:8090 root@SERVER`, then
`http://localhost:8090`). For a public hostname, put it behind the server's
existing reverse proxy, for example `botmother.example.com { reverse_proxy
127.0.0.1:8090 }` in Caddy, and set `COOKIE_SECURE=true` in the env file.

A bot on the same server is connected with loopback addresses on both sides:
base URL `http://127.0.0.1:<bot port>` in the panel, and panel URL
`http://127.0.0.1:8090` in the bot's own settings. Neither side then needs a
public route.

To upgrade, run steps 2 and 3 again with the new binary. The env file is
kept; migrations run on start.

## Upgrading

Upgrade the panel first, then the bots. When a bot's new version changes its
schema, open the bot in the panel and use **Settings → Schema → Update schema**.
It fetches the schema, tests every table against the bot and activates it. If
any check fails, the current schema stays in use. Do not remove and re-connect
the bot: that issues a new id and secret.

## Trying it locally

```bash
docker compose up -d --build          # panel on http://localhost:8080
```

Connect a bot with base URL `http://shopbot:8082`, put the issued id and
secret in `./.env`, then run:

```bash
docker compose --profile shop up -d --build
```

Behind an HTTP proxy, pass it to the build, for example
`--build-arg HTTPS_PROXY=http://host.docker.internal:6060`. Proxy build-args
are not kept in the image.
