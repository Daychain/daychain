// What the control plane talks to: a Unix socket that only the owner of the
// engine can open. Reading comes straight from the record; every change goes
// through the kernel, which checks who may do what.
//
//   GET  /snapshot                    state, spending, goals, tasks, open questions, cursor
//   GET  /attempts?after=&again=&limit=   attempts after an id, plus the listed ones again
//   GET  /attempts/:id                one attempt with its handoff and tool calls
//   GET  /messages?after=&limit=
//   GET  /turns?after=&limit=         what people say to colleagues and what became of it; `after` is compared with `change`
//   GET  /exchanges?after=&limit=     what colleagues say to each other, in the same way
//   GET  /decisions?after=&limit=
//   GET  /events?after=&limit=
//   GET  /usage?after=&limit=         what each attempt used on each day
//   GET  /goals/:id                   goal, contract versions, findings, validation runs
//   GET  /tasks/:id                   task, attempts, handoffs, messages, findings, patches, evidence
//   GET  /refusals?from=&to=          why work was sent back again and again in that time; ?signature= how often one reason came
//   GET  /lessons                     what it learned from its own mistakes, what that is worth, and whether it helped
//                                     look/serve.ts lists the others: why something waits, settled questions, sums, notes, computers and more
//   GET  /evidence/:run/:id           one file of proof, as a download
//   GET  /stream?after=               events as they happen (server-sent events)
//   POST /actions                     { actor: "person:<id>", action }  answers with ok, note, needsPerson, id, and `ids` when it made several
//                                     { actor: "program:<id>", for: "person:<id>", action }  for a program. What a person decides answers needsPerson, and
//                                       nothing happened. `yes: "person:<id>"` beside it: that person said yes to exactly this.
//                                     `once`: a name for this very call. Said again it gives the first answer and does nothing twice.
//                                     `try: true`: only what would be answered. Nothing changes.
//                                     "service:improvements" may make a goal of an improvement, within limits of its own, and nothing else

import { chmodSync, existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, unlinkSync } from "node:fs"
import { dirname, join, sep } from "node:path"
import type { EngineAction, Principal } from "./contract"
import { programFor, programOf, results, shownGoal } from "./core"
import { proposalOf } from "./core/agreement"
import { IMPROVEMENTS } from "./core/rules"
import type { Engine } from "./engine"
import { refusals, refusedFor } from "./loop/refusals"
import { CannotLook, NotThere } from "./look/record"
import { see, WrongAsk } from "./look/serve"
import type { Clock } from "./tools/clock"

const MOST = 1_000
/** A patch that somebody brings back is the largest thing that comes in. */
const REQUEST_BYTES = 8_000_000
const STREAM_MS = 500
/** A quiet stream says something this often, so that a dead connection is noticed. */
const SIGN_OF_LIFE = 20

/** Somebody else answers there. It may be over soon. */
export class InUseError extends Error {}

export type Served = { socket: string; stop(): Promise<void> }

const json = (value: unknown, status = 200): Response => Response.json(value, { status, headers: { "cache-control": "no-store" } })
const wrong = (error: string, status: number): Response => json({ error }, status)

