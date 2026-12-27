// What can only be looked at in an engine: why something waits, settled questions, the log of actions, what a try was told and handed in,
// notes, computers, models that are left alone, and what the work cost and achieved. The engine works each of it out from its record and gives
// it in parts, so nothing here keeps or adds up a list. The addresses are in engine/src/look/serve.ts.

import type { Attempt, EngineSnapshot, Question } from "../../../engine/src/contract"
import type { BriefPart, Told } from "../../../engine/src/look/brief"
import type { Left } from "../../../engine/src/look/breakers"
import type { Said } from "../../../engine/src/look/commands"
import type { Working } from "../../../engine/src/look/computers"
import type { Forecast } from "../../../engine/src/look/forecast"
import type { Note, Older } from "../../../engine/src/look/memory"
import type { Asked } from "../../../engine/src/look/questions"
import type { Known, Load } from "../../../engine/src/look/skills"
import type { Between } from "../../../engine/src/look/tries"
import type { Split, SplitBy } from "../../../engine/src/look/usage"
import type { Waiting } from "../../../engine/src/look/waiting"
import type { Outcomes } from "../../../engine/src/loop/outcomes"
import type { Id } from "../../contract"
import type { Input, Name, Output } from "../../operations"
import { refuse } from "../refuse"
import { count, cut, dayOf, line, quote, upper } from "../words"
import * as shape from "./shape"
import type { Socket } from "./socket"

export const LOOKS = ["tasks.why", "attempts.brief", "attempts.compare", "questions.list", "questions.get", "records.commands", "computers.list", "breakers.list", "memory.find", "memory.get", "skills.used", "outcomes.get", "spending.get", "spending.split", "spending.forecast"] as const satisfies readonly Name[]
export type Looks = { [N in (typeof LOOKS)[number]]: (input: Input<N>, signal: AbortSignal) => Promise<Output<N>> }

const MOST = 50, HOUR = 3_600_000
type Page<T> = { items: T[]; next: string | null; mark: null }

/** Where the next part begins. `lists` are read one after the other as one; each goes on after the thing that `place` names, and gives one more than asked when there is more. */
async function along<T, R>(input: { after?: string; limit?: number }, lists: readonly { rows(after: string | null, limit: number): Promise<T[]>; idOf(row: T): string | number }[], show: (row: T) => R): Promise<Page<R>> {
  const most = input.limit ?? MOST, from = input.after === undefined ? null : /^(\d):(.+)$/s.exec(Buffer.from(/^p_([\w-]+)$/.exec(input.after)?.[1] ?? "", "base64url").toString())
  if (input.after !== undefined && !lists[Number(from?.[1] ?? -1)]) return refuse("gone", "What that place pointed at is not in this list any more. Begin again without `after`.", { at: "after" })
  const items: T[] = []
  let last = ""
  for (let n = Number(from?.[1] ?? 0); n < lists.length; n++) {
    const list = lists[n]!, rows = await list.rows(from && n === Number(from[1]) ? from[2]! : null, most + 1 - items.length)
    for (const row of rows) { if (items.length === most) return { items: items.map(show), next: `p_${Buffer.from(last).toString("base64url")}`, mark: null }; items.push(row); last = `${n}:${list.idOf(row)}` }
  }
  return { items: items.map(show), next: null, mark: null }
}
function asked(path: string, words: Record<string, string | number | null | undefined>): string {
  const given = new URLSearchParams()
  for (const [name, value] of Object.entries(words)) if (value !== undefined && value !== null) given.set(name, String(value))
  return given.size ? `${path}?${given}` : path
}
/** Words of the engine can have words of agents and models in them, and these fields are the service's own. So they stand in quotation marks. */
const engineSays = (text: string, most: number): string => (line(text) ? `The engine says: ${quote(text, most - 20)}` : "")

