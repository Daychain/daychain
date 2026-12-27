// Carries out orders, one at a time for each place, in the steps of docs/live.md,
// section 6. A step is written down before it begins and after it is done. Every
// step can be begun again: it looks at what is there and goes on from that. So a
// keeper that is killed anywhere ends with one release, never with two or none.

import {
  containerName, type Copy, type DataChange, type FrontRoute, type Id, imageName, LIVE_STEPS, type LivePlace, type LiveStep, type Front, type Look, type Millis, type Moved, networkName, OFFER_DAYS, type Order, type OrderReport,
  type PlaceId, type Rehearsal, type Release, type SecretName, TIMES,
} from "../../contract"
import { checkRelease } from "../recipe"
import { checkAsker, checkYes } from "../rules"
import { count, digestOf, lasts, Later, says, spelled, Stop } from "../words"
import { type Book, costOfBack, type OrderRow, type PlaceRow, type Run, type Setup, waitOfBack } from "./book"
import type { Box, BoxSpec, ImageFacts } from "./box"
import { compareLooks } from "./data/compare"
import { PRODUCT_USER, type Spot, type Stores } from "./data/index"
import type { HandedStore } from "./handed"
import { FIRST_PRODUCT, LAST_PRODUCT, MOST_PLACES, netOf, OUT_PORT } from "./net"

export type World = {
  book: Book
  box: Box
  front: Front
  stores: Stores
  handed: HandedStore
  /** The door to approved names, for the places that have any. */
  out: { serve(place: PlaceId, net: number, hosts: string[]): Promise<void>; end(place: PlaceId): void }
  /** Asks a product directly, inside its closed network. */
  ask(to: { address: string; port: number }, path: string, ms: number): Promise<{ status: number; body: string }>
  machine(): { memoryMb: number; freeMemoryMb: number; freeDiskMb: number }
  /** Takes what a container said into the log of its place before the container goes. */
  keepLog(place: PlaceId, release: Id, container: string, service: string): Promise<void>
  /** Everything that was kept of what a place said. */
  dropLog(place: PlaceId): void
  now(): Millis
  /** How long visitors wait before they read the page, in ms. Only the tests say something else than TIMES.hold. */
  patience?: Millis
  /** Called between the parts of a step. The tests end the program here. */
  at(point: string): Promise<void> | void
}

type Done = { skip?: true; says: string }
type Job = Partial<Record<LiveStep, (again: boolean) => Promise<Done>>> & { /** After a new start of the keeper: the server may have been off, and then nothing runs that had been started. */ resume?(): Promise<void>; undo: (() => Promise<void>) | null; /** Visitors already have the new one. */ switched(): boolean; done: string; undone: string; /** What a person has to do when it was taken back. Left out: nothing. */ asks?: string }

const skip = (says: string): Done => ({ skip: true, says })
/** The name under which the app opens a place without any domain. It leads nowhere but to this machine. */
export const innerHost = (place: PlaceId): string => `${place}.localhost`
/** Nobody uses it, so it gets only a moment to end. */
const QUICK = 4
/** The keeper found these names out itself, but they come back with the release, so only what has the right form is kept. */
const movesOf = ({ moved }: DataChange): Moved[] => (Array.isArray(moved) ? moved : []).slice(0, 100).flatMap(one => ([one?.store, one?.table, one?.to, one?.column ?? ""].every(name => typeof name === "string" && name.length <= 200) ? [{ store: one.store, table: one.table, column: one.column ?? null, to: one.to }] : []))
const RESERVE = { memoryMb: 512, diskMb: 1024 }
const COPY_DAYS = 30, DAY = 86_400_000

export type Carrier = ReturnType<typeof createCarrier>

