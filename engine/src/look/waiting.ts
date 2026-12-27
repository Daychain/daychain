// Why something does not go on, and what would help. It is worked out from the
// record, so it also answers while the engine is held and looks for no work.
// Only what the scheduler alone can know, such as a place or a model that is
// missing right now, comes from its last look.

import type { EngineHold, Goal, Id, Millis, Principal, Question } from "../contract"
import { nameOf } from "../core/rules"
import { wayOn } from "../core/state"
import type { GoalRow, Reader, TaskRow } from "../core/store"
import { oneLine, span } from "../text"
import { numberOf, type Book } from "./record"

export type WaitsFor = {
  kind: "task" | "question" | "limit" | "hold" | "model" | "place" | "nothing"
  /** For a task or question its id, for a limit whose it is ("day", a person, a goal or a task), for a hold its reason or what was stopped, for a model its provider. */
  id: string | null
}
export type Waiting = { id: Id; says: string; waitsFor: WaitsFor[]; next: string }
/** What the scheduler said when it last looked. Without `on` it was about the choice of a model. */
export type Idle = { id: Id; why: string; on?: WaitsFor | undefined }

type Reason = { says: string; on: WaitsFor[]; next: string }
const NOTHING: WaitsFor[] = [{ kind: "nothing", id: null }], ALONE = "Nothing has to be done. It goes on by itself."
const OVER: readonly Goal["state"][] = ["done", "done_with_exceptions", "canceled"]
const STEP: Record<string, string> = { plan: "The plan is being made", validate: "The finished product is being tried out", tests: "Its tests are being written", code: "Its code is being written", check: "Its checks are running", review: "It is being reviewed", sign: "The signer is looking at it", grow: "The factory makes something for itself", merge: "It is being merged", rescue: "A rescuer is looking for the reason" }