/** Refuses a path at which another engine still answers. */
export async function serve(engine: Engine, o: { socket: string; clock: Clock }): Promise<Served> {
  const { read } = engine
  mkdirSync(dirname(o.socket), { recursive: true, mode: 0o700 })
  if (existsSync(o.socket)) {
    if (!lstatSync(o.socket).isSocket()) throw new Error(`${o.socket} is not a socket, so it is left alone. Choose another path.`)
    if (await answers(o.socket)) throw new InUseError(`Another engine already answers at ${o.socket}. Stop it first, or choose another path.`)
    rmSync(o.socket, { force: true })
  }
  const streams = new Set<() => void>()
  // The server removes the path it was started with when it stops, whoever owns that by then. So it starts under a name of its own and is moved into place.
  const own = `${o.socket}.${process.pid}`
  rmSync(own, { force: true })
  // Set before the socket exists, so there is no moment at which another user could open it.
  const mask = process.umask(0o177)
  let server: ReturnType<typeof Bun.serve>
  // A stream on which nothing happens is silent for longer than the server would wait by itself, so it waits as long as it takes.
  try { server = Bun.serve({ unix: own, idleTimeout: 0, maxRequestBodySize: REQUEST_BYTES, fetch: handle, error: () => wrong("The engine could not answer this.", 500) }) } finally { process.umask(mask) }
  chmodSync(own, 0o600)
  renameSync(own, o.socket)
  const { ino } = lstatSync(o.socket)

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url), [area = "", id, item, ...rest] = url.pathname.split("/").slice(1).map(part => { try { return decodeURIComponent(part) } catch { return "" } })
    if (rest.length) return wrong("There is nothing at this address.", 404)
    if (request.method === "POST") return area === "actions" && id === undefined ? act(request) : wrong("Only /actions takes changes.", 405)
    if (request.method !== "GET") return wrong("Use GET to read and POST /actions to change something.", 405)

    const number = (name: string, most = Number.MAX_SAFE_INTEGER, otherwise = 0): number => {
      const value = Number(url.searchParams.get(name) ?? otherwise)
      if (!Number.isSafeInteger(value) || value < 0) throw new BadRequest(`"${name}" must be a whole number.`)
      return Math.min(value, most)
    }
    try {
      const limit = number("limit", MOST, 500), { searchParams: words } = url
      const seen = await see(engine.look, { path: [area, id, item], word: name => words.get(name), number: name => (words.has(name) ? number(name) : undefined), limit })
      if (seen !== undefined) return typeof seen === "string" ? wrong(seen, 404) : json(seen.value)
      const after = number("after")
      if (id === undefined) switch (area) {
        case "snapshot": return json(engine.snapshot())
        case "attempts": return json(read.attempts(after, (url.searchParams.get("again") ?? "").split(",").filter(Boolean).map(Number).filter(Number.isSafeInteger).slice(0, MOST), limit))
        case "messages": return json(read.messages(after, limit))
        case "turns": return json(read.turns(after, limit))
        case "exchanges": return json(read.exchanges(after, limit))
        case "decisions": return json(read.decisions(after, limit))
        case "events": return json(read.events(after, limit))
        case "usage": return json(read.usage(after, limit))
        case "refusals": { const signature = url.searchParams.get("signature"), from = number("from"), to = number("to", undefined, Number.MAX_SAFE_INTEGER); return json(signature === null ? refusals(read, from, to) : refusedFor(read, signature, from, to)) }
        case "lessons": { const found = engine.lessons(); return found ? json(found) : wrong("The engine has not begun yet. Try again in a moment.", 503) }
        case "stream": return stream(after)
      } else if (item === undefined) switch (area) {
        case "attempts": { const attempt = /^\d{1,15}$/.test(id) ? read.attempt(Number(id)) : null; return attempt ? json({ attempt, handoff: read.handoff(attempt.id), tools: read.toolCalls(attempt.id) }) : wrong("There is no such attempt.", 404) }
        case "goals": return goal(id)
        case "tasks": return task(id)
      } else if (area === "evidence") return proof(id, item)
      return wrong("There is nothing at this address.", 404)
    } catch (error) {
      if (error instanceof BadRequest || error instanceof WrongAsk) return wrong(error.message, 400)
      if (error instanceof CannotLook) return wrong(error.message, error instanceof NotThere ? 404 : 409)
      throw error
    }
  }

  function goal(id: string): Response {
    const found = /^G\d{1,15}$/.test(id) ? read.goal(id) : null
    return found ? json({ goal: shownGoal(found), proposed: proposalOf(read, id), contracts: read.contracts(id), findings: read.findings(id), validations: read.validations(id) }) : wrong("There is no such goal.", 404)
  }

  function task(id: string): Response {
    const found = /^T\d{1,15}$/.test(id) ? read.task(id) : null
    if (!found) return wrong("There is no such task.", 404)
    const attempts = read.attemptsOf(id), contract = read.contract(found.goal), last = read.validations(found.goal).at(-1), mine = (assertion: string | null): boolean => assertion !== null && found.spec.fulfils.includes(assertion)
    return json({
      task: found, attempts, handoffs: attempts.map(attempt => read.handoff(attempt.id)).filter(handoff => handoff !== null), messages: read.messagesOn(id),
      findings: read.findings(found.goal).filter(finding => finding.task === id || mine(finding.assertion)),
      patches: { tests: read.change(id, "tests")?.patch ?? null, code: read.change(id, "code")?.patch ?? null },
      // What the last run on the merged product shows about this task.
      evidence: last && contract ? { run: last.id, revision: last.revision, results: results(contract, last).filter(item => mine(item.assertion.id)), files: last.evidence.filter(item => mine(item.assertion)) } : null,
    })
  }

  /** The file is found through the record, never through the address, and always sent as a download. */
  function proof(run: string, id: string): Response {
    const found = read.evidence(run, id), root = found && existsSync(engine.evidence) ? realpathSync(engine.evidence) : null, path = root && join(root, run, found!.file)
    if (!root || !path || !existsSync(path) || !realpathSync(path).startsWith(root + sep) || !lstatSync(path).isFile()) return wrong("There is no such file.", 404)
    return new Response(Bun.file(path), { headers: { "content-type": "application/octet-stream", "content-disposition": "attachment", "x-content-type-options": "nosniff", "x-sha256": found!.sha256 } })
  }

  async function act(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => null)) as { actor?: unknown; for?: unknown; yes?: unknown; once?: unknown; try?: unknown; action?: { kind?: unknown } } | null, actor = whoAsks(body?.actor, body?.for)
    if (!body || !actor) return wrong('Say which person asks for this, for example "person:ana", or which program and for whom: "program:desk" with "for": "person:ana". Agents do not use this door.', 400)
    if (typeof body.action?.kind !== "string") return wrong("Say what to do.", 400)
    if (body.yes !== undefined && !isOne("person", body.yes)) return wrong('"yes" names the person who said yes to this, for example "person:ana".', 400)
    if (body.once !== undefined && !(typeof body.once === "string" && /^[\x21-\x7e]{8,200}$/.test(body.once))) return wrong('"once" is a name for this call, of 8 to 200 letters, digits and signs.', 400)
    const action = body.action as EngineAction, yes = (body.yes ?? null) as Principal | null
    return json(body.try === true ? await engine.would(action, actor, yes) : await engine.run(action, actor, { yes, once: (body.once ?? null) as string | null }))
  }

  function stream(after: number): Response {
    let end = (): void => {}
    return new Response(new ReadableStream<string>({
      start(controller) {
        let cursor = after, quiet = 0, cancel = (): void => {}
        end = () => { cancel(); if (streams.delete(end)) try { controller.close() } catch { /* The reader closed it first. */ } }
        streams.add(end)
        const look = (): void => {
          const events = read.events(cursor, MOST)
          for (const event of events) controller.enqueue(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`)
          cursor = events.at(-1)?.id ?? cursor
          quiet = events.length ? 0 : quiet + 1
          if (quiet === SIGN_OF_LIFE) { controller.enqueue(": still here\n\n"); quiet = 0 }
          cancel = o.clock.after(STREAM_MS, look)
        }
        controller.enqueue(": connected\n\n")
        look()
      },
      cancel: () => end(),
    }), { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } })
  }

  return {
    socket: o.socket,
    async stop() {
      for (const end of [...streams]) end()
      await server.stop(true)
      // By now the path may belong to an engine that was started later.
      if (lstatSync(o.socket, { throwIfNoEntry: false })?.ino === ino) unlinkSync(o.socket)
    },
  }
}

/** A socket that a killed engine left behind refuses every connection. */
const answers = (unix: string): Promise<boolean> => Bun.connect({ unix, socket: { data() {} } }).then(connection => { connection.end(); return true }, () => false)

/** One name, of a person or of a program. The one that holds both names is made here and never taken from outside. */
const isOne = (kind: "person" | "program", value: unknown): value is Principal => typeof value === "string" && new RegExp(`^${kind}:[\\w.@-]{1,100}$`).test(value) && !value.includes(".for.")
/** A service from before there were actors for programs says "person:<program>.for.<person>". That is a program too, and gets no more than one. */
function whoAsks(actor: unknown, person: unknown): Principal | null {
  if (actor === IMPROVEMENTS) return actor as Principal
  if (isOne("person", actor)) return person === undefined ? actor : null
  if (isOne("program", actor)) return isOne("person", person) ? programFor(actor.slice("program:".length), person.slice("person:".length)) : null
  return typeof actor === "string" && person === undefined && /^person:[\w.@-]{1,100}$/.test(actor) && programOf(actor as Principal) ? actor as Principal : null
}

class BadRequest extends Error {}
