// Addresses with a key of their own to which other services send reports: Sentry, a monitor, a form on a website, a line of curl.
//
// Whoever knows the key is still a stranger. What comes in becomes a report from outside: it can be noted and counted, and it starts, orders, joins and
// closes nothing (reports.ts). The key only keeps out those who were never asked to send something here.
//
// A service may bring a key that it made itself. That one is kept sealed (their-keys.ts). Where it cannot be opened, as after a copy was put back on
// another computer, the owner is told to give it again.
//
//   POST /in/<inlet>         with the key as a bearer sign-in or as the password, or signed with it
//   POST /in/<inlet>/<key>   for a service that can be given an address and nothing else
//
// For somebody without the key every address looks the same, whether it is there or not, and nothing of what they send is read.

import type { Database } from "bun:sqlite"
import { createHmac, randomInt, timingSafeEqual } from "node:crypto"
import { isIP } from "node:net"
import type { ApiOptions, Handlers } from "../../../api/contract"
import type { Output } from "../../../api/operations"
import { isPublic } from "../../../api/src/webhooks"
import { sha256 } from "../../../engine/src/text"
import { No, no } from "../no"
import { pageOf } from "../page"
import type { Id, Millis } from "../protocol"
import { bodyIn, came, type Form } from "./inlet-forms"
import type { Loop } from "./loop"
import { DAY, INLETS_MOST, INLET_A_MINUTE, INLET_BYTES, INLET_KEPT, INLET_READ_A_MINUTE, INLET_SAME_MS, INLET_SIGNED_MS } from "./numbers"
import { sent } from "./reports"
import { isSealed, type Sealer } from "./their-keys"
import type { Taken } from "./types"
import { count, idOf, quote, typed, upper } from "./words"

type Shown = Output<"inlets.remove">
type Delivery = Output<"inlets.deliveries">["items"][number]
type Row = { id: Id; project: Id; name: string; form: Form; theirs: 0 | 1; before_until: Millis | null; made: Millis; last: Millis | null }
type Came = { id: number; inlet: Id; mark: string; type: string; at: Millis; tries: number; status: number; state: Delivery["state"]; says: string }

export type InletsOptions = {
  db: Database
  loop: Pick<Loop, "put" | "once" | "get">
  now(): Millis
  /** Where the keys lie: the file for what webhooks and inlets sign with. */
  secrets: ApiOptions["secrets"]
  /** For the keys that other services made. Left out: none can be kept. */
  sealer?: Sealer
  /** What an owner has to do about one address, or null when that is over. */
  trouble?(inlet: Id, what: { project: Id; what: string; fix: string } | null): void
  /** Throws "not-found" when there is no such project. */
  project(id: Id): void
  /** Whether work can come in for it. No: it was put away. */
  takes(project: Id): boolean
  /** The address from outside, or null, and the one on this computer. */
  address(): string | null
  here(): string
  log(line: string): void
}
export type Inlets = {
  handlers: Handlers
  /** Answers everything under /in/. */
  fetch(request: Request, path: string): Promise<Response>
  /** The project is taken off the list: its addresses and their keys are gone. */
  forget(project: Id): void
  /**
   * Every key of another service lies sealed with the key of the vault as it is now. At the start before the vault opens, because a key that moves to a
   * better place then lets go of the one from before. Before a copy is made, and after the recovery word put another key in the place of this one.
   */
  keys(): Promise<void>
}

