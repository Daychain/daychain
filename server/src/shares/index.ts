// One goal shown to somebody who has no sign-in here, until a date. As a page of the factory, which closes when it ends, or as a file, which nobody can
// take back and which says so. The secret stands behind the "#" of the link, so no server and no preview of a message gets it.

import { randomBytes, randomInt, timingSafeEqual } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"
import type { Given, Handlers, Output } from "../../../api/contract"
import { json } from "../http/answers"
import { no } from "../no"
import { pageOf } from "../page"
import type { Log, WorkMore } from "../parts"
import type { PeopleHere } from "../people"
import { needRole, signedIn } from "../people/operations"
import { allows } from "../people/roles"
import { digest } from "../people/codes"
import type { Id, Millis } from "../protocol"
import { steady } from "../steady"
import type { Store } from "../store"
import { asFile, PAGE, PAGE_CSS, PAGE_JS, shown } from "./page"

const DAY = 24 * 3_600_000
/** So many pages of one share may be open at a time. A link that was passed on to everybody must not take the factory's connections. */
const OPEN_MOST = 20
const BEAT_MS = 20_000
type Share = { id: Id; project: Id; goal: Id; by_person: Id; form: "page" | "file"; hash: string | null; made: Millis; ends: Millis; opened: number; ended: Millis | null }

export type Shares = {
  handlers: Handlers
  /** Answers everything under /shared/. Nobody is signed in there. */
  fetch(request: Request, path: string, timeout: (seconds: number) => void): Promise<Response>
  /** The file of a share, for whoever is signed in here. Null when it ended. */
  file(id: Id): { name: string; body: string } | null
  /** Closes the pages of what has ended, also of what a person who left had shown. Runs by itself. */
  tick(): void
  close(): void
}

