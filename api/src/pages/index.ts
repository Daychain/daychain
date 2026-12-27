// The way to say yes in a browser:
//
//   GET  /confirm/K7QM            the page. It says the same whether there is such a request or not
//   POST /confirm/K7QM/begin      something to sign, for whoever is there
//   POST /confirm/K7QM/who        whose passkey that was. Only now is anything said about the request
//   POST /confirm/K7QM/settle     yes with a second signature, over exactly what was shown, or no
//   …    /confirm/in/<number>/…   the same for a program that comes through the browser (api/src/oauth)
//   GET  /confirm/new#<code>[/K7QM]  adds a passkey, and then leads on to that request. The code is one of invites.create for a further device of one's own, or a ticket. It works once
//   POST /confirm/new/ticket      for a page of Daychain where somebody is signed in: the code for the line above. A passkey belongs to a name such as
//                                 localhost, and that page may stand at 127.0.0.1, where no browser makes one
//   POST /confirm/new/look        whether the yes for the new passkey has come: from the app, when that is the only way there is so far
//
// Who somebody is, is remembered for ten minutes under a number that only the open page has. There is no cookie, so nothing can be sent along
// from another page.

import { LIMITS, type Ask, type Caller, type Id, type Inside, type MakePart, type Part, type Peer, type Problem, type Who } from "../../contract"
import { isName, operation, type Name, type Output } from "../../operations"
import { flowsOf, type Flow } from "../oauth/flows"
import { addressOf, fromOwnPage, limiter, random, sha256, shortly } from "../oauth/where"
import { always } from "../rights"
import { quote } from "../words"
import { visible } from "../mcp/render"
import { askPage, messagePage } from "./page"

/** What this part needs besides the contract: the person behind an id, with the role of this moment, and what a proof covers when a way is added. */
export type More = { person?(id: Id): Who | null; proofs: Inside["proofs"] & { ownDigest?(person: Id): string } }
type Person = Extract<Caller, { kind: "person" }>
type Session = { caller: Person; about: string; seen: string | null; ask: Id | null; flow: string | null }

const PATH = /^\/confirm\/(?:([A-Za-z0-9]{4})|(new)|in\/([A-Za-z0-9_-]{43}))(?:\/(begin|who|settle|add|ticket|look))?$/
const WHO = sha256("daychain:who"), TICKET_MS = 2 * 60_000
/** What a yes can give that is never shown again. */
const ONCE: Record<string, string> = { token: "The sign-in", code: "The code", link: "The link", secret: "The secret", word: "The recovery word" }

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } })
const no = (status: number, says: string, more: Record<string, unknown> = {}): Response => json(status, { says, ...more })
const isThing = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const word = (value: unknown): string | null => (typeof value === "string" && value.length <= 20_000 ? value : null)

