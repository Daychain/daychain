// What the list of improvements asks of the engines and of the service, for real. factory.ts says what each answer means. An engine that is silent is an
// error here and never a "no": the list asks again later and takes nothing back.

import type { Contract, EngineSnapshot, Finding, Goal, Profile, ValidationRun } from "../../../engine/src/contract"
import { classify, forPerson, results } from "../../../engine/src/core/rules"
import type { Often } from "../../../engine/src/loop/refusals"
import { EngineSaidNo, type EngineSocket } from "../engines/socket"
import { holds, onMainBranch } from "../projects/git"
import type { Id } from "../protocol"
import type { Factory, Hide, News } from "./factory"
import { oneLine } from "./words"

/** What GET /goals/:id of the engine gives. `closed`: a person decided that nothing more is added. */
export type GoalFile = { goal: Goal & { closed?: boolean }; contracts: Contract[]; findings: Finding[]; validations: ValidationRun[] }

/** What stands behind one project: its engine, and what an owner approved. */
export type Behind = {
  engine: Pick<EngineSocket, "get" | "begin" | "act">
  /** Null: nothing is approved, so nobody knows its rules. */
  profile: Pick<Profile, "paths" | "recipe" | "budgets" | "roles"> | null
  /** Where its repository is. Null: nobody has said it. */
  folder: string | null
}
/**
 * Whether a person ended this work before everything was proven: they stopped it when its budget was used up, or wanted no additions. The engine has no
 * field for the first one, only its sentence, so an engine that says neither is taken for one where a person did it. A wrong yes costs one question.
 */
export const endedByPerson = ({ state, reason, closed }: GoalFile["goal"]): boolean => state === "canceled" || (state === "done_with_exceptions" && (closed !== false || /\bA person (stopped|decided)\b/.test(reason)))

export type EnginesOptions = {
  /** Read each time, because projects come, go and change. Null: there is no engine that could work on an improvement. */
  behind(project: Id): Behind | null
  tell(news: News): void
  /** Names of the people that the service knows, and of other projects that nobody outside has to hear of. */
  names(project: Id): Hide
}

const ENDED = ["done", "done_with_exceptions", "canceled"]
export const isEnded = ({ state }: Pick<Goal, "state">): boolean => ENDED.includes(state)
/** What was agreed, and what the last check of the finished product saw of it. */
export function pointsOf({ contracts, validations }: Pick<GoalFile, "contracts" | "validations">): ReturnType<typeof results> {
  const contract = contracts.toSorted((a, b) => a.version - b.version).at(-1), last = validations.at(-1)
  return !contract ? [] : last ? results(contract, last) : contract.assertions.map(assertion => ({ assertion, result: "unproven", observed: "Nobody checked this." }))
}

export function realFactory({ behind, tell, names }: EnginesOptions): Factory {
  const at = (project: Id): Behind => behind(project) ?? fail(`No engine works on ${project} now.`)
  const picture = (project: Id): Promise<EngineSnapshot> => at(project).engine.get<EngineSnapshot>("/snapshot")
  const from = (goals: Goal[], pointer: string): Goal | undefined => goals.find(({ origin }) => origin?.kind === "signal" && origin.ref === pointer)

  return {
    async start(project, { pointer, title, text, budgetUsd, by }) {
      const { engine } = at(project), goal = { kind: "goal.create" as const, title, body: text, budgetUsd, origin: { kind: "signal" as const, ref: pointer } }
      try {
        const { ok, note, id } = by === null ? await engine.begin(goal) : await engine.act(goal, by.replace(/^person:/, ""))
        return { goal: ok ? id : null, note }
      } catch (error) {
        // An engine that answers "I do not take this" has made nothing. Everything else can mean that the answer got lost.
        if (error instanceof EngineSaidNo && error.status >= 400 && error.status < 500) return { goal: null, note: error.message }
        throw error
      }
    },
    begun: async (project, pointer) => from((await picture(project)).goals, pointer)?.id ?? null,
    async cancel(project, goal, by, note) {
      const { ok, note: said } = await at(project).engine.act({ kind: "goal.cancel", goal, note }, by.replace(/^person:/, ""))
      // It can have ended by itself in the meantime. That is as good.
      if (!ok && !isEnded((await at(project).engine.get<GoalFile>(`/goals/${encodeURIComponent(goal)}`)).goal)) throw new Error(said)
    },
    async goal(project, id) {
      let file: GoalFile
      try { file = await at(project).engine.get<GoalFile>(`/goals/${encodeURIComponent(id)}`) } catch (error) {
        if (error instanceof EngineSaidNo && error.status === 404) return null
        throw error
      }
      const { state, reason } = file.goal, last = file.validations.at(-1)
      return {
        id, state: state === "done" ? "done" : state === "done_with_exceptions" ? "partly" : state === "canceled" ? "canceled" : "open", reason, byPerson: isEnded(file.goal) && endedByPerson(file.goal), still: state === "paused" ? oneLine(reason, 500) || "It is paused." : null, ended: isEnded(file.goal) ? (last?.endedAt ?? null) : null, revision: last?.revision ?? null,
        points: pointsOf(file).map(({ assertion, result }) => ({ what: assertion.title, proven: result === "pass" })),
      }
    },
    async busy(project) {
      const { state, reason, holds, goals, questions } = await picture(project), open = goals.find(goal => !isEnded(goal))
      if (state !== "running") return oneLine(reason, 300) || "The factory does not work at the moment."
      if (holds[0]) return oneLine(holds[0].why, 300)
      if (open) return open.state === "paused" ? `Goal ${open.id} stands still: ${oneLine(open.reason, 300) || "it is paused."}` : `Goal ${open.id} is not finished yet.`
      return questions.length ? "A question waits for a person." : null
    },
    async limits(project) {
      const { spend } = await picture(project)
      return { goalUsd: at(project).profile?.budgets.goalUsd ?? null, dayUsd: spend.cap, spentUsd: spend.today }
    },
    async guarded(project, paths) {
      const { profile } = at(project), clean = paths.map(path => path.replace(/^(\.?\/)+/, ""))
      if (!profile) return "Nobody has approved the factory of this project yet."
      const kind = classify({ paths: clean, label: "engineering" }, profile)
      return forPerson(kind) ? "It is about files that a person decides about." : kind === "sensitive_path" ? "It is about files that need special care in this project." : null
    },
    async contains(project, version, revision) { const { folder } = at(project); return folder ? holds(folder, version, revision) : null },
    async onMain(project, revision) { const { folder } = at(project); return folder ? onMainBranch(folder, revision) : null },
    async measure(project, what, from, to) {
      const signature = /^refusal:(.+)$/s.exec(what)?.[1]
      if (signature === undefined) return null
      const { tasks, hit, factories } = await at(project).engine.get<Often>(`/refusals?${new URLSearchParams({ signature, from: String(Math.max(0, Math.trunc(from))), to: String(Math.max(0, Math.trunc(to))) })}`)
      return { cases: tasks, value: tasks ? hit / tasks : 0, unit: "share", wants: "less", also: factories ? [factories === 1 ? "the files of the factory" : `the files of the factory, ${factories} times`] : [] }
    },
    tell,
    hide(project) {
      const { people, words } = names(project)
      return { people, words: [...words, ...Object.values(behind(project)?.profile?.roles ?? {}).flat().flatMap(({ model }) => [model, model.split("/").at(-1)!])] }
    },
  }
}
const fail = (why: string): never => { throw new Error(why) }
