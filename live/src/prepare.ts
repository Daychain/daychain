// From a merged commit to a release that may be offered: built once in a sealed
// computer, packed, tried by the user tester as a running product, and its change
// of the data tried on a copy of the real data. Each part is kept, so whoever is
// stopped in between goes on from there.

import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { ComputerDriver, Recipe, ValidationRun } from "../../engine/src/computer/contract"
import { docker } from "../../engine/src/computer/docker"
import { pickDriver } from "../../engine/src/computer/registry"
import { writeWhole } from "../../vault/src/sealed"
import { type Digest, type Handed, type Id, imageName, type LivePlace, type LiveRecipe, OFFER_DAYS, type Order, type OrderReport, type PlaceId, type Release, type SecretName, type Target } from "../contract"
import { type Box, dockerBox } from "./keeper/box"
import { holdsValue, pack, workFolder } from "./pack"
import { liveRecipeOf } from "./recipe"
import { count, Later, list, says, Stop } from "./words"

/** What the engine lends. Nothing here is taken from the commit itself: the recipe comes from the factory that the owner approved. */
export type Workshop = {
  drivers: ComputerDriver[]
  approvedHosts: readonly string[]
  /** The commit as a folder. Refuses one that is not merged on the branch of the factory. */
  checkout(project: string, commit: string): Promise<{ folder: string; done(): Promise<void> }>
  recipe(project: string): Promise<{ recipe: Recipe; live: Partial<LiveRecipe>; digest: Digest }>
  /**
   * The user tester, on a running trial with made-up data. "fill": uses the version that is live now, so that there is data for the new one.
   * `revision` of the run has to be the content that it was given.
   */
  test(o: { why: "fill" | "try"; project: string; release: Id; goals: Id[]; revision: Digest; url: string; signal: AbortSignal }): Promise<{ run: ValidationRun; titles: ReadonlyMap<string, string> }>
  /** Every value of the vault, only to look for it in the product. */
  values(): Promise<string[]>
}

/** Releases as files, one for each. The engine has its own record; this one lets a preparation go on and keeps what the keeper has to be handed. */
export function openShelf(home: string) {
  const file = (project: string, id: Id) => { if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(project) || !/^[a-z0-9][a-z0-9-]{0,30}$/.test(id)) throw new Stop("The project or the release has a name that cannot be used."); return join(home, "releases", project, `${id}.json`) }
  return {
    get(project: string, id: Id): Release | null { const path = file(project, id); return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Release) : null },
    /** All of a project, the oldest first. */
    list(project: string): Release[] { const folder = join(file(project, "1"), ".."); return existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith(".json")).map(name => JSON.parse(readFileSync(join(folder, name), "utf8")) as Release).sort((a, b) => a.built - b.built) : [] },
    put(release: Release): Release { const path = file(release.project, release.id); mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 }); writeWhole(path, Buffer.from(JSON.stringify(release))); return release },
  }
}
export type Shelf = ReturnType<typeof openShelf>

export type Prepare = {
  factory: Id
  workshop: Workshop
  shelf: Shelf
  /** The server on which trials run. */
  trials: Target
  trialUrl(place: PlaceId): string
  hand(project: string, place: string, names: SecretName[]): Promise<Handed>
  now(): number
  /** Looks for an image. Only the tests say something else than Docker. */
  image?: Box["image"]
}
export const trialPlace = (factory: Id, project: string, release: Id): PlaceId => `${factory}.${project}.try-${release}`

/** Waits until an order has ended. Whoever is stopped meanwhile asks for the same number again. A keeper that starts anew goes on with its orders, so for `patience` nobody hears of it. */
export async function waitFor(target: Target, id: Id, signal: AbortSignal, patience = 2 * 60_000): Promise<OrderReport> {
  for (let heard = Date.now(); ; await Bun.sleep(200)) {
    signal.throwIfAborted()
    const report = await target.report(id).catch(error => { if (error instanceof Later && Date.now() - heard < patience) return undefined; throw error })
    if (report === undefined) continue
    if (!report) throw new Stop("The server does not know this order.")
    if (report.state !== "waiting" && report.state !== "running") return report
    heard = Date.now()
  }
}

/**
 * One order, given once. After a stop the one that was given is found by its number. A new number is only taken when the old one did not
 * work out. When there was no room or no turn for it, that says nothing about the product: it does not count, and is said as `Later`.
 */