export function createCarrier(w: World) {
  const { book, box, front, stores, handed } = w
  const lines = new Map<PlaceId, Promise<void>>()

  // ── What visitors get ──
  const portOf = (setup: Setup): number => setup.how.services.find(service => service.name === setup.how.front)!.port!
  const frontOf = (run: Run) => ({ address: run.addresses[run.setup.how.front]!, port: portOf(run.setup) })
  /** Made from the record alone. So after any stop, doing this once is enough. */
  const routes = (): FrontRoute[] => book.places().map(row => {
    const run = book.live(row.id)
    return { place: row.id, hosts: [innerHost(row.id), ...row.place.addresses.map(address => address.host)], to: run && row.wants === "running" ? frontOf(run) : null, hold: row.hold !== null, plain: row.hold !== null && (row.hold.plain || w.now() - row.hold.since >= patience), word: row.word as FrontRoute["word"] }
  })
  const patience = w.patience ?? TIMES.hold * 1000
  let shown: Promise<unknown> = Promise.resolve(), turn: ReturnType<typeof setTimeout> | undefined
  /** One after the other, each with the record as it is then. Two at once could arrive in the wrong order, and an old one would stay in force. */
  function show(): Promise<void> {
    const next = shown.then(() => front.set(routes())).then(() => {
      // Whoever has waited long enough reads the page instead, however long the rest takes.
      const ends = book.places().flatMap(({ hold }) => (hold && !hold.plain && w.now() - hold.since < patience ? [hold.since + patience - w.now()] : []))
      clearTimeout(turn)
      if (ends.length) { turn = setTimeout(() => void show().catch(() => {}), Math.max(10, Math.min(...ends))); turn.unref?.() }
    })
    shown = next.catch(() => {})
    return next
  }

  // ── Containers of a run ──
  const sealName = (run: Pick<Run, "place" | "id">) => `${run.place}-${run.id}`
  const spotOf = (row: PlaceRow, setup: Setup): Spot => ({ place: row.id, image: setup.image, net: netOf(row.net), network: networkName(row.id), stores: setup.how.data, memoryMb: setup.limits.memoryMb })
  const containers = (run: Run, only?: string[]) => run.setup.how.services.filter(service => !only || only.includes(service.name)).map(service => ({ service, name: containerName(run.place, run.id, service.name) }))

  /** Its secrets and the address of its database, in memory. After a start of the server that memory is empty, so this happens before every start. */
  function hand(row: PlaceRow, run: Run): string | null {
    const all = new Map([...(handed.open(sealName(run)) ?? []), ...stores.given(spotOf(row, run.setup))])
    for (const name of run.setup.secrets) if (!all.has(name)) throw new Stop(`The secret ${name} did not come with the order.`)
    return all.size ? handed.put(sealName(run), all) : null
  }
  function specOf(row: PlaceRow, run: Run, name: string, what: string, command: string[], address: string, folder: string | null, open: boolean): BoxSpec {
    const { how, hosts, settings, limits, image } = run.setup, net = netOf(row.net), way = `http://${net.gateway}:${OUT_PORT}`
    const out: Record<string, string> = hosts.length && open ? { HTTP_PROXY: way, HTTPS_PROXY: way, http_proxy: way, https_proxy: way, NODE_USE_ENV_PROXY: "1", NO_PROXY: "localhost,127.0.0.1" } : {}
    return { name, image, place: row.id, what, network: { name: networkName(row.id), address }, command, user: PRODUCT_USER, settings: { ...settings, ...out }, mounts: stores.mounts(spotOf(row, run.setup)), handed: folder, workdir: how.workdir, limits }
  }
  async function make(row: PlaceRow, run: Run, only?: string[], open = true): Promise<void> {
    const folder = hand(row, run)
    for (const { service, name } of containers(run, only)) await box.create(specOf(row, run, name, service.name, service.command, run.addresses[service.name]!, folder, open))
  }
  async function begin(row: PlaceRow, run: Run, only?: string[], open = true): Promise<void> {
    await stores.ready(spotOf(row, run.setup))
    // It may have been removed since, or be from another start with other settings. Making it again changes nothing when it is right.
    await make(row, run, only, open)
    for (const { name } of containers(run, only)) if (!(await box.state(name))?.running) await box.start(name)
  }
  const end = (run: Run, seconds: number, only?: string[]) => Promise.all(containers(run, only).map(async ({ name }) => { await box.keepAlive(name, 0).catch(() => {}); await box.stop(name, seconds) }))
  async function clear(run: Run): Promise<void> {
    for (const { service, name } of [...containers(run), { service: { name: "change" }, name: containerName(run.place, run.id, "change") }]) {
      if (await box.state(name)) await w.keepLog(run.place, run.release, name, service.name)
      await box.remove(name)
    }
    handed.take(sealName(run))
    handed.unseal(sealName(run))
  }

  /** The rehearsal works with a copy of the real data, so what is said there is thrown away with it. */
  const said = (place: PlaceId) => (place.endsWith(".try") ? "What it said there is not kept, because it could hold data of your customers." : "What it said is in the log.")
  /** Resolves when it can be used. Throws a plain sentence as soon as it is clear that it cannot. */
  async function waitReady(run: Run, ms: number, only?: string[]): Promise<number> {
    const began = w.now(), until = began + ms, to = frontOf(run), restarts = new Map<string, number>()
    let last = 0
    for (;;) {
      for (const { service, name } of containers(run, only)) {
        const state = await box.state(name), who = service.name === run.setup.how.front ? "It" : `Its part "${service.name}"`
        if (!state) throw new Stop(`${who} is not there any more.`)
        if (state.outOfMemory) throw new Stop(`${who} ran out of its ${run.setup.limits.memoryMb} MB of memory while starting.`)
        // Docker counts since the container was made, so only a new one says something.
        if (!restarts.has(name)) restarts.set(name, state.restarts)
        if (!state.running || state.restarts > restarts.get(name)!) throw new Stop(`${who} stopped by itself while starting (exit code ${state.code}). ${said(run.place)}`)
      }
      const left = until - w.now()
      const answer = await w.ask(to, run.setup.how.ready, Math.max(200, Math.min(5_000, left))).catch(() => null)
      last = answer?.status ?? last
      // A part without a port has nothing to ask, so it has to have lived for a moment.
      if (answer?.status === 200 && (containers(run, only).every(({ service }) => service.port !== null) || w.now() - began >= 500)) return w.now() - began
      if (left <= 0) throw new Stop(last ? `It started, but after ${lasts(ms)} it still answered ${last} instead of 200 at ${run.setup.how.ready}.` : `It did not answer within ${lasts(ms)}.`)
      await Bun.sleep(50)
    }
  }
  function judge(look: Look, answer: { status: number; body: string } | null): string | null {
    if (!answer) return `The page ${look.path} did not answer.`
    if (answer.status >= 400) return `The page ${look.path} answered with the error ${answer.status}.`
    return look.holds !== null && !answer.body.includes(look.holds) ? `The page ${look.path} came, but "${look.holds}" was not on it.` : null
  }
  async function lookAt(run: Run, ask: (path: string) => Promise<{ status: number; body: string }>): Promise<void> {
    for (const look of run.setup.how.looks) {
      const wrong = judge(look, await ask(look.path).catch(() => null))
      if (wrong) throw new Stop(wrong)
    }
  }
  const direct = (run: Run) => (path: string) => w.ask(frontOf(run), path, 10_000)

  /** Runs the program that changes the data. One that is found running is waited for, never started beside itself. */
  async function change(row: PlaceRow, run: Run, ms: number, open = true): Promise<number> {
    const name = containerName(row.id, run.id, "change"), began = w.now()
    if (!(await box.state(name))) {
      await box.create(specOf(row, run, name, "the change of the data", run.setup.how.change!, run.addresses.change!, hand(row, run), open))
      await box.start(name)
    } else if (!(await box.state(name))!.started) await box.start(name)
    await w.at("change:running")
    const { code, timedOut } = await box.ended(name, ms), state = await box.state(name)
    await w.keepLog(row.id, run.release, name, "change")
    await box.remove(name)
    if (timedOut) throw new Stop(`The change of the data took longer than ${lasts(ms)}.`)
    if (code !== 0) throw new Stop(state?.outOfMemory ? `The change of the data ran out of its ${run.setup.limits.memoryMb} MB of memory.` : `The change of the data ended with an error (exit code ${code}). ${said(row.id)}`)
    return w.now() - began
  }

  // ── Room ──
  /** The lowest free addresses in the closed network. Fixed ones, so a product that crashes and comes back is where the front looks for it. */
  function settleAddresses(row: PlaceRow, run: Run): Run {
    if (Object.keys(run.addresses).length) return run
    const taken = new Set(book.runs(row.id).filter(other => other.state !== "gone" && other.state !== "left" && other.n !== run.n).flatMap(other => Object.values(other.addresses))), free: string[] = []
    for (let n = FIRST_PRODUCT; n <= LAST_PRODUCT; n++) if (!taken.has(netOf(row.net).address(n))) free.push(netOf(row.net).address(n))
    const names = [...run.setup.how.services.map(service => service.name), "change"]
    if (free.length < names.length) throw new Stop("This place has no free address in its network. Too many older versions are kept.")
    book.changeRun(row.id, run.n, { addresses: Object.fromEntries(names.map((name, i) => [name, free[i]!])) })
    return book.run(row.id, run.n)!
  }
  const memoryOf = (setup: Setup) => setup.limits.memoryMb * (setup.how.services.length + setup.how.data.filter(store => store.kind === "postgres").length)
  const onTrial = (row: PlaceRow) => row.place.kind === "trial" && !row.id.endsWith(".try")
  /** What customers use goes before a trial. So the trial that nobody has opened for the longest time ends first, and can be opened again later. */
  async function checkRoom(row: PlaceRow, setup: Setup, beside: boolean): Promise<void> {
    for (const tried = new Set<PlaceId>(); ;) {
      const { memoryMb, freeMemoryMb, freeDiskMb } = w.machine(), needs = memoryOf(setup)
      const promised = book.places().filter(other => other.id !== row.id && other.wants === "running").map(other => book.live(other.id)).reduce((sum, run) => sum + (run ? memoryOf(run.setup) : 0), 0)
      const own = beside ? needs + (book.live(row.id) ? memoryOf(book.live(row.id)!.setup) : 0) : needs
      if (freeDiskMb < RESERVE.diskMb) throw new Later(`The disk of this server is almost full: ${count(freeDiskMb, "MB", "MB")} are left. Make room first.`)
      const lack = promised + own + RESERVE.memoryMb > memoryMb ? `There is not enough memory on this server: this needs ${own} MB, ${promised} MB are promised to other products, and it has ${memoryMb} MB.`
        : freeMemoryMb < needs + RESERVE.memoryMb / 2 && beside ? `There is not enough free memory right now: this needs ${needs} MB, and ${freeMemoryMb} MB are free.` : null
      if (!lack) return
      const used = (id: PlaceId) => book.counted(id, 0).filter(one => one.asked > 0).at(-1)?.at ?? book.live(id)?.since ?? 0
      const trial = onTrial(row) ? undefined : book.places().filter(other => onTrial(other) && other.id !== row.id && !tried.has(other.id) && !lines.has(other.id)).sort((a, b) => used(a.id) - used(b.id))[0]
      if (!trial) throw new Later(lack)
      tried.add(trial.id)
      endPlace(trial, "room")
      await lines.get(trial.id)
    }
  }
  /** Before anybody has to wait: the copy of the data has to fit beside everything else. */
  async function checkData(row: PlaceRow, from: Run, changes = true): Promise<void> {
    const rooms = await stores.room(spotOf(row, from.setup), containers(from, [from.setup.how.front])[0]!.name).catch(() => []), needs = Math.ceil(rooms.reduce((sum, one) => sum + one.usedMb, 0))
    if (changes) for (const { store, usedMb, freeMb } of rooms) if (usedMb / (usedMb + freeMb) > 0.97) throw new Later(`The room for the data (${store}) is full, so nothing about it can be changed. Make room first.`)
    const { freeDiskMb } = w.machine()
    if (freeDiskMb < needs + RESERVE.diskMb) throw new Later(`The copy of the data needs ${count(needs, "MB", "MB")}, and only ${count(Math.max(0, freeDiskMb - RESERVE.diskMb), "MB", "MB")} are free for it on this server. Make room first.`)
  }
  /** Ends a place that was only there for a time. */
  const endPlace = (row: PlaceRow, why: string) => void carrier.take({ do: "remove", id: `${why}-${digestOf([row.id, row.until, book.lastOrder(row.id)?.id]).slice(7, 27)}`, place: row.id, by: "alone" }, new Map(), row.place.factory)

  async function makeCopy(row: PlaceRow, run: Run, id: Id, why: Copy["why"], instead: Id | null = null): Promise<Copy> {
    const known = book.copy(id), began = w.now()
    if (known && stores.hasCopy(row.id, id)) return known
    const made = await stores.copy(spotOf(row, run.setup), id), entries = made.look.rows.reduce((sum, look) => sum + look.count, 0)
    await w.at("copy:made")
    // One moment for all of it. How long it stays is worked out from the distance between the two.
    const at = w.now()
    const copy: Copy = { id, place: row.id, release: run.release, at, ms: at - began, why, instead, stores: made.stores, checked: { at, ok: true, note: `Opened and counted: ${count(entries, "entry", "entries")}.` }, onlyHere: true, until: at + COPY_DAYS * DAY }
    book.saveCopy(copy)
    book.tell(row.id, { type: "copy", copy })
    return copy
  }
  const keepsData = (setup: Setup) => setup.how.data.some(store => store.kind !== "elsewhere")

  // ── From one version to another ──
  type Exchange = { from: Run | null; to: number; /** Never ran here: it is made, and removed when it fails. */ fresh: boolean; /** Its change of the data runs. */ change: boolean; /** This copy goes back first. */ restore: Id | null; held: boolean; /** It is known to take longer than a visitor waits, so all read the page from the beginning. */ long: boolean; /** For the change of the data, in seconds. */ most?: number; /** Becomes the place, in the same moment in which visitors get the new one. */ place?: LivePlace; first(): Promise<void>; done: string; undone?: string; asks?: string }

  function exchange(o: OrderRow, x: Exchange): Job {
    const row = () => book.place(o.place)!, to = () => book.run(o.place, x.to)!, { from } = x, same = from?.n === x.to
    const before = `${o.id}-before`, spot = () => spotOf(row(), (from ?? to()).setup)
    return {
      async resume() {
        if (book.steps(o.id).find(step => step.step === "start")?.state !== "done") return
        await begin(row(), to())
        // Not the short wait: a server that was off has made everybody wait already.
        await waitReady(to(), TIMES.ready * 1000)
      },
      async check() { await x.first(); return { says: "What is here is what was agreed to." } },
      async room() {
        await checkRoom(row(), to().setup, !x.held && from !== null)
        if (from && keepsData(from.setup) && (x.change || x.restore)) await checkData(row(), from)
        const run = settleAddresses(row(), to()), net = netOf(row().net)
        await box.network(networkName(o.place), { subnet: net.subnet, gateway: net.gateway, bridge: net.bridge, place: o.place })
        await w.out.serve(o.place, row().net, [...new Set([...run.setup.hosts, ...(from?.setup.hosts ?? [])])])
        await stores.ready(spotOf(row(), run.setup))
        if (!same) await make(row(), run)
        return { says: "There is enough room." }
      },
      async hold() {
        if (!from) return skip("Nothing was live here before.")
        if (!x.held) return skip("Both versions can run at the same time, so nobody has to wait.")
        if (!row().hold) book.changePlace(o.place, { hold: { since: w.now(), plain: x.long } })
        await show()
        await w.at("hold:shown")
        // Whoever is in the middle of something finishes it. That can take longer than others wait, and then they read the page.
        const quiet = await front.quiet(frontOf(from), TIMES.drain)
        await end(from, TIMES.stop)
        return { says: `Visitors wait, and the version before has ended its work.${quiet ? "" : ` What was still open after ${TIMES.drain} seconds was cut off.`}` }
      },
      async copy() {
        if (!from || !keepsData(from.setup)) return skip("There is no data yet.")
        if (!x.change && !x.restore) return skip("The data does not change.")
        const copy = await makeCopy(row(), from, before, x.restore ? "before_restore" : "before_change", x.restore)
        if (x.change && !same) book.changeRun(o.place, x.to, { copy: copy.id })
        return { says: copy.checked!.note }
      },
      async change(again) {
        if (!x.change && !x.restore) return skip("Nothing has to change.")
        const run = to(), found = await box.state(containerName(o.place, run.id, "change"))
        await stores.ready(spotOf(row(), run.setup))
        if (x.restore) { await stores.restore(spot(), x.restore); await w.at("change:restored") }
        // Begun before a stop, and nobody can say how far it came. Nobody could write meanwhile, so it starts from the copy.
        else if (again && !found && (x.held || !from)) await (from ? stores.restore(spot(), before) : stores.empty(spotOf(row(), run.setup)))
        if (!x.change) return { says: "The copy is back." }
        const ms = await change(row(), run, (x.most ?? TIMES.change) * 1000)
        return { says: `The data has its new form. It took ${lasts(ms)}.` }
      },
      async start(again) { if (!again) book.note(o.id, "began", String(w.now())); await begin(row(), to()); return { says: "The new version runs." } },
      async ready(again) {
        await waitReady(to(), TIMES.ready * 1000)
        const began = again ? undefined : book.order(o.id)!.notes.began, ms = w.now() - Number(began)
        // Not after a stop in between, which would count as well.
        if (began) book.changeRun(o.place, x.to, { ms })
        return { says: began ? `It can be used after ${lasts(ms)}.` : "It can be used." }
      },
      async look() { await lookAt(to(), direct(to())); return { says: `${count(to().setup.how.looks.length, "page")} looked at.` } },
      async switch() {
        book.together(() => {
          const now = w.now(), place = row(), next = { ...place.place, ...x.place }
          if (x.place) uniqueHosts(x.place)
          // The first one that goes back ends what may happen without asking.
          if (o.order.do === "back") next.alone = { ...next.alone, live: null }
          if (from && !same) book.changeRun(o.place, from.n, { state: o.order.do === "back" ? "left" : "kept" })
          book.changeRun(o.place, x.to, { state: "live", since: now })
          book.savePlace({ ...place, wants: "running", hold: null, place: { ...next, first: place.place.first ?? (o.order.do === "live" && o.order.yes.by !== "alone" ? now : null) } })
          if (book.order(o.id)!.notes.told) return
          book.note(o.id, "told", "yes")
          if (o.order.do === "live") book.tell(o.place, { type: "live", release: to().release, by: o.order.yes.by })
          if (o.order.do === "back") book.tell(o.place, { type: "back", from: o.order.from, to: o.order.to, by: o.order.by, why: o.order.why })
        })
        await w.at("switch:written")
        await show()
        return { says: "Visitors get it." }
      },
      async after() {
        // Written before a stop perhaps, and not shown any more.
        await show()
        for (const { name } of containers(to())) await box.keepAlive(name, 5)
        for (let tries = 1; ; tries++) {
          try {
            // A trial for strangers asks for its word first. That it asks shows that the way to it works.
            if (row().word !== null) { if ((await front.visit(innerHost(o.place), "/")).status !== 401) throw new Stop("The trial does not ask for its word.") } else await lookAt(to(), path => front.visit(innerHost(o.place), path))
            break
          } catch (error) { if (tries === 3) throw error; await Bun.sleep(500) }
        }
        return { says: "It was asked the way a visitor does, and it answers." }
      },
      async rest() {
        if (from && !same) {
          if (!x.held) await front.quiet(frontOf(from), TIMES.drain)
          await end(from, TIMES.stop)
          if (o.order.do === "back") await clear(from)
        }
        // Both could reach what either of them may. From now on only this one counts.
        await w.out.serve(o.place, row().net, to().setup.hosts)
        await w.at("rest:stopped")
        await tidy(row())
        // It has done its work. The offer that it belonged to is answered.
        if (o.order.do === "live") { const { factory, project } = row().place, trial = book.place(`${factory}.${project}.try-${o.order.release.id}`); if (trial && onTrial(trial)) endPlace(trial, "over") }
        return { says: from && !same ? (o.order.do === "back" ? "The other version is gone." : "The version before rests, ready to come back.") : "Nothing is left over." }
      },
      switched: () => ["begun", "done"].includes(book.steps(o.id).find(step => step.step === "switch")?.state ?? "") && book.live(o.place)?.n === x.to && !same,
      async undo() {
        // Visitors are back since then and may have ordered something. Putting the copy back once more would throw that away.
        if (book.order(o.id)!.notes.back) return show()
        const run = to(), changed = book.steps(o.id).some(step => step.step === "change" && step.state !== "skipped")
        if (x.fresh) await clear(run); else await end(run, QUICK)
        await w.at("undo:cleared")
        if (from) {
          await w.out.serve(o.place, row().net, from.setup.hosts)
          if (x.held) {
            await stores.ready(spot())
            // Nobody could write since the copy was made, so putting it back loses nothing.
            if (changed && stores.hasCopy(o.place, before)) await stores.restore(spot(), before)
            await w.at("undo:restored")
          }
          await begin(row(), from)
          await waitReady(from, TIMES.ready * 1000)
          for (const { name } of containers(from)) await box.keepAlive(name, 5)
        } else if (changed) await stores.empty(spotOf(row(), run.setup))
        book.together(() => { book.note(o.id, "back", "yes"); book.changePlace(o.place, { hold: null }); if (!same) book.changeRun(o.place, run.n, { state: x.fresh ? "gone" : "kept" }) })
        await w.at("undo:written")
        // All of it is back in its place, so the copy holds nothing that is not there.
        if (x.change && book.copy(before)) { stores.dropCopy(o.place, before); book.dropCopy(before) }
        await show()
      },
      done: x.done, undone: x.undone ?? (from ? "What was live before is live, with all its data." : "Nothing is live here yet."), ...(x.asks ? { asks: x.asks } : {}),
    }
  }

  /** Removes what is older than the owner wants to keep. Versions count, and of each only the newest settings: nobody goes back to the same version. */
  async function tidy(row: PlaceRow): Promise<void> {
    const runs = book.runs(row.id), live = runs.find(run => run.state === "live"), kept = runs.filter(run => run.state === "kept" && run.release !== live?.release), versions = [...new Set(kept.map(run => run.release).reverse())].slice(0, Math.max(1, row.place.keep.releases))
    const stays = new Set(versions.map(release => kept.findLast(run => run.release === release)!.n))
    for (const run of runs) if (run.state === "kept" && !stays.has(run.n)) { await clear(run); book.changeRun(row.id, run.n, { state: "gone" }) }
    // A copy from before a change is for going back over that change, and for a look at what was. Older ones only fill the disk.
    const needed = new Set(book.runs(row.id).filter(run => run.state === "live" || run.state === "kept").map(run => run.copy)), before = book.copies(row.id).filter(copy => copy.why === "before_change")
    for (const copy of before.slice(Math.max(1, row.place.keep.releases))) if (!needed.has(copy.id)) { stores.dropCopy(row.id, copy.id); book.dropCopy(copy.id) }
    // Also the images of releases that failed or were taken back, once everything that is kept is newer.
    const first = Math.min(...book.runs(row.id).filter(run => run.state === "kept" || run.state === "live").map(run => run.n)), over = book.runs(row.id).filter(run => run.n < first && (run.state === "gone" || run.state === "left"))
    const used = new Set(book.places().flatMap(place => book.runs(place.id)).filter(run => run.state !== "gone" && run.state !== "left").map(run => run.setup.image))
    for (const image of new Set(over.map(run => run.setup.image))) if (!used.has(image)) await box.dropImage(image).catch(() => {})
  }

  // ── The other orders ──
  const tryName = (place: PlaceId) => `${place}.try`
  /** The change on a copy of the real data, in a closed network without any door. Only the front service runs, so no worker acts on real data a second time. */
  function rehearsal(o: OrderRow & { order: Extract<Order, { do: "rehearse" }> }): Job {
    const live = book.live(o.place), { release } = o.order, id = tryName(o.place), copyId = `${o.id}-try`, only = (run: Run) => [run.setup.how.front]
    const clean = async () => { const row = book.place(id); if (row) { for (const run of book.runs(id)) await clear(run); await wipe(row) } }
    /** A hidden place of its own, always from the beginning. */
    const prepare = async () => {
      await clean()
      const row = book.place(o.place)!, run = (n: number, name: Id, of: Id, setup: Setup): Run => ({ place: id, n, id: name, release: of, order: `${o.id}-${n}`, setup, state: "kept", data: "none", moved: [], copy: null, addresses: {}, since: null, ms: null })
      const old = run(1, `${live!.id}-old`, live!.release, live!.setup), next = run(2, `${release.id}-new`, release.id, setupOf(release, { ...live!.setup.settings, ...release.live.settings }, release.live.limits)), known = handed.open(sealName(live!)) ?? []
      handed.seal(sealName(old), new Map(known))
      handed.seal(sealName(next), new Map([...known, ...(handed.open(`order-${o.id}`) ?? [])]))
      book.together(() => {
        book.savePlace({ ...row, id, net: book.freeNet(), place: { ...row.place, id, kind: "trial", addresses: [] }, hold: null, wants: "stopped", until: w.now() + DAY, word: null })
        book.saveRun(old)
        book.saveRun(next)
      })
    }
    const over = async () => { await clean(); stores.dropCopy(o.place, copyId); book.dropCopy(copyId); handed.unseal(`order-${o.id}`) }
    return {
      async check() {
        if (!live) throw new Stop("Nothing is live here, so there is no data to try it on.")
        await sameImage(release)
        await prepare()
        await checkRoom(book.place(id)!, setupOf(release, {}, release.live.limits), false)
        await checkData(book.place(o.place)!, live)
        return { says: "It can be tried." }
      },
      async copy() { const copy = await makeCopy(book.place(o.place)!, live!, copyId, "by_hand"); return { says: copy.checked!.note } },
      async change(again) {
        if (again) await prepare()
        const row = book.place(id)!, net = netOf(row.net), old = settleAddresses(row, book.run(id, 1)!), run = settleAddresses(row, book.run(id, 2)!), spot = spotOf(row, live!.setup)
        await box.network(networkName(id), { subnet: net.subnet, gateway: net.gateway, bridge: net.bridge, place: id })
        await stores.ready(spot)
        const began = w.now(), first = await stores.restore(spot, copyId, o.place), backMs = w.now() - began, copyMs = book.copy(copyId)?.ms ?? 0
        await stores.ready(spotOf(row, run.setup))
        const result: Rehearsal = { at: w.now(), copy: copyId, change: { ok: true, ms: 0, again: true }, newStarts: { ok: false, ms: 0, why: "It was not started." }, oldStarts: { ok: false, ms: 0, why: "It was not started." }, rows: [], waitMs: 0, backMs: 0 }
        let data: DataChange = { kind: "none", says: [], loses: [] }
        const finish = () => { book.changeOrder(o.id, { found: { rehearsal: result, data } }); return { says: data.says[0] ?? "The form of the data stays the same." } }
        if (run.setup.how.change) {
          try { result.change.ms = await change(row, run, TIMES.change * 1000, false) } catch (error) { result.change.ok = false; data = { kind: "unknown", says: [says(error)], loses: [] }; return finish() }
          const then = await stores.look(spotOf(row, run.setup))
          data = compareLooks(first, then)
          result.rows = first.rows.map(({ table, count, store }) => ({ table, before: count, after: then.rows.find(one => one.table === table && one.store === store)?.count ?? 0 }))
          // Killed in the middle, it runs a second time. So it has to be harmless then.
          try { await change(row, run, TIMES.change * 1000, false); result.change.again = spelled(await stores.look(spotOf(row, run.setup))) === spelled(then) } catch { result.change.again = false }
        }
        /** The way visitors would get it: from the start until the pages are right, and then how long it takes to end. */
        const tried = async (one: Run) => {
          const start = w.now(), result = { ok: true, ms: 0, why: "" }
          try { await begin(row, one, only(one), false); await waitReady(one, TIMES.ready * 1000, only(one)); await lookAt(one, direct(one)); result.ms = w.now() - start } catch (error) { result.ok = false; result.why = says(error) }
          const ends = w.now()
          await end(one, TIMES.stop, only(one))
          return { result, ends: w.now() - ends }
        }
        const next = await tried(run), before = await tried(old)
        result.newStarts = next.result
        result.oldStarts = before.result
        if (!before.result.ok && data.kind !== "breaks") data = { ...data, kind: "breaks", says: ["The version before no longer works with the changed data.", ...data.says] }
        const changes = run.setup.how.change !== null, risky = data.kind === "breaks" || data.kind === "unknown"
        result.waitMs = before.ends + (changes ? copyMs + result.change.ms : 0) + next.result.ms
        // When the version before could not start with the changed data, its start was not measured there. It is about what the new one needs.
        result.backMs = next.ends + (risky ? copyMs + backMs : 0) + (before.result.ok ? before.result.ms : (live!.ms ?? next.result.ms))
        return finish()
      },
      async rest() { await over(); return { says: "Everything about the rehearsal is gone again." } },
      switched: () => false, undo: over,
      done: "The change was tried on a copy of the real data.", undone: "This was only a rehearsal on a copy, so your live product was not touched.",
    }
  }

  /** Containers, network, data, logs and record of a place. What it said can hold data of customers, so it goes too. */
  async function wipe(row: PlaceRow): Promise<void> {
    w.out.end(row.id)
    const run = book.runs(row.id).at(-1)
    for (const { name } of await box.names(row.id)) await box.remove(name)
    if (run) await stores.remove(spotOf(row, { ...run.setup, how: { ...run.setup.how, data: [...new Map(book.runs(row.id).flatMap(one => one.setup.how.data).map(store => [store.name, store])).values()] } }))
    await box.dropNetwork(networkName(row.id))
    w.dropLog(row.id)
    book.dropPlace(row.id)
  }

  async function sameImage(release: Release): Promise<ImageFacts> {
    const facts = await box.image(release.image)
    if (!facts) throw new Stop("The release is not on this server.")
    if (facts.content !== release.content || spelled(facts.how) !== spelled(release.how)) throw new Stop("What is on this server is not the release that was tried.")
    // Before anybody waits, because this can take minutes the first time.
    for (const store of release.how.data) if (store.kind === "postgres") await box.fetch(store.image)
    return facts
  }

  function jobOf(o: OrderRow): Job {
    const { order } = o, live = book.live(o.place), simple = (work: Partial<Job>, done: string): Job => ({ undo: async () => {}, switched: () => false, done, undone: "Nothing was changed.", ...work })
    // What is taken back from a place counts at once, whatever becomes of the rest of the order.
    const narrow = (to: LivePlace) => { const row = book.place(o.place)!, { alone } = row.place; if ((alone.back && !to.alone.back) || (alone.live && !to.alone.live)) book.savePlace({ ...row, place: { ...row.place, alone: { back: to.alone.back && alone.back, live: to.alone.live && alone.live } } }) }
    const longer = (ms: number | null | undefined) => (ms ?? 0) + 1000 > TIMES.hold * 1000
    // Which one was live when this began. It stays true after the switch and after a new start.
    if (o.notes.from === undefined) { book.note(o.id, "from", String(live?.n ?? "")); o.notes.from = String(live?.n ?? "") }
    const from = o.notes.from ? book.run(o.place, Number(o.notes.from)) : null
    const risky = (kind: DataChange["kind"]) => kind === "breaks" || kind === "unknown"
    switch (order.do) {
      case "live": case "trial": {
        const run = book.runOf(o.id)!, { release } = order, change = release.how.change !== null, measured = order.do === "live" ? release.proof.rehearsal?.change.ms : undefined
        return exchange(o, {
          from, to: run.n, fresh: true, change, restore: null, held: from !== null && (run.setup.over === "held" || (change && risky(run.data))), long: order.do === "live" && order.offer.wait > TIMES.hold,
          ...(measured === undefined ? {} : { most: Math.min(TIMES.change, Math.max(60, Math.ceil((3 * measured) / 1000))) }), ...(order.do === "trial" ? { undone: "This was a trial, so your live product was not touched." } : {}),
          async first() {
            const place = book.place(o.place)!.place
            if (order.do === "live") {
              const { offer, yes } = order
              if (place.kind !== "live") throw new Stop("This place is for trials.")
              // The yes counts from when the order came. A long wait in the row does not end it.
              checkYes(offer, yes, place, o.at)
              if (offer.place !== o.place || offer.release !== release.id || offer.content !== release.content || offer.commit !== release.commit || offer.data !== release.data.kind || spelled(offer.hosts) !== spelled(release.live.hosts) || spelled(offer.secrets.map(one => one.name).sort()) !== spelled([...release.live.secrets].sort())) throw new Stop("The release is not the one that was agreed to.")
              if ((offer.replaces?.release ?? null) !== (from?.release ?? null) || (from && offer.replaces?.content !== from.setup.content)) throw new Stop("Something else is live by now than when this was agreed to. Please look at it again.")
              const { proof } = release
              if (!proof.clean || !proof.tried || proof.tried.failed > 0) throw new Stop("This release was not tried, or it did not pass.")
              if (from && change && keepsData(from.setup)) {
                const tried = proof.rehearsal
                if (!tried) throw new Stop("The change of the data was not tried on a copy of the real data.")
                if (!tried.change.ok || !tried.change.again) throw new Stop(`The change of the data did not work on a copy of the real data. ${tried.change.ok ? "It cannot be done twice, so it would not survive a stop in the middle." : release.data.says[0] ?? ""}`.trim())
                if (!tried.newStarts.ok) throw new Stop(`With a copy of the real data the new version did not work. ${tried.newStarts.why}`)
              }
            }
            await sameImage(release)
          },
          done: order.do === "live" ? `"${release.name}" is live.` : "The trial runs.",
        })
      }
      case "settings": {
        const run = book.runOf(o.id)
        if (!run) return simple({ async check() { const row = book.place(o.place)!; uniqueHosts(order.to); book.savePlace({ ...row, place: { ...order.to, first: row.place.first } }); await show(); return { says: "Written down." } } }, "The place is set up as you want it.")
        return exchange(o, { from, to: run.n, fresh: true, change: false, restore: null, held: run.setup.over === "held", long: longer(from?.ms), place: order.to, async first() { uniqueHosts(order.to); narrow(order.to) }, done: "The same version runs with the new settings.", undone: "It runs with the settings from before, and nothing else was changed either." })
      }
      case "back": {
        const sound = (id: Id) => stores.hasCopy(o.place, id) && book.sound(id), cost = o.notes.to ? null : costOfBack(book.runs(o.place), sound), wait = cost && live ? waitOfBack(cost, live, book.copies(o.place)) : null
        const first = async () => {
          const now = costOfBack(book.runs(o.place), sound)
          if (!from || from.release !== order.from || !now || now.to.release !== order.to) throw new Stop("Something else is live by now. Please look at it again.")
          if (now.data === "not_possible") throw new Stop("The version before cannot work with the data as it is now, and there is no copy from before.")
          if (now.data === "lost_since_copy" && order.data?.copy !== now.copy) throw new Stop("The version before cannot work with the data as it is now. Going back means that what came in since the change is set aside. The owner has to say that.")
          if (now.data === "kept" && order.data) throw new Stop("Going back keeps all data here, so no copy has to go back.")
          if (order.by === "alone" && (order.data || !book.place(o.place)!.place.alone.back)) throw new Stop("Nobody allowed this place to go back by itself.")
        }
        if (cost) { book.note(o.id, "to", String(cost.to.n)); o.notes.to = String(cost.to.n) }
        const to = o.notes.to ? book.run(o.place, Number(o.notes.to)) : null
        if (!to || !from) return simple({ async check() { await first(); throw new Stop("There is no version to go back to.") } }, "")
        return exchange(o, { from, to: to.n, fresh: false, change: false, restore: order.data?.copy ?? null, held: to.setup.over === "held" || from.setup.over === "held" || order.data !== null, long: (wait ?? 0) > TIMES.hold, first, undone: `Version ${from.release} is still live, with all its data.`, asks: `It should have gone back to version ${to.release}, and that did not work. Version ${from.release} is still what visitors get. Somebody has to look at it now.`, done: order.data ? "The version before is live again, with the data from before the change. What came in later is set aside for 30 days." : "The version before is live again, with all data." })
      }
      case "restore": {
        if (!live) return simple({ async check() { throw new Stop("Nothing is live here.") } }, "")
        return exchange(o, { from: from!, to: from!.n, fresh: false, change: from!.setup.how.change !== null, restore: order.copy, held: true, long: true, async first() { if (!stores.hasCopy(o.place, order.copy)) throw new Stop("That copy is not there any more."); if (!book.sound(order.copy)) throw new Stop("That copy is damaged, so it cannot go back.") }, done: "The copy is back. What was there before is set aside for 30 days." })
      }
      case "copy": return simple({ async copy() { if (!live || !keepsData(live.setup)) return skip("There is no data here."); await checkData(book.place(o.place)!, live, false); const copy = await makeCopy(book.place(o.place)!, live, o.id, order.why); book.changeOrder(o.id, { found: { copy } }); return { says: copy.checked!.note } } }, "The copy is made.")
      case "check": return simple({ async copy() {
        const copy = book.copy(order.copy)
        if (copy?.place !== o.place) throw new Stop("That copy is not there any more.")
        const found = stores.check(o.place, copy.id), checked: Copy = { ...copy, checked: { at: w.now(), ...found, note: found.ok ? `${copy.checked?.note ?? ""} ${found.note}`.trim() : found.note } }
        // It is told either way. Whoever trusts a copy has to hear when it is none any more.
        book.saveCopy(checked)
        book.tell(o.place, { type: "copy", copy: checked })
        book.changeOrder(o.id, { found: { copy: checked } })
        if (!found.ok) throw new Stop(found.note)
        return { says: found.note }
      } }, "The copy is good.")
      case "drop": return simple({ async rest() {
        const copy = book.copy(order.copy)
        if (copy && copy.place !== o.place) throw new Stop("That copy belongs to another place.")
        if (copy) { stores.dropCopy(o.place, copy.id); book.dropCopy(copy.id) }
        return copy ? { says: "It is gone." } : skip("It is gone already.")
      } }, "The copy is thrown away.")
      case "stop": return simple({ async switch() { book.changePlace(o.place, { wants: "stopped" }); await show(); return { says: "Visitors read that it is not there right now." } }, async rest() { if (live) { await front.quiet(frontOf(live), TIMES.drain); await end(live, TIMES.stop); await stores.stop(spotOf(book.place(o.place)!, live.setup)) } return { says: "It is stopped. Its data stays." } } }, "It is stopped. Its data stays.")
      case "start": return simple({ async start() { if (!live) throw new Stop("Nothing was live here."); const row = book.place(o.place)!; await checkRoom(row, live.setup, false); await begin(row, live); return { says: "It runs." } }, async ready() { const ms = await waitReady(live!, TIMES.ready * 1000); for (const { name } of containers(live!)) await box.keepAlive(name, 5); return { says: `It can be used after ${lasts(ms)}.` } }, async switch() { book.changePlace(o.place, { wants: "running" }); await show(); return { says: "Visitors get it." } } }, "It runs again.")
      case "remove": return simple({
        // While it still runs. Afterwards nobody could measure it, and the last copy would not fit.
        async check() { const row = book.place(o.place); if (row && live && row.wants === "running" && row.place.kind !== "trial" && keepsData(live.setup)) await checkData(row, live, false); return { says: "It can be closed." } },
        async hold() { if (!book.place(o.place)) return skip("It is gone already."); book.changePlace(o.place, { wants: "stopped" }); await show(); if (live) await end(live, TIMES.stop); return { says: "Visitors no longer get it." } },
        async copy() { const row = book.place(o.place); if (!row || !live || row.place.kind === "trial" || !keepsData(live.setup)) return skip("There is no data to keep."); const copy = await makeCopy(row, live, `${o.id}-last`, "before_remove"); return { says: `${copy.checked!.note} It is kept for ${COPY_DAYS} days.` } },
        async rest() { const row = book.place(o.place); if (row) { const images = new Set(book.runs(o.place).map(run => run.setup.image)); for (const run of book.runs(o.place)) await clear(run); await wipe(row); const used = new Set(book.places().flatMap(place => book.runs(place.id)).map(run => run.setup.image)); for (const image of images) if (row.place.kind === "live" && !used.has(image)) await box.dropImage(image).catch(() => {}) } await show(); return { says: "Everything of it is gone." } },
        undo: null,
      }, "The place is closed.")
      case "rehearse": return rehearsal(o as OrderRow & { order: Extract<Order, { do: "rehearse" }> })
    }
  }

  function uniqueHosts(place: LivePlace): void {
    for (const other of book.places()) if (other.id !== place.id) for (const { host } of other.place.addresses) if (place.addresses.some(address => address.host === host)) throw new Stop(`The address ${host} already belongs to another product on this server.`)
  }

  // ── Taking orders and carrying them out ──
  const setupOf = (release: Release, settings: Record<string, string>, limits: Setup["limits"], over = release.live.over): Setup => ({ name: release.name, image: release.image, content: release.content, how: release.how, settings, own: release.live.settings, secrets: release.live.secrets, hosts: release.live.hosts, limits, over })

  function finish(o: OrderRow, state: OrderReport["state"], text: string, needs: string | null = null): void {
    book.changeOrder(o.id, { state, says: text, needs })
    if (book.place(o.place)) book.tell(o.place, { type: "order", report: book.report(o.id)! })
  }

  async function carry(id: Id): Promise<void> {
    const o = book.order(id)!, job = jobOf(o)
    /** It is live, but something after the switch went wrong. The rest is still done, so that no two versions go on working. */
    let late = book.steps(id).find(line => line.step === "after" && line.state === "failed")?.says ?? null
    let why = o.undoing
    const failed = (error: unknown) => { if (error instanceof Later) book.note(id, "again", "yes"); return says(error) }
    if (why === null && job.resume && book.steps(id).length) try { await job.resume() } catch (error) {
      // After the switch, `after` looks for itself and says what is wrong.
      if (!job.switched() && job.undo) { why = says(error); book.changeOrder(id, { undoing: why }) }
    }
    if (why === null) for (const step of LIVE_STEPS) {
      const work = job[step], known = book.steps(id).find(line => line.step === step)
      if (!work || known?.state === "done" || known?.state === "skipped" || (step === "after" && late !== null)) continue
      const began = w.now()
      book.step(id, step, "begun", null, "")
      await w.at(`${step}:begun`)
      try {
        const done = await work(known?.state === "begun")
        book.step(id, step, done.skip ? "skipped" : "done", w.now() - began, done.says)
      } catch (error) {
        why = failed(error)
        book.step(id, step, "failed", w.now() - began, why)
        if (step === "after" && job.switched()) { late = why; why = null; continue }
        if (job.switched() || !job.undo) return finish(o, "failed", why, "Try it again. If it stays like this, somebody has to look at the server.")
        book.changeOrder(id, { undoing: why })
        break
      }
      await w.at(`${step}:done`)
    }
    if (why === null) return late === null ? finish(o, "done", job.done) : finish(o, "failed", `It is live, but it does not answer as it should. ${late}`, "Look at it, and go back if it does not work.")
    await w.at("undo:begun")
    try { await job.undo!() } catch (error) { return finish(o, "failed", `${why} And it could not be taken back: ${says(error)}`, "Somebody has to look at this now. Visitors do not get the product.") }
    await w.at("undo:done")
    finish(o, "undone", `${why} ${job.undone}`.trim(), job.asks ?? null)
  }

  function pump(place: PlaceId): Promise<void> {
    const running = lines.get(place)
    if (running) return running
    const line = (async () => {
      // Lets whoever gave the order have the answer first.
      await Promise.resolve()
      for (;;) {
        const next = book.running(place) ?? book.waiting(place)
        if (!next) return
        if (next.state === "waiting") book.changeOrder(next.id, { state: "running", says: "It is under way." })
        try { await carry(next.id) } catch (error) { finish(book.order(next.id)!, "failed", says(error), "Somebody has to look at the server.") }
      }
    })().finally(() => { lines.delete(place); if (book.running(place) ?? book.waiting(place)) void pump(place) })
    lines.set(place, line)
    return line
  }

  /** Its secrets, to compare. Null when the copy cannot be opened: then everything counts as new. */
  const opened = (run: Run): ReadonlyMap<string, string> | null => { try { return handed.open(sealName(run)) ?? new Map() } catch { return null } }
  /** A trial is for one offer, and never stays longer than that. */
  const longest = (until: Millis): Millis => Math.min(until, w.now() + (OFFER_DAYS + 2) * DAY)
  const idOf = /^[a-z0-9][a-z0-9-]{0,63}$/
  const carrier = {
    /** Writes the order down and answers. The same order a second time gives the same answer and does nothing. */
    take(order: Order, secrets: ReadonlyMap<SecretName, string>, factory: string): OrderReport {
      const known = book.order(order.id)
      if (known) { if (known.place !== order.place || spelled(known.order) !== spelled(order)) throw new Stop("Another order has this number already."); void pump(order.place); return book.report(order.id)! }
      if (!idOf.test(order.id) || !order.place.startsWith(`${factory}.`) || !/^[a-z0-9-]+(\.[a-z0-9-]+){2}$/.test(order.place)) throw new Stop("This order is not for a place of this factory.")
      let row = book.place(order.place)
      checkAsker(order, row?.place ?? null, w.now())
      if (order.do === "live" && book.used(order.place, order.yes)) throw new Stop("This yes was used already. One yes is one time.")
      if ("release" in order) {
        const { release } = order, live = order.do === "live" ? { ...release.live, settings: order.offer.settings, limits: order.offer.limits, over: order.offer.over } : release.live
        checkRelease({ ...release, live }, imageName(factory, order.place.split(".")[1]!, release.id))
      }
      // Copies are kept for a while after a place is closed, and a person may want them gone.
      if (!row && (order.do === "drop" || order.do === "check") && book.copy(order.copy)?.place === order.place) { book.addOrder(order); void pump(order.place); return book.report(order.id)! }
      if (!row) {
        const blank = (place: LivePlace, more: Partial<PlaceRow> = {}): PlaceRow => { const net = book.freeNet(); if (net >= MOST_PLACES) throw new Later("There is no room for another place on this server."); return { id: order.place, net, place: { ...place, first: null }, wants: "running", hold: null, until: null, word: null, ...more } }
        if (order.do === "settings") { uniqueHosts(order.to); row = blank(order.to) }
        else if (order.do === "trial") {
          const [, project, name] = order.place.split(".") as [string, string, string]
          row = blank({ id: order.place, factory, project, name, kind: "trial", target: { kind: "server", at: "here" }, addresses: [], settings: order.settings, limits: order.release.live.limits, alone: { back: null, live: null }, keep: { logDays: 1, copies: { daily: 0, weekly: 0 }, releases: 1 }, first: null }, { until: longest(order.until), word: order.word })
          // One trial for a project. The one before is for a version that is replaced now.
          for (const other of book.places(factory)) if (onTrial(other) && other.place.project === project) endPlace(other, "newer")
        } else throw new Stop("There is no such place on this server.")
      }
      if (order.do === "trial" && row.place.kind !== "trial") throw new Stop("Customers use this place, so nothing is tried here.")
      const place = row, live = book.live(order.place), sealed = order.do === "settings" && live ? opened(live) : new Map<string, string>()
      // A new start is only worth it when something of it is really different. The settings of the version itself come back when the place no longer says anything else.
      const other = order.do === "settings" && live !== null && ([...secrets].some(([name, value]) => sealed?.get(name) !== value) || spelled({ ...live.setup.own, ...order.to.settings }) !== spelled(live.setup.settings) || spelled(order.to.limits) !== spelled(live.setup.limits))
      const setup: Setup | null = order.do === "live" ? setupOf(order.release, order.offer.settings, order.offer.limits, order.offer.over) : order.do === "trial" ? setupOf(order.release, order.settings, order.release.live.limits)
        : order.do === "settings" && live && other ? { ...live.setup, settings: { ...live.setup.own, ...order.to.settings }, limits: order.to.limits } : null
      const runs = book.runs(order.place), release = order.do === "live" || order.do === "trial" ? order.release.id : live?.release ?? "", times = runs.filter(run => run.release === release).length
      const run: Run | null = setup && { place: order.place, n: (runs.at(-1)?.n ?? 0) + 1, id: times ? `${release}-${times + 1}` : release, release, order: order.id, setup, state: "making", data: order.do === "live" ? order.release.data.kind : "none", moved: order.do === "live" ? movesOf(order.release.data) : [], copy: null, addresses: {}, since: null, ms: null }
      // Sealed first: an order without its secrets could not go on after a stop.
      if (order.do === "rehearse") handed.seal(`order-${order.id}`, secrets)
      if (run) { const all = new Map([...(sealed ?? []), ...secrets]); if (all.size) handed.seal(sealName(run), all) }
      book.together(() => { if (!book.place(order.place)) book.savePlace(place); else if (order.do === "trial") book.changePlace(order.place, { until: longest(order.until), word: order.word }); if (run) book.saveRun(run); book.addOrder(order) })
      void pump(order.place)
      return book.report(order.id)!
    },

    /** After a start: everything that should run does, and every order that was begun goes on. */
    async settle(): Promise<void> {
      for (const row of book.places()) {
        const run = book.live(row.id)
        if (!run || row.wants !== "running") continue
        try {
          const net = netOf(row.net)
          await box.network(networkName(row.id), { subnet: net.subnet, gateway: net.gateway, bridge: net.bridge, place: row.id })
          await w.out.serve(row.id, row.net, run.setup.hosts)
          await stores.ready(spotOf(row, run.setup))
          // While visitors wait, the order that let them wait decides what starts.
          if (row.hold) continue
          await begin(row, run)
          for (const { name } of containers(run)) await box.keepAlive(name, 5)
        } catch (error) { book.tell(row.id, { type: "fault", fault: { kind: "down", place: row.id, release: run.release, key: `down:${row.id}:${run.id}`, since: w.now(), until: null, facts: [`It could not be started after a new start of the server. ${says(error)}`], where: [], path: null, did: "called_a_person" } }) }
      }
      await show()
      for (const place of book.unfinished()) void pump(place)
    },
    /** Resolves when nothing is under way any more. */
    async idle(): Promise<void> { while (lines.size) await Promise.all([...lines.values()]) },
    busy: (place: PlaceId) => lines.has(place),
    routes, show, containers, frontOf, spotOf, waitReady, direct, imageName,
  }
  return carrier
}
