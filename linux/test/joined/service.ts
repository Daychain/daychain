// The project's own service in a factory that server:install has made, with its example project and a made-up model for the chat. A test can read what
// came in at its door, and let an answer stop halfway. The answers are the service's own, except one: the example project never has finished work, so
// what was sent last comes back as its result.
//   DAYCHAIN_HOME   the data folder        STAND_IN_ROOT   the root of the server

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { loadConfig } from "../../../server/src/config"
import { startService } from "../../../server/src/service"
import { HEADERS, RESULT_HEADER } from "../../../shell/connect/contract/client-contract"
import { counting } from "./counting"

type Server = ReturnType<typeof Bun.serve>
type Answer = (request: Request, server: Server) => Promise<Response>
const root = process.env["STAND_IN_ROOT"]!, config = loadConfig(), { home } = config, door = root + config.door!, short = basename(dirname(door))
let sent: Uint8Array | null = null

function listening(answer: Answer): Answer {
  return async (request, server) => {
    const { pathname: path, search } = new URL(request.url)
    if (path.startsWith("/admin/")) return answer(request, server)
    const { method, headers } = request, file = path.startsWith("/api/uploads/"), copy = method === "GET" ? null : request.clone()
    // For tests that look for something that should not be there.
    const heard = { call: `${method} ${path}${search}`, authorization: headers.get("authorization"), action: headers.get(HEADERS.action), body: file ? undefined : await copy?.text() }
    appendFileSync(join(root, `heard-${short}.jsonl`), `${JSON.stringify(heard)}\n`)
    if (path === "/api/workstreams/demo/result" && sent) return new Response(sent, { headers: { [RESULT_HEADER]: JSON.stringify({ branch: "daychain/demo", commit: "a".repeat(40), base: null }) } })
    const [said, bytes] = await Promise.all([answer(request, server), file ? copy!.bytes() : null])
    if (bytes && said.ok) sent = bytes
    return existsSync(join(home, "half")) && readFileSync(join(home, "half"), "utf8") === path ? halfOf(path, said) : said
  }
}
/** The file `halfway` says that it has come so far. The rest never comes. */
async function halfOf(path: string, said: Response): Promise<Response> {
  const bytes = await said.bytes(), { status, headers } = said
  return new Response(new ReadableStream({ start(to) { to.enqueue(bytes.subarray(0, bytes.length / 2)); setTimeout(() => writeFileSync(join(home, "halfway"), path), 100) } }), { status, headers })
}

// The service opens its private sockets in here.
const serve = Bun.serve
Bun.serve = ((how: { unix?: string; fetch: Answer }) => serve((how.unix ? { ...how, fetch: listening(how.fetch) } : how) as never)) as typeof Bun.serve

const service = startService({
  config: { ...config, door, admin: root + config.admin!, workstreams: [{ id: "demo", name: "Demo", engine: "fixture" }] },
  port: null, bind: config.bind, appDir: join(home, "no-app"), version: "0.1.0", models: { picks: [{ harness: counting.id, model: "made-up", effort: "" }], harnesses: [counting] },
})
process.on("SIGTERM", async () => { await service.stop(); process.exit(0) })
