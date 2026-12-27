// What every step of the loop is given, and the few things several of them need.

import type { AgentMessage, ComputerDriver, Id, Patch, Principal, Profile, Role, Task } from "../contract"
import type { Change, CoreKernel, Journal, Lease, Result, Store, TaskRow } from "../core"
import type { Work } from "../context/access"
import type { BriefSources } from "../context/brief"
import type { HostRepository } from "../git/repository"
import type { Sources } from "../route/sources"
import type { Letter } from "../talk/letter"
import type { Clock } from "../tools/clock"
import type { Sessions } from "./sessions"
import type { UserTest } from "./goal"
import type { Workshop } from "./workshop"

export type StepDeps = {
  store: Store; kernel: CoreKernel; journal: Journal; profile: Profile; repository: HostRepository; sources: BriefSources; /** What is known about each model. */ models: Pick<Sources, "facts">; sessions: Sessions
  workshop: Workshop; driver: ComputerDriver; clock: Clock; userTest: UserTest; evidence: string
  /** The newest commit of the branch, ready to be searched. */
  head(): Promise<string>
  /** The name a computer gets for this lease. */
  computerName(lease: Lease): string
  /** Somebody settled what is wrong and writes to whoever has to act. */
  letter(letter: Letter): void
  /** How somebody is called by the others. */
  nameOf(actor: Principal): string
}

export const taskOf = (store: Store, lease: Lease): TaskRow => {
  const task = lease.task && store.task(lease.task)
  if (!task) throw new Error("This step needs a task.")
  return task
}

export const codeOf = (store: Store, task: Id): Change => {
  const change = store.change(task, "code")
  if (!change) throw new Error(`${task} has no change yet.`)
  return change
}

/** Whether nobody had to write code, because the product did it already. Then the tests are what is checked, judged and merged. */
export const onlyTests = (change: Pick<Change, "patch">): boolean => change.patch.files.length === 0

/** What a judge looks at: the code, or the tests when nobody had to write code. */
export const judgedChange = (store: Store, task: Id): Change => { const code = codeOf(store, task); return onlyTests(code) ? store.change(task, "tests") ?? code : code }
/** The change that another judge is to look at just as it was. Whoever made it hands nothing new in then. */
export function sameAgain(store: Store, task: Id): Change | null {
  const look = store.looksAgain(task), change = look && store.change(task, "code") ? judgedChange(store, task) : null
  return change && look!.version === change.patch.digest ? change : null
}

/** Everything on record about a step. What a role gets of it is decided where the brief is built. */
export function workOf({ store, nameOf }: StepDeps, lease: Lease, role: Role, revision: string, patches: { tests: Patch | null; change: Patch | null } = { tests: null, change: null }): Work {
  const goal = store.goal(lease.goal)!, task = lease.task ? store.task(lease.task) : null, attempts = task ? store.attemptsOf(task.id) : [], thread = task ? once(store.messagesOn(task.id)) : []
  return {
    revision, goal: { id: goal.id, title: goal.title, body: goal.body }, task, contract: store.contract(goal.id), attempts: attempts.filter(attempt => attempt.id !== lease.attempt),
    handoffs: attempts.map(attempt => store.handoff(attempt.id)).filter(handoff => handoff !== null),
    findings: store.findings(goal.id).filter(finding => finding.task === task?.id || (task !== null && finding.assertion !== null && task.spec.fulfils.includes(finding.assertion))),
    ...patches, message: task && ["tester", "coder", "senior"].includes(role) ? store.rescues(task.id).filter(rescue => rescue.way === "new_approach").at(-1)?.instruction ?? null : null,
    thread, names: Object.fromEntries(thread.map(({ from }) => [from, nameOf(from)])),
    answers: store.answers(goal.id, task?.id ?? null).map(answer => answer.question),
  }
}

/** A letter ends with the findings that were already written down by themselves. Nobody needs to read them twice. */
const once = (thread: AgentMessage[]): AgentMessage[] => thread.filter((message, at) => !message.body || message.exchange || !thread.slice(at + 1).some(later => later.exchange && later.from === message.from && later.body.endsWith(message.body)))

export type Carried = { ok: true; patch: Patch } | { ok: false; detail: string }
/** A patch as it reads on a newer commit of the branch. */
export async function carry(repository: HostRepository, change: Pick<Change, "patch" | "base">, onto: string): Promise<Carried> {
  if (change.base === onto) return { ok: true, patch: change.patch }
  const moved = await repository.rebase(change.patch, change.base, onto)
  return moved.ok ? moved : { ok: false, detail: `Newer work on the branch changed the same lines. ${moved.conflicts.map(item => `${item.path}: ${item.why}`).join(" ")}` }
}

export const refused = (reason: Extract<Result, { kind: "refused" }>["reason"], detail: string, final = false): Result => ({ kind: "refused", reason, detail, ...(final ? { final } : {}) })

/** Stores what an agent wrote, word for word, in the thread of the task. */
export function post(store: Store, from: Principal, task: Task["id"] | null, kind: Parameters<Store["addMessage"]>[0]["kind"], body: string): void {
  if (body.trim()) store.addMessage({ from, to: [], task, kind, body: body.trim() })
}
