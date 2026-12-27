// Stand-ins for Docker, the data and the front, so that the keeper can be ended at
// every point without a container. What a release does is told by `acts`. Where
// something takes long, the clock is moved on instead of waiting.

import type { Asked, DataChange, FrontRoute, HowItStarts, Id, LivePlace, LiveRecipe, Order, OrderReport, Rehearsal, Release, Yes } from "../contract"
import { imageName } from "../contract"
import { type Book, openBook } from "../src/keeper/book"
import { type Box, type BoxSpec, contentOf } from "../src/keeper/box"
import { type Carrier, createCarrier, type World } from "../src/keeper/carry"
import { createWatch } from "../src/keeper/watch"
import type { Stores } from "../src/keeper/data/index"
import { makeOffer } from "../src/offer"
import { spelled, Stop } from "../src/words"

export const PERSON = "person:ada" as const, PLACE = "acme.shop.live"
/** The form of the data that a version works with, what its change does, and how it goes wrong. `slow` and `stops`: how long it takes until it can be used and until it has ended, in ms. `never`: it runs, and never says that it is ready. */
export type Act = { form?: number; change?: (data: Data) => void; starts?: boolean; page?: string; slow?: number; stops?: number; never?: boolean; changes?: number; /** The same as `slow`, by the real clock. */ really?: number }
type Data = { form: number; orders: string[] }

export const FINE: Rehearsal = { at: 1, copy: "c", change: { ok: true, ms: 5, again: true }, newStarts: { ok: true, ms: 5, why: "" }, oldStarts: { ok: true, ms: 5, why: "" }, rows: [], waitMs: 10, backMs: 10 }
export const placeOf = (more: Partial<LivePlace> = {}): LivePlace => ({ id: PLACE, factory: "acme", project: "shop", name: "live", kind: "live", target: { kind: "server", at: "here" }, addresses: [{ host: "shop.test", kind: "server", records: [], state: "ok", why: "", certificate: null }], settings: {}, limits: { memoryMb: 128, cpus: 1, pids: 64, diskMb: 100 }, alone: { back: null, live: null }, keep: { logDays: 14, copies: { daily: 0, weekly: 0 }, releases: 2 }, first: null, ...more })
export function releaseOf(id: Id, more: { data?: DataChange; live?: Partial<LiveRecipe>; rehearsal?: Rehearsal | null; unproven?: { id: string; title: string }[] } = {}): Release {
  const live: LiveRecipe = { build: null, services: ["web"], front: "web", ready: "/ready", looks: [{ path: "/", holds: "Basket" }], data: [{ kind: "sqlite", name: "shop", path: "/work/data/shop.db" }], change: ["change"], settings: {}, secrets: [], hosts: [], limits: { memoryMb: 128, cpus: 1, pids: 64, diskMb: 100 }, over: "held", ...more.live }
  const how: HowItStarts = { v: 1, workdir: "/work", services: live.services.map(name => ({ name, command: ["run", name], port: name === "web" ? 3000 : null })), front: live.front, ready: live.ready, looks: live.looks, data: live.data, change: live.change }
  return { id, project: "shop", name: `Version ${id}`, commit: id.padStart(40, "0"), goals: [], content: contentOf([id], how, []), image: imageName("acme", "shop", id), how, from: { recipe: `sha256:${"0".repeat(64)}`, base: "base", leftOut: [] }, processor: "amd64", bytes: 1, built: 1, live, data: more.data ?? { kind: "none", says: [], loses: [] }, proof: { tried: { run: "r", passed: 3, failed: 0, unproven: more.unproven ?? [] }, clean: true, rehearsal: more.rehearsal === undefined ? FINE : more.rehearsal }, state: "ready", why: "", log: [] }
}