export function openShares(o: { store: Store; people: PeopleHere; home: string; now?: () => Millis; address(): string | null; goal: WorkMore["goal"]; log?: Log }): Shares {
  const { one, all, run } = o.store.sql, now = o.now ?? Date.now, folder = join(o.home, "shares")
  const open = new Map<Id, Set<(over: boolean) => void>>()
  const get = (id: Id): Share | null => one<Share>("SELECT * FROM share WHERE id=?", id)
  const live = (share: Share | null): share is Share => share !== null && share.ended === null && share.ends > now()
  const fileOf = (id: Id) => join(folder, `${id}.html`)

  const picture = async (project: Id, goal: Id): Promise<Output<"goals.get">> => {
    if (!o.goal) return no("not-built", "Goals cannot be shown yet: the engine of this project does not give them to the service.")
    return (await o.goal(project, goal)) ?? no("not-found", "There is no goal with that id in this project.", { at: "goal" })
  }
  function close(id: Id): void {
    for (const end of [...(open.get(id) ?? [])]) end(true)
    rmSync(fileOf(id), { force: true })
  }
  function tick(): void {
    for (const id of open.keys()) if (!live(get(id))) close(id)
    for (const { id } of all<{ id: Id }>("SELECT id FROM share WHERE form='file' AND (ended IS NOT NULL OR ends<=?)", now())) rmSync(fileOf(id), { force: true })
  }
  // A page has to close soon after its end, and whoever left has nothing open any more.
  const quietly = steady({ says: "Pages that ended could not be closed", tell: (level, line) => o.log?.add(level, "service", line) })
  const timer = setInterval(() => void quietly(tick), 5_000)
  timer.unref?.()
  o.people.onEnded(({ person }) => void (person && quietly(tick)))

  async function show(id: Id, request: Request, timeout: (seconds: number) => void): Promise<Response> {
    const gone = () => json(410, { error: "This is not shown any more." })
    const body = (await request.text().then(text => (text.length < 1_000 ? JSON.parse(text) : null)).catch(() => null)) as { secret?: unknown; again?: unknown } | null
    const share = get(id), given = Buffer.from(digest(`${id}:${typeof body?.secret === "string" ? body.secret : ""}`))
    // The same answer for what never was, what ended and what somebody guessed.
    if (!live(share) || share.form !== "page" || !share.hash || !timingSafeEqual(given, Buffer.from(share.hash))) return gone()
    const here = open.get(id) ?? new Set()
    if (here.size >= OPEN_MOST) return json(429, { error: "Too many people look at this now. Try again later." }, { "retry-after": "60" })
    const goal = shown(await picture(share.project, share.goal), share.ends)
    if (!live(get(id))) return gone()
    if (body?.again !== true) run("UPDATE share SET opened=opened+1 WHERE id=?", id)
    timeout(0)
    const send = new TextEncoder()
    let end = (_over: boolean) => {}
    const stream = new ReadableStream<Uint8Array>({
      start(to) {
        // Whether it is still shown may not be readable. Then it is closed: nobody sees more than somebody said yes to.
        const beat = setInterval(() => { try { if (live(get(id))) return to.enqueue(send.encode("\n")) } catch {} end(true) }, BEAT_MS)
        end = over => {
          if (!here.delete(end)) return
          clearInterval(beat)
          try { if (over) to.enqueue(send.encode(`${JSON.stringify({ over: true })}\n`)); to.close() } catch { /* The reader went first. */ }
        }
        here.add(end)
        open.set(id, here)
        to.enqueue(send.encode(`${JSON.stringify({ goal })}\n`))
      },
      cancel: () => end(false),
    })
    request.signal.addEventListener("abort", () => end(false))
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } })
  }

  const text = (type: string, body: string) => new Response(body, { headers: {
    "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex",
    "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  } })

  return {
    tick,
    close() {
      clearInterval(timer)
      for (const ends of open.values()) for (const end of [...ends]) end(false)
    },
    file(id) {
      const share = get(id)
      return live(share) && share.form === "file" && existsSync(fileOf(id)) ? { name: `${share.goal.replace(/[^\w-]/g, "_")}.html`, body: readFileSync(fileOf(id), "utf8") } : null
    },
    async fetch(request, path, timeout) {
      if (request.method === "GET" && path === "/shared/page.js") return text("text/javascript", PAGE_JS)
      if (request.method === "GET" && path === "/shared/page.css") return text("text/css", PAGE_CSS)
      const found = /^\/shared\/(sh_[a-z0-9]{10})(\/open)?$/.exec(path)
      if (found && request.method === "GET" && !found[2]) return text("text/html", PAGE)
      if (found?.[2] && request.method === "POST") return show(found[1]!, request, timeout)
      return json(404, { error: "There is nothing here." })
    },
    handlers: {
      "shares.create": {
        async run({ project, goal, days = 7, form = "file" }, at) {
          needRole(at, "owner")
          const address = o.address()
          if (form === "page" && !address) no("not-now", "This factory has no address that somebody outside can open. Set one, or give the goal as a file.", { at: "form" })
          const id = `sh_${Array.from({ length: 10 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[randomInt(32)]).join("")}`, ends = now() + days * DAY
          const secret = form === "page" ? randomBytes(24).toString("base64url") : null
          const looks = shown(await picture(project, goal), ends)
          run("INSERT INTO share(id, project, goal, by_person, form, hash, made, ends) VALUES(?,?,?,?,?,?,?,?)", id, project, goal, signedIn(at).person.id, form, secret && digest(`${id}:${secret}`), now(), ends)
          if (form === "page") return { data: { id, link: `${address}/shared/${id}#${secret}`, ends }, once: ["link"] } as Given<Output<"shares.create">>
          const page = asFile(looks), bytes = Buffer.from(page)
          mkdirSync(folder, { recursive: true, mode: 0o700 })
          chmodSync(folder, 0o700)
          writeFileSync(fileOf(id), page, { mode: 0o600, flag: "wx" })
          const data = { id, link: null, ends }
          return { data, file: { got: "file", type: "text/html; charset=utf-8", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("base64url"), fields: data, body: new Blob([bytes]).stream() } }
        },
        async would({ project, goal, days = 7, form = "file" }) {
          const { title } = shown(await picture(project, goal), 0), possible = form === "file" || o.address() !== null
          return {
            would: [`Somebody without a sign-in can read what was asked and agreed for "${title}", and whether it works. No costs, names, files or secrets.`, form === "page" ? `Whoever has the link can read it for ${days} day${days === 1 ? "" : "s"}. You can end it sooner.` : "Whoever has the file can keep it. Nobody can take it back."],
            possible, costs: null, files: [], ...(possible ? {} : { why: "Nobody outside can open a page of this factory, because it has no address for that. Give one with factory.change_settings, or take a file." }),
          }
        },
      },
      "shares.list": {
        async run(input, at) {
          signedIn(at)
          const found = all<Share>("SELECT * FROM share WHERE ended IS NULL AND ends>? ORDER BY made DESC, id", now())
          return pageOf(found.map(({ id, goal, by_person, ends, opened }) => ({ id, goal, by: o.people.book.known(by_person)?.name ?? by_person, ends, opened })), input)
        },
      },
      "shares.end": {
        async run({ id }, at) {
          const share = get(id) ?? no("not-found", "There is nothing shown with that id.", { at: "id" })
          const { person } = signedIn(at)
          if (share.by_person !== person.id && !allows(o.people.roleOf({ person: person.id, role: person.role }, share.project), "owner")) no("role", "This needs the owner role in its project.")
          run("UPDATE share SET ended=? WHERE id=? AND ended IS NULL", now(), id)
          close(id)
          return { ok: true }
        },
      },
    },
  }
}