export function waiting(o: { read: Reader; book: Book; now(): Millis; holds(): EngineHold[]; idle(): Idle[] }) {
  const { read } = o, short = (text: string, most = 600): string => oneLine(text, most)
  const inTime = (at: Millis): string => span(at - o.now())
  const asks = (questions: Question[], says: string): Reason => ({ says, on: questions.map(({ id }) => ({ kind: "question", id })), next: `${questions.map(({ id }) => id).join(" and ")} ${questions.length === 1 ? "needs an answer" : "need answers"} from a person.` })
  const pause = (id: Id, held: NonNullable<TaskRow["held"]>): Reason => ({ says: `The last try did not work: ${short(held.why)}`, on: [{ kind: "hold", id }], next: `It is tried again by itself in ${inTime(held.retryAt)}.` })

  /** What keeps the whole engine from starting anything comes before the thing's own reasons, and hides none of them. */
  function tell(id: Id, own: Reason | null): Waiting {
    const holds = o.holds().map(({ reason, why }): Reason => ({ says: short(why), on: [reason === "limit" ? { kind: "limit", id: "day" } : { kind: "hold", id: reason }], next: wayOn(reason) }))
    const all = [...holds, ...(own ? [own] : [])], last = o.idle().find(item => item.id === id)
    // An engine that is held has not looked, and what it saw before that may be over.
    if (!all.length) all.push(last ? { says: short(last.why), on: [last.on ?? { kind: "model", id: null }], next: NEXT[last.on?.kind ?? "model"](last.on?.id ?? null) } : { says: `${id} is ready. It starts when the engine looks again, in a moment.`, on: NOTHING, next: ALONE })
    return { id, says: short(all.map(item => item.says).join(" "), 1000), waitsFor: all.flatMap(item => item.on), next: short([...new Set(all.map(item => item.next))].join(" "), 1000) }
  }
  const plain = (id: Id, says: string, next: string): Waiting => ({ id, says, waitsFor: NOTHING, next })
  const works = (id: Id, lease: { stage: string; attempt: number | null }): Waiting => plain(id, `${STEP[lease.stage] ?? "It is being worked on"}${lease.attempt === null ? "" : ` by ${read.attempt(lease.attempt)?.seat ?? "an agent"}`}.`, ALONE)

  function goal(row: GoalRow): Waiting {
    if (OVER.includes(row.state)) return plain(row.id, `${row.id} is over. ${short(row.reason)}`.trim(), "Nothing is left to do for it.")
    const lease = read.leases().find(item => item.goal === row.id && item.task === null)
    return lease ? works(row.id, lease) : tell(row.id, ofGoal(row))
  }
  /** Somebody holds the goal back, or has it, or has one of the pieces. */
  function reserved(id: Id): Reason | null {
    const task = id.startsWith("T") ? read.task(id) : null, goal = task?.goal ?? id, paused = read.goal(goal)?.paused, taken = read.taken().find(other => other.piece === id || other.piece === goal)
    if (paused) return { says: `${nameOf(paused.by)} holds ${goal}.${paused.why ? ` ${short(paused.why)}` : ""}`, on: [{ kind: "hold", id: goal }], next: `Let ${goal} go on.` }
    return taken ? { says: `${nameOf(taken.by)} has ${taken.piece} for another ${inTime(taken.until)}.${taken.note ? ` ${short(taken.note)}` : ""}`, on: [{ kind: "hold", id: taken.piece }], next: `It is free again after that, or when ${nameOf(taken.by)} brings it back.` } : null
  }
  function ofGoal(row: GoalRow): Reason | null {
    const held = OVER.includes(row.state) || row.state === "planned" || (row.state === "paused" && read.questions().some(question => question.goal === row.id)) ? null : reserved(row.id)
    if (held) return held
    const open = read.questions().filter(question => question.goal === row.id && question.task === null)
    if (row.state === "planned" || (row.state === "paused" && open.length)) return open.length ? asks(open, `${row.id} waits for a person. ${short(row.reason)}`.trim()) : { says: `${row.id} waits for a yes to its plan.`, on: [{ kind: "question", id: null }], next: `Approve the plan of ${row.id}, or send it back.` }
    if (row.state === "paused") return { says: `${row.id} is paused. ${short(row.reason)}`.trim(), on: [{ kind: "hold", id: row.id }], next: `Send its plan back and say in other words what you want, or cancel ${row.id}.` }
    if (row.state === "running") {
      const tasks = o.book.all("SELECT n FROM task WHERE goal = ? AND status NOT IN ('done', 'canceled') ORDER BY position, n LIMIT 20", Number(row.id.slice(1))).map(({ n }) => `T${n}`)
      return { says: `${row.id} waits until its tasks are done${tasks.length ? `: ${tasks.join(", ")}` : ""}.`, on: tasks.map(id => ({ kind: "task", id })), next: `Ask why one of its tasks waits.` }
    }
    return row.held ? pause(row.id, row.held) : null
  }

  function task(row: TaskRow): Waiting {
    if (row.status === "done") return plain(row.id, `${row.id} is merged.`, "Nothing is left to do for it.")
    if (row.status === "canceled") return plain(row.id, `${row.id} was cancelled. ${short(row.reason)}`.trim(), "Nothing is left to do for it.")
    const lease = read.leaseOf(row.id)
    return lease ? works(row.id, lease) : tell(row.id, ofTask(row))
  }
  /** In the order in which the engine itself decides it: see `blocked` in flow.ts, and then schedule.ts. */
  function ofTask(row: TaskRow): Reason | null {
    if (row.parked) return { says: short(row.reason) || `${row.id} is set aside.`, on: [{ kind: "hold", id: row.id }], next: `Have ${row.id} tried again with a note, or cancel it. Other work goes on meanwhile.` }
    const of = read.goal(row.goal)!, held = OVER.includes(of.state) ? null : reserved(row.id)
    if (held) return held
    if (of.state !== "running") {
      const lease = read.leases().find(item => item.goal === of.id && item.task === null)
      if (lease) return { says: `${of.id} is not that far yet. ${STEP[lease.stage] ?? "A step of its own is running"}.`, on: [{ kind: "hold", id: of.id }], next: ALONE }
      return ofGoal(of) ?? { says: OVER.includes(of.state) ? `${of.id} is over.` : `${of.id} is not that far yet.`, on: [{ kind: "hold", id: of.id }], next: OVER.includes(of.state) ? `Have ${row.id} tried again, and ${of.id} goes on with it.` : ALONE }
    }
    const open = read.questions().filter(question => question.task === row.id)
    if (open.length) return asks(open, `${row.id} waits for a person's answer: ${short(open[0]!.question, 300)}`)
    if (row.stage === "merge" && !read.change(row.id, "code")?.cleared) return { says: `The change of ${row.id} waits for a yes.`, on: [{ kind: "question", id: null }], next: `Approve the change of ${row.id}, or send it back.` }
    if (row.held) return pause(row.id, row.held)
    const before = row.spec.depends.map(id => read.task(id)).filter(other => other !== null && other.status !== "done" && other.status !== "canceled") as TaskRow[]
    if (!before.length) return null
    const aside = before.filter(other => other.parked).map(other => other.id), ids = before.map(other => other.id).join(", ")
    return { says: `${row.id} waits until ${ids} ${before.length === 1 ? "is" : "are"} merged.${aside.length ? ` ${aside.join(", ")} ${aside.length === 1 ? "was" : "were"} set aside, so that does not happen by itself.` : ""}`, on: before.map(({ id }) => ({ kind: "task", id })), next: aside.length ? `Have ${aside.join(", ")} tried again, or cancel ${aside.length === 1 ? "it" : "them"}.` : ALONE }
  }

  return {
    /** Null when there is no such goal or task. */
    get(id: Id): Waiting | null { const found = id.startsWith("G") ? read.goal(id) : read.task(id); return found && ("spec" in found ? task(found) : goal(found)) },
    /** Each task that is not over and at which nobody works, in the order in which the engine takes them, after the task `after`. That one may be done by now: its place in the row stays. */
    list({ after, limit }: { after?: Id | undefined; limit: number }): Waiting[] {
      const from = after === undefined ? null : numberOf("T", after) ?? 0
      return o.book.all(`SELECT t.n FROM task t JOIN goal g ON g.n = t.goal WHERE t.status NOT IN ('done', 'canceled') AND t.n NOT IN (SELECT task FROM lease WHERE ended IS NULL AND task IS NOT NULL)
        AND (? IS NULL OR (g.position, t.position, t.n) > (SELECT g.position, t.position, t.n FROM task t JOIN goal g ON g.n = t.goal WHERE t.n = ?)) ORDER BY g.position, t.position, t.n LIMIT ?`, from, from, limit).map(({ n }) => task(read.task(`T${n}`)!))
    },
  }
}

const NEXT: Record<WaitsFor["kind"], (id: string | null) => string> = {
  task: () => ALONE, place: () => ALONE, nothing: () => ALONE, question: () => "A person has to answer.", hold: () => ALONE,
  model: () => "It goes on by itself when a model for it can be used again. Look at which models are left alone and which are set for this work.",
  limit: id => (id === "day" ? "It goes on after midnight, or when the daily limit is raised." : id?.startsWith("person:") ? `It goes on after midnight, or when ${nameOf(id as Principal)} may spend more in a day.` : id?.startsWith("G") ? `Raise the budget of ${id}, or finish it with what is there.` : ALONE),
}
