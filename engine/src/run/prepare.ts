// What an action needs from the repository, looked up before the kernel takes it. The kernel decides in one go and never waits, so whatever takes
// time is done here, and what is found counts for this one action only.

import type { ActionResult, Base, EngineAction, Id, Principal } from "../contract"
import type { CoreKernel, Store } from "../core"
import type { Prepared } from "../core/hands"
import { contentFault, pickFiles, secretFault } from "../git/patch"
import { layOut, readOutside, reverseOf, tipIn } from "../git/outside"
import type { HostRepository } from "../git/repository"
import { carry } from "./shared"

export type Preparing = { ok: true; prepared: Prepared } | { ok: false; result: ActionResult }

export function createPreparing({ store, kernel, repository, now }: { store: Store; kernel: CoreKernel; repository: HostRepository; now: () => number }) {
  const { host } = repository
  const no = (note: string): Preparing => ({ ok: false, result: { ok: false, note, needsPerson: false, id: null } })

  async function begun(base: Base): Promise<Preparing> {
    const read = await readOutside(host, base, await repository.head())
    if (!read.ok) return no(read.why)
    // How large it may be is asked of each task. A key or a file that nobody can read has no place in it at all.
    const fault = read.patch.files.length ? secretFault(read.patch) ?? contentFault(read.patch, Infinity)?.detail ?? null : null
    return fault ? no(fault) : { ok: true, prepared: { begun: { base: read.base, patch: read.patch } } }
  }

  /** What somebody brings back of a piece. Without a word about where it lies, it is on the branch that was made for it. */
  async function back(piece: Id, given: Base | null): Promise<Preparing> {
    const last = store.lastTaken(piece)
    if (!last || last.ended !== null) return { ok: true, prepared: {} }
    if (!given) { const tip = await tipIn(host, last.branch); if (!tip || tip === last.commit) return { ok: true, prepared: {} } }
    const read = await begun(given ? ("patch" in given ? { commit: last.commit, ...given } : given) : { branch: last.branch })
    if (!read.ok || !read.prepared.begun) return read
    const { base, patch } = read.prepared.begun, tests = store.task(piece) ? store.change(piece, "tests") : null, before = tests && await carry(repository, tests, base)
    if (!before?.ok) return read
    // The accepted tests lie on that branch as well. Only what was changed in them is news.
    const known = (path: string): boolean => pickFiles(before.patch, other => other === path).text === pickFiles(patch, other => other === path).text
    return { ok: true, prepared: { begun: { base, patch: pickFiles(patch, path => !known(path)) } } }
  }

  /** The work so far on a branch of its own. Made only when the piece can be had, and when whoever asks does not have it yet. */
  async function taken(action: Extract<EngineAction, { kind: "work.take" }>, actor: Principal, yes: Principal | null, dry: boolean): Promise<Preparing> {
    const head = await repository.head(), piece = String(action.piece), said = kernel.would(action, actor, { taken: { branch: "", commit: head } }, yes)
    if (!said.ok) return { ok: false, result: said }
    if (dry || store.taken().some(other => other.piece === piece)) return { ok: true, prepared: { taken: { branch: `daychain-${piece}`, commit: head } } }
    const patches = []
    // What no longer fits on the branch stays out. A coder would not be given it either.
    for (const part of ["tests", "code"] as const) { const change = store.task(piece) && store.change(piece, part), on = change && await carry(repository, change, head); if (on?.ok) patches.push(on.patch) }
    return { ok: true, prepared: { taken: await layOut(host, { piece, head, patches, now: now() }) } }
  }

  return async function prepare(action: EngineAction, actor: Principal, yes: Principal | null, dry = false): Promise<Preparing> {
    switch (action?.kind) {
      case "goal.create": return action.base ? begun(action.base) : { ok: true, prepared: {} }
      case "work.return": return back(String(action.piece), action.base ?? null)
      case "work.take": return taken(action, actor, yes, dry)
      case "change.undo": {
        const task = store.task(String(action.task))
        if (task?.status !== "done" || !task.commit) return { ok: true, prepared: {} }
        try { return { ok: true, prepared: { reverse: await reverseOf(host, { task: task.id, commit: task.commit }, await repository.head()) } } } catch (error) { return no(`The change of ${task.id} cannot be read any more. ${error instanceof Error ? error.message : String(error)}`) }
      }
      default: return { ok: true, prepared: {} }
    }
  }
}
