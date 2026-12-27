// A made-up product that is live, for the tests and for looking at the pages before a factory can do it. `liveFactory` keeps
// what is changed and lets long work take its time, so that a page can be walked through as with a real one.

import type { Output } from "../../../api/operations"
import type { DataCopy, Domain, LiveOffer, LivePlace, Release } from "./words"

type Job = Output<"jobs.get">
type Ask = Output<"asks.get">

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** The rows of the table for what no factory can do yet. Taken from the catalogue; `samples.test.ts` holds them against it. */
export const SOON = {
  "releases.list": "get ~/releases", "releases.get": "get ~/releases/{release}", "releases.prepare": "once ~/releases", "releases.word": "safe ~/releases/{release}/word", "releases.go_live": "once ~/releases/{release}/go-live owner",
  "releases.refuse": "safe ~/releases/{release}/refuse", "releases.watch": "get ~/releases/{release}/watch", "releases.roll_back": "once ~/releases/{release}/roll-back",
  "places.list": "get ~/places", "places.get": "get ~/places/{place}", "places.look": "safe ~/places/look", "places.create": "once ~/places owner", "places.change": "safe ~/places/{place}/change owner", "places.stop": "safe ~/places/{place}/stop",
  "places.start": "safe ~/places/{place}/start", "places.allow_alone": "safe ~/places/{place}/allow-alone owner", "places.logs": "get ~/places/{place}/logs member", "places.remove": "once ~/places/{place}/remove owner",
  "domains.add": "once ~/places/{place}/domains owner", "domains.check": "safe ~/places/{place}/domains/{host}/check", "domains.remove": "safe ~/places/{place}/domains/{host}/remove owner",
  "copies.list": "get ~/places/{place}/copies", "copies.create": "once ~/places/{place}/copies", "copies.check": "once ~/places/{place}/copies/{copy}/check", "copies.restore": "once ~/places/{place}/copies/{copy}/restore owner",
  "factory.move": "once /move owner",
} as const
/** Whether an address belongs to what is made up here. */
export const isLive = (path: string): boolean => /^\/projects\/[^/]+\/(releases|places)(\/|\?|$)|^\/move$/.test(path)