const TABLES = `
  CREATE TABLE IF NOT EXISTS inlet(
    id TEXT PRIMARY KEY, project TEXT NOT NULL, name TEXT NOT NULL, form TEXT NOT NULL,
    -- 1: the other service signs with a key that it made itself.
    theirs INTEGER NOT NULL, before_until INTEGER, made INTEGER NOT NULL, last INTEGER
  ) STRICT, WITHOUT ROWID;
  -- What came in and what became of it. Never what was in it: what was noted of that is a report.
  CREATE TABLE IF NOT EXISTS inlet_delivery(
    id INTEGER PRIMARY KEY AUTOINCREMENT, inlet TEXT NOT NULL REFERENCES inlet(id) ON DELETE CASCADE, mark TEXT NOT NULL,
    type TEXT NOT NULL, at INTEGER NOT NULL, tries INTEGER NOT NULL, status INTEGER NOT NULL, state TEXT NOT NULL, says TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS inlet_delivery_mark ON inlet_delivery(inlet, mark);
`
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789"
const random = (): Buffer => Buffer.from(crypto.getRandomValues(new Uint8Array(32)))
/** The services that sign after Standard Webhooks want it in their form. In every other one it can stand in an address. */
const newKey = (form: Form): string => (form === "standard" ? `whsec_${random().toString("base64")}` : `dci_${random().toString("base64url")}`)
const NO_SEALER: Sealer = { seal: async () => { throw new Error("There is no place here to lock it away.") }, open: async () => null }
const same = (a: string, b: string): boolean => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)))

