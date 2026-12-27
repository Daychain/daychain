// The part that the engine is handed: makes releases and offers, checks the yes of
// a person, and gives the order to the target. The engine keeps the record of who
// said what; the keeper keeps what runs. This part only holds the releases.

import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { writeWhole } from "../../vault/src/sealed"
import type { Handed, Id, Live, LivePlace, Order, OrderReport, PlaceEvent, PlaceId, PlaceState, Release, SecretName, Target, TargetRef } from "../contract"
import { innerHost } from "./keeper/carry"
import { doorAt, type Line } from "./keeper/door"
import { makeOffer } from "./offer"
import { carryOnce, createPrepare, endTrial, openShelf, trialPlace, trialUntil, waitFor, type Workshop } from "./prepare"
import { LIMITS } from "./recipe"
import { checkAsker, checkYes, mayGoLive } from "./rules"
import { savedImage, type ServerTarget, serverTarget } from "./targets/server"
import { digestOf, seenOf, spelled, Stop } from "./words"

export { csvOf } from "./aside"
export { cardLines, makeOffer } from "./offer"
export { liveRecipeOf } from "./recipe"
export { checkYes, mayGoLive, whoDecides } from "./rules"
export { pathShape, signalOf } from "./signals"
export { commandTarget, inComputer } from "./targets/command"
export { lineOver, serverTarget } from "./targets/server"
export { startable, workflowFile, workflowTarget } from "./targets/workflow"
export { trialComputer } from "./trial"
export { Later, Stop } from "./words"
export type { Workshop } from "./prepare"

export type LiveOptions = {
  factory: Id
  /** For releases and for how far the news was read. Inside the folder of the factory: no data of customers is in it. */
  home: string
  workshop: Workshop
  /** The places as the engine has them written down. */
  places(): LivePlace[]
  vault: {
    /** Numbers that go up when a value changes. Never the values. */
    versions(project: string, place: string, names: SecretName[]): Promise<ReadonlyMap<SecretName, number>>
    /** The values, for this one order. For the place "trial" they are others than for "live". */
    hand(project: string, place: string, names: SecretName[]): Promise<Handed>
  }
  /** A connection to the door of the keeper: a socket here, a pipe over SSH for another server. */
  line(ref: Extract<TargetRef, { kind: "server" }>): Line
  /** For the other kinds. Left out: only servers can be used. */
  target?(ref: Exclude<TargetRef, { kind: "server" }>): Target
  trialUrl?(place: PlaceId): string
  now?(): number
}

export const HERE: TargetRef = { kind: "server", at: "here" }
/** Everything a server of the owner needs when the keeper runs with its usual folders. */
export const lineHere = (factory: Id): Line => doorAt(`/run/daychain-live/doors/${factory}/door.sock`)

