// Every change was reviewed by itself. Before anybody uses the product, one
// reviewer reads all changes of the goal together, because two parts can each be
// right and still be wrong with each other.

import type { Finding, Handoff, Id, ModelPick } from "../contract"
import { type Flaw, type Lease, type Result, type TaskRow } from "../core"
import { authorsOf, independent } from "../judges"
import { blocks, type Judged, reviewWhole } from "../plan/review"
import { sha256, withMore } from "../text"
import type { Asking } from "./sessions"
import { codeOf, post, type StepDeps } from "./shared"

/** What the review of the whole came to: `flaws` to repair first, nothing, or a reason why it could not be done now. */
export type Whole = { flaws: Flaw[] } | null | Extract<Result, { kind: "infra" }>

export function createWholeReview({ store, journal, profile, sessions }: Pick<StepDeps, "store" | "journal" | "profile" | "sessions">) {
  return async (lease: Lease, asking: Asking, revision: string): Promise<Whole> => {
    const goal = store.goal(lease.goal)!, done = store.tasks(goal.id).filter(task => task.status === "done").map(task => ({ task, change: codeOf(store, task.id).patch }))
    const name = `whole:${goal.id}`, before = JSON.parse(store.setting(name) ?? "null") as { revision: string | null; rounds: number } | null, rounds = before?.rounds ?? 0
    // One change was already read as a whole, and nothing new was merged since the last time.
    if (done.length < 2 || before?.revision === revision) return null

    const judges = new Set(store.attemptsOn(goal.id, "validate").filter(attempt => attempt.role === "reviewer").map(attempt => attempt.id))
    const text = done.map(({ change }) => change.text).join("")
    const input = {
      goal: goal.id, assertions: store.contract(goal.id)!.assertions, absent: store.contract(goal.id)!.absent ?? [], tasks: done.map(({ task }) => ({ id: task.id, title: task.spec.title, goal: task.spec.goal, accept: task.spec.accept })),
      handoffs: done.map(({ task }) => store.handoff(codeOf(store, task.id).attempt)).filter((handoff): handoff is Handoff => handoff !== null),
      change: { files: done.flatMap(({ change }) => change.files), text, digest: sha256(text) },
      earlier: store.findings(goal.id).filter(finding => finding.task === null && judges.has(finding.by)), answers: store.answers(goal.id, null).map(answer => answer.question), assumed: store.contract(goal.id)!.assumed ?? [],
    }
    let judged: Judged | null = null
    const authors = done.flatMap(({ task }) => authorsOf(store.attemptsOf(task.id))), apart = (as: ModelPick[]): boolean => independent(as, authors).length === as.length
    const others = profile.roles.reviewer.filter(pick => apart(store.knownAs(pick)))
    // Each part was judged by somebody else already, so here one that made a part is better than nobody. That also holds for one that only turns out to be it.
    let own: Judged | null = null
    for (const pick of [...others, ...profile.roles.reviewer.filter(pick => !others.includes(pick))]) {
      if (own && !others.includes(pick)) break
      judged = await reviewWhole({ models: asking }, input, pick)
      if (judged.result !== "infra" && !apart([{ ...pick, model: judged.model }])) { own ??= judged; if (others.includes(pick) && !asking.halted) continue }
      if (judged.result !== "infra" || judged.cause === "unusable" || asking.halted) break
    }
    if (own && (!judged || judged.result === "infra")) judged = own
    if (!judged || (judged.result === "infra" && judged.cause === "model")) return { kind: "infra", detail: `The finished work could not be read as a whole: ${judged?.detail ?? "no reviewer is set."}`, cause: "model" }
    if (!journal.holds(lease)) return null
    // Somebody can settle a finding while it is read. Then that word counts, and not what the reviewer said without knowing it.
    const byHand = new Set(store.findings(goal.id).filter(now => now.state !== "open" && input.earlier.some(before => before.id === now.id && before.state === "open")).map(({ id }) => id))
    const settled = judged, open = settled.result === "infra" ? [] : settled.findings.filter(finding => blocks(finding) && !byHand.has(finding.id))
    // After the repair rounds the rest is left to whoever uses the product, and stays on record as open.
    const repair = open.length > 0 && !goal.closed && rounds < profile.limits.fixRounds
    store.write(() => {
      store.setSetting(name, JSON.stringify({ /* Not settled until the repairs exist, so that an engine that ends right here reads it again. */ revision: repair ? null : revision, rounds: rounds + Number(repair) }))
      if (settled.result === "infra") return post(store, "system", null, "notice", `The finished work of ${goal.id} was not read as a whole: ${settled.detail}`)
      const known = new Map(input.earlier.map(finding => [finding.id, finding]))
      for (const finding of settled.findings) {
        const old = known.get(finding.id)
        if (byHand.has(finding.id)) continue
        if (!old) {
          const id = store.addFinding(goal.id, { ...finding, task: null, assertion: null })
          if (finding.state !== "open") store.setFinding(id, finding.state, settled.why)
        }
        else if (old.state !== finding.state) store.setFinding(old.id, finding.state, settled.why)
      }
      post(store, sessions.actorOf(settled.attempt), null, open.length ? "finding" : "decision", withMore(settled.says, [settled.why, ...open.map(finding => `${finding.where}: ${finding.what} ${finding.example}`)].join("\n\n")))
    })
    return repair ? { flaws: open.map(finding => ({ author: authorOf(finding, done), where: finding.where, what: finding.what, example: finding.example })) } : null
  }
}

/** Whoever touched the file last repairs it. What is missing altogether goes to the last one of all. */
function authorOf(finding: Finding, done: { task: TaskRow; change: { files: { path: string }[] } }[]): Id {
  const file = finding.where.replace(/:\d.*$/, "").trim()
  return (done.findLast(({ change }) => change.files.some(item => item.path === file)) ?? done.at(-1)!).task.id
}