export function createLooks({ project, name, socket, now }: { project: Id; name: string; socket: Socket; now(): Promise<EngineSnapshot> }): Looks {
  const none = (what: string): never => refuse("not-found", `There is no such ${what} in "${name}".`)
  const at = (path: string, id: string | number): string => `${path}/${encodeURIComponent(String(id))}`
  const tryAt = async (id: number, signal: AbortSignal): Promise<Attempt> => (await socket.find<{ attempt: Attempt }>(at("/attempts", id), signal) ?? none(`attempt as ${id}`)).attempt
  const question = (row: Asked | Question): shape.Shapes["question"] => shape.questionOf(project, row)

  async function split(by: SplitBy, input: { from?: number; to?: number }, signal: AbortSignal): Promise<Output<"spending.get">> {
    const [seen, found] = await Promise.all([now(), socket.get<Split>(asked("/usage", { by, from: input.from, to: input.to, limit: 1_000 }), signal)]), { today, cap, total, unpriced } = seen.spend
    const called = (part: Split["parts"][number]): string => (by === "day" ? dayOf(Number(part.by)) : part.title ? `${part.by} ${line(part.title)}` : part.by || (by === "person" ? "nobody in particular" : by === "program" ? "no program" : "unknown"))
    const parts = found.parts.map(part => ({ by: cut(called(part), 300), cost: part.cost, tokens: part.tokens, attempts: part.attempts, accepted: part.accepted }))
    if (found.others) { const { parts: more, ...sums } = found.others; parts.push({ by: `${count(more, "other")} together`, ...sums }) }
    return { today, limit: cap, total, unpriced: { sessions: unpriced.sessions, minutes: unpriced.minutes }, wasted: found.wasted, parts }
  }

  return {
    async "tasks.why"({ task }, signal) {
      const found = await socket.find<Waiting>(at("/waiting", task), signal) ?? none("task")
      return { says: engineSays(found.says, 1_000), waitsFor: found.waitsFor, next: cut(line(found.next), 1_000) }
    },
    async "attempts.brief"({ attempt }, signal) {
      const found = await socket.find<Told>(`${at("/attempts", attempt)}/brief`, signal) ?? none("attempt")
      return { bytes: found.bytes, parts: found.parts.map(({ kind, name: called, version, whole }: BriefPart) => ({ kind, name: cut(called, 300), version, whole })) }
    },
    async "attempts.compare"(input, signal) {
      const [one, other] = await Promise.all([tryAt(input.one, signal), tryAt(input.other, signal)]), found = await socket.find<Between>(`${at("/attempts", input.other)}/patch?against=${input.one}`, signal) ?? none("attempt")
      const files = shape.patchFiles(found.patch, found.part), diff = shape.diffOf(other.task ?? other.goal, { code: "", tests: "", [found.part]: found.patch.text }, { part: found.part, after: input.after }, files)
      return { one: shape.attemptOf(project, one), other: shape.attemptOf(project, other), diff: diff === "changed" ? refuse("gone", "These two differ in other lines by now. Read it from the beginning.", { at: "after" }) : diff, apart: found.apart }
    },
    async "questions.list"(input, signal) {
      const state = input.state ?? "open", settled = { idOf: (row: Asked | Question) => row.id, rows: (after: string | null, limit: number) => socket.get<Asked[]>(asked("/questions", { state: state === "answered" ? "answered" : "settled", goal: input.goal, before: after?.slice(1), limit }), signal) }
      // The open ones come as the engine tells them now, the oldest first, because they wait the longest.
      const open = { idOf: settled.idOf, rows: async (after: string | null, limit: number): Promise<(Asked | Question)[]> => { const seen = await now(); return seen.questions.filter(row => (input.goal === undefined || row.goal === input.goal || seen.tasks.some(task => task.id === row.task && task.goal === input.goal)) && (after === null || Number(row.id.slice(1)) > Number(after.slice(1)))).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).slice(0, limit) } }
      return along<Asked | Question, shape.Shapes["question"]>(input, state === "open" ? [open] : state === "answered" ? [settled] : [open, settled], question)
    },
    // An open one is in every picture of the engine. Only one that is settled has to be asked for, so an engine from before can still be answered.
    async "questions.get"({ question: id }, signal) { return question((await now()).questions.find(row => row.id === id) ?? await socket.find<Asked>(at("/questions", id), signal) ?? none("question")) },
    async "records.commands"(input, signal) {
      return along(input, [{ idOf: (row: Said) => row.id, rows: (before, limit) => socket.get<Said[]>(asked("/commands", { before, limit }), signal) }],
        ({ id, at: when, by, kind, action, cut: rest, ok, says }) => ({ id, at: when, by: shape.actorOf(by), action: (action ?? { kind, beginning: rest }) as Output<"records.commands">["items"][number]["action"], ok, says: engineSays(says, 2_000) }))
    },
    async "computers.list"(input, signal) {
      const all = await socket.get<Working[]>("/computers", signal)
      return shape.part(all.map(({ id, attempt, cpu, memoryMb, since }) => ({ id, project, attempt, cpu, memoryMb, since })), input, row => row.id) ?? refuse("gone", "That computer is gone. Begin again without `after`.", { at: "after" })
    },
    async "breakers.list"(input, signal) {
      const all = await socket.get<Left[]>("/breakers", signal)
      return shape.part(all.map(({ name: called, says, until }) => ({ name: cut(line(called), 300), says: engineSays(says, 500), until })), input, row => row.name) ?? refuse("gone", "That one is not left alone any more. Begin again without `after`.", { at: "after" })
    },
    async "memory.find"(input, signal) {
      const rows = async (after: string | null, limit: number): Promise<Note[]> => await socket.find<Note[]>(asked("/memory", { find: input.find, kind: input.kind, after, limit }), signal) ?? (after === null ? refuse("broken", "The engine did not understand /memory.") : refuse("gone", "That note is not in this list any more. Begin again without `after`.", { at: "after" }))
      return along(input, [{ idOf: (row: Note) => row.id, rows }], row => shape.memoryOf(project, row))
    },
    async "memory.get"({ memory }, signal) {
      const found = await socket.find<{ note: Note; earlier: Older[] }>(at("/memory", memory), signal) ?? none("note")
      return { note: shape.memoryOf(project, found.note), earlier: found.earlier.map(({ made, ...older }) => shape.memoryOf(project, { ...older, by: made.by, at: made.at })) }
    },
    async "skills.used"(input, signal) {
      type Row = { skill: string; attempt: number | null; at: number | null; problem: string | null; id: string | number }
      const lost = async (after: string | null, limit: number): Promise<Row[]> => (await socket.get<Known[]>("/skills", signal)).filter(skill => skill.problem !== null && (after === null || skill.name > after)).slice(0, limit).map(({ name: skill, problem }) => ({ skill, attempt: null, at: null, problem, id: skill }))
      const loads = async (before: string | null, limit: number): Promise<Row[]> => (await socket.get<Load[]>(asked("/skills/loads", { before, limit }), signal)).map(row => ({ ...row, problem: null }))
      const idOf = (row: Row): string | number => row.id
      return along(input, [{ rows: lost, idOf }, { rows: loads, idOf }], ({ skill, attempt, at: when, problem }) => ({ skill: cut(line(skill), 300), attempt, at: when, problem }))
    },
    async "outcomes.get"(input, signal) {
      const found = await socket.get<Outcomes>(asked("/outcomes", { from: input.from, to: input.to }), signal), refusals = new Map<string, { count: number; cost: number }>()
      for (const { reason, count: times, cost } of found.refusals) { const sum = refusals.get(reason) ?? { count: 0, cost: 0 }; refusals.set(reason, { count: sum.count + times, cost: sum.cost + cost }) }
      return {
        merges: found.merges, hoursToMerge: found.goalToMerge && found.goalToMerge.median / HOUR, triesPerMerge: found.triesPerMerge, costPerMerge: found.costPerMerge, refusedShare: found.refusedShare.cost, questions: found.questions.asked,
        refusals: [...refusals].map(([reason, sums]) => ({ reason, ...sums })).sort((a, b) => b.count - a.count),
      }
    },
    "spending.get": (input, signal) => split(input.by ?? "day", input, signal),
    "spending.split": (input, signal) => split(input.by, input, signal),
    async "spending.forecast"(_input, signal) {
      const { low, likely, high, from, goals, free } = await socket.get<Forecast>("/forecast", signal), open = count(goals.length, "goal is open", "goals are open")
      const says = !goals.length ? "No goal is open, so nothing more is expected." : !from ? `${upper(open)}. No task was finished yet, so only the budgets are known, and this is what is left of them.`
        : free ? `${upper(open)}. The last ${count(from, "finished task")} cost no dollars, as on a subscription, so none are expected.`
        : `${upper(open)}. This comes from what the last ${count(from, "finished task")} did cost. Of four tasks one costs less than the lowest number says, and of ten one costs more than the highest. No goal goes over its budget without asking.`
      return { low, likely, high, from, says }
    },
  }
}