export async function carryOnce(target: Target, name: string, signal: AbortSignal, make: (id: Id) => Order, handed: Handed, good: (report: OrderReport) => Promise<boolean>): Promise<OrderReport> {
  for (let n = 1, counts = 0; ; n++) {
    const id = `${name}-${n}`
    let known = await target.report(id)
    const fresh = !known
    if (!known) known = await target.order(make(id), handed)
    const report = known.state === "waiting" || known.state === "running" ? await waitFor(target, id, signal) : known
    if (fresh && report.again && report.state !== "done") throw new Later(report.says)
    if (fresh || (report.state === "done" && (await good(report)))) return report
    if (!report.again && ++counts >= 50) throw new Stop("This was tried fifty times. Somebody has to look at it.")
  }
}

/** Ends a trial. Nothing happens when there is none. */
export async function endTrial(trials: Target, place: PlaceId, signal: AbortSignal): Promise<void> {
  if (await trials.state(place)) await carryOnce(trials, `end-${place.split(".").slice(1).join("-")}`, signal, id => ({ do: "remove", id, place, by: "alone" }), { secrets: new Map() }, async () => (await trials.state(place)) === null)
}
/** As long as somebody can still say yes to it. When the memory is needed it ends before, and opens again when it is asked for. */
export const trialUntil = (now: number): number => now + (OFFER_DAYS + 1) * 86_400_000

