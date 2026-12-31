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
| `deploy/install.sh` | the installer of the panel, with or without Docker | the panel server |
| `docker-compose.yml` (repo root) | everything together over plain HTTP | your laptop, for trying it out |

## Images

CI publishes images to GHCR (`.github/workflows/images.yml`), so servers
pull them and don't need the source:

- `ghcr.io/sadeqi-ah/botmother-panel`
- `ghcr.io/sadeqi-ah/botmother-shopbot`

Tags: `edge` and `sha-<commit>` from `main`; `X.Y.Z`, `X.Y` and `latest` from
a `vX.Y.Z` git tag. The compose files default to `latest`, so until the first
release is tagged set `BOTMOTHER_TAG=edge`. Pin an exact version in production.
The packages are public, so no `docker login` is needed.

To build on the server instead, clone the repo and run
`docker compose up -d --build` from the same directory.

The images are distroless and run as a non-root user. `HEALTHCHECK` runs the
binary itself (`-healthcheck`), because there is no shell or curl inside.

## 1. Panel server

On a Debian or Ubuntu server:

```bash
curl -fsSL https://github.com/sadeqi-ah/BotMother/releases/latest/download/install.sh | sudo bash
```

It asks three things: Docker or not, a domain, and the first owner's email.
It generates every key and password, starts the panel and waits until it is
healthy. To run it unattended, pass the answers:

```bash
curl -fsSL https://github.com/sadeqi-ah/BotMother/releases/latest/download/install.sh |
    sudo bash -s -- --yes --mode docker --domain panel.example.com --email you@example.com
```

- **With Docker** it writes `compose.yml` and `.env` to `/opt/botmother` and
  runs panel, Postgres, Redis and Caddy. No clone is needed. Docker has to be
  installed already. The panel uses the network of the server, so it reaches a
  bot on `127.0.0.1`. It listens on `127.0.0.1:8090`, or on the next free port;
  `PANEL_PORT` in `.env` changes it.
- **Without Docker** it installs Redis and Postgres from apt and the panel as
  the systemd service `botmother-panel`, configured in
  `/etc/botmother/panel.env`.
- **Domain:** point its DNS at the server first and open ports 80 and 443;
  Caddy gets the certificate. If those ports are taken, the panel listens on
  `127.0.0.1:8090` for your own reverse proxy.
- **No domain:** nothing is public. Use the SSH tunnel the installer prints.
- **Copy `ENC_KEY_1` off the server.** It encrypts every stored bot secret;
  without it every bot has to be connected again.
- After the first sign-in, change the password and remove the two
  `BOOTSTRAP_ADMIN` lines from the env file.

### A Postgres server of your own

Without Docker, the installer can use an existing Postgres (13 or newer). On
that server, `deploy/bare-metal/db-setup.sh APP_SERVER_IP` creates the role and
database, allows only the app server over SSL and prints the URL. Pass it as
`--database-url`, or paste it when asked.

### Afterwards

```bash
sudo botmother status
sudo botmother logs
sudo botmother backup        # database and settings, in /var/backups/botmother
sudo botmother upgrade       # backs up first
sudo botmother uninstall     # keeps the data; --purge deletes it
```

### Coming from the manual setup

- **Docker (`deploy/panel`):** copy its `.env` to `/opt/botmother/.env`, then
  run the installer. It keeps the same volumes.
- **systemd:** run the installer with `upgrade`
  (`... | sudo bash -s -- upgrade`). It keeps `/etc/botmother/panel.env`. If
  `pg_dump` is not on the server, back up yourself and add `--no-backup`.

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
   typo, or a bot that holds another secret, is refused and the old address
   stays in place.

A hostname per bot (rather than a raw IP) still makes moves the simplest:
they then only touch DNS.

## A bot on the same server

Connect it with loopback addresses on both sides: base URL
`http://127.0.0.1:<bot port>` in the panel, and panel URL
`http://127.0.0.1:8090` in the bot's own settings. Neither side then needs a
public route. It is the same with and without Docker; a panel in Docker needs
version 0.1.1 or later for it (`sudo botmother upgrade`).

A bot that runs in Docker itself has to publish its port on the server, for
example `127.0.0.1:8082:8082`. Inside its container `127.0.0.1` is the
container, so give it the panel's domain as the panel URL. If the panel has no
domain, run the bot with `network_mode: host` and use `http://127.0.0.1:8090`.

## Upgrading

Upgrade the panel first (`sudo botmother upgrade`), then the bots. When a bot's new version changes its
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
