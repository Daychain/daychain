// The administrator's socket of a made-up service, and the few things behind it: who the owners are, and which codes are open.
// linux/README.md says what each call has to do.

import { chmodSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { AdminPerson } from "../../src/contract"

export type Settings = { name: string; door: string; admin: string; zone: string; port: null; localSignIn: boolean; computersMb: number }
/** Ends with 78 when they are wrong, as a service has to. */
export function readSettings(home: string): Settings {
  try { return JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as Settings } catch (error) {
    console.error(`config.json is not valid JSON: ${(error as Error).message}`)
    process.exit(78)
  }
}

export type Invite = { code: string; for: { device: string } | { person: string }; ends: number; wrong?: number }
export type Record = { owners: AdminPerson[]; invites: Invite[]; audit: string[]; keep(): void }
export function openRecord(home: string): Record {
  const file = join(home, "record.json"), kept = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Omit<Record, "keep">) : { owners: [], invites: [], audit: [] }
  return { ...kept, keep() { writeFileSync(`${file}.next`, JSON.stringify(this), { mode: 0o600 }); renameSync(`${file}.next`, file) } }
}

export function listen(path: string, mode: number, answer: (request: Request) => Promise<Response> | Response) {
  rmSync(path, { force: true })
  const server = Bun.serve({ unix: path, idleTimeout: 0, fetch: answer } as unknown as Parameters<typeof Bun.serve>[0])
  chmodSync(path, mode)
  return server
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n, i) => (i && i % 4 === 0 ? "-" : "") + LETTERS[n % 32]).join("")

export function serveAdmin(path: string, home: string, record: Record, is: { key: string; name: string; version: string; run: string }): void {
  /** What a test wants it to say, or how many steps should run. */
  const wish = <T>(name: string, usual: T): T => { try { return JSON.parse(readFileSync(join(home, `wish-${name}.json`), "utf8")) as T } catch { return usual } }
  const working = () => wish("working", 0)
  const state = () => ({ ...is, ready: true, working: working(), waiting: wish("waiting", 0), holds: wish("holds", []), trouble: wish("trouble", null), owners: record.owners })
  listen(path, 0o600, async (request) => {
    const call = `${request.method} ${new URL(request.url).pathname}`, asks = (request.method === "POST" ? await request.json() : null) as unknown
    if (call === "GET /admin/state") return Response.json(state())
    if (call === "POST /admin/restart") {
      const wait = setInterval(() => { if (!working()) { clearInterval(wait); process.exit(0) } }, 20)
      return Response.json(state())
    }
    if (call === "POST /admin/first-owner") {
      if (!record.owners.length) { record.owners.push({ id: crypto.randomUUID(), name: (asks as { name: string }).name }); record.keep() }
      return Response.json(record.owners[0])
    }
    if (call === "POST /admin/invites") {
      const { for: whose } = asks as Pick<Invite, "for">, person = "device" in whose ? record.owners.find(({ id }) => id === whose.device)?.name : whose.person
      if (!person) return Response.json({ error: "There is no such person.", code: "not-found" }, { status: 404 })
      const made = { code: newCode(), for: whose, ends: Date.now() + 15 * 60_000 }
      record.invites.push(made); record.audit.push(`invite for ${person}, by the server`); record.keep()
      return Response.json({ code: made.code, ends: made.ends, person })
    }
    return Response.json({ error: "There is no such call.", code: "not-found" }, { status: 404 })
  })
}