export const confirmPart: MakePart = given => {
  const inside = given as Inside & More, now = (): number => inside.now(), flows = flowsOf(given)
  const tries = limiter(30, now), looks = limiter(120, now), tickets = shortly<string>(TICKET_MS, 200, now), sessions = shortly<Session>(LIMITS.proofMs, 200, now), open = shortly<true>(LIMITS.proofMs, 1_000, now)
  const failed = (problem: Problem, more: Record<string, unknown> = {}): Response => no(problem.status, problem.code === "broken" || problem.code === "slow-down" ? `${problem.detail} ${problem.next}` : problem.detail, more)

  const shown = (ask: Ask, session: string, caller: Person): Record<string, unknown> => {
    const it = isName(ask.operation) ? operation(ask.operation as Name) : null
    return {
      session, code: ask.code, state: ask.state, does: ask.does.map(visible), costs: ask.costs && visible(ask.costs), by: `${quote(ask.by.name)}${ask.by.for && !ask.by.name.includes(ask.by.for) ? ` for ${visible(ask.by.for)}` : ""}`, words: ask.words && visible(ask.words), made: ask.made, ends: ask.ends,
      settledBy: ask.settledBy && visible(ask.settledBy.name), you: visible(caller.person.name),
      // The service decides it again. Here it only spares people a choice that would be refused.
      again: Boolean(it?.undo && ask.by.kind === "program" && !always(ask.operation as Name)),
      // What somebody asked for themselves: the window that asked is trusted for a while afterwards, and that has to be said before.
      // It is so for every kind of yes, also for one that itself always asks.
      lasts: ask.by.kind === "person" && ["app", "browser"].includes(ask.by.through),
      ...inside.proofs.challenge(caller.person.id, ask.seen),
    }
  }

  /** The person behind this passkey, as a caller. */
  function callerFor(id: Id): Person | Response {
    if (!inside.person) return no(501, "This page cannot find out here what you may decide. In a terminal it works: daychain confirm.", { over: true })
    const person = inside.person(id)
    return person ? { kind: "person", person, signIn: `page_${random().slice(0, 16)}`, surface: "browser" } : no(403, "This passkey belongs to somebody who is not here any more.", { over: true })
  }

  async function who(about: string, code: string | null, flow: Flow | null, said: Record<string, unknown>): Promise<Response> {
    const challenge = word(said.challenge), answer = word(said.answer)
    // Once: whoever reads it on the way cannot use it to look at the request.
    if (!challenge || !answer || !open.take(challenge)) return no(400, "That took too long. Try again.")
    const id = await inside.proofs.who(answer, challenge)
    if (!id) return no(403, "This passkey is not known here.")
    const caller = callerFor(id)
    if (caller instanceof Response) return caller
    let ask: Ask
    if (flow) {
      const made = await flows.ask(flow)
      if ("problem" in made) return failed(made.problem)
      ask = made.ask
    }
    const got = await inside.api.call(caller, "asks.get", { ask: flow ? ask!.id : code! })
    if (got.got !== "data") return got.got === "problem" ? got.problem.code === "not-found" ? no(404, "There is no request with this code that you could decide.", { over: true }) : failed(got.problem) : no(500, "That did not work.")
    ask = got.data as Ask
    const session = random()
    sessions.put(session, { caller, about, seen: ask.seen, ask: ask.id, flow: flow?.id ?? null })
    return json(200, shown(ask, session, caller))
  }

  async function settle(session: Session, said: Record<string, unknown>): Promise<Response> {
    const { caller, ask, seen } = session, yes = said.yes === true, answer = word(said.answer), minutes = typeof said.for === "number" ? { for: said.for } : {}
    if (yes && !answer) return no(400, "A yes needs your passkey.")
    const got = await inside.api.call(caller, "asks.settle", { ask, seen, yes, ...(yes ? { proof: { kind: "passkey", answer }, ...minutes } : {}) }, { key: random() }), flow = session.flow ? flows.get(session.flow) : null
    if (got.got === "problem") return failed(got.problem, got.problem.code === "wrong" && yes ? { challenge: inside.proofs.challenge(caller.person.id, seen!).challenge } : { over: true })
    if (got.got !== "data") return no(500, "That did not work.")
    const { result } = got.data as Ask
    if (flow) return json(200, { go: await flows.end(flow, yes) })
    return json(200, { once: yes && isThing(result) ? Object.entries(ONCE).flatMap(([name, says]) => (typeof result[name] === "string" ? [{ name: says, value: visible(result[name]) }] : [])) : [] })
  }

  // ── A new passkey ──
  const prepare = (person: Id): { make: string; prove: string; allow: string[]; has: string[] } => {
    const digest = inside.proofs.ownDigest!(person), { challenge: prove, allow } = inside.proofs.challenge(person, digest)
    return { make: inside.proofs.challenge(person, digest).challenge, prove, allow, has: inside.proofs.of(person).filter(it => !it.counts).map(it => it.kind) }
  }
  const signedIn = (request: Request, peer: Peer, token: string): ReturnType<Inside["callerOf"]> => inside.callerOf(new Request(request.url, { headers: { authorization: `Bearer ${token}` } }), peer)
  async function ticket(request: Request, peer: Peer): Promise<Response> {
    const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1], caller = token ? await signedIn(request, peer, token) : null
    if (!token || !caller || "code" in caller || caller.kind !== "person") return no(401, "Sign in first.")
    const once = `tk_${random()}`
    tickets.put(once, token)
    return json(200, { once })
  }
  async function beginNew(request: Request, peer: Peer, said: Record<string, unknown>): Promise<Response> {
    const once = word(said.once)
    if (!inside.proofs.ownDigest) return no(501, "A passkey cannot be added here yet. A word can: daychain proofs:add word", { over: true })
    if (!once) return no(400, "The code is missing.")
    let token = tickets.take(once)
    if (!token && once.startsWith("tk_")) return no(403, "That took too long. Begin again in Daychain.", { over: true })
    if (!token) {
      const got = await inside.api.call({ kind: "nobody", here: peer.here, surface: "browser" }, "invites.accept", { code: once, name: "Page for a new passkey" }, { key: random() })
      if (got.got !== "data") return got.got === "problem" ? failed(got.problem) : no(500, "That did not work.")
      token = (got.data as Output<"invites.accept">).token
    }
    const caller = await signedIn(request, peer, token)
    if ("code" in caller || caller.kind !== "person") return no(403, "This code does not sign a person in.", { over: true })
    const session = random()
    sessions.put(session, { caller, about: "/confirm/new", seen: null, ask: null, flow: null })
    return json(200, { session, id: caller.person.id, you: visible(caller.person.name), ...prepare(caller.person.id) })
  }
  async function add(session: Session, said: Record<string, unknown>): Promise<Response> {
    const name = word(said.name)?.trim() || "Passkey", answer = word(said.answer), proof = word(said.proof), { caller } = session
    if (!answer) return no(400, "The browser made no passkey.")
    const got = await inside.api.call(caller, "proofs.add", { kind: "passkey", name: name.slice(0, 120), answer, ...(proof ? { proof } : {}) }, { key: random() })
    if (got.got === "problem") return failed(got.problem, prepare(caller.person.id))
    if (got.got === "ask") { session.ask = got.ask.id; return json(202, { code: got.ask.code }) }
    return got.got === "data" ? json(200, {}) : no(500, "That did not work.")
  }
  async function look({ caller, ask }: Session): Promise<Response> {
    const got = ask ? await inside.api.call(caller, "asks.get", { ask }) : null
    if (got?.got !== "data") return no(404, "There is no request here.", { over: true })
    const { state, carried } = got.data as Ask
    return json(200, { state: state === "yes" && carried !== "done" ? (carried === "running" ? "open" : "failed") : state })
  }

  async function fetch(request: Request, peer: Peer): Promise<Response | null> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith("/confirm/")) return null
    const [, code, fresh, number, step] = PATH.exec(url.pathname) ?? [], address = addressOf(inside, request)
    if (!code && !fresh && !number) return messagePage(404, "There is nothing here", "A request has four letters and digits: daychain asks:list shows them.")
    const about = fresh ? "/confirm/new" : code ? `/confirm/${code.toUpperCase()}` : `/confirm/in/${number}`
    if (!step) {
      if (request.method !== "GET") return messagePage(405, "There is nothing here", "This page is only for looking at.")
      const host = new URL(address)
      // A passkey belongs to a name. At a number every browser refuses it. What stands after # goes along by itself.
      if (["127.0.0.1", "[::1]"].includes(host.hostname) || (code && code !== code.toUpperCase())) { host.hostname = isNumber(host.hostname) ? "localhost" : host.hostname; return new Response(null, { status: 302, headers: { location: host.origin + about, "cache-control": "no-store" } }) }
      if (number) return messagePage(404, "Begin in the program", "This page opens when a program sends you here.")
      return askPage(about)
    }
    if (request.method !== "POST" || !fromOwnPage(inside, request)) return no(403, "Only the page itself can do this.")
    if (!(step === "look" ? looks : tries)(peer)) return no(429, "Too many tries. Wait a minute.")
    if (Number(request.headers.get("content-length") ?? 0) > 100_000) return no(413, "That is too long.")
    const text = await request.text()
    let said: unknown
    try { said = text.length > 100_000 ? null : JSON.parse(text) } catch { said = null }
    if (!isThing(said)) return no(400, "That cannot be read.")
    const flow = number ? flows.get(number) : null
    if (number && !flow) return no(404, "That took too long. Begin again in the program.", { over: true })
    if (step === "ticket") return fresh ? ticket(request, peer) : no(400, "That cannot be read.")
    if (step === "begin") {
      if (fresh) return beginNew(request, peer, said)
      const { challenge } = inside.proofs.challenge("", WHO)
      open.put(challenge, true)
      return json(200, { challenge })
    }
    if (step === "who") return fresh ? no(400, "That cannot be read.") : who(about, code?.toUpperCase() ?? null, flow, said)
    const session = sessions.get(word(said.session) ?? "")
    if (!session || session.about !== about) return no(403, "That took too long. Load the page again.", { over: true })
    if (step === "add") return fresh ? add(session, said) : no(400, "That cannot be read.")
    if (step === "look") return look(session)
    return fresh ? no(400, "That cannot be read.") : settle(session, said)
  }
  return { fetch, close() {} } satisfies Part
}
const isNumber = (host: string): boolean => host === "127.0.0.1" || host === "[::1]"
