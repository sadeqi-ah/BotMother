# BotMother

[![CI](https://github.com/sadeqi-ah/BotMother/actions/workflows/ci.yml/badge.svg)](https://github.com/sadeqi-ah/BotMother/actions/workflows/ci.yml)

A self-hosted admin panel for your Telegram bots.

Each bot serves one JSON document that describes itself. BotMother reads it and
builds the tables, forms, actions and charts. One panel holds all your bots, and
they keep running on your own servers.

**[Website](https://sadeqi-ah.github.io/BotMother/)** ·
**[Install](https://sadeqi-ah.github.io/BotMother/docs/install/)** ·
**[Connect your bot](https://sadeqi-ah.github.io/BotMother/docs/connect/)** ·
**[Schema document](https://sadeqi-ah.github.io/BotMother/docs/schema/)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/site-dark.png" />
  <img alt="The BotMother website: a bot's JSON document beside the panel page drawn from it" src=".github/assets/site-light.png" />
</picture>

## What you get

Every part of the panel comes from a key in the bot's document. Leave a key out
and that page does not appear.

- **Tables** with filters, sorting, paging and links between them.
- **Actions and forms** drawn from an input schema, with a confirm step.
- **Settings** that operators change in the panel and the bot picks up without a
  restart.
- **Events and nodes**: a timeline of what happened, and which of the bot's
  servers are alive.
- **Charts** that the bot computes and the panel draws.
- **Chat** to answer the people who write to the bot.
- **Alerts** in a Telegram chat when a bot or a node stops answering.

## Try it

You need Docker.

```bash
git clone https://github.com/sadeqi-ah/BotMother.git
cd BotMother
docker compose up -d --build
```

Open <http://localhost:8080> and sign in as `admin@botmother.local` with the
password `changeme`. These defaults are for your laptop only.

The repository includes a finished shop bot with demo customers.
[Connect it](https://sadeqi-ah.github.io/BotMother/docs/shop-bot/) to see a full
panel before you write any code. To put the panel on a Debian or
Ubuntu server, with or without Docker:

```bash
curl -fsSL https://github.com/sadeqi-ah/BotMother/releases/latest/download/install.sh | sudo bash
```

[deploy/README.md](deploy/README.md) explains what it does.

## Connect your bot

The bot needs a small HTTP server beside its Telegram code. In Go, the SDK does
the bot's side of the contract:

```bash
go get github.com/sadeqi-ah/botmother/pkg/botsdk
```

```go
bot, err := botsdk.New(botsdk.Options{
    BotID:    os.Getenv("BOTMOTHER_BOT_ID"),
    Secret:   []byte(os.Getenv("BOTMOTHER_SECRET")),
    Schema:   schema, // your schema.json
    PanelURL: os.Getenv("BOTMOTHER_PANEL_URL"),
})
if err != nil {
    log.Fatal(err)
}

http.ListenAndServe(":8082", bot.Handler())
```

Any other language works too: the contract is JSON over HTTP, and each request
is [signed with HMAC-SHA256](https://sadeqi-ah.github.io/BotMother/docs/signing/).

## How it works

```
          reads, actions, forms
 panel  ─────────────────────────▶  bot
        ◀─────────────────────────
          events, heartbeats, settings
```

The panel and the bots are separate deployments that only need to reach each
other over HTTP. Each bot keeps its own database and Telegram token. The panel
asks for rows when someone opens a page, and only caches them for a short time.

## Repository

| Path | What it is |
|---|---|
| `panel` | The panel's server, in Go with PostgreSQL and Redis |
| `web/apps/web` | The panel's interface, in React |
| `web/apps/site` | The website and docs |
| `pkg/botsdk` | The Go SDK for bots |
| `shopbot` | A complete example bot |
| `deploy` | Docker Compose and systemd setups for servers |

## Development

You need Go 1.26, Node 22, pnpm and Docker.

```bash
cp .env.example .env
make dev-deps    # PostgreSQL and Redis
make web-build   # the interface, embedded into the panel
make dev         # the panel on http://localhost:8080
```

`make help` lists the other targets. Run `make test` and `pnpm -C web test`
before you open a pull request.

## License

BotMother is licensed under the [GNU AGPL v3.0](LICENSE). If you change it and
let other people use it over a network, you must offer them your source code.

The packages that you import into your own bot, [`pkg/botsdk`](pkg/botsdk/LICENSE)
and [`pkg/hmackit`](pkg/hmackit/LICENSE), are under the MIT license instead. Your
bot can stay private and use any license you like.
