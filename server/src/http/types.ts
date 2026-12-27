// What the HTTP surface needs from the rest of the service, and what one call looks like inside it.

import type { Api, Surface } from "../../../api/contract"
import type { EngineAdapter } from "../adapters/adapter"
import type { AuditNote } from "../audit"
import type { SignedIn } from "../auth"
import type { Bus } from "../bus"
import type { Yes } from "../doors/yes"
import type { Inlets } from "../loop"
import type { Notices } from "../notices"
import type { FactoryIdentity, Log, Own, SettingsNow, Troubles, Work, WorkMore } from "../parts"
import type { PeopleHere } from "../people"
import type { ChatMessage, ChatSession, Id, Millis, Proposal, Role } from "../protocol"
import type { Shares } from "../shares"
import type { Store } from "../store"

export type Maybe<T> = T | Promise<T>

/** Who writes or says yes: the sign-in, and the person behind it. */
export type By = { id: Id; user: string; role: Role; person: Id; surface?: Surface }

/** What the HTTP layer needs from the Orchestrator. main.ts wires the real module; tests pass a fake. */
export type Orchestrator = {
  /** Those that this person may read. */
  listSessions(workstream: Id, person?: Id): Maybe<ChatSession[]>
  createSession(workstream: Id, by: Pick<By, "person">, o?: { private?: boolean }): Maybe<ChatSession>
  listMessages(session: Id): Maybe<ChatMessage[]>
  /** False: it is a private one of somebody else, and nobody is told that it is there. */
  mayRead(session: Id, person: Id): boolean
  /** Stores the message and starts the reply, or lets it wait for the one before. Returns both at once; the reply streams over the bus. */
  send(session: Id, text: string, by: By): Maybe<{ user: ChatMessage; reply: ChatMessage }>
  stop(session: Id): Maybe<unknown>
  confirmProposal(id: Id, by: By): Maybe<Proposal>
  dismissProposal(id: Id, by: By): Maybe<Proposal>
}

/** The parts of Bun's server that requests use. */
export type Peer = {
  requestIP(req: Request): { address: string } | null
  timeout(req: Request, seconds: number): void
  /** The request came over the private socket. Only doors/ says so, and never anything in the request. */
  door?: true
}

export type HttpOptions = {
  store: Store
  bus: Bus
  /** The engine of each workstream, by workstream id. */
  adapters: Map<Id, EngineAdapter>
  /** The Orchestrator, or the sentence to answer chat routes with while there is none. Read on every request, so it can be set once the service listens. */
  orchestrator: Orchestrator | { unavailable: string }
  version: string
  /** The address the service listens on. Always an allowed Host name. */
  bind: string
  /** More allowed Host names: lower case, no port. Read on every request. */
  hosts: string[]
  /** The directory of the built app. It may not exist yet. */
  appDir: string
  now?: () => Millis
  /** Time between two keep-alive lines on an event stream. Default 20 seconds. */
  heartbeatMs?: number
  /** Answers a nonce with the proof that this is the service of its state folder. See proof.ts. Read on every request. */
  prove?: (nonce: string) => string

  // Everything from here on may be left out, and then what needs it is not offered. All of it is read on every request.
  /** The calls under /api/v1 and what else api/ answers. Asked first. */
  api?: Api
  /** Whether what only a person decides may be done now. Left out: api/ says it, and without api/ none of it is done. For tests of something else. */
  yes?: Yes
  /** Left out: made from the store. */
  people?: PeopleHere
  notices?: Notices
  shares?: Shares
  /** The addresses to which other services send reports. */
  inlets?: Pick<Inlets, "fetch">
  /** The improvement that waits for a yes in this project. It is no question of an engine, and it waits on a person all the same. */
  improving?(project: Id): { since: Millis } | null
  /** The factory's key, for the client contract. Without it there is no protocol 2. */
  identity?: FactoryIdentity
  settings?: SettingsNow
  work?: Work & WorkMore
  troubles?: Troubles
  log?: Log
  /** The state folder: uploads, and the mark of a copy that was moved. */
  home?: string
  /** New at every start. */
  run?: string
  /** The operations that the service answers itself, for the calls of the client contract that mean the same. */
  own?: Own
}

export type App = {
  fetch(req: Request, server: Peer): Promise<Response>
  /** Ends every open event stream. `why` is told to those who understand it. */
  close(why?: "stopping" | "updating"): void
}

export type Call = {
  req: Request
  query: URLSearchParams
  /** The ":name" parts of the route's path. */
  params: Record<string, string>
  /** The JSON body of a mutating request. Empty for GET. */
  body: Record<string, unknown>
  server: Peer
  /** The network address the request came from. "" when the server cannot tell. */
  from: string
  /** Over the private socket, or from this computer itself. */
  here: boolean
}

/** Who may call a route: anyone, or a signed-in person with at least this role. */
export type Access = "public" | Role
/** What a mutating route returns: its answer and what goes into the audit log. Actor and surface default to the caller's. */
export type Change = { reply: unknown; audit: (Omit<AuditNote, "actor" | "via" | "from"> & Partial<Pick<AuditNote, "actor" | "via">>) | null; status?: number }
export type Route = {
  method: "GET" | "POST" | "PUT" | "DELETE"
  parts: string[]
  access: Access
  /** The body is a file and stays unread for the route. */
  file?: true
  run(c: Call, who: SignedIn | null): unknown
}
type Caller<A extends Access> = A extends Role ? SignedIn : null

const route = (method: Route["method"], path: string, access: Access, run: (c: Call, who: any) => unknown): Route => ({ method, parts: path.split("/").slice(1), access, run })
export const GET = <A extends Access>(path: string, access: A, run: (c: Call, who: Caller<A>) => unknown) => route("GET", path, access, run)
export const POST = <A extends Access>(path: string, access: A, run: (c: Call, who: Caller<A>) => Maybe<Change>) => route("POST", path, access, run)
export const DELETE = <A extends Access>(path: string, access: A, run: (c: Call, who: Caller<A>) => Maybe<Change>) => route("DELETE", path, access, run)
export const PUT = <A extends Access>(path: string, access: A, run: (c: Call, who: Caller<A>) => Maybe<Change>): Route => ({ ...route("PUT", path, access, run), file: true })

/** What every set of routes gets. */
export type Inside = { o: HttpOptions; store: Store; bus: Bus; people: PeopleHere; now(): Millis }
