import { createServer } from "node:http"
import { join } from "node:path"
import { LONGEST, openNotes } from "./notes.js"

const MOST_BYTES = 64 * 1024

/** A problem that whoever asked can put right. */
class Refused extends Error {
  constructor(status, message) { super(message); this.status = status }
}

async function bodyOf(request) {
  const parts = []
  let size = 0
  for await (const part of request) {
    if ((size += part.length) > MOST_BYTES) throw new Refused(413, "This is too large.")
    parts.push(part)
  }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")) } catch { throw new Refused(400, "Send JSON.") }
}

async function answer(notes, request) {
  const { pathname } = new URL(request.url, "http://localhost"), asked = `${request.method} ${pathname}`
  if (asked === "GET /health") return [200, { ok: true }]
  if (asked === "GET /notes") return [200, notes.all()]
  if (asked === "POST /notes") {
    const text = (await bodyOf(request))?.text
    if (typeof text !== "string" || !text.trim()) throw new Refused(400, 'Send a text, for example { "text": "Buy milk" }.')
    if (text.length > LONGEST) throw new Refused(400, `A note has at most ${LONGEST} characters.`)
    return [201, await notes.add(text.trim())]
  }
  const id = /^DELETE \/notes\/([\w-]+)$/.exec(asked)?.[1]
  if (id && await notes.remove(id)) return [204]
  throw new Refused(404, "There is nothing here.")
}

export function createApi(notes) {
  return createServer(async (request, response) => {
    let status, body
    try { [status, body] = await answer(notes, request) } catch (error) {
      if (!(error instanceof Refused)) console.error(error)
      ;[status, body] = error instanceof Refused ? [error.status, { error: error.message }] : [500, { error: "Something went wrong here." }]
    }
    response.writeHead(status, { "content-type": "application/json; charset=utf-8" })
    response.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000), notes = await openNotes(join(process.env.DATA ?? "data", "notes.json"))
  createApi(notes).listen(port, () => console.log(`The API answers at http://localhost:${port}/notes`))
}
