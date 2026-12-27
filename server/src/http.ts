// The HTTP surface, on the port and on the private door: who may come this far, and which table of routes a call belongs to.
//
//   http/          protocol 1, which the present app speaks, the files of the app, and what both protocols share
//   doors/calls/   protocol 2, the client contract
//   api/           the calls under /api/v1 and the door for agents. It checks its callers itself
//   shares/        what somebody without a sign-in may see
//   loop/inlets    where other services send reports, with a key that opens nothing else
//
// One table lists the routes with the role each needs, and nothing is reachable around it. What changes something hands back a note for the record with its
// answer, so no change can skip it.

import { OURS, type Surface } from "../../api/contract"
import { DOOR_HOST, HEADERS, PROTOCOL as DOOR_PROTOCOL } from "../../shell/connect/contract/client-contract"
import { record, surfaceOf } from "./audit"
import { bearer, type SignedIn } from "./auth"
import { ACTION, type Answered, openActions } from "./doors/actions"
import { openAnswers } from "./doors/answers"
import { doorCalls } from "./doors/calls"
import { json, Refusal, refuse, waitSeconds } from "./http/answers"
import { accessRoutes } from "./http/access"
import { chatRoutes } from "./http/chat"
import { files } from "./http/files"
import { fromHere, hostName, MOST_BYTES, readBody, sameHost } from "./http/read"
import type { App, Call, Change, HttpOptions, Inside, Peer, Route } from "./http/types"
import { workRoutes } from "./http/work"
import { codeIn, codeOf, doorCode, type ErrorCode, No, statusOf } from "./no"
import { openPeople } from "./people"
import { allows } from "./people/roles"
import { PROTOCOL } from "./protocol"

export { BODY_LIMIT } from "./http/read"
export type { App, HttpOptions, Orchestrator, Peer } from "./http/types"