const release = (id: string, name: string, state: Release["state"], more: Partial<Release> = {}): Release => ({
  id, project: "shop", name, state, why: "", commit: `${id}f1c2ab`, content: `sha256:${id}`, goals: [], passed: 6, unproven: [], data: "none", replaces: null, back: "Customers wait about two seconds.", at: null, url: null, watched: null, ...more,
})
/** `goals`: real goals of the stand-in, so that their pictures and links are there. */
export const releasesOf = (now: number, goals: readonly string[] = []): Release[] => [
  release("15", "Customers can search for plants by name", "ready", { goals: goals.slice(0, 1), unproven: ["Search on a slow phone line"], passed: 5, data: "adds", replaces: "14", back: "Customers wait about two seconds. A search that somebody saved is not lost." }),
  release("14", "Reminders to water, by mail", "live", { goals: goals.slice(1, 2), at: now - 26 * HOUR, replaces: "13", url: "https://shop.garden.example", watched: "Watched for 14 days. Nothing came back until now." }),
  release("13", "The basket keeps the address", "replaced", { goals: goals.slice(2, 3), at: now - 8 * DAY, replaces: "12" }),
  release("12", "Pay with a gift card", "went_back", { at: now - 12 * DAY, why: "Paying failed for three customers, so it went back after 11 minutes.", replaces: "11" }),
  release("11", "A page for every plant", "replaced", { at: now - 30 * DAY }),
]
export const offerOf = (now: number): LiveOffer => ({
  id: "of_3", release: "15", place: "live", addresses: ["https://shop.garden.example"],
  changes: ["Customers find a plant by typing a part of its name.", "The last five searches stay on their phone."],
  lines: ["Visitors wait about two seconds while it changes over.", "A copy of the data is made first."],
  hosts: ["api.payments.example"], secrets: ["PAYMENTS"], minds: ["It keeps something new: the last searches of a customer."], seen: "sha256:9f2c", ends: now + 3 * DAY,
})
const domain = (host: string, state: Domain["state"], more: Partial<Domain> = {}): Domain => ({ host, state, why: "", records: [], ends: null, ...more })
export const placesOf = (now: number): LivePlace[] => [
  {
    id: "live", project: "shop", kind: "live", server: "here", state: "well", says: "It answers in 80 ms, with no errors.", release: "14", since: now - 26 * HOUR,
    domains: [domain("shop.garden.example", "ok", { ends: now + 61 * DAY }), domain("www.garden.example", "waits_for_records", { why: "One entry is not there yet.", records: [{ type: "CNAME", name: "www", value: "shop.garden.example" }] })],
    settings: { SHOP_NAME: "Garden shop", CURRENCY: "EUR" }, memoryMb: 512, diskMb: 2_048, backMinutes: null, liveUntil: null, version: "v7",
  },
  { id: "trial", project: "shop", kind: "trial", server: "here", state: "well", says: "It answers in 95 ms.", release: "15", since: now - 2 * HOUR, domains: [], settings: { SHOP_NAME: "Garden shop, trial" }, memoryMb: 256, diskMb: 512, backMinutes: null, liveUntil: null, version: "v2" },
]
const copy = (id: string, at: number, why: DataCopy["why"], checked: DataCopy["checked"]): DataCopy => ({ id, place: "live", release: "14", at, why, bytes: 4_821_300, checked, onlyHere: true, until: at + 30 * DAY })
export const copiesOf = (now: number): DataCopy[] => [
  copy("cp_8", now - 5 * HOUR, "daily", { at: now - 5 * HOUR, ok: true, says: "1,204 customers and 3,118 orders" }),
  copy("cp_7", now - 26 * HOUR, "before_change", { at: now - 26 * HOUR, ok: true, says: "1,198 customers and 3,090 orders" }),
  copy("cp_6", now - 29 * HOUR, "daily", null),
  copy("cp_5", now - 53 * HOUR, "daily", { at: now - 53 * HOUR, ok: false, says: "The list of orders ends in the middle" }),
]
const WROTE = ["GET /plants?find=fern 200 in 41 ms", "The mail to 14 customers went out", "GET /basket 200 in 22 ms", "<b>Not bold</b> <img src=x onerror=alert(1)> asked for a page that is not there", "Paying took 6.1 s, longer than usual", "POST /orders 201 in 180 ms"]

type Asked = { method: string; path: string; body: Record<string, unknown> }
type Work = { job: Job; steps: readonly string[]; end: () => unknown; fails?: string }
type Options = {
  /** Makes an answer with a number of its own: 202 for something that goes on, 4xx for a refusal. */
  said: (status: number, body: unknown) => unknown
  goals?: readonly string[]
  /** How long one step takes. */
  pace?: number
  /** What a person has to say yes to first, as in `me.asks`. */
  asks?: readonly string[]
}

