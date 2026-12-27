// The vault, the connectors and the growing of each factory of this service, opened once and followed from then on. Only this place gives the
// vault its rules: they replace each other, so a second one would take away what the first one allowed.

import { createHash } from "node:crypto"
import { join } from "node:path"
import type { ConnectorContainers, Extended, Proposal } from "../../../extend/contract"
import { type Served, serveExtend } from "../../../extend/src/bridge"
import * as sealed from "../../../extend/src/connect/sealed"
import { resolve } from "../../../factory/src/index"
import type { Resolution, Where } from "../../../factory/src/contract"
import { State } from "../../../factory/src/state"
import type { Use, Vault } from "../../../vault/contract"
import type { Log } from "../parts"
import type { Id } from "../protocol"

export type Reach = {
  /** The files as they are now. The vault and the connectors go by them before this answers. */
  follow(where: Where): Promise<Resolution>
  /** For everything a person does with connectors, plugins and wishes. Null while there is no vault. */
  of(where: Where): Promise<Extended | null>
  /** What the engine of a project of this factory is given at its start. */
  line(factory: Id): { socket: string; token: string } | null
  /** Closes every other factory, and then none of its keys can be used. */
  only(trees: ReadonlySet<string>): Promise<void>
  close(): Promise<void>
}
export type ReachOptions = {
  home: string
  vault: () => Vault | null
  inside?: string[] | undefined
  /** Keys that the projects of this tree use beside what their files say, because an owner connected them to a place outside. Asked at each follow(). */
  beside: (tree: string) => Use[]
  /** Words of this factory that must not leave. The same list as long as the factory is open, with other words in it when they change. */
  terms?: (factory: string) => string[]
  log: Log
  /** Whether every engine of this tree is there and none of them does a step now. Then the factory may make something for itself. */
  idle?: (tree: string) => boolean
  /** Something went in by itself. Its owner can still say no to it. */
  grew?: (tree: string, proposal: Proposal) => void
  /** Tests put others here, because the real ones need Docker. */
  containers?: Pick<typeof sealed, "sealedContainers" | "sweep" | "fetchImage">
  /** How often it is looked whether a factory has time for itself, and how often what nobody opens goes out. */
  growEveryMs?: number
  tidyEveryMs?: number
}

const HOUR = 3_600_000, DAY = 24 * HOUR

export function openReach({ home, vault, inside, beside, terms = () => [], log, idle = () => false, grew = () => {}, containers = sealed, growEveryMs = HOUR, tidyEveryMs = DAY }: ReachOptions): Reach {
  const all = new Map<string, Promise<Served>>(), open = new Map<Id, Served & { socket: string }>(), tidied = new Map<string, number>(), said = new Map<string, string>()
  const why = (error: unknown): string => (error instanceof Error ? error.message : String(error))

  async function begin(where: Where, safe: Vault): Promise<Served> {
    const socket = join(home, "run", `x-${createHash("sha256").update(where.tree).digest("hex").slice(0, 10)}.sock`), images = new Map<string, Promise<void>>()
    let swept: Promise<unknown> | null = null
    // The way out of such a container needs perl, which the image of a project has already: its own computers need it for the same.
    const container: ConnectorContainers = async (recipe, connector, use) => {
      const { inForce, asked } = served.whole.resolution(), keeper = (inForce ?? asked)?.projects[0]?.profile.recipe.image, owner = served.whole.factory
      if (!keeper) throw new Error("There is no computer image of this factory yet, and this program runs in one.")
      // What a crash left behind goes before the first one of now, and never later: it would take those that run.
      await (swept ??= containers.sweep(owner).catch(error => log.add("warning", "connectors", `Old containers of connectors could not be removed: ${why(error)}`)))
      // An owner said yes to exactly this program, or a person looks at it now. It is fetched once.
      let image = images.get(recipe.image)
      if (!image) { images.set(recipe.image, image = containers.fetchImage(recipe.image)); image.catch(() => images.delete(recipe.image)) }
      await image
      return containers.sealedContainers({ keeper, owner })(recipe, connector, use)
    }
    const served: Served = await serveExtend({ where, vault: safe, container, privateTerms: terms(new State(where).meet()), beside: () => beside(where.tree), ...(inside ? { inside } : {}) }, socket)
    open.set(served.whole.factory, { ...served, socket })
    return served
  }
  async function of(where: Where): Promise<Extended | null> {
    const safe = vault()
    if (!safe) return null
    let mine = all.get(where.tree)
    if (!mine) { all.set(where.tree, mine = begin(where, safe)); mine.catch(() => all.delete(where.tree)) }
    return (await mine).whole
  }
  async function end(tree: string): Promise<void> {
    const served = await all.get(tree)?.catch(() => null)
    all.delete(tree); tidied.delete(tree); said.delete(tree)
    if (!served) return
    open.delete(served.whole.factory)
    await served.close()
  }

  // ── What a factory does for itself ─────────────────────────────────────────

  let growing: Promise<void> | null = null, closed = false
  /** One factory after the other, and only those with nothing better to do. What it may spend and do alone is in its own settings. */
  async function grow(): Promise<void> {
    for (const [tree, mine] of [...all]) {
      if (closed || !idle(tree)) continue
      try {
        const { whole } = await mine
        if (Date.now() - (tidied.get(tree) ?? 0) >= tidyEveryMs) {
          tidied.set(tree, Date.now())
          const { out, proposed } = await whole.grow.tidy()
          if (out.length) log.add("info", "growing", `Nobody opened ${out.join(", ")} any more, so it is out of the factory again.`)
          if (proposed.length) log.add("info", "growing", `Nobody opens ${proposed.join(", ")}. An owner can take it out.`)
        }
        const proposal = await whole.grow.work(null)
        if (proposal?.goesIn.kind === "by_itself") { log.add("info", "growing", `${proposal.title} went in by itself. An owner can still take it out.`); grew(tree, proposal) }
      } catch (error) { log.add("warning", "growing", `This factory could not make anything for itself now: ${why(error)}`) }
    }
  }
  const timer = setInterval(() => { growing ??= grow().finally(() => { growing = null }) }, growEveryMs)
  timer.unref()

  return {
    of,
    async follow(where) {
      // A factory that nobody met yet has no rules, and looking at it gives it no number.
      if (!all.has(where.tree)) { const read = await resolve(where); if (!read.factory.id) return read }
      try {
        const whole = await of(where)
        if (whole) { const now = await whole.follow(); said.delete(where.tree); return now }
      } catch (error) {
        // This is asked every few seconds. The same fault is said once, and again when it was gone in between.
        if (said.get(where.tree) !== why(error)) log.add("warning", "vault", `The keys and connectors of this factory could not be opened: ${why(error)}`)
        said.set(where.tree, why(error))
      }
      return resolve(where)
    },
    line: factory => { const found = open.get(factory); return found ? { socket: found.socket, token: found.token } : null },
    async only(trees) { for (const tree of [...all.keys()]) if (!trees.has(tree)) await end(tree) },
    async close() { closed = true; clearInterval(timer); for (const tree of [...all.keys()]) await end(tree) },
  }
}