export function createPrepare(p: Prepare) {
  const { workshop, shelf } = p, carry = carryOnce

  async function build(o: { id: Id; name: string; project: string; commit: string; goals: Id[]; signal: AbortSignal; onStep(says: string): void }): Promise<Release> {
    const { recipe, live: said, digest } = await workshop.recipe(o.project), { live, how } = liveRecipeOf(recipe, said), hide = await workshop.values()
    // Settings and commands are kept in plain text, here and on the server.
    if (holdsValue(hide)([live, how])) throw new Stop("A secret of your vault stands in a command or a setting of the recipe. Name it under secrets, and let the program read it as a setting.")
    const source = await workshop.checkout(o.project, o.commit)
    try {
      o.onStep("It is being built in a sealed computer.")
      const driver = await pickDriver(workshop.drivers, recipe)
      // No secret goes in. What needs one while it is built would carry it along.
      const computer = await driver.create({ recipe: { ...recipe, secrets: [] }, source: source.folder, lease: `live-${p.factory}-${o.project}-${o.id}`, approvedHosts: workshop.approvedHosts, signal: o.signal })
      try {
        if (live.build) {
          const { exitCode, timedOut } = await computer.exec(live.build, { timeoutMs: recipe.limits.minutes * 60_000 })
          if (exitCode !== 0) throw new Stop(timedOut ? "Building it took too long." : `It could not be built (exit code ${exitCode}).`)
        }
        o.onStep("It is being packed, and searched for keys.")
        // By its exact number, so that a name that moves meanwhile changes nothing.
        const base = await docker(["image", "inspect", "--format", "{{.Id}}", recipe.image])
        const { leftOut, ...packed } = await pack({ files: workFolder(computer.id, recipe.workdir), base, how, name: imageName(p.factory, o.project, o.id), hide })
        return shelf.put({ id: o.id, project: o.project, name: o.name, commit: o.commit, goals: o.goals, ...packed, from: { recipe: digest, base, leftOut }, built: p.now(), live, data: { kind: "none", says: [], loses: [] }, proof: { tried: null, clean: true, rehearsal: null }, state: "checking", why: "", log: [] })
      } finally { await computer.destroy() }
    } finally { await source.done() }
  }

  /** The trial has made-up data and values of its own. When something is live, that version makes the data first, and the new one has to get along with it. */
  async function tryOut(release: Release, before: Release | null, settings: Record<string, string>, signal: AbortSignal, onStep: (says: string) => void): Promise<{ proof: Release["proof"]["tried"]; why: string }> {
    const place = trialPlace(p.factory, release.project, release.id), until = trialUntil(p.now()), url = p.trialUrl(place)
    const run = async (which: Release, name: string) => {
      const report = await carry(p.trials, `${name}-${release.project}-${release.id}`, signal, id => ({ do: "trial", id, place, release: which, settings: { ...which.live.settings, ...settings }, until, word: null }), await p.hand(release.project, "trial", which.live.secrets), async () => (await p.trials.state(place))?.release === which.id)
      return report.state === "done" ? "" : report.says
    }
    /** The memory of a server goes to customers first, so a trial can end while it is used. What was seen then says nothing about the product. */
    const used = async (which: Release, why: "fill" | "try") => {
      const there = async () => (await p.trials.state(place))?.release === which.id, gone = new Later("The trial was ended while it was used, because its memory was needed.")
      const seen = await workshop.test({ why, project: release.project, release: which.id, goals: which.goals, revision: which.content, url, signal }).catch(async error => { throw signal.aborted || (await there()) ? error : gone })
      if (!(await there())) throw gone
      return seen
    }
    const now = await p.trials.state(place)
    if (before && now?.release !== release.id) {
      onStep(`Version ${before.id} makes some data, the way customers do.`)
      if (!(await run(before, "old"))) await used(before, "fill")
    }
    onStep("It is started as a trial.")
    const wrong = await run(release, "try")
    if (wrong) return { proof: null, why: `The trial did not start. ${wrong}` }
    onStep("It is used the way customers do.")
    const { run: seen, titles } = await used(release, "try")
    if (seen.revision !== release.content) throw new Stop("What was tried is not this release, so it does not count.")
    const by = (result: string) => seen.verdicts.filter(verdict => verdict.result === result).map(verdict => ({ id: verdict.assertion, title: titles.get(verdict.assertion) ?? verdict.assertion }))
    const [passed, failed, unproven] = [by("pass"), by("fail"), by("unproven")]
    return { proof: { run: seen.id, passed: passed.length, failed: failed.length, unproven }, why: failed.length ? `This does not work: ${list(failed.slice(0, 5).map(one => one.title))}.` : passed.length ? "" : "Nothing could be seen working in it." }
  }

  return async function prepare(o: { id: Id; name: string; project: string; commit: string; goals: Id[]; place: LivePlace; target: Target; signal: AbortSignal; onStep(says: string): void }): Promise<Release> {
    const known = shelf.get(o.project, o.id)
    if (known && known.commit !== o.commit) throw new Stop("This number belongs to another state of the product.")
    if (known && known.state !== "checking") return known
    let release = known
    if (!release || (await (p.image ?? dockerBox().image)(release.image))?.content !== release.content) release = await build(o)
    const over = (change: Partial<Release>) => shelf.put((release = { ...release!, ...change }))
    /** It will not be offered, so its trial makes room. The last lines of it stay, because they may say why. */
    const no = async (why: string): Promise<Release> => {
      const place = trialPlace(p.factory, o.project, o.id), log = await p.trials.logs(place, { from: null, until: null, words: "", most: 200 }).catch(() => [])
      over({ state: "not_ready", why, log })
      await endTrial(p.trials, place, o.signal).catch(() => {})
      return release!
    }
    try {
      const server = o.target.ref.kind === "server", state = server ? await o.target.state(o.place.id) : null, before = state?.release ? shelf.get(o.project, state.release) : null, keeps = release.live.data.length > 0
      if (server) {
        const { system } = await o.target.look()
        if (system && system.processor !== release.processor) throw new Stop(`It was built for another kind of processor (${release.processor}) than this server has (${system.processor}).`)
      }
      if (!release.proof.tried) {
        const { proof, why } = await tryOut(release, keeps ? before : null, o.place.settings, o.signal, o.onStep)
        over({ proof: { ...release.proof, tried: proof } })
        if (why) return no(why)
      }
      if (server && state?.release && keeps && !release.proof.rehearsal) {
        o.onStep("The change of the data is tried on a copy of the real data.")
        const { id: place } = o.place, wanted = release.live.secrets.filter(name => !state.with?.secrets.includes(name))
        const report = await carry(o.target, `rehearse-${release.project}-${release.id}`, o.signal, id => ({ do: "rehearse", id, place, release: release! }), await p.hand(o.project, "trial", wanted), async one => one.found !== null)
        if (report.state !== "done" || !report.found || !("rehearsal" in report.found)) return no(report.says)
        const { rehearsal, data } = report.found
        over({ data, proof: { ...release.proof, rehearsal } })
        if (!rehearsal.change.ok) return no(`The change of the data did not work on a copy of the real data. ${data.says[0] ?? ""}`.trim())
        if (!rehearsal.change.again) return no("The change of the data cannot be done twice, so it would not survive a stop in the middle.")
        if (!rehearsal.newStarts.ok) return no(`With a copy of the real data it did not work. ${rehearsal.newStarts.why}`)
      } else if (!server && release.live.change) over({ data: { kind: "unknown", says: ["Daychain does not reach the data there, so its change could not be tried."], loses: [] } })
      const { unproven } = release.proof.tried!
      o.onStep(unproven.length ? `It is ready. ${count(unproven.length, "thing")} could not be proven.` : "It is ready.")
      return over({ state: "ready", why: "" })
    } catch (error) {
      // A stop is not an answer about the product. The next time it goes on from here.
      if (o.signal.aborted || !(error instanceof Stop)) throw error
      if (error instanceof Later) { over({ why: `${says(error)} It is tried again later.` }); throw error }
      return no(says(error))
    }
  }
}
