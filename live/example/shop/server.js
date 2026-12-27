// A small shop: a page with products, and orders that are kept in a database file.
import { createServer } from "node:http"
import { DatabaseSync } from "node:sqlite"

const db = new DatabaseSync("data/shop.db")
db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000")
const products = db.prepare("SELECT id, name, cents FROM products ORDER BY name")
const order = db.prepare("INSERT INTO orders (product, amount, customer) VALUES (?, ?, ?)")
const page = body => `<!doctype html><html lang="en"><title>Garden shop</title><h1>Garden shop</h1>${body}<p><a href="/basket">Basket</a></p></html>`

const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://shop")
  const answer = (status, body, type = "text/html; charset=utf-8") => { response.writeHead(status, { "content-type": type }); response.end(body) }
  try {
    if (url.pathname === "/ready") return answer(200, "ready", "text/plain")
    if (url.pathname === "/") return answer(200, page(`<ul>${products.all().map(one => `<li>${one.name}, ${(one.cents / 100).toFixed(2)}</li>`).join("")}</ul>`))
    if (url.pathname === "/basket") return answer(200, page("<p>Your basket is empty.</p>"))
    if (url.pathname === "/orders" && request.method === "POST") {
      let text = ""
      for await (const part of request) text += part
      const { product, amount, customer } = JSON.parse(text)
      const { lastInsertRowid } = order.run(product, amount, customer)
      return answer(201, JSON.stringify({ order: Number(lastInsertRowid) }), "application/json")
    }
    answer(404, page("<p>There is no such page.</p>"))
  } catch (error) {
    console.error(error)
    answer(500, page("<p>Something went wrong.</p>"))
  }
})
server.listen(3000, () => console.log("The shop is open."))
process.on("SIGTERM", () => server.close(() => { db.close(); process.exit(0) }))
