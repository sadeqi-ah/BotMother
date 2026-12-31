/** Code that is shown in more than one place. */
export const installScript =
  "https://github.com/sadeqi-ah/BotMother/releases/latest/download/install.sh"

export const cloneAndStart = `git clone https://github.com/sadeqi-ah/BotMother.git
cd BotMother
docker compose up -d --build`

export const newBot = `bot, err := botsdk.New(botsdk.Options{
    BotID:    os.Getenv("BOTMOTHER_BOT_ID"),
    Secret:   []byte(os.Getenv("BOTMOTHER_SECRET")),
    Schema:   schema, // your schema.json
    PanelURL: os.Getenv("BOTMOTHER_PANEL_URL"),
})

http.ListenAndServe(":8082", bot.Handler())`

export const pythonSign = `import hashlib, hmac

def sign(secret, method, path, ts, body=b""):
    digest = hashlib.sha256(body).hexdigest()
    msg = f"{method}\\n{path}\\n{ts}\\n{digest}"
    mac = hmac.new(secret, msg.encode(), hashlib.sha256)
    return "sha256=" + mac.hexdigest()`
