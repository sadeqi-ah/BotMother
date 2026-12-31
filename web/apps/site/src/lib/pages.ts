export const REPO_URL = "https://github.com/sadeqi-ah/BotMother"

export type DocSection = { id: string; title: string }

export const docGroups = ["Start", "Build", "Run", "Reference"] as const

export type DocPage = {
  path: string
  title: string
  description: string
  group: (typeof docGroups)[number]
  /** In the order they are on the page. Also the search index. */
  sections: DocSection[]
}

/**
 * Every docs page, in reading order. The sidebar, the contents, search, the
 * previous and next links and the prerendered files all come from this list.
 */
export const docPages: DocPage[] = [
  {
    path: "/docs/install",
    title: "Install",
    description:
      "Run the panel on your laptop to try it. When you like it, put it on a server.",
    group: "Start",
    sections: [
      { id: "pick-a-way", title: "Pick a way" },
      { id: "on-your-laptop", title: "On your laptop" },
      { id: "on-a-server", title: "On a server" },
      { id: "without-docker", title: "Without Docker" },
      { id: "sign-in", title: "Sign in" },
    ],
  },
  {
    path: "/docs/shop-bot",
    title: "Try the shop bot",
    description:
      "The repository includes a finished bot with demo customers. Connect it to see a full panel before you write any code.",
    group: "Start",
    sections: [
      { id: "register", title: "1. Register it" },
      { id: "start", title: "2. Start it" },
      { id: "activate", title: "3. Activate" },
      { id: "what-you-get", title: "What you get" },
    ],
  },
  {
    path: "/docs/connect",
    title: "Connect your bot",
    description:
      "Your bot needs a small HTTP server beside its Telegram code. Seven steps take it from nothing to a working panel.",
    group: "Start",
    sections: [
      { id: "register", title: "1. Register it" },
      { id: "document", title: "2. Write the document" },
      { id: "rows", title: "3. Return rows" },
      { id: "actions", title: "4. Accept actions" },
      { id: "events", title: "5. Send events" },
      { id: "settings", title: "6. Read settings" },
      { id: "activate", title: "7. Activate" },
      { id: "without-the-sdk", title: "Without the Go SDK" },
      { id: "problems", title: "If something is wrong" },
    ],
  },
  {
    path: "/docs/schema",
    title: "Schema document",
    description:
      "The JSON your bot serves at GET /schema. The panel is drawn from it, and nothing about your bot is written into the panel.",
    group: "Build",
    sections: [
      { id: "top-level", title: "Top level" },
      { id: "resource", title: "A resource" },
      { id: "renderers", title: "Renderers" },
      { id: "filters", title: "Filters" },
      { id: "actions", title: "Actions and forms" },
      { id: "optional", title: "Optional parts" },
      { id: "profile", title: "Profile card" },
      { id: "audience", title: "Audiences" },
      { id: "validation", title: "Validation" },
    ],
  },
  {
    path: "/docs/rows",
    title: "Rows and paging",
    description:
      "The panel asks for one page of rows at a time. Your bot does the filtering, sorting and paging.",
    group: "Build",
    sections: [
      { id: "request", title: "What the panel asks" },
      { id: "cursor", title: "The cursor" },
      { id: "filters", title: "Filter types" },
      { id: "sorting", title: "Sorting" },
      { id: "detail", title: "One row" },
      { id: "related", title: "Links between tables" },
      { id: "limits", title: "Caching and limits" },
    ],
  },
  {
    path: "/docs/actions",
    title: "Actions and forms",
    description:
      "Buttons, forms and what your bot has to answer when someone uses them.",
    group: "Build",
    sections: [
      { id: "buttons", title: "Three kinds of button" },
      { id: "fields", title: "Form fields" },
      { id: "choices", title: "Choices from another table" },
      { id: "create-edit", title: "Create and edit" },
      { id: "answers", title: "What to answer" },
      { id: "repeats", title: "Repeated requests" },
    ],
  },
  {
    path: "/docs/settings",
    title: "Settings",
    description:
      "Declare a form in the document. Operators fill it in, and your bot picks up the values without a restart.",
    group: "Build",
    sections: [
      { id: "declare", title: "Declare the form" },
      { id: "read", title: "Read the values" },
      { id: "offline", title: "When the panel is away" },
      { id: "secrets", title: "Secrets" },
      { id: "without-the-sdk", title: "Without the Go SDK" },
    ],
  },
  {
    path: "/docs/events",
    title: "Events and nodes",
    description:
      "Your bot reports what happened and which of its servers are alive.",
    group: "Build",
    sections: [
      { id: "declare", title: "Declare the types" },
      { id: "send", title: "Send events" },
      { id: "payload", title: "The payload" },
      { id: "limits", title: "Limits" },
      { id: "nodes", title: "Nodes" },
      { id: "retire", title: "Stop a node on purpose" },
    ],
  },
  {
    path: "/docs/charts",
    title: "Charts",
    description:
      "Numbers and charts on the overview. Your bot computes every value.",
    group: "Build",
    sections: [
      { id: "cards", title: "Dashboard cards" },
      { id: "declare", title: "Declare a chart" },
      { id: "daily", title: "Daily charts" },
      { id: "category", title: "Category charts" },
    ],
  },
  {
    path: "/docs/chat",
    title: "Chat",
    description:
      "Read and answer the private conversations of your bot in the panel. The messages stay with the bot.",
    group: "Build",
    sections: [
      { id: "declare", title: "Turn it on" },
      { id: "store", title: "With the Go SDK" },
      { id: "endpoints", title: "Endpoints" },
      { id: "conversation", title: "A conversation" },
      { id: "message", title: "A message" },
      { id: "files", title: "Files" },
      { id: "privacy", title: "Who sees what" },
    ],
  },
  {
    path: "/docs/signing",
    title: "Request signing",
    description:
      "Every request between the panel and a bot is signed with the bot’s secret, in both directions.",
    group: "Build",
    sections: [
      { id: "message", title: "What is signed" },
      { id: "headers", title: "Headers" },
      { id: "send", title: "Sign a request" },
      { id: "check", title: "Check a request" },
      { id: "test", title: "Test your code" },
      { id: "refusals", title: "When a request is refused" },
      { id: "rotate", title: "Change the secret" },
    ],
  },
  {
    path: "/docs/upgrade",
    title: "Upgrade",
    description: "Upgrade the panel first, then the bots.",
    group: "Run",
    sections: [
      { id: "backup", title: "1. Back up" },
      { id: "panel", title: "2. Upgrade the panel" },
      { id: "bots", title: "3. Upgrade a bot" },
      { id: "schema", title: "4. Update its schema" },
    ],
  },
  {
    path: "/docs/move-bot",
    title: "Move a bot",
    description:
      "A bot is known by its id and secret, not by its address. You can move it and keep its history.",
    group: "Run",
    sections: [
      { id: "copy", title: "1. Copy it" },
      { id: "start", title: "2. Start it" },
      { id: "switch", title: "3. Tell the panel" },
      { id: "refused", title: "If the new address is refused" },
    ],
  },
  {
    path: "/docs/alerts",
    title: "Alerts",
    description:
      "The panel can write to a Telegram chat when a bot or a node stops answering.",
    group: "Run",
    sections: [
      { id: "set-up", title: "Set it up" },
      { id: "what", title: "What it tells you" },
      { id: "report", title: "Report a problem yourself" },
      { id: "health", title: "How health is decided" },
    ],
  },
  {
    path: "/docs/renderers",
    title: "Renderers",
    description:
      "A renderer decides how a value looks. The same names work in columns, dashboard cards and profile cards.",
    group: "Reference",
    sections: [
      { id: "words", title: "Words" },
      { id: "numbers", title: "Numbers" },
      { id: "times", title: "Times" },
      { id: "people", title: "People and links" },
      { id: "empty", title: "Empty and unknown values" },
    ],
  },
  {
    path: "/docs/endpoints",
    title: "Endpoints",
    description: "Every HTTP request that the panel and a bot send each other.",
    group: "Reference",
    sections: [
      { id: "bot", title: "Your bot answers" },
      { id: "declared", title: "Paths you declare" },
      { id: "panel", title: "Your bot calls" },
      { id: "config", title: "GET config" },
      { id: "events", title: "POST events" },
      { id: "heartbeat", title: "POST heartbeat" },
      { id: "errors", title: "Errors" },
      { id: "timeouts", title: "Timeouts" },
    ],
  },
  {
    path: "/docs/go-sdk",
    title: "Go SDK",
    description:
      "The package botsdk does the bot’s side of the contract. You write only your own handlers.",
    group: "Reference",
    sections: [
      { id: "install", title: "Install" },
      { id: "options", title: "Options" },
      { id: "handlers", title: "Handlers" },
      { id: "answers", title: "Answers and paging" },
      { id: "panel", title: "Calls to the panel" },
      { id: "settings", title: "Settings" },
      { id: "chat", title: "Chat" },
    ],
  },
]

