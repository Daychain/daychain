// The record: who changed what, through which way in, for whom, and with whose yes. Append-only, and written only through record().
// An entry never holds a token, a pairing code or chat text. Of an action a person confirmed it keeps the first words, so the log says what was done.

import type { Caller, Id, Input, Output, Service } from "../../api/contract"
import { no } from "./no"
import type { SignedIn } from "./auth"
import { HERE_KEY } from "./people/book"
import type { AuditEntry, Millis, Proposal, TokenInfo } from "./protocol"
import { type Bind, type Row, type Store, toAudit } from "./store"

/** Where the id of the token written for the desktop app is kept. */
export const DESKTOP_TOKEN_KEY = HERE_KEY

/** What one change leaves in the log. */
export type AuditNote = {
  /** The name of the person, "orchestrator", "system" or "unknown". */
  actor: string
  via: AuditEntry["via"]
  /** What was done, as "thing.verb", for example "token.revoke". */
  action: string
  /** The id of the thing it was done to. */
  target: string
  /** A few words more. Cut at 200 characters. */
  detail: string
  /** The token that acted. Left out when none was used. */
  token?: (Pick<TokenInfo, "id" | "label" | "role"> & { person?: Id }) | null
  /** The network address the request came from. Left out when there was none. */
  from?: string
} & Pick<AuditEntry, "person" | "program" | "for" | "ask" | "request" | "ok">

const DETAIL_MAX = 200
const TEXT_SHOWN = 80

/**
 * Where a signed-in request comes from. The service decides this from the token, never from what the
 * caller says about itself: an app is "desktop", the command line "command", every other one is "web".
 */
export function surfaceOf(store: Store, token: Pick<SignedIn, "id"> & Partial<Pick<SignedIn, "surface">> | null): "desktop" | "web" | "command" {
  if (token === null) return "web"
  return store.get(DESKTOP_TOKEN_KEY) === token.id || token.surface === "desktop" ? "desktop" : token.surface === "command" ? "command" : "web"
}

/** A proposal in the log: its kind and the first words of the text it sends, so the log says what a person confirmed. */
export function proposalLine(p: Pick<Proposal, "kind" | "text">): string {
  const text = p.text.replace(/\s+/g, " ")
  return text ? `${p.kind}: ${text.length > TEXT_SHOWN ? text.slice(0, TEXT_SHOWN - 1) + "…" : text}` : p.kind
}

export function record(store: Store, note: AuditNote, at: Millis): AuditEntry {
  const detail = note.detail.length > DETAIL_MAX ? note.detail.slice(0, DETAIL_MAX - 1) + "…" : note.detail
  const token = note.token ? { id: note.token.id, label: note.token.label, role: note.token.role } : null
  const { person = note.token?.person, program, for: actsFor, ask, request, ok } = note
  return store.audit({ at, actor: note.actor, token, via: note.via, from: note.from ?? "", action: note.action, target: note.target, detail, person, program, for: actsFor, ask, request, ok })
}

// ── For api/: Service.record and Service.records ─────────────────────────────

const VIA = { app: "desktop", browser: "web", command: "command", agent: "agent", call: "call", webhook: "webhook" } as const satisfies Record<Caller["surface"], AuditEntry["via"]>
const THROUGH: Record<AuditEntry["via"], Entry["by"]["through"]> = { desktop: "app", web: "browser", cli: "command", command: "command", agent: "agent", call: "call", webhook: "webhook", orchestrator: "factory", system: "factory" }
type Entry = Output<"records.list">["items"][number]

/** One call of an outside program or of a person, as api/ tells it. `request` is the number that the caller got with the answer. */
export function recordCall(store: Store, entry: Parameters<Service["record"]>[0] & { request?: string }): void {
  const { caller } = entry, signIn = caller.kind === "person" ? store.tokens().find(token => token.id === caller.signIn) : null
  // What the Orchestrator did itself for the person who wrote to it. What came of a yes on a card is the person's own.
  if (caller.kind === "person" && caller.signIn.startsWith("orchestrator:")) return void record(store, { actor: "orchestrator", via: "orchestrator", from: "", action: entry.operation, target: entry.target, detail: entry.detail, person: caller.person.id, for: caller.person.name, ok: entry.ok ? undefined : false, ask: entry.ask ?? undefined, request: entry.request }, entry.at)
  record(store, {
    actor: caller.kind === "nobody" ? "unknown" : caller.kind === "program" ? caller.program.name : caller.person.name, via: VIA[caller.surface], from: entry.from,
    action: entry.operation, target: entry.target, detail: entry.detail, token: signIn ?? null, ok: entry.ok ? undefined : false, ask: entry.ask ?? undefined, request: entry.request,
    ...(caller.kind !== "nobody" && { person: caller.person.id }), ...(caller.kind === "program" && { program: caller.program.id, for: caller.person.name }),
  }, entry.at)
}

function byWhom(row: Row): Entry["by"] {
  const entry = toAudit(row), through = THROUGH[entry.via] ?? "factory"
  if (entry.program) return { kind: "program", id: entry.program, name: entry.actor, for: entry.for ?? null, through }
  if (entry.via === "orchestrator") return { kind: "agent", id: "orchestrator", name: "Quin", for: entry.for || null, through }
  if (entry.via === "system") return { kind: "service", id: "service", name: entry.actor === "system" ? "the factory" : entry.actor, for: null, through }
  return { kind: "person", id: entry.person || entry.actor || "unknown", name: entry.actor, for: null, through }
}
const toEntry = (row: Row): Entry => ({ id: row.id, at: row.at, by: byWhom(row), from: row.source, operation: row.action, target: row.target, detail: row.detail, ask: row.ask || null, ok: !!row.ok })

/** The newest first. `by` is a person or a program by its id. A part goes on after the last entry of the part before, so nothing is shown twice while new ones come. */
export function records(store: Store, input: Input<"records.list">): Output<"records.list"> {
  const where: string[] = [], args: Bind[] = [], limit = input.limit ?? 50
  const only = (what: string, ...values: Bind[]) => void (where.push(what), args.push(...values))
  if (input.after !== undefined) only("id<?", Number(/^r_(\d{1,15})$/.exec(input.after)?.[1] ?? no("wrong", "That is not a part of this list. Give the `next` of the last answer.", { at: "after" })))
  if (input.by !== undefined) only("(person=? OR program=?)", input.by, input.by)
  // Names begin the same way when a dot stands at the end. Compared letter by letter, so "%" and "_" mean themselves.
  if (input.operation?.endsWith(".")) only("substr(action,1,?)=?", input.operation.length, input.operation)
  else if (input.operation !== undefined) only("action=?", input.operation)
  if (input.target !== undefined) only("target=?", input.target)
  if (input.from !== undefined) only("at>=?", input.from)
  if (input.to !== undefined) only("at<?", input.to)
  const rows = store.sql.all(`SELECT * FROM audit ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`, ...args, limit + 1), items = rows.slice(0, limit)
  return { items: items.map(toEntry), next: rows.length > limit ? `r_${items.at(-1)!.id}` : null, mark: null }
}
