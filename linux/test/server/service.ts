// Stands in for the service of a factory, as far as the server commands and the bridge see it. linux/README.md says what the real one has to offer.
// The real one signs in people, runs an engine and keeps its record in databases; this one keeps a few lines of JSON.
//   DAYCHAIN_HOME   the data folder        STAND_IN_ROOT   the root of the server, or nothing on a real one

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { listen, openRecord, readSettings, serveAdmin } from "./admin"

export function serve(version: string): void {
  const home = process.env["DAYCHAIN_HOME"]!, root = process.env["STAND_IN_ROOT"] ?? "", settings = readSettings(home)
  listen(root + settings.door, 0o660, (request) => {
    const { pathname } = new URL(request.url)
    if (pathname !== "/api/events") return Response.json({ from: settings.name, asked: pathname })
    let n = 0, ticker: Timer
    return new Response(new ReadableStream({ start(to) { ticker = setInterval(() => to.enqueue(`data: {"n":${++n}}\n\n`), 20) }, cancel() { clearInterval(ticker) } }), { headers: { "content-type": "text/event-stream" } })
  })
  serveAdmin(root + settings.admin, home, openRecord(home), { key: "k", name: settings.name, version, run: crypto.randomUUID() })
  process.on("SIGTERM", () => process.exit(0))
  const secrets = process.env["CREDENTIALS_DIRECTORY"]
  console.log(`Daychain ${version} runs for ${settings.name}. ${secrets && existsSync(join(secrets, "secrets_GATEWAY_KEY")) ? `It got a key of ${readFileSync(join(secrets, "secrets_GATEWAY_KEY")).length} letters.` : "It got no key."}`)
}

if (import.meta.main) serve("0.1.0")