export function openInlets(o: InletsOptions): Inlets {
  const { db, loop, now, secrets } = o, sealer = o.sealer ?? NO_SEALER, tries = new Map<string, Millis[]>()
  /** What was opened or sealed while this runs, so that no message waits for the key of the vault, and so that another key can take it over. */
  const known = new Map<Id, { stored: string; value: string }>()
  /** What could not be opened, so that it is not tried again with every message. */
  const lost = new Map<Id, string | null>()
  db.run(TABLES)
  const all = <T>(sql: string, ...args: (string | number | null)[]): T[] => db.query(sql).all(...args) as T[]
  const one = <T>(sql: string, ...args: (string | number | null)[]): T | null => db.query(sql).get(...args) as T | null
  const run = (sql: string, ...args: (string | number | null)[]): number => db.query(sql).run(...args).changes
  const nameOf = (id: Id, which?: "before" | "theirs"): string => `inlet/${id}${which ? `/${which}` : ""}`
  const rowOf = (project: Id, id: Id): Row => { o.project(project); return one<Row>("SELECT * FROM inlet WHERE id=? AND project=?", id, project) ?? no("not-found", `There is no address ${quote(id, 40)} for reports in this project.`, { at: "inlet" }) }
  const urlOf = (id: Id): string => `${o.address() ?? o.here()}/in/${id}`

  /** Why nobody outside gets here, as far as this computer can know it. */
  function reach(): string | null {
    const address = o.address(), host = address === null ? "" : new URL(address).hostname.replace(/^\[|\]$/g, "")
    if (address === null) return `Only this computer can send something here, because the factory has no address on the internet. Once it has one, an owner enters it with: daychain factory:change-settings --address https://factory.example.com`
    const near = isIP(host) ? !isPublic(host) : !host.includes(".") || /\.(local|lan|internal|localhost|test|home\.arpa|ts\.net)$/i.test(host)
    return near ? `The address ${quote(address, 200)} belongs to a private network. A service on the internet cannot send anything here.` : null
  }
  const shown = (row: Row, gone = false): Shown => ({ id: row.id, project: row.project, name: row.name, form: row.form, url: urlOf(row.id), state: !gone && o.takes(row.project) ? "on" : "off", last: row.last, reach: gone ? null : reach() })

  /** What a person enters at the other service, step by step. The key is not in it. */
  function how({ form, theirs, id }: Row): string[] {
    const url = urlOf(id)
    if (form === "github") return ["Open the repository on GitHub, then Settings, Webhooks and Add webhook.", `Enter this as the Payload URL: ${url}`, "Choose application/json as the Content type, and enter the key as the Secret.", "Choose the events yourself. Workflow runs, issues and the alerts are understood here."]
    if (form === "sentry" && theirs) return [`Enter this at Sentry as the Webhook URL of your integration: ${url}`, "Switch on Alert Rule Action there, and choose this integration in an alert."]
    if (form === "sentry") return ["Enter the address with the key in it as the callback URL of the WebHooks plugin at Sentry.", "For an integration of your own at Sentry make another address, and give its Client Secret with --theirs."]
    if (form === "standard") return [`Enter this address at the other service: ${url}`, theirs ? "It signs with the key that you gave." : "Enter the key there as well. The service signs each message with it."]
    return [`Send a message to ${url} with the key as a bearer sign-in. The fields title and text are enough, and severity, kind, version and same are understood too.`, `For example: curl ${url} -H "Authorization: Bearer $KEY" -d title="The shop does not answer"`, "Can the other service only be given an address? Then enter the one with the key in it."]
  }
  const opened = (row: Row, key: string | null) => ({ data: { inlet: shown(row), secret: key, link: key === null || row.form === "standard" ? null : `${urlOf(row.id)}/${key}`, how: how(row) }, once: ["secret", "link"] })

  // ── The keys of other services ─────────────────────────────────────────────

  function found(id: Id, stored: string, value: string): string {
    known.set(id, { stored, value })
    lost.delete(id)
    o.trouble?.(id, null)
    return value
  }
  function missing({ id, project, name }: Row, stored: string | null): null {
    lost.set(id, stored)
    o.trouble?.(id, { project, what: `The key of the other service for the address ${quote(name, 80)} is not on this computer in a form that can be opened, as after a copy was put back. What that service sends is turned away.`, fix: `Give the key again: daychain inlets:renew ${id} --theirs <the key>` })
    return null
  }
  const sealed = (id: Id, value: string): Promise<string> => sealer.seal(value, nameOf(id, "theirs")).catch((error: Error) => no("not-now", `The key could not be locked away, so nothing was changed. ${error.message}`))
  /** What the other service signs with. Null: it cannot be had here. */
  async function theirKey(row: Row): Promise<string | null> {
    const name = nameOf(row.id, "theirs"), stored = secrets.get(name), had = known.get(row.id)
    if (lost.has(row.id) && lost.get(row.id) === stored) return null
    if (stored === null) return missing(row, stored)
    if (had?.stored === stored) return had.value
    // As a version before this one wrote it. keys() seals it.
    if (!isSealed(stored)) return stored
    const opens = await sealer.open(stored, name)
    // Meanwhile another one may have been given, or the address closed. Then nothing is said about the one that was read.
    return opens ? found(row.id, stored, opens.value) : secrets.get(name) === stored ? missing(row, stored) : null
  }
  async function keys(): Promise<void> {
    for (const row of all<Row>("SELECT * FROM inlet WHERE theirs=1")) {
      const name = nameOf(row.id, "theirs"), stored = secrets.get(name), had = known.get(row.id)
      if (stored === null) { missing(row, stored); continue }
      try {
        const opens = isSealed(stored) ? await sealer.open(stored, name) : { value: stored, old: true }
        // The key of the vault can have been changed for another since this was opened.
        const value = opens?.value ?? (had?.stored === stored ? had.value : null)
        const next = value === null || (opens && !opens.old) ? stored : await sealer.seal(value, name)
        // Meanwhile another one may have been given, or the address closed. That counts.
        if (secrets.get(name) !== stored) continue
        if (value === null) { missing(row, stored); continue }
        if (next !== stored) secrets.set(name, next)
        found(row.id, next, value)
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        o.log(`The key of the other service of an address could not be locked away or opened: ${why}`)
        o.trouble?.(row.id, { project: row.project, what: `The key of the other service for the address ${quote(row.name, 80)} could not be locked away or opened: ${why}`, fix: "Put that right, and start Daychain again." })
      }
    }
  }

  // ── What came in ───────────────────────────────────────────────────────────

  /** One line for each message, and the oldest go. `mark`: what it is known by when it comes again. */
  function note(inlet: Id, mark: string, line: Pick<Came, "type" | "status" | "state" | "says">): void {
    run("INSERT INTO inlet_delivery(inlet, mark, type, at, tries, status, state, says) VALUES(?,?,?,?,1,?,?,?)", inlet, mark, typed(line.type, 100) || "message", now(), line.status, line.state, line.says)
    run("DELETE FROM inlet_delivery WHERE inlet=?1 AND id NOT IN (SELECT id FROM inlet_delivery WHERE inlet=?1 ORDER BY at DESC, id DESC LIMIT ?2)", inlet, INLET_KEPT)
  }
  const last = (inlet: Id, mark: string, since: Millis): Came | null => one("SELECT * FROM inlet_delivery WHERE inlet=? AND mark=? AND at>=? ORDER BY id DESC LIMIT 1", inlet, mark, since)
  const again = (id: number): void => void run("UPDATE inlet_delivery SET tries=tries+1, at=? WHERE id=?", now(), id)
  /** Turned away. The same reason is one line in a day, however often it happens. */
  function away(row: Row, type: string, status: number, says: string, more: Record<string, string> = {}): Response {
    const mark = `away:${type}`, before = last(row.id, mark, now() - DAY)
    if (before) again(before.id); else note(row.id, mark, { type, status, state: "failed", says })
    return answer(status, status === 401 ? NOBODY : says, more)
  }

  /** At most so many in a minute. Null: there is room. Else the seconds until there is some. */
  function until(what: string, most: number): number | null {
    const at = now(), recent = (tries.get(what) ?? []).filter(then => at - then < 60_000)
    tries.set(what, recent)
    return recent.length < most ? null : Math.max(1, Math.ceil((recent[0]! + 60_000 - at) / 1_000))
  }
  /** The same, and counts this one when there is room. */
  function full(what: string, most = INLET_A_MINUTE): number | null {
    const wait = until(what, most)
    if (wait === null) tries.get(what)!.push(now())
    return wait
  }

  async function take(request: Request, path: string): Promise<Response> {
    const [, id, inPath] = /^\/in\/([\w-]{1,60})(?:\/([\w-]{1,200}))?\/?$/.exec(path) ?? [], { headers } = request
    if (request.method !== "POST") return answer(405, "Reports are sent here with POST.", { allow: "POST" })
    const row = id === undefined ? null : one<Row>("SELECT * FROM inlet WHERE id=?", id)
    if (!row) return answer(401, NOBODY)

    if (row.before_until !== null && row.before_until <= now()) { secrets.remove(nameOf(row.id, "before")); run("UPDATE inlet SET before_until=NULL WHERE id=?", row.id) }
    const own = [secrets.get(nameOf(row.id)), secrets.get(nameOf(row.id, "before"))].filter(key => key !== null)
    // When it cannot be read at this moment, the answer is still the one that every stranger gets.
    const theirs = row.theirs ? await theirKey(row).catch((error: Error) => { o.log(`The key of the other service of an address could not be opened: ${error.message}`); return null }) : null
    if (row.theirs && theirs === null) return full(`${row.id} away`) !== null ? answer(401, NOBODY) : away(row, "no key here", 401, "The key of the other service cannot be opened on this computer, so nobody can tell whether it is from there. It was not read. It is read again when an owner gives the key again.")
    const signing = theirs !== null ? [theirs] : row.form === "sentry" || row.form === "plain" ? [] : own
    const must = row.form === "standard" || row.theirs === 1, signature = signing.length ? signatureIn(row.form, headers) : null, given = inPath ?? keyIn(headers.get("authorization")), right = given !== null && own.some(key => same(given, key))
    if (signature === null && (must || !right)) {
      if (given === null && !must) return answer(401, NOBODY)
      // After so many in a minute the line is not written any more. The answer stays the same, or it would tell that there is such an address.
      if (full(`${row.id} away`) !== null) return answer(401, NOBODY)
      return away(row, must ? "without a signature" : "a wrong key", 401, must ? "It was not signed, so nobody can tell whether it is from the other service. It was not read." : "It came with a key that is not the one of this address. It was not read.")
    }
    // Only somebody who has the key takes the room of the others. With a signature that is known when all of it was read.
    const crowded = (): Response | null => { const wait = full(row.id); return wait === null ? null : away(row, "too many", 429, `More than ${INLET_A_MINUTE} messages came in a minute. Those above that were turned away.`, { "retry-after": String(wait) }) }
    // Only wrong signatures count here. Otherwise whoever sends those would use up the room of the service that signs rightly.
    const wrong = `${row.id} signed`, wait = signature === null ? null : until(wrong, INLET_READ_A_MINUTE)
    if (wait !== null) return away(row, "too many wrong signatures", 429, `More than ${INLET_READ_A_MINUTE} messages with a wrong signature came in a minute. Until that is over, nothing here is read. When it goes on, make another address and close this one.`, { "retry-after": String(wait) })
    const early = signature === null ? crowded() : null
    if (early) return early
    if (!o.takes(row.project)) return away(row, "put away", 409, "This project is put away, so nothing is taken for it.")

    const raw = await bytesOf(request)
    if (raw === null) return away(row, "too large", 413, `It was larger than ${INLET_BYTES / 1_000} KB, or it took too long to arrive.`)
    if (signature !== null && !signing.some(key => signed(row.form, headers, raw, key, now())) && (full(wrong, INLET_READ_A_MINUTE), true)) return away(row, "a wrong signature", 401, `Its signature is not right, so it was not read. Look whether the other service has the key of this address${row.form === "standard" ? ", and whether its clock is right" : ""}.`)
    const late = signature === null ? null : crowded()
    if (late) return late
    let message: ReturnType<typeof came>
    try { message = came(row.form, headers, await bodyIn(raw, headers.get("content-type"))) } catch {
      // It will be the same the next time, so it is not sent again: with a 500 a service would go on for ever.
      return away(row, "not read", 400, "It could not be read. What is in it is packed too deep, or its form is broken. Nothing was noted.")
    }

    // What the other service calls it. Without that the same words again in a few minutes are the same message, sent twice.
    const number = headers.get("webhook-id") ?? headers.get("svix-id") ?? headers.get("x-github-delivery") ?? headers.get("request-id") ?? headers.get("idempotency-key"), mark = number ? `id:${sha256(number)}` : `body:${sha256(raw)}`
    const work = (): void => {
      const taken = message.reports.map(({ same, hole, ...report }) => {
        const made = sent({ project: row.project, inlet: row.id, name: row.name, payload: report, at: now() })
        // Without words of its own the title says it all, and not the message once more as it came.
        return { ...report, ...loop.put({ ...made, ...(!report.text && !report.stack && { text: "" }), ...(same && { key: `${row.id}:${same}` }), ...(hole && { hole }), ...(signature === null && { unsigned: true as const }) }) }
      })
      note(row.id, mark, { type: message.type, status: 202, state: taken.length && taken.every(one => !one.taken) ? "given-up" : "done", says: saysOf(taken) || message.says })
      run("UPDATE inlet SET last=? WHERE id=?", now(), row.id)
    }
    const before = last(row.id, mark, number ? 0 : now() - INLET_SAME_MS), first = number ? loop.once("inlet", `${row.id}:${mark}`, work).first : before === null
    if (!number && first) db.transaction(work).immediate()
    if (!first && before) again(before.id)
    return headers.get("accept")?.includes("text/html") ? new Response("Thank you. Your message has arrived.\n", { status: 202, headers: { ...HEAD, "content-type": "text/plain; charset=utf-8" } }) : answer(202, first ? "It has arrived." : "It was here before.")
  }

  /** What a person reads of it. The words of the message stand in quotation marks. */
  function saysOf(all: (Taken & { title: string })[]): string {
    const lines = all.map(one => (!one.taken ? one.why : `${one.is === "new" ? "Noted as" : "Counted at"} ${idOf(one.number)}: ${quote(loop.get(one.number)?.title ?? "", 100)}.`))
    return lines.length > 3 ? `${upper(count(lines.length, "thing"))} came at once. ${lines.slice(0, 3).join(" ")} And ${count(lines.length - 3, "more", "more")}.` : lines.join(" ")
  }

  // ── The calls ──────────────────────────────────────────────────────────────

  function remove(id: Id): void {
    for (const which of [undefined, "before", "theirs"] as const) secrets.remove(nameOf(id, which))
    known.delete(id)
    lost.delete(id)
    o.trouble?.(id, null)
    run("DELETE FROM inlet_delivery WHERE inlet=?", id)
    run("DELETE FROM inlet WHERE id=?", id)
    for (const what of [id, `${id} away`, `${id} signed`]) tries.delete(what)
  }
  const would = (...lines: string[]) => ({ would: lines, possible: true, costs: null, files: [] })
  /** The key of the other service, when that makes one itself. */
  function theirsFor(form: Form, given: string | undefined): string | null {
    const key = given?.trim()
    if (key === undefined) return null
    if (form !== "sentry" && form !== "standard") return no("wrong", "Only Sentry and services that follow Standard Webhooks sign with a key of their own. Leave it out, and enter the key of this address at the other service.", { at: "theirs" })
    return key.length < 16 || /\s/.test(key) || (form === "standard" && !Buffer.from(key.replace(/^whsec_/, ""), "base64").length) ? no("wrong", "That is no key of the other service. It is one long word.", { at: "theirs" }) : key
  }
  const handlers: Handlers = {
    "inlets.list": { async run({ project, ...page }) { o.project(project); return pageOf(all<Row>("SELECT * FROM inlet WHERE project=? ORDER BY made DESC, id", project).map(row => shown(row)), page) } },
    "inlets.create": {
      async run({ project, name, form = "plain", theirs }) {
        o.project(project)
        const key = theirsFor(form, theirs), called = typed(name, 200) || no("wrong", "It needs a name.", { at: "name" })
        const id = `in_${Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`
        // Sealed before the rest is looked at: from there on nothing waits, so what was seen still holds when it is written.
        const stored = key === null ? null : await sealed(id, key)
        o.project(project)
        if (!o.takes(project)) no("not-now", "This project is put away. Bring it back first with projects.restore.")
        if (one<{ n: number }>("SELECT count(*) n FROM inlet WHERE project=?", project)!.n >= INLETS_MOST) no("not-now", `This project has ${INLETS_MOST} addresses for reports, and that is the most. Remove one first.`)
        const row: Row = { id, project, name: called, form, theirs: key === null ? 0 : 1, before_until: null, made: now(), last: null }, mine = key === null ? newKey(form) : null
        // The key first: an address without one would be there and take nothing.
        secrets.set(nameOf(id, mine === null ? "theirs" : undefined), mine ?? stored!)
        try { run("INSERT INTO inlet VALUES(?,?,?,?,?,?,?,?)", id, project, called, form, row.theirs, null, row.made, null) } catch (error) { remove(id); throw error }
        if (key !== null) found(id, stored!, key)
        return opened(row, mine)
      },
      would: async ({ name, form = "plain" }) => would(`Makes an address with the name ${quote(name, 200)}. Whoever has its key can send reports to this project${form === "plain" ? "" : ` in the form of ${{ github: "GitHub", sentry: "Sentry", standard: "Standard Webhooks" }[form]}`}.`, "What comes in is noted as words from outside. Nothing begins by it."),
    },
    "inlets.renew": {
      async run({ project, inlet, theirs }) {
        const row = rowOf(project, inlet), key = theirsFor(row.form, theirs)
        if (row.theirs) {
          const value = key ?? no("wrong", "The other service signs with a key of its own. Make a new one there and give it here.", { at: "theirs" })
          const stored = await sealed(row.id, value), still = rowOf(project, inlet)
          secrets.set(nameOf(still.id, "theirs"), stored)
          found(still.id, stored, value)
          return opened(still, null)
        }
        if (key !== null) no("wrong", "This address has a key of ours. Make another address for a service that brings its own.", { at: "theirs" })
        const old = secrets.get(nameOf(row.id)), mine = newKey(row.form), until = now() + DAY
        if (old !== null) secrets.set(nameOf(row.id, "before"), old)
        secrets.set(nameOf(row.id), mine)
        run("UPDATE inlet SET before_until=? WHERE id=?", old === null ? null : until, row.id)
        return opened({ ...row, before_until: until }, mine)
      },
      async would({ project, inlet }) { const row = rowOf(project, inlet); return would(`Gives the address ${quote(row.name, 200)} a new key. ${row.theirs ? "The old one stops working at once." : "The old one still works for a day."}`) },
    },
    "inlets.deliveries": {
      async run({ project, inlet, ...page }) {
        const row = rowOf(project, inlet)
        return pageOf(all<Came>("SELECT * FROM inlet_delivery WHERE inlet=? ORDER BY at DESC, id DESC", row.id).map(({ id, type, at, tries, status, state, says }): Delivery => ({ id: `msg_${id}`, type, at, tries, status, state, says })), page)
      },
    },
    "inlets.remove": {
      async run({ project, inlet }) { const row = rowOf(project, inlet); remove(row.id); return shown(row, true) },
      async would({ project, inlet }) { return would(`Closes the address ${quote(rowOf(project, inlet).name, 200)} for good. What the other service sends after that is turned away.`) },
    },
  }

  return {
    handlers,
    keys,
    async fetch(request, path) {
      try { return await take(request, path) } catch (error) {
        // The path can have a key in it, so it is in no line.
        o.log(`A message to an address for reports could not be taken: ${error instanceof Error ? error.message : String(error)}`)
        return error instanceof No ? answer(error.status, error.message) : answer(500, "It could not be taken. Send it again later.")
      }
    },
    forget(project) { for (const { id } of all<{ id: Id }>("SELECT id FROM inlet WHERE project=?", project)) remove(id) },
  }
}