export function createLive(o: LiveOptions): Live & { close(): Promise<void> } {
  const now = o.now ?? Date.now, shelf = openShelf(o.home), targets = new Map<string, Target>()
  const targetOf = (ref: TargetRef): Target => {
    const key = spelled(ref), known = targets.get(key)
    if (known) return known
    const made = ref.kind === "server" ? serverTarget(ref, o.line(ref)) : o.target?.(ref)
    if (!made) throw new Stop("This kind of target is not set up here.")
    targets.set(key, made)
    return made
  }
  const placeOf = (id: PlaceId): LivePlace => { const found = o.places().find(place => place.id === id); if (!found) throw new Stop("There is no such place."); return found }
  const trialUrl = o.trialUrl ?? ((place: PlaceId) => `http://${innerHost(place)}:8080/`)
  const prepare = createPrepare({ factory: o.factory, workshop: o.workshop, shelf, trials: targetOf(HERE), trialUrl, hand: o.vault.hand, now })
  const versions = (place: LivePlace, names: SecretName[]) => (names.length ? o.vault.versions(place.project, place.name, names) : Promise.resolve(new Map<SecretName, number>()))
  const nothing: Handed = { secrets: new Map() }

  /** What was made since the version that is live and never got there. Somebody who reads "version 7" after "version 4" wants to know about 5 and 6. */
  const between = (release: Release, state: PlaceState | null) => {
    const all = shelf.list(release.project), from = all.find(one => one.id === state?.release)?.built ?? 0
    return all.filter(one => one.built > from && one.built < release.built && one.id !== state?.release && !state?.left.includes(one.id) && one.state === "not_ready").map(one => ({ release: one.id, why: one.why }))
  }
  async function offer(release: Parameters<Live["offer"]>[0], place: LivePlace, state: PlaceState | null, changes: string[]) {
    if (release.state !== "ready") throw new Stop(`This release is not ready. ${release.why}`.trim())
    const trial = await targetOf(HERE).state(trialPlace(o.factory, release.project, release.id)).catch(() => null)
    return makeOffer({ release, place, state, versions: await versions(place, release.live.secrets), changes, trial: trial?.release === release.id ? trialUrl(trial.place) : null, at: now(), earlier: between(release, state) })
  }

  return {
    async look(ref, project) {
      const facts = await targetOf(ref).look()
      const proposed: LivePlace | null = !facts.ok || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(project) ? null : {
        id: `${o.factory}.${project}.live`, factory: o.factory, project, name: "live", kind: "live", target: ref, addresses: [], settings: {}, limits: { ...LIMITS },
        // Off, both of them. Only an owner turns one on, for this one place.
        alone: { back: null, live: null }, keep: { logDays: 14, copies: { daily: 7, weekly: 4 }, releases: 3 }, first: null,
      }
      return { facts, proposed }
    },
    prepare: async ({ place, ...work }) => prepare({ ...work, place, target: targetOf(place.target) }),
    offer,
    may: mayGoLive,

    async goLive(offered, yes) {
      const place = placeOf(offered.place), target = targetOf(place.target), id = `live-${digestOf([offered.id, yes.seen, yes.by, yes.at]).slice(7, 39)}`
      // One yes is one order. Whoever got no answer the first time finds it here.
      const known = await target.report(id)
      if (known) return known
      const release = shelf.get(place.project, offered.release)
      if (!release) throw new Stop("This release is not here any more.")
      checkYes(offered, yes, place, now())
      const fresh = await makeAgain()
      if (seenOf(fresh) !== yes.seen) throw new Stop("Something is different by now than when this was agreed to, so nothing was done. Please look at it again.")
      if (place.target.kind !== "server" || place.target.at === "here") await target.bring(release, null)
      else await target.bring(release, savedImage(release.image) as unknown as ReadableStream<Uint8Array>)
      return target.order({ do: "live", id, place: place.id, offer: offered, yes, release }, release.live.secrets.length ? await o.vault.hand(place.project, place.name, release.live.secrets) : nothing)

      /** The same offer from what is true now. The words for customers and the address of the trial are taken over: nobody is harmed when a trial has ended meanwhile. */
      async function makeAgain() {
        const state = await target.state(place.id)
        return makeOffer({ release: release!, place, state, versions: await versions(place, release!.live.secrets), changes: offered.card.changes, trial: offered.card.trial, at: offered.made, earlier: between(release!, state) }).offer
      }
    },
    async goBack({ id, place: name, data, by, why }) {
      const place = placeOf(name), target = targetOf(place.target), known = await target.report(id)
      if (known) return known
      const state = await target.state(name)
      checkAsker({ do: "back", id, place: name, from: "", to: "", data: null, by, why }, place, now())
      if (!state?.release || !state.before) throw new Stop("There is no version to go back to.")
      if (state.before.data === "not_possible") throw new Stop("The version before cannot work with the data as it is now, and there is no copy from before.")
      if (state.before.data === "lost_since_copy" && !data) throw new Stop("The version before cannot work with the data as it is now. Going back means that what customers entered since the change is set aside. The owner has to say that.")
      const copy = state.before.data === "lost_since_copy" ? state.before.copy : null
      return target.order({ do: "back", id, place: name, from: state.release, to: state.before.release, data: copy ? { copy } : null, by, why }, nothing)
    },
    async order(order: Exclude<Order, { do: "live" | "back" }>): Promise<OrderReport> {
      const trial = order.do === "trial", target = targetOf(trial ? HERE : placeOf(order.place).target)
      const known = await target.report(order.id)
      if (known) return known
      checkAsker(order, trial ? null : placeOf(order.place), now())
      // The same version with other settings needs its secrets once more, because a value may have changed.
      const names = order.do === "settings" ? ((await target.state(order.place))?.with?.secrets ?? []) : trial ? order.release.live.secrets : [], place = order.place.split(".")
      return target.order(order, names.length ? await o.vault.hand(place[1]!, trial ? "trial" : place[2]!, names) : nothing)
    },
    async state(id) {
      const state = await targetOf(placeOf(id).target).state(id)
      if (!state) throw new Stop("There is no such place on this server.")
      return state
    },
    releases: project => shelf.list(project).sort((a, b) => b.built - a.built),
    async copies(id) { const { target } = placeOf(id); return target.kind === "server" ? (targetOf(target) as ServerTarget).copies(id) : [] },
    logs: async (id, what) => targetOf(placeOf(id).target).logs(id, what),
    async openTrial(project, id) {
      const release = shelf.get(project, id), place = trialPlace(o.factory, project, id), trials = targetOf(HERE), there = async () => (await trials.state(place))?.release === id
      if (release?.state !== "ready") throw new Stop("Only a version that is ready can be tried.")
      if (!(await there())) {
        // The one before is gone with its data, so this one starts empty.
        const report = await carryOnce(trials, `open-${project}-${id}`, AbortSignal.timeout(10 * 60_000), order => ({ do: "trial", id: order, place, release, settings: { ...release.live.settings, ...(o.places().find(one => one.project === project && one.kind === "live")?.settings ?? {}) }, until: trialUntil(now()), word: null }), release.live.secrets.length ? await o.vault.hand(project, "trial", release.live.secrets) : nothing, there)
        if (report.state !== "done") throw new Stop(`The trial did not start. ${report.says}`)
      }
      return trialUrl(place)
    },
    endTrial: (project, id) => endTrial(targetOf(HERE), trialPlace(o.factory, project, id), AbortSignal.timeout(10 * 60_000)),
    async setAside(id, copy) {
      const { target } = placeOf(id)
      if (target.kind !== "server") throw new Stop("Daychain makes no copies there, so nothing is set aside.")
      return (targetOf(target) as ServerTarget).aside(id, copy)
    },
    async *follow(signal) {
      const file = join(o.home, "followed.json"), read: Record<string, number> = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>) : {}
      const waiting: { key: string; event: PlaceEvent }[] = [], refs = new Map([HERE, ...o.places().map(place => place.target)].map(ref => [spelled(ref), ref]))
      let wake = () => {}
      const stop = () => wake()
      signal.addEventListener("abort", stop)
      for (const [key, ref] of refs) void (async () => {
        // A keeper that is updated comes back. Nothing is missed, because it is asked for what came after the last one.
        for (let last = read[key] ?? 0; !signal.aborted; await Bun.sleep(1_000)) {
          try { for await (const event of targetOf(ref).events(last, signal)) { last = event.id; waiting.push({ key, event }); wake() } } catch {}
          if (ref.kind !== "server") return
        }
      })()
      try {
        while (!signal.aborted) {
          const next = waiting.shift()
          if (!next) { await new Promise<void>(resolve => { wake = resolve; if (signal.aborted || waiting.length) resolve() }); continue }
          yield next.event
          // Only now: whoever is stopped while working on it gets it once more.
          read[next.key] = next.event.id
          mkdirSync(o.home, { recursive: true, mode: 0o700 })
          writeWhole(file, Buffer.from(JSON.stringify(read)))
        }
      } finally { signal.removeEventListener("abort", stop) }
    },
    async close() { for (const target of targets.values()) await target.close() },
  }
}
export { openShelf, trialPlace, waitFor }
