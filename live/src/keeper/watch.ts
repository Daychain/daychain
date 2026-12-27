// Looks after what is live: asks it, counts what the front saw, starts again what
// Docker gave up on, and says when something is wrong. It goes back by itself only
// when `mayGoBack` says so.

import { readFileSync } from "node:fs"
import { type Asked, type Counted, type Fault, type Id, type Millis, type PlaceId, type PlaceState, WATCH } from "../../contract"
import { count, digestOf, lasts, says } from "../words"
import { costOfBack, type PlaceRow, type Run, streakOf, waitOfBack } from "./book"
import type { Carrier, World } from "./carry"
import type { Logs } from "./logs"
import { callsPerson, grave, mayGoBack, normalOf, type Seen, signsOf, STAYS, worse } from "./normal"

const FIVE = 5 * 60_000, TEN = 10 * 60_000, HOUR = 3_600_000, DAY = 86_400_000

type Eyes = { run: Id; seen: Seen; checks: { ok: number; failed: number }; times: number[]; window: Millis; restarts: number; tried: number; disk: { at: Millis; usedMb: Map<string, { at: Millis; mb: number }>; mb: number }; looked: Millis; answer: number | null }

export function createWatch(w: World & { carrier: Carrier; logs: Logs; /** Between looks at the disk and the logs. */ slowly?: number }) {
  const { book, box, front, stores, carrier, logs } = w, slowly = w.slowly ?? TEN
  const eyes = new Map<PlaceId, Eyes>()
  const window = (now: Millis) => Math.floor(now / FIVE) * FIVE
  const eyesOf = (run: Run): Eyes => {
    const known = eyes.get(run.place)
    if (known?.run === run.id) return known
    const fresh: Eyes = { run: run.id, seen: { failedChecks: 0, crashes: [], memory: [], disk: [], freeMb: null, ended: false }, checks: { ok: 0, failed: 0 }, times: [], window: 0, restarts: 0, tried: 0, disk: { at: 0, usedMb: known?.disk.usedMb ?? new Map(), mb: 0 }, looked: 0, answer: null }
    eyes.set(run.place, fresh)
    return fresh
  }
  const cgroup = (id: string): number => { try { return Math.round(Number(readFileSync(`/sys/fs/cgroup/system.slice/docker-${id}.scope/memory.current`, "utf8")) / 1024 ** 2) } catch { return 0 } }
  const blank = (run: Run, at: Millis): Counted => ({ place: run.place, release: run.release, at, asked: 0, refused: 0, failed: 0, page: 0, p50: 0, p95: 0, checks: { ok: 0, failed: 0 }, restarts: 0, memoryMb: 0, diskMb: 0 })

  /** Adds what the front saw to the five minutes it belongs to. The number of the last one is written down together with the sums. */
  async function countVisitors(): Promise<void> {
    const after = Number(book.mark("asked") ?? 0), asked = await front.asked(after)
    if (!asked.length) return
    const byPlace = Map.groupBy(asked, one => one.place)
    book.together(() => {
      for (const [place, all] of byPlace) for (const run of book.runs(place).filter(run => run.state === "live")) {
        const mine = all.filter(one => one.at >= run.since!), eye = eyesOf(run)
        for (const [at, some] of Map.groupBy(mine, (one: Asked) => window(one.at))) {
          if (eye.window !== at) { eye.window = at; eye.times = [] }
          const reached = some.filter(one => one.status !== 0)
          eye.times.push(...some.filter(one => one.status !== 0 && one.status < 500 && one.status !== 499).map(one => one.ms))
          const sorted = eye.times.sort((a, b) => a - b), before = book.counted(place, at).find(one => one.at === at && one.release === run.release) ?? blank(run, at)
          book.saveCounted({ ...before, asked: before.asked + reached.length, page: before.page + some.length - reached.length, refused: before.refused + some.filter(one => one.status >= 400 && one.status < 499).length, failed: before.failed + some.filter(one => one.status >= 500).length, p50: sorted[Math.floor(sorted.length * 0.5)] ?? before.p50, p95: sorted[Math.floor(sorted.length * 0.95)] ?? before.p95 })
        }
      }
      book.setMark("asked", String(asked.at(-1)!.id))
    })
  }

  /** `server`: whether this place also says how full the disk of the server is. One of them does, so that it is one call and not ten. */
  async function lookAfter(row: PlaceRow, run: Run, ended: Awaited<ReturnType<World["box"]["happened"]>>, server: boolean): Promise<void> {
    const eye = eyesOf(run), now = w.now(), { seen } = eye, names = carrier.containers(run)
    for (const one of ended) if (names.some(({ name }) => name === one.name) && one.at >= run.since! && one.code !== 0) (one.outOfMemory ? seen.memory : seen.crashes).push(one.at)
    seen.crashes = seen.crashes.filter(at => at > now - TEN)
    seen.memory = seen.memory.filter(at => at > now - TEN)
    // One that Docker gave up on is started again here, and that is said.
    let memoryMb = 0, gone = false
    for (const { name } of names) {
      const state = await box.state(name)
      if (state?.running) { memoryMb += cgroup(state.id); continue }
      if (state?.restarting) continue
      gone = true
      eye.restarts++
      await box.start(name).catch(() => {})
    }
    eye.tried = gone ? eye.tried + 1 : eye.seen.failedChecks ? eye.tried : 0
    seen.ended = eye.tried >= WATCH.downAfterChecks
    const began = performance.now(), answer = await w.ask(carrier.frontOf(run), run.setup.how.ready, 5_000).catch(() => null)
    const ok = answer?.status === 200
    eye.answer = ok ? Math.round(performance.now() - began) : null
    eye.looked = w.now()
    seen.failedChecks = ok ? 0 : seen.failedChecks + 1
    seen.freeMb = server ? w.machine().freeDiskMb : null
    if (now - eye.disk.at >= slowly) {
      eye.disk.at = now
      const rooms = await stores.room(carrier.spotOf(row, run.setup), names.find(({ service }) => service.name === run.setup.how.front)!.name).catch(error => { console.error(`${row.id}: the room for the data could not be measured: ${says(error)}`); return [] })
      eye.disk.mb = Math.round(rooms.reduce((sum, room) => sum + room.usedMb, 0))
      seen.disk = rooms.map(({ store, usedMb, freeMb }) => {
        const part = Math.max(usedMb / run.setup.limits.diskMb, usedMb / Math.max(usedMb + freeMb, 1)), first = eye.disk.usedMb.get(store)
        if (!first) eye.disk.usedMb.set(store, { at: now, mb: usedMb })
        // Only after a day of looking, because the first hours say little about a week.
        const perDay = first && now - first.at > DAY ? ((usedMb - first.mb) / (now - first.at)) * DAY : 0, left = Math.min(run.setup.limits.diskMb - usedMb, freeMb)
        return { store, part, days: perDay > 0 ? left / perDay : null }
      })
      for (const { name, service } of names) await logs.take(row.id, run.release, name, service.name).catch(() => {})
      logs.forget(row.id, row.place.keep.logDays, now)
    }
    const at = window(now), before = book.counted(row.id, at).find(one => one.at === at && one.release === run.release) ?? blank(run, at)
    book.saveCounted({ ...before, checks: { ok: before.checks.ok + Number(ok), failed: before.checks.failed + Number(!ok) }, restarts: before.restarts + ended.filter(one => names.some(({ name }) => name === one.name)).length, memoryMb, diskMb: eye.disk.mb })

    // ── What is wrong now ──
    const counted = book.counted(row.id, now - 14 * DAY), mine = counted.filter(one => one.release === run.release && one.at >= window(run.since!)), runs = book.runs(row.id), streak = streakOf(runs), first = streak[0]?.since ?? run.since!
    const cost = costOfBack(runs, id => stores.hasCopy(row.id, id) && book.sound(id)), then = cost ? counted.filter(one => one.release === cost.to.release && one.at < first && one.at >= first - 35 * 60_000) : [], openThen = cost ? book.allFaults(row.id).filter(fault => fault.release === cost.to.release && fault.since < first && (fault.until === null || fault.until >= first)).map(fault => fault.kind) : []
    const signs = signsOf(mine, seen, normalOf(counted, now), now, then), open = book.faults(row.id), kinds = new Set(signs.map(sign => sign.kind)), bad = signs.filter(sign => grave(sign, seen))
    // What was wrong with the version before ends with it. When this one has the same, that is a fault of its own.
    for (const fault of open) if ((!kinds.has(fault.kind) || fault.release !== run.release) && fault.kind !== "copy_failed") { const over = { ...fault, until: now }; book.saveFault(over); book.tell(row.id, { type: "fault", fault: over }) }
    // Named after the moment it went live: the same version can go live again, also at a place that was closed in between.
    const id = `alone-${digestOf([row.id, run.id, run.since]).slice(7, 27)}`, tried = book.order(id), customers = row.place.kind === "live", close = now - run.since! <= WATCH.close.minutes * 60_000
    const may = bad.length ? mayGoBack({ alone: row.place.alone.back, since: first, now, before: cost && { release: cost.to.release, data: cost.data }, worse: worse(bad.map(sign => sign.kind), mine, then, openThen, now), settingsChanged: streak.length > 1, wentBackBefore: runs.some(other => other.state === "left" && other.n > run.n) }) : null
    const goes = may?.ok === true && !tried && !carrier.busy(row.id)
    for (const sign of signs) {
      const known = open.find(fault => fault.kind === sign.kind && fault.release === run.release), hard = bad.includes(sign)
      // Right after going live somebody still looks at it, and what is wrong then is most likely the new version. Whoever can do something about it is told, unless it is on its way back.
      const calls = customers && !goes && (callsPerson(sign, seen) || (close && (hard || sign.kind === "refused")))
      const why = !hard || !calls ? [] : tried && tried.state !== "done" ? [`Going back to the version before did not work. ${tried.says}`] : may && !may.ok ? [STAYS[may.why]] : []
      const fault: Fault = { kind: sign.kind, place: row.id, release: run.release, key: known?.key ?? digestOf([row.id, run.id, sign.kind, now]).slice(7, 27), since: known?.since ?? now, until: null, facts: [...sign.facts, ...why], where: [], path: null, did: goes && hard ? "went_back" : calls || known?.did === "called_a_person" ? "called_a_person" : gone || sign.kind === "memory" || sign.kind === "crash" ? "started_again" : "nothing" }
      book.saveFault(fault)
      if (!known || known.did !== fault.did) book.tell(row.id, { type: "fault", fault })
    }
    if (goes) carrier.take({ do: "back", id, place: row.id, from: run.release, to: may.to, data: null, by: "alone", why: bad.flatMap(sign => sign.facts).join(" ") }, new Map(), row.place.factory)
  }

  /** One copy a day, and one of each week for longer. When one does not work, it is tried again every hour, and after two days somebody is called. */
  function dailyCopy(row: PlaceRow, run: Run): void {
    const { daily, weekly } = row.place.keep.copies, now = w.now(), open = book.faults(row.id).find(fault => fault.kind === "copy_failed")
    const close = () => { if (open) { const over = { ...open, until: now }; book.saveFault(over); book.tell(row.id, { type: "fault", fault: over }) } }
    if (!daily || row.place.kind !== "live" || !run.setup.how.data.some(store => store.kind !== "elsewhere")) return close()
    const mine = book.copies(row.id).filter(copy => copy.why === "daily"), last = mine[0]
    if (last && last.until <= last.at + 30 * DAY && last.until > last.at + 29 * DAY) {
      const long = weekly > 0 && !mine.slice(1).some(copy => now - copy.at < 7 * DAY && copy.until > copy.at + daily * DAY)
      book.saveCopy({ ...last, until: last.at + (long ? Math.max(weekly * 7, daily) + 0.5 : daily) * DAY })
    }
    // From the first day on, and not from the last version: a product that changes every day would never get one.
    const since = last?.at ?? row.place.first ?? run.since!, tried = book.lastDaily(row.id), failed = tried !== null && ["undone", "failed"].includes(tried.state) && tried.at > since
    if (failed) {
      const calls = now - since >= WATCH.copies.callHours * HOUR, did: Fault["did"] = calls ? "called_a_person" : "nothing"
      const fault: Fault = { kind: "copy_failed", place: row.id, release: run.release, key: open?.key ?? digestOf([row.id, "copy", now]).slice(7, 27), since: open?.since ?? now, until: null, facts: [`${last ? `The last good copy of the data is ${lasts(now - last.at)} old.` : "There is no good copy of the data yet."} It is tried again every hour.`, tried.says], where: [], path: null, did }
      book.saveFault(fault)
      if (open?.did !== did) book.tell(row.id, { type: "fault", fault })
    } else if (last) close()
    if (now - since >= DAY && (!failed || now - tried.at >= WATCH.copies.againHours * HOUR)) carrier.take({ do: "copy", id: `daily-${digestOf([row.id, Math.floor(now / HOUR)]).slice(7, 27)}`, place: row.id, why: "daily" }, new Map(), row.place.factory)
  }
  function forget(): void {
    const now = w.now(), there = new Set(book.places().map(row => row.id))
    for (const copy of book.allCopies()) if (copy.until < now) { stores.dropCopy(copy.place, copy.id); book.dropCopy(copy.id) }
    // The keeper may have been ended while it closed a place, and what it said can hold data of customers.
    for (const place of logs.places()) if (!there.has(place)) logs.drop(place)
    book.forgetCounted(now - 15 * DAY)
    book.forgetFaults(now - 30 * DAY)
  }

  let since = w.now()
  return {
    /** One round over all places. Nothing that goes wrong at one place stops the others. */
    async tick(): Promise<void> {
      const now = w.now(), ended = await box.happened(since, now).catch(() => [])
      since = now
      await countVisitors().catch(error => console.error(`The visitors could not be counted: ${says(error)}`))
      const speaks = new Map(book.places().filter(row => row.place.kind === "live" && row.wants === "running" && book.live(row.id)).reverse().map(row => [row.place.factory, row.id]))
      await Promise.all(book.places().map(async row => {
        try {
          if (row.until !== null && row.until < now && !row.id.endsWith(".try")) return void carrier.take({ do: "remove", id: `ended-${digestOf([row.id, row.until]).slice(7, 27)}`, place: row.id, by: "alone" }, new Map(), row.place.factory)
          const run = book.live(row.id)
          if (!run || row.wants !== "running" || carrier.busy(row.id)) return
          await lookAfter(row, run, ended, speaks.get(row.place.factory) === row.id)
          dailyCopy(row, run)
        } catch (error) { console.error(`${row.id}: ${says(error)}`) }
      }))
      forget()
    },
    state(row: PlaceRow): PlaceState {
      const run = book.live(row.id), eye = run && eyes.get(row.id)?.run === run.id ? eyes.get(row.id)! : null, runs = book.runs(row.id), copies = book.copies(row.id), cost = costOfBack(runs, id => stores.hasCopy(row.id, id) && book.sound(id)), faults = book.faults(row.id), order = book.lastOrder(row.id), streak = streakOf(runs), since = streak[0]?.since ?? run?.since ?? null
      const counted = book.counted(row.id, w.now() - 14 * DAY), now = counted.filter(one => one.release === run?.release).at(-1) ?? null, busy = book.running(row.id) !== null
      const worst = faults.some(fault => fault.kind === "down"), does: PlaceState["does"] = !run ? (busy ? "starting" : "stopped") : row.wants === "stopped" ? "stopped" : !eye || w.now() - eye.looked > 60_000 ? (busy || w.now() - run.since! < 60_000 ? "starting" : "unknown") : worst ? "down" : eye.answer === null || faults.length ? "badly" : "well"
      const long = run ? `Live for ${lasts(Math.max(1000, w.now() - since!))}.` : "", refused = now?.refused && now.refused >= WATCH.refused.least ? ` The product refused ${now.refused.toLocaleString("en")} of ${count(now.asked, "request")} in the last minutes.` : ""
      const line = !run ? "Nothing is live here yet." : row.wants === "stopped" ? "It is stopped. Its data is still there." : does === "unknown" ? `${long} Nobody could look at it in the last minute.` : does === "starting" ? (busy ? "It is changing over." : `${long} The first look at it comes in a moment.`) : worst ? `It is down. ${faults.find(fault => fault.kind === "down")!.facts.join(" ")}` : faults.length ? `${long} ${faults.map(fault => fault.facts.join(" ")).join(" ")}` : eye!.answer === null ? `${long} The last look got no answer.` : `${long} It answers in ${eye!.answer} ms, ${now?.failed ? `and ${count(now.failed, "request")} failed in the last minutes` : "with no errors"}.${refused}`
      const keeps = run?.setup.how.data.some(store => store.kind !== "elsewhere") ?? false, copied = copies[0]?.at ?? null, old = streak.at(-2)
      const safe = !keeps || row.place.kind !== "live" ? "" : copied === null ? " There is no copy of its data yet." : ` The last copy of its data is ${lasts(Math.max(1000, w.now() - copied))} old, and it is on this server only.`
      return {
        place: row.id, release: run?.release ?? null, since, does, says: line + safe, looked: eye?.looked ?? 0,
        with: run && { content: run.setup.content as `sha256:${string}`, name: run.setup.name, hosts: run.setup.hosts, secrets: run.setup.secrets, settings: run.setup.settings, limits: run.setup.limits, over: run.setup.over, startMs: run.ms }, left: [...new Set(runs.filter(one => one.state === "left").map(one => one.release))],
        before: cost && { release: cost.to.release, data: cost.data, copy: cost.copy, wait: waitOfBack(cost, run!, copies) }, settingsBefore: old ? { settings: old.setup.settings, limits: old.setup.limits } : null, copied, faults, addresses: row.place.addresses, now, normal: normalOf(counted, w.now()), order: order && book.report(order.id),
      }
    },
  }
}
export type Watch = ReturnType<typeof createWatch>
