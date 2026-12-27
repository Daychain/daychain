// What the next try of a goal may take from the one before. From outside nobody
// can tell which part of a product a behaviour needs. So the product counts as
// the same only when every file but the tests is, and when it is run the same way.

import { isDeepStrictEqual } from "node:util"
import type { Id, ValidationRun } from "../contract"
import { triedUnder } from "../core"
import { matches } from "../core/globs"
import { results } from "../core/rules"
import { git } from "../git/plain"
import { sha256 } from "../text"
import { type Lack, lacks } from "../validate/means"
import type { OwnTests } from "../validate/user-testing"
import { partOf } from "./carried"
import { proofFault } from "./proof"
import type { StepDeps } from "./shared"

type Deps = Pick<StepDeps, "store" | "profile">

/** What a run was made under. Written down when it is finished, and taken away when somebody asks for another look. */
export const underNow = ({ recipe }: Deps["profile"], run: ValidationRun): string => JSON.stringify({ run: run.id, recipe: sha256(JSON.stringify(recipe)) })

async function productChanged({ store, profile }: Deps, goal: Id, from: string, to: string): Promise<boolean> {
  if (from === to) return false
  const names = new TextDecoder().decode(await git(profile.repo)(["diff-tree", "-r", "--name-only", "-z", from, to])).split("\0").filter(Boolean)
  const specs = store.tasks(goal).map(task => task.spec), tests = specs.flatMap(spec => spec.testPaths), code = specs.flatMap(spec => spec.paths)
  return names.some(name => !matches(name, tests) || matches(name, code))
}

/**
 * What the next try does about one promise. "shown" and "refused" are taken over
 * with their proof: somebody saw it kept, or saw the product refuse its starting
 * situation. "beyond" is what nobody can try, so only the project's own tests
 * are run for it. "open" is given to somebody who tries it.
 */
export type Course = "shown" | "refused" | "beyond" | "open"

/** Decides that for every promise of the present contract, from the last try. */
export async function coursesOf(deps: Pick<StepDeps, "store" | "profile" | "evidence">, goal: Id, revision: string): Promise<Map<Id, Course>> {
  const { store, profile, evidence } = deps, contracts = store.contracts(goal), now = contracts.at(-1)!, run = store.validations(goal).at(-1)
  const open = (): Map<Id, Course> => new Map(now.assertions.map(({ id }) => [id, "open"])), courses = open()
  const then = run && contracts.findLast(({ frozenAt }) => frozenAt <= run.startedAt), under = store.setting(triedUnder(goal))
  // Whoever asks for another look gets one at everything, also at what nobody could try.
  if (!run || !then || under === null) return courses
  const same = then === now && under === underNow(profile, run) && !(await productChanged(deps, goal, run.revision, revision))
  for (const { assertion, result, by, cannot, lack } of results(then, run)) {
    const { id } = assertion
    // Tests show something only about the commit they ran on, because they may have changed since. What the product refused on purpose it would refuse again.
    const settled = !same ? null : result === "pass" && (!by || run.revision === revision) ? "shown" : cannot && lack === "start" ? "refused" : null
    if (settled && (await proofFault(partOf(run, new Set([id])), run.revision, evidence)) === null) courses.set(id, settled)
    // The rest that nobody could try stays so with what there is, whatever became of the product, for as long as the words are the same.
    else if (lack !== undefined && lack !== "start" && lacks.includes(lack as Lack) && now.assertions.some(item => isDeepStrictEqual(item, assertion))) courses.set(id, "beyond")
  }
  // With nothing left to do there would be nothing to look at again.
  return [...courses.values()].every(course => course === "shown" || course === "refused") ? open() : courses
}

/** For each behaviour the tests that somebody else wrote first, once every task that makes it true is merged. */
export function ownTests({ store }: Pick<Deps, "store">, goal: Id, files: ReadonlySet<string>): Record<Id, OwnTests[]> {
  const tasks = store.tasks(goal).filter(task => task.status !== "canceled"), found: Record<Id, OwnTests[]> = {}
  for (const { id } of store.contract(goal)!.assertions) {
    const mine = tasks.filter(task => task.spec.fulfils.includes(id))
    if (mine.some(task => task.status !== "done")) continue
    const own = mine.map(task => ({ check: task.spec.check, files: (store.change(task.id, "tests")?.patch.files ?? []).map(file => file.path).filter(path => files.has(path)) })).filter(item => item.files.length > 0)
    if (own.length) found[id] = own
  }
  return found
}
