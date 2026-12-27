// A small shopping list. Items live in one file, so they outlast the process.
const fs = require("node:fs")
const http = require("node:http")

const file = "items.json"
const page = fs.readFileSync("page.html")
const first = [
  { id: 1, title: "Milk", done: false },
  { id: 2, title: "Bread", done: true },
  { id: 3, title: "Eggs", done: false },
]
let items = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : first

const save = () => fs.writeFileSync(file, JSON.stringify(items))
const shown = (show) => items.filter((item) => show === "all" || item.done === (show === "done"))

async function handle(request, response) {
  const url = new URL(request.url, "http://localhost")
  const reply = (status, value) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value))
  if (request.method === "GET" && url.pathname === "/") return response.writeHead(200, { "content-type": "text/html" }).end(page)
  if (request.method === "GET" && url.pathname === "/items") return reply(200, shown(url.searchParams.get("show") ?? "all"))

  if (request.method === "POST" && url.pathname === "/items") {
    let body = ""
    for await (const part of request) body += part
    const title = String(JSON.parse(body).title ?? "").trim()
    if (title === "") return reply(400, { error: "An item needs a name." })
    const item = { id: Math.max(0, ...items.map((other) => other.id)) + 1, title, done: false }
    items.push(item)
    save()
    return reply(201, item)
  }

  const index = items.findIndex((item) => url.pathname === `/items/${item.id}`)
  if (index < 0) return reply(404, { error: "There is no such item." })
  if (request.method === "PATCH") items[index].done = true
  else if (request.method === "DELETE") items.splice(index, 1)
  else return reply(405, { error: "This cannot be done to an item." })
  save()
  return reply(200, items)
}

http
  .createServer((request, response) => handle(request, response).catch((error) => response.writeHead(500).end(error.message)))
  .listen(3000, () => console.log("The shopping list is open on port 3000."))
