// People write a letter here. The worker sends it later, so the page answers at once.
import { SQL } from "bun"

const db = new SQL(process.env.DATABASE_URL!, { max: 4 })
const page = (body: string) => new Response(`<!doctype html><html lang="en"><title>Letters</title><h1>Letters</h1>${body}</html>`, { headers: { "content-type": "text/html; charset=utf-8" } })

const server = Bun.serve({
  port: 3000,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === "/ready") return new Response((await db`SELECT 1 AS one`)[0].one === 1 ? "ready" : "not yet")
    if (url.pathname === "/") { const [row] = await db`SELECT count(*)::int AS all, count(sent)::int AS sent FROM letters`; return page(`<p>${row.sent} of ${row.all} letters are sent.</p><form method="post" action="/letters"><button>Write one</button></form>`) }
    if (url.pathname === "/letters" && request.method === "POST") {
      const { to, body } = (await request.json()) as { to: string; body: string }
      const [row] = await db`INSERT INTO letters (to_name, body) VALUES (${to}, ${body}) RETURNING id`
      return Response.json({ letter: row.id }, { status: 201 })
    }
    return new Response("There is no such page.", { status: 404 })
  },
  error(error) { console.error(error); return new Response("Something went wrong.", { status: 500 }) },
})
console.log("Letters can be written.")
process.on("SIGTERM", async () => { await server.stop(); await db.end(); process.exit(0) })