// ── What a request brings ────────────────────────────────────────────────────

const NOBODY = "There is no such address, or the key is not the right one.", HEAD = { "cache-control": "no-store", "x-content-type-options": "nosniff" }
const answer = (status: number, says: string, more: Record<string, string> = {}): Response => Response.json(status < 400 ? { taken: true, says } : { error: says }, { status, headers: { ...HEAD, ...more } })

/** The key as a bearer sign-in, or as the password when a service only knows a name and a password. */
function keyIn(header: string | null): string | null {
  const [, how, value] = /^(bearer|basic) +(\S{1,1000})$/i.exec(header?.trim() ?? "") ?? []
  if (value === undefined) return null
  return how!.toLowerCase() === "bearer" ? value : Buffer.from(value, "base64").toString("utf8").split(":").slice(1).join(":")
}
const standards = (headers: Headers, what: string): string => headers.get(`webhook-${what}`) ?? headers.get(`svix-${what}`) ?? ""
const signatureIn = (form: Form, headers: Headers): string | null => (form === "github" ? headers.get("x-hub-signature-256") : form === "sentry" ? headers.get("sentry-hook-signature") : form === "standard" ? standards(headers, "signature") || null : null)
function signed(form: Form, headers: Headers, raw: Buffer, key: string, now: Millis): boolean {
  const given = signatureIn(form, headers) ?? ""
  if (form !== "standard") return same(given.toLowerCase(), `${form === "github" ? "sha256=" : ""}${createHmac("sha256", key).update(raw).digest("hex")}`)
  const id = standards(headers, "id"), at = standards(headers, "timestamp")
  // An old message with its signature could otherwise be sent again by whoever has seen it.
  if (!id || !/^\d{1,12}$/.test(at) || Math.abs(now - Number(at) * 1_000) > INLET_SIGNED_MS) return false
  const right = `v1,${createHmac("sha256", Buffer.from(key.replace(/^whsec_/, ""), "base64")).update(`${id}.${at}.`).update(raw).digest("base64")}`
  return given.split(" ").some(one => same(one, right))
}
/** All of it, or null when it is too much or takes too long. */
async function bytesOf(request: Request): Promise<Buffer | null> {
  if (Number(request.headers.get("content-length") ?? 0) > INLET_BYTES) return null
  const parts: Uint8Array[] = [], end = Date.now() + 30_000
  let bytes = 0
  if (request.body) for await (const part of request.body as unknown as AsyncIterable<Uint8Array>) {
    if ((bytes += part.length) > INLET_BYTES || Date.now() > end) return null
    parts.push(part)
  }
  return Buffer.concat(parts)
}
