// Computers for one step of work. Each is made from a clean checkout of one
// revision plus the given patches, and is gone when the step ends.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { ExecResult } from "../computer/contract"
import type { Computer, ComputerDriver, Patch, Profile, Recipe } from "../contract"
import { SourceError, weigh } from "../computer/source"
import type { HostRepository } from "../git/repository"
import { TreeError } from "../git/tree"

/** Something around the work failed, not the work. The same fault three times in a row stops it. */
export class EnvironmentError extends Error {}
/** The project itself is why no computer holds it: a file or a name in it. Its message says what has to change there. */
export class ProjectError extends EnvironmentError {}
/** No computer could be made. Usually that holds for all work alike. */
export class NoComputerError extends EnvironmentError {}

export type Place = { computer: Computer; /** The checkout on this machine it was made from. */ folder: string; close(): Promise<void> }
export type Workshop = ReturnType<typeof createWorkshop>

export function createWorkshop(o: { repository: HostRepository; driver: ComputerDriver; profile: Profile; /** Emptied at every start. */ work: string; /** Values for the secrets of the recipe. Only a computer in which the product is tried gets them. */ secrets: Record<string, string>; /** Aborts when the engine stops, so that nobody waits for a computer any more. */ signal?: AbortSignal; /** Called with every computer that could be made. */ made?(lease: string): void }) {
  const { recipe } = o.profile
  rmSync(o.work, { recursive: true, force: true })
  mkdirSync(o.work, { recursive: true, mode: 0o700 })

  // Whoever writes or checks code never needs a real secret, and code of a model runs beside whatever a computer holds.
  const without = { ...recipe, secrets: [] }
  /** By revision, for the last few. */
  const weighed = new Map<string, string[]>()

  /** Files that are too large for a computer, so that they are missing there. Throws when the project cannot be put into one at all. */
  async function tooLarge(revision: string): Promise<string[]> {
    const known = weighed.get(revision)
    if (known) return known
    const { large, fault } = weigh(await o.repository.sizes(revision).catch(ofProject))
    if (fault) throw new ProjectError(fault)
    weighed.set(revision, large)
    for (const old of [...weighed.keys()].slice(0, -KEPT_WEIGHTS)) weighed.delete(old)
    return large
  }

  const open = (lease: string, revision: string, patches: Patch[], /** The product is tried in it, so it gets the project's secrets. */ tried: boolean): Promise<Place> =>
    build(lease, tried ? recipe : without, tried ? o.secrets : {}, !patches.length, folder => o.repository.checkout(revision, patches, folder).catch(ofProject))
  async function build(lease: string, wanted: Recipe, secrets: Record<string, string>, /** No task has touched what is in it. */ clean: boolean, fill: (folder: string) => Promise<unknown>): Promise<Place> {
    const root = mkdtempSync(join(o.work, "place-")), folder = join(root, "project")
    const clear = (): void => rmSync(root, { recursive: true, force: true })
    try {
      await fill(folder)
      const computer = await o.driver.create({ recipe: wanted, source: folder, lease, secrets, /* The profile's own recipe, which no agent can change. */ approvedHosts: recipe.allowHosts, clean, ...(o.signal ? { signal: o.signal } : {}) }).catch((error: Error) => { throw error instanceof SourceError ? new ProjectError(error.message) : new NoComputerError(`The computer could not be made: ${error.message}`) })
      o.made?.(lease)
      return { computer, folder, close: async () => { try { await computer.destroy() } finally { clear() } } }
    } catch (error) {
      clear()
      throw error
    }
  }

  return {
    open,
    tooLarge,
    use: <T>(lease: string, revision: string, patches: Patch[], work: (place: Place) => Promise<T>): Promise<T> => within(open(lease, revision, patches, false), work),
    /** The same with other checks to choose from. Everything else is as the profile says. */
    withChecks: <T>(lease: string, revision: string, patches: Patch[], checks: Recipe["checks"], work: (place: Place) => Promise<T>): Promise<T> => within(build(lease, { ...without, checks }, {}, !patches.length, folder => o.repository.checkout(revision, patches, folder).catch(ofProject)), work),
    /** A computer that holds these texts and nothing of the project. It has no way out and starts nothing. */
    beside: <T>(lease: string, texts: ReadonlyMap<string, string>, work: (place: Place) => Promise<T>): Promise<T> => within(build(lease, { ...without, setup: [], services: [], checks: {}, env: {}, allowHosts: [] }, {}, false, async folder => {
      for (const [path, text] of texts) {
        const at = join(folder, path)
        if (!at.startsWith(`${folder}/`)) throw new Error(`${JSON.stringify(path)} lies outside its folder.`)
        mkdirSync(dirname(at), { recursive: true })
        writeFileSync(at, text)
      }
      mkdirSync(folder, { recursive: true })
    }), work),
    /** Runs a named check of the recipe. */
    async check(computer: Computer, name: string): Promise<{ ok: boolean; output: string }> {
      const command = recipe.checks[name]
      if (!command) throw new EnvironmentError(`The project has no check called ${JSON.stringify(name)}.`)
      const minutes = recipe.limits.minutes, result = await computer.exec(command, { timeoutMs: minutes * 60_000 })
      if (result.exitCode === 126 || result.exitCode === 127) throw new EnvironmentError(`The check "${name}" cannot be started: ${said(result) || command.join(" ")}`)
      if (result.timedOut) return { ok: false, output: `It did not finish within ${minutes} minutes.\n${said(result)}` }
      if (result.exitCode === null) throw new EnvironmentError(`The check "${name}" ended without a result: ${said(result)}`)
      return { ok: result.exitCode === 0, output: said(result) }
    },
  }
}

async function within<T>(opening: Promise<Place>, work: (place: Place) => Promise<T>): Promise<T> {
  const place = await opening
  try { return await work(place) } finally { await place.close() }
}

/** What git finds wrong with the files of a revision is the project's own. */
const ofProject = (error: Error): never => { throw error instanceof TreeError ? new ProjectError(error.message) : error }

const KEPT_WEIGHTS = 8
const KEPT = 6_000
/** The end of the output, where test runners put what failed. */
function said(result: ExecResult): string {
  const text = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join("\n")
  return text.length > KEPT ? `[the beginning is left out]\n${text.slice(-KEPT)}` : text
}