export function openWorld(acts: Record<Id, Act> = {}) {
  let later = 0, busy = false
  const now = () => Date.now() + (busy ? ++later : later), book: Book = openBook(":memory:", now), images = new Map<string, Release>(), boxes = new Map<string, { spec: BoxSpec; running: boolean; started: number; code: number; really: number }>(), data = new Map<string, Data>(), copies = new Map<string, Data>(), sealed = new Map<string, ReadonlyMap<string, string>>()
  /** What a test can turn: what the server has, what the rooms say, how long a visitor has something open, and what visitors got. */
  const knobs = { /** Copies that were damaged since they were made. */ rotten: new Set<string>(), machine: { memoryMb: 8_000, freeMemoryMb: 6_000, freeDiskMb: 50_000 }, rooms: [] as { store: string; usedMb: number; freeMb: number; sizeMb: number }[], open: 0, asked: [] as Asked[], ended: [] as { name: string; at: number; code: number; outOfMemory: boolean }[], damaged: false, unfetched: false, patience: undefined as number | undefined, copyMs: 0, setMs: [] as number[] }
  const fetched: string[] = [], failing = new Set<string>(), logs = new Map<string, string[]>(), history: FrontRoute[][] = []
  let routes: FrontRoute[] = [], stopAt: string | null = null, seen: string[] = [], alive = 0
  const actOf = (image: string): Act => acts[image.split(":")[1]!] ?? {}, dataOf = (place: string) => { if (!data.has(place)) data.set(place, { form: 0, orders: [] }); return data.get(place)! }
  const box: Box = {
    image: async name => { const release = images.get(name); return release ? { content: release.content, how: release.how, bytes: 1, processor: "amd64" } : null },
    dropImage: async name => void images.delete(name),
    fetch: async image => { fetched.push(image); if (knobs.unfetched) throw new Stop("The program for the database is not on this server and could not be fetched.") },
    network: async () => {}, dropNetwork: async () => {}, volume: async () => {}, dropVolume: async () => {},
    async create(spec) { const known = boxes.get(spec.name); if (known && spelled(known.spec) === spelled(spec)) return; boxes.set(spec.name, { spec, running: false, started: 0, code: 0, really: 0 }) },
    async start(name) {
      const one = boxes.get(name)!, act = actOf(one.spec.image)
      one.started = now()
      one.really = Date.now()
      if (one.spec.what === "the change of the data") { later += act.changes ?? 0; try { act.change?.(dataOf(one.spec.place)); one.code = 0 } catch { one.code = 1 } } else { one.running = act.starts !== false && ![...failing].some(run => name.includes(`.live-${run}-`)); one.code = one.running ? 0 : 1 }
      // Two programs on one database is the one thing that `held` must never let happen.
      const both = [...boxes.values()].filter(other => other.running && other.spec.place === one.spec.place && other.spec.what === "web")
      if (both.length > 1 && !beside) throw new Error("Two versions run on the same data.")
    },
    stop: async (name, seconds) => { const one = boxes.get(name); if (one?.running) { later += Math.min(actOf(one.spec.image).stops ?? 0, seconds * 1000); one.running = false } }, remove: async name => void boxes.delete(name), keepAlive: async () => {},
    state: async name => { const one = boxes.get(name); return one ? { running: one.running, restarting: false, code: one.code, outOfMemory: false, restarts: 0, started: one.started, id: name } : null },
    ended: async (name, ms) => { const { code, spec } = boxes.get(name)!, late = (actOf(spec.image).changes ?? 0) > ms; return { code: late ? 137 : code, timedOut: late, output: "" } }, exec: async () => "", logs: async () => ({ out: "", err: "" }), happened: async (since, until) => knobs.ended.filter(one => one.at >= since && one.at < until),
    names: async place => [...boxes.values()].filter(one => place === null || one.spec.place === place).map(one => ({ name: one.spec.name, place: one.spec.place, what: one.spec.what, running: one.running })),
  }
  let beside = false
  const looks = (place: string) => { const { form, orders } = dataOf(place); return { form: [{ store: "shop", columns: Array.from({ length: Math.abs(form) + 1 }, (_, i) => ({ table: "orders", column: `f${form < 0 ? -i : i}`, type: "TEXT", required: false, hasDefault: false })), rules: [] }], rows: [{ store: "shop", table: "orders", count: orders.length }], sums: [] } }
  const stores: Stores = {
    ready: async () => {}, mounts: () => [], given: () => new Map(), look: async spot => looks(spot.place),
    async copy(spot, id) { if (knobs.damaged) throw new Stop("The data could not be copied: the disk is full."); later += knobs.copyMs; if (!copies.has(id)) copies.set(id, structuredClone(dataOf(spot.place))); return { look: looks(spot.place), stores: [] } },
    async restore(spot, id) { data.set(spot.place, structuredClone(copies.get(id)!)); return looks(spot.place) },
    empty: async spot => void data.delete(spot.place), check: (_, id) => (knobs.rotten.has(id) ? { ok: false, note: "The copy is not what it was when it was made." } : { ok: true, note: "It is the same." }), dropCopy: (_, id) => void copies.delete(id), hasCopy: (_, id) => copies.has(id), aside: async () => ({ tables: [], files: [] }), room: async () => knobs.rooms, stop: async () => {}, remove: async spot => void data.delete(spot.place),
  }
  async function ask(to: { address: string; port: number }, path: string, ms = 5_000): Promise<{ status: number; body: string }> {
    const one = [...boxes.values()].find(one => one.running && one.spec.network?.address === to.address)
    if (!one) throw new Error("nobody there")
    const act = actOf(one.spec.image), left = act.never ? Infinity : one.started + (act.slow ?? 0) - now()
    if (left > 0) { later += Math.min(left, ms); throw new Error("not yet") }
    if (Date.now() < one.really + (act.really ?? 0)) throw new Error("not yet")
    const works = act.form === undefined || dataOf(one.spec.place).form === act.form
    return path === "/ready" ? { status: 200, body: "ready" } : works ? { status: 200, body: act.page ?? "Basket" } : { status: 500, body: "" }
  }
  const front = {
    async set(next: FrontRoute[]) { const mine = structuredClone(next), ms = knobs.setMs.shift() ?? 0; if (ms) await Bun.sleep(ms); routes = mine; history.push(mine) },
    async quiet(_to: unknown, most: number) { const took = Math.min(knobs.open, most * 1000), over = knobs.open <= most * 1000; later += took; knobs.open = 0; return over },
    asked: async (after: number) => knobs.asked.filter(one => one.id > after),
    async visit(host: string, path: string) { const route = routes.find(one => one.hosts.includes(host)); return route?.to && !route.hold ? ask(route.to, path) : { status: 503, body: "" } },
  }
  const world = (life: number): World => ({
    book, box, front, stores, out: { serve: async () => {}, end: () => {} }, ask, machine: () => knobs.machine, now,
    keepLog: async place => void logs.set(place, [...(logs.get(place) ?? []), "a line"]), dropLog: place => void logs.delete(place), ...(knobs.patience === undefined ? {} : { patience: knobs.patience }),
    handed: { put: name => `/run/${name}`, take: () => {}, seal: (name, secrets) => void sealed.set(name, secrets), open: name => sealed.get(name) ?? null, unseal: name => void sealed.delete(name) },
    // A program that was killed says nothing more and does nothing more.
    at: point => { seen.push(point); if (life !== alive) return new Promise(() => {}); if (point === stopAt) { stopAt = null; alive++; queueMicrotask(() => killed()); return new Promise(() => {}) } },
  })
  let killed = () => {}, carrier: Carrier = createCarrier(world(alive))
  const w = {
    book, boxes, data, copies, sealed, knobs, logs, fetched, history, get routes() { return routes }, get seen() { return seen }, get carrier() { return carrier },
    /** The containers of this run stop as soon as they start, for example because of a wrong setting. */
    fail(run: string) { failing.add(run) },
    /** A new start of the keeper, for example with other knobs. */
    again() { alive++; carrier = createCarrier(world(alive)) },
    /** From here on a millisecond goes by between any two looks at the clock, as it can on a busy server. */
    slowClock() { busy = true },
    /** Time goes by. */
    pass(ms: number) { later += ms },
    now,
    watch: () => createWatch({ ...world(alive), carrier, logs: { take: async () => {}, read: () => [], forget: () => {}, drop: place => void logs.delete(place), places: () => [...logs.keys()] } }),
    beside(yes: boolean) { beside = yes },
    add(...releases: Release[]) { for (const release of releases) images.set(release.image, release) },
    /** The server was off: nothing runs any more. */
    powerOff() { for (const one of boxes.values()) one.running = false },
    /** An order arrives at the product that visitors get. Null: it was not taken. */
    order(name: string): boolean { const route = routes[0], one = route?.to && !route.hold ? [...boxes.values()].find(one => one.running && one.spec.network?.address === route.to!.address) : null; if (!one) return false; dataOf(one.spec.place).orders.push(name); return true },
    running: () => [...boxes.values()].filter(one => one.running).map(one => one.spec.name.replace("dc-live-acme.shop.", "")).sort(),
    dataOf,
    /** Gives an order and waits for its end. `kill`: the program ends there and is started again, after what happens `meanwhile`. */
    async carry(order: Order, kill: string | null = null, secrets = new Map<string, string>(), meanwhile = () => {}): Promise<OrderReport> {
      seen = []
      stopAt = kill
      const dead = new Promise<void>(resolve => { killed = resolve })
      carrier.take(order, secrets, "acme")
      await Promise.race([carrier.idle(), dead])
      if (kill && stopAt === null) { meanwhile(); carrier = createCarrier(world(alive)); await carrier.settle(); await carrier.idle() }
      stopAt = null
      return book.report(order.id)!
    },
    liveOrder(release: Release, id: Id, more: Partial<Yes> = {}): Extract<Order, { do: "live" }> {
      const row = book.place(PLACE)!, run = book.live(PLACE), state = run ? ({ release: run.release, left: book.runs(PLACE).filter(one => one.state === "left").map(one => one.release), with: { content: run.setup.content, name: run.setup.name, hosts: run.setup.hosts, secrets: run.setup.secrets, settings: run.setup.settings, limits: run.setup.limits, over: run.setup.over, startMs: run.ms } } as never) : null
      const { offer, seen: digest } = makeOffer({ release, place: row.place, state, versions: new Map(), changes: ["Something new."], at: now() })
      return { do: "live", id, place: PLACE, offer, yes: { offer: offer.id, seen: digest, by: PERSON, at: now(), ...more }, release }
    },
    async open(place = placeOf()) { return w.carry({ do: "settings", id: "place", place: PLACE, to: place, by: PERSON }) },
  }
  return w
}
export { Stop }
