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