export const home = {
  path: "/",
  title: "BotMother: an admin panel for your Telegram bots",
  description:
    "Each Telegram bot serves one JSON document. BotMother reads it and builds the tables, forms, actions and charts. One panel holds all your bots.",
}

/** Static hosts add a slash at the end. */
export const cleanPath = (path: string) => path.replace(/(.)\/+$/, "$1")

export const findPage = (path: string) =>
  docPages.find((page) => page.path === cleanPath(path))

export function getMeta(path: string) {
  const page = findPage(path)
  if (page)
    return { title: `${page.title} · BotMother`, description: page.description }
  if (cleanPath(path) === home.path) return home
  return { title: "Page not found · BotMother", description: home.description }
}

export const footerGroups = [
  {
    title: "Start",
    links: [
      { title: "Install", to: "/docs/install" },
      { title: "Connect your bot", to: "/docs/connect" },
      { title: "Try the shop bot", to: "/docs/shop-bot" },
      { title: "Upgrade", to: "/docs/upgrade" },
    ],
  },
  {
    title: "Build",
    links: [
      { title: "Schema document", to: "/docs/schema" },
      { title: "Actions and forms", to: "/docs/actions" },
      { title: "Events and nodes", to: "/docs/events" },
      { title: "Request signing", to: "/docs/signing" },
    ],
  },
  {
    title: "Reference",
    links: [
      { title: "Renderers", to: "/docs/renderers" },
      { title: "Endpoints", to: "/docs/endpoints" },
      { title: "Go SDK", to: "/docs/go-sdk" },
    ],
  },
]