/** The project that has it is the one that is asked for. The routes are those of `calls/stand-in.ts`. */
export function liveFactory({ said, goals, pace = 0, asks = [] }: Options) {
  const start = Date.now()
  const has = { releases: releasesOf(start, goals), places: placesOf(start), copies: copiesOf(start), offer: offerOf(start) as LiveOffer | null, jobs: new Map<string, Work>(), asks: new Map<string, { ask: Ask; then: () => unknown }>(), moved: null as string | null }
  const no = (status: number, code: string, detail: string): unknown => said(status, { code, title: code, detail, next: "", retry: null, request: "rq_9" })
  const page = (items: readonly unknown[]) => ({ items, next: null, mark: null })
  const by = { kind: "person", id: "anna", name: "Anna Berg", for: null } as unknown as Job["by"]
  let count = 0

  /** How far it is by now. The first look after its end does what it was for. */
  const lookAt = (work: Work): Job => {
    const { job, steps } = work
    if (job.ended) return job
    const at = pace ? Math.floor((Date.now() - job.made) / pace) : steps.length
    if (at < steps.length) return Object.assign(job, { says: steps[at]!, part: at / steps.length })
    if (work.fails) return Object.assign(job, { state: "failed", ended: Date.now(), says: work.fails, error: { code: "refused", detail: work.fails } })
    return Object.assign(job, { state: "done", ended: Date.now(), part: 1, says: steps.at(-1)!, result: work.end() })
  }
  const work = (operation: string, project: string | null, steps: readonly string[], end: () => unknown, fails?: string): unknown => {
    const job = { id: `job_live_${(count += 1)}`, operation, project, by, state: "running", says: steps[0]!, part: 0, result: null, error: null, made: Date.now(), ended: null } as unknown as Job
    has.jobs.set(job.id, { job, steps, end, fails })
    return said(202, { ...job })
  }
  /** Asks a person first, where that is needed. */
  const first = (operation: string, project: string | null, input: Record<string, unknown>, does: string[], then: () => unknown): unknown => {
    if (!asks.includes(operation)) return then()
    const ask = { id: `ask_live_${(count += 1)}`, code: "K7QM", operation, input, project, by, does, costs: null, words: null, seen: "sha256:77", made: Date.now(), ends: Date.now() + 10 * MINUTE, state: "open", settledBy: null, carried: null, result: null, ways: ["daychain confirm K7QM"] } as unknown as Ask
    has.asks.set(ask.id, { ask, then })
    return said(202, { ...ask })
  }
  const backSays = (one: Release): string[] => [`Customers get version ${one.replaces} again.`, one.data === "breaks" ? "214 orders since yesterday, 16:05 are set aside. They do not come back by themselves." : "No order and no customer is lost.", one.back]

  /** What a yes or a no in the window of the system does. */
  function settle(id: string, yes: boolean): Ask | null {
    const it = has.asks.get(id)
    if (!it) return null
    // Long work stands in the result as what it is, so that whoever asked can follow it.
    const end = yes ? (it.then() as { body?: unknown }) : null
    Object.assign(it.ask, { state: yes ? "yes" : "no", settledBy: by, ...(yes ? { carried: "done", result: end?.body ? { job: end.body } : end } : {}) })
    return it.ask
  }

  /** What would happen, for the header that only asks. */
  function would({ path, body }: Asked): string[] {
    const [, , , noun, id, what] = path.split("?")[0]!.split("/")
    const live = has.releases.find((one) => one.id === id)
    if (noun === "releases" && what === "roll-back" && live) return backSays(live)
    if (what === "stop") return ["Your customers get a page that says that the shop is closed for a while.", "Orders and customers are kept."]
    if (what === "start") return ["Your customers reach the shop again, with version 14."]
    if (what === "remove") return ["Your customers do not reach the shop any more.", "A copy of its data is made first. After 30 days it is gone for good."]
    if (what === "change") return ["The settings count from the next version on. Nothing changes for your customers now."]
    if (what === "allow-alone") return ["A version goes to your customers without a question, as long as it changes nothing that only a person decides."]
    if (what === "domains") return [`${String(body.host)} belongs to this place from then on.`, "Its name stands in a public list of certificates later."]
    if (noun === "places" && !id) return [`Makes the place “${String(body.place)}”. Nothing runs there yet.`]
    if (what === "copies") return ["The shop is off for about 20 seconds.", "A copy of the present data is made first."]
    return ["It is done, and stands in the record."]
  }

  function answer(asked: Asked): unknown {
    const { method, path, body } = asked
    const at = path.split("?")[0]!
    const write = method === "POST"
    const query = new URLSearchParams(path.split("?")[1] ?? "")
    if (at.startsWith("/jobs/")) {
      const it = has.jobs.get(at.split("/")[2]!)
      return it ? { ...lookAt(it) } : undefined
    }
    if (at.startsWith("/asks/")) {
      const it = has.asks.get(at.split("/")[2]!)
      // Escape and "Not now" take it back. Nothing of it happens then.
      if (it && write && it.ask.state === "open") Object.assign(it.ask, { state: "withdrawn" })
      return it ? { ...it.ask } : undefined
    }
    if (at === "/move") return work("factory.move", null, ["The new computer is looked at.", "Everything goes over.", "It answers there."], () => (has.moved = String(body.to)))
    const [, , project, noun, id, what, sub, act] = at.split("/").map(decodeURIComponent) as string[]
    const mine = <T extends { project: string }>(one: T): T => ({ ...one, project: project! })

    if (noun === "releases") {
      if (!id) {
        if (!write) return page(has.releases.map(mine))
        const one = release(String(Math.max(...has.releases.map((each) => Number(each.id))) + 1), String(body.name ?? "What is finished since then"), "checking", { why: "It is tried the way your customers get it.", passed: 0 })
        has.releases.unshift(one)
        return mine(one)
      }
      const one = has.releases.find((each) => each.id === id)
      if (!one) return no(404, "not-found", "This version is not there.")
      const offer = has.offer?.release === one.id ? has.offer : null
      const live = has.places.find((place) => place.id === "live")!
      switch (what) {
        case undefined: return { release: mine(one), offer }
        case "watch": return { release: mine(one), ok: live.state === "well" ? true : live.state === "down" || live.state === "slow" ? false : null, lines: live.state === "well" ? ["2,310 visitors, and no errors.", "Pages answer in 80 ms, as fast as before.", "Every reminder that was due went out."] : ["412 of 520 visitors saw an error since 10:38.", "The page with the basket answers with an error."] }
        case "word": return Object.assign(offer!, { changes: body.changes, seen: "sha256:a1" })
        case "refuse": return ((has.offer = null), mine(Object.assign(one, { state: "not_ready", why: String(body.note) })))
        case "go-live":
          if (body.seen !== offer?.seen) return no(409, "changed", "The offer is not the one you saw any more. Read releases.get again.")
          return first("releases.go_live", project!, body, [`Puts version ${one.id} in front of customers at shop.garden.example.`, ...offer!.lines], () =>
            work("releases.go_live", project!, ["A copy of the data is made.", "The new version starts beside the old one.", "It answers. Visitors are sent over.", "The first visitors are looked at."], () => {
              for (const each of has.releases) if (each.state === "live") each.state = "replaced"
              Object.assign(one, { state: "live", at: Date.now(), watched: "It is live, and we look whether it does well.", url: "https://shop.garden.example" })
              Object.assign(live, { release: one.id, since: Date.now(), state: "well", says: "It answers in 84 ms, with no errors." })
              has.offer = null
              return one
            }),
          )
        case "roll-back":
          if (one.data === "breaks" && !body.data) return no(409, "refused", "214 orders that came in since then would be lost. Only an owner can say that.")
          return first("releases.roll_back", project!, body, backSays(one), () =>
            work("releases.roll_back", project!, [`Version ${one.replaces} starts beside this one.`, "It answers. Visitors are sent over."], () => {
              const before = has.releases.find((each) => each.id === one.replaces)
              Object.assign(one, { state: "went_back", why: "Anna Berg went back." })
              if (before) Object.assign(before, { state: "live", at: Date.now(), replaces: null })
              Object.assign(live, { release: one.replaces, since: Date.now(), state: "well", says: "It answers in 79 ms, with no errors." })
              return one
            }),
          )
        default: return undefined
      }
    }
    if (noun !== "places") return undefined
    if (id === "look") {
      const far = typeof body.server === "string"
      return { ok: !far, lines: [{ what: "A program that runs containers", ok: true, found: "It is there, and answers", fix: null }, { what: "Memory", ok: true, found: "9 GB are free", fix: null }, far ? { what: "The ports for visitors", ok: false, found: "Another program uses them", fix: "Ask whoever looks after this server to free ports 80 and 443." } : { what: "The ports for visitors", ok: true, found: "Nobody uses them", fix: null }] }
    }
    if (!id) {
      if (!write) return page(has.places.map(mine))
      const one: LivePlace = { id: String(body.place), project: project!, kind: (body.kind as LivePlace["kind"]) ?? "live", server: String(body.server ?? "here"), state: "empty", says: "Nothing runs there yet.", release: null, since: null, domains: [], settings: (body.settings as Record<string, string>) ?? {}, memoryMb: Number(body.memoryMb ?? 512), diskMb: 2_048, backMinutes: null, liveUntil: null, version: "v1" }
      return first("places.create", project!, body, would(asked), () => (has.places.push(one), one))
    }
    const place = has.places.find((each) => each.id === id)
    if (!place) return no(404, "not-found", "This place is not there.")
    const changed = (more: Partial<LivePlace>): LivePlace => mine(Object.assign(place, more, { version: `v${Number(place.version.slice(1)) + 1}` }))
    switch (what) {
      case undefined: return mine(place)
      case "change": return changed({ settings: (body.settings as Record<string, string>) ?? place.settings, memoryMb: Number(body.memoryMb ?? place.memoryMb), diskMb: Number(body.diskMb ?? place.diskMb) })
      case "stop": return changed({ state: "stopped", says: "Somebody took it off the network." })
      case "start": return changed({ state: "well", says: "It answers again." })
      case "allow-alone": return changed({ ...("backMinutes" in body ? { backMinutes: body.backMinutes as number | null } : {}), ...("liveUntil" in body ? { liveUntil: body.liveUntil as number | null } : {}) })
      case "remove": return work("places.remove", project!, ["A copy of the data is made.", "The place is closed."], () => (has.places.splice(has.places.indexOf(place), 1), place))
      case "logs": {
        const find = query.get("find")?.toLowerCase() ?? ""
        return page(WROTE.filter((line) => line.toLowerCase().includes(find)).map((text, i) => ({ at: start - i * 7 * MINUTE, service: i % 3 === 1 ? "mail" : "web", text })))
      }
      case "domains": {
        if (!sub) {
          const one = domain(String(body.host), "waits_for_records", { why: "Two entries are not there yet.", records: [{ type: "A", name: "@", value: "203.0.113.7" }] })
          place.domains.push(one)
          return one
        }
        const one = place.domains.find(({ host }) => host === sub)
        if (!one) return no(404, "not-found", "It has no such address.")
        if (act === "remove") place.domains.splice(place.domains.indexOf(one), 1)
        else Object.assign(one, { state: "ok", why: "", records: [], ends: Date.now() + 89 * DAY })
        return one
      }
      case "copies": {
        if (!sub) {
          if (!write) return page(id === "live" ? has.copies : [])
          return work("copies.create", project!, ["The copy is made.", "It is opened and counted."], () => (has.copies.unshift(copy(`cp_${has.copies.length + 5}`, Date.now(), "by_hand", { at: Date.now(), ok: true, says: "1,206 customers and 3,121 orders" })), has.copies[0]))
        }
        const one = has.copies.find((each) => each.id === sub)
        if (!one) return no(404, "not-found", "There is no such copy.")
        if (act === "check") return work("copies.check", project!, ["It is opened beside the shop.", "It is counted."], () => Object.assign(one, { checked: { at: Date.now(), ok: true, says: "1,197 customers and 3,084 orders" } }))
        return work("copies.restore", project!, ["A copy of the present data is made.", "The copy takes its place."], () => one)
      }
      default: return undefined
    }
  }
  return { has, answer, settle, would }
}