/** What needs no protocol on the door, because it is asked before both sides know which one they speak. */
const BEFORE = new Set(["POST /api/identity", "GET /api/health"])
const under = (path: string, prefix: string): boolean => (prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`))
const isOurs = (path: string): boolean => OURS.some(prefix => under(path, prefix))
/** What a call without a sign-in of a person came in as. A person's sign-in says it better, and api/ asks that first. */
const surfaceFor = (path: string): Surface => (path === "/mcp" ? "agent" : path.startsWith("/in/") ? "webhook" : ["/confirm/", "/oauth/", "/.well-known/"].some(prefix => path.startsWith(prefix)) ? "browser" : "call")

export function createApp(o: HttpOptions): App {
  const { store, bus } = o
  const now = o.now ?? Date.now
  const people = o.people ?? openPeople({ store, now, home: o.home, settings: o.settings, log: o.log })
  // api/ comes after the people, so whom it has is asked when somebody leaves.
  people.endPrograms ??= person => o.work?.endPrograms?.(person) ?? 0
  const inside: Inside = { o, store, bus, people, now }
  const answers = openAnswers(inside), actions = openActions(store, now)
  const first = [...workRoutes(inside, answers), ...chatRoutes(inside), ...accessRoutes(inside)], second = doorCalls(inside, answers, actions)

  /** Every name that this service goes by, read again each time: a name can be added while it runs. */
  const known = (host: string): boolean =>
    [DOOR_HOST, "127.0.0.1", "[::1]", o.bind.includes(":") ? `[${o.bind}]` : o.bind, ...o.hosts, ...(o.settings?.now().hosts ?? [])].some(name => name.toLowerCase() === host) || (o.settings?.now().address ? new URL(o.settings.now().address!).hostname === host : false)

  /**
   * 1 is the first protocol, with its own routes at the same paths. On the door nothing is guessed: an app that says nothing cannot be answered rightly.
   * The pages of the desktop app come through the door of a factory on another computer, and they say 1 (shell/connect/src/carry.rs).
   */
  function speaks(req: Request, path: string, server: Peer): 1 | 2 {
    const said = req.headers.get(HEADERS.protocol)
    if (said === String(DOOR_PROTOCOL) && o.identity) return 2
    if (server.door ? BEFORE.has(`${req.method} ${path}`) : path === "/api/identity" && o.identity) return 2
    if (said === String(PROTOCOL) || (!server.door && said === null)) return 1
    throw new No("protocol", `This service speaks protocol ${DOOR_PROTOCOL}. Update Daychain on the older side.`)
  }

  function find(routes: Route[], req: Request, path: string): { route: Route; params: Record<string, string> } {
    const parts = path.split("/").slice(1)
    const here = routes.filter(r => r.parts.length === parts.length && r.parts.every((p, i) => p.startsWith(":") || p === parts[i]))
    if (!here.length) return refuse(404, "There is no such route.")
    // One with a name in the path comes before one that takes anything there: "/api/devices/me" is not the device "me".
    const route = here.filter(r => r.method === req.method).sort((a, b) => variable(a) - variable(b))[0] ?? refuse(405, "This route does not take that method.", { allow: [...new Set(here.map(r => r.method))].join(", ") })
    const params: Record<string, string> = {}
    try {
      route.parts.forEach((p, i) => p.startsWith(":") && (params[p.slice(1)] = decodeURIComponent(parts[i]!)))
    } catch {
      return refuse(400, "The address is not valid.")
    }
    return { route, params }
  }

  async function answer(req: Request, url: URL, server: Peer, protocol: 1 | 2): Promise<Response> {
    const { route, params } = find(protocol === 1 ? first : second, req, url.pathname)
    const from = server.requestIP(req)?.address ?? ""
    const c: Call = { req, query: url.searchParams, params, body: {}, server, from, here: server.door === true || fromHere(req, from) }

    let who: SignedIn | null = null
    if (route.access !== "public") {
      who = people.signedIn(bearer(req.headers.get("authorization"))) ?? refuse(401, "Sign in with a valid token.", { "www-authenticate": "Bearer" })
      if (!allows(who.role, route.access)) refuse(403, `This needs the ${route.access} role. Your token has the ${who.role} role.`)
    }

    if (route.method === "GET") {
      const answer = await route.run(c, who)
      return answer instanceof Response ? answer : json(200, answer)
    }

    // A page on another site cannot send JSON or a header of ours here without asking first, and it gets no permission:
    // the service sends no CORS headers. Plain form posts are refused by the content type.
    const origin = req.headers.get("origin")
    if (origin !== null && !sameHost(origin, req.headers.get("host"))) refuse(403, "This request comes from another site.")
    if (!route.file) {
      const type = req.headers.get("content-type")
      if (!/^application\/json\s*(;|$)/i.test(type ?? "") && (protocol === 1 || type !== null)) refuse(415, "Send the request with Content-Type: application/json.")
      c.body = await readBody(req)
    }

    const run = async (): Promise<Answered> => {
      const change = (await route.run(c, who)) as Change
      if (change.audit) record(store, { actor: who?.user ?? "unknown", via: surfaceOf(store, who), token: who, from, ...change.audit }, now())
      return { status: change.status ?? 200, body: change.reply }
    }
    if (protocol === 1 || !who || route.file) return reply(await run())
    const action = req.headers.get(HEADERS.action)
    if (!action || !ACTION.test(action)) throw new No("wrong", `Each change needs a number of its own in the header ${HEADERS.action}.`)
    // A refusal is an answer like any other: a repeat gets the same one.
    return reply(await actions.once(who.id, action, [req.method, url.pathname, JSON.stringify(c.body)], () => run().catch(error => { const { status, body, headers } = said(error, 2, req, url.pathname); return { status, body, headers } })))
  }
  const reply = ({ status, body, headers }: Answered & { headers?: Record<string, string> }): Response => json(status, body, headers)

  /** A refusal as the caller's protocol writes it. What nobody refused on purpose is said to nobody, only to the log. */
  function said(error: unknown, protocol: 1 | 2, req: Request, path: string): { status: number; body: { error: string; code?: string; now?: unknown; ask?: No["ask"] }; headers: Record<string, string> } {
    const as = (status: number, message: string, code: ErrorCode, headers: Record<string, string> = {}, now?: unknown, ask?: No["ask"]) => ({ status, body: { error: message, ...(protocol === 2 && { code: doorCode(code), ...(now !== undefined && { now }) }), ...(ask && { ask }) }, headers })
    if (error instanceof No) return as(error.status, error.message, error.code, waitSeconds(error), error.now, error.ask)
    if (error instanceof Refusal) return as(error.status, error.message, codeOf(error.status), error.headers)
    const code = codeIn(error), more = error as { now?: unknown; retry?: number }
    if (code) return as(statusOf(code), (error as Error).message, code, waitSeconds(more), more.now)
    // The Orchestrator refuses with an error that carries the status that fits and a sentence for the person.
    const status = error instanceof Error ? (error as { status?: unknown }).status : null
    if (error instanceof Error && typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) return as(status, error.message, codeOf(status))
    const line = `${req.method} ${path} failed: ${error instanceof Error ? error.message : String(error)}`
    if (o.log) o.log.add("error", "service", line)
    else console.error(line)
    return as(500, "Something went wrong in the service.", "broken")
  }

  return {
    async fetch(req, server) {
      let path = "", protocol: 1 | 2 = server.door || req.headers.get(HEADERS.protocol) !== null ? 2 : 1
      try {
        // A page on another site can point a name of its own at this machine. Its requests carry that name.
        const host = hostName(req.headers.get("host"))
        if (server.door && req.headers.get("host") !== DOOR_HOST) refuse(403, `The private door only answers to the name ${DOOR_HOST}.`)
        if (!server.door && (!host || !known(host))) refuse(403, `The service does not answer to this name. Add it to "hosts" in config.json to allow it.`)
        let url: URL
        try {
          url = new URL(req.url)
        } catch {
          return refuse(400, "The address is not valid.")
        }
        path = url.pathname
        // Before api/, which has a name for each caller: whoever sends a report has none. It answers its own faults, because the path can have a key in it.
        if (o.inlets && !server.door && path.startsWith("/in/")) return await o.inlets.fetch(req, path)
        if (o.api && isOurs(path)) {
          const from = server.requestIP(req)?.address ?? ""
          const answer = await o.api.fetch(req, { from, here: server.door === true || fromHere(req, from), door: server.door === true, surface: surfaceFor(path), timeout: (req, seconds) => server.timeout(req, seconds) })
          if (answer) return answer
        }
        if (o.shares && !server.door && path.startsWith("/shared/")) return await o.shares.fetch(req, path, seconds => server.timeout(req, seconds))
        if (path === "/api" || path.startsWith("/api/")) return await answer(req, url, server, (protocol = speaks(req, path, server)))
        return server.door ? refuse(404, "Only the calls of the app are here.") : files(o.appDir, req, url)
      } catch (error) {
        const { status, body, headers } = said(error, protocol, req, path)
        return json(status, body, headers)
      }
    },
    close(why = "stopping") {
      answers.close()
      people.presence.endAll(why)
    },
  }
}
const variable = (route: Route): number => route.parts.filter(part => part.startsWith(":")).length

/** Starts listening. Throws when the port is taken. */
export function listen(app: App, bind: string, port: number) {
  return Bun.serve({
    hostname: bind,
    port,
    maxRequestBodySize: MOST_BYTES,
    idleTimeout: 30,
    fetch: (req, server) => app.fetch(req, server),
  })
}
