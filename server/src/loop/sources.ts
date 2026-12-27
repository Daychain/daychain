// What the factory reports by itself, read from the engines: what the tester met beside a goal, what was agreed and still does not hold when a goal
// ends, the same refusal again and again, and the lesson that somebody took over against it. A person's own words come in through calls.ts, issues through github.ts.
//
// Each goal is read once, after it ended. The mark of that and its reports are written in one step, so a service that is killed in between reads it
// again and nothing is counted twice.

import type { EngineSnapshot, Goal, Task } from "../../../engine/src/contract"
import { ROLES } from "../../../engine/src/core/rules"
import type { Lesson } from "../../../engine/src/loop/lessons"
import type { Refusal } from "../../../engine/src/loop/refusals"
import { EngineSaidNo, type EngineSocket } from "../engines/socket"
import type { Id, Millis } from "../protocol"
import { endedByPerson, type GoalFile, isEnded, pointsOf } from "./engines"
import type { Loop } from "./loop"
import { COMPARE_MS, DELIVERIES_KEPT_MS, REFUSALS_MS } from "./numbers"
import { discovered, refused } from "./reports"
import { SERVICE } from "./store"

export type SourcesOptions = { loop: Pick<Loop, "put" | "once" | "seen" | "tick" | "find" | "get" | "repaired">; engine(project: Id): Pick<EngineSocket, "get"> | null; now?: () => Millis; trouble?: (project: Id | null, line: string) => void }
export type Sources = {
  /** Called with every picture that an engine gives. Nearly always there is nothing to do, and then it asks nobody. */
  see(project: Id, picture: Pick<EngineSnapshot, "goals" | "tasks">): void
  /** Resolves when nothing of it goes on any more. For the end, and for tests. */
  quiet(): Promise<void>
}

/** Nobody begins again by himself what a person has just ended. */
const STOPPED = "A person stopped this work. Somebody has to say yes first."

export function openSources({ loop, engine, now = Date.now, trouble = () => {} }: SourcesOptions): Sources {
  /** Read in this run, so that nothing is looked up again with every picture. */
  const read = new Set<string>(), open = new Map<Id, Set<Id>>(), looked = new Map<Id, Millis>(), going = new Map<Id, Promise<void>>()
  // Marks of deliveries are kept for a time. What ended before that was read long ago, or was there before anybody kept a list.
  const old = (goal: Goal, tasks: Task[]): boolean => now() - Math.max(goal.created, ...tasks.filter(task => task.goal === goal.id).map(({ updated }) => updated)) > DELIVERIES_KEPT_MS / 2

  async function goal(project: Id, id: Id): Promise<void> {
    const file = await engine(project)?.get<GoalFile>(`/goals/${encodeURIComponent(id)}`)
    if (!file) return
    const { goal, findings } = file, last = file.validations.at(-1), seen = { project, goal: id, version: last?.revision ?? null, at: last?.endedAt ?? now() }
    loop.once("tester", `goal:${project}:${id}`, () => {
      const held = endedByPerson(goal) ? { held: STOPPED } : {}
      // What a repair was meant to reach is known at its own improvement. A canceled goal was not meant to reach anything any more.
      if (goal.state === "done_with_exceptions" && goal.origin?.kind !== "signal") for (const { assertion, result, observed } of pointsOf(file)) if (result === "fail") loop.put(discovered({ ...seen, what: assertion.title, saw: `${assertion.behaviour}\nWhat was seen instead: ${observed}`, severity: 2, point: assertion.id, ...held }))
      for (const { task, assertion, state, severity, where, what, example } of findings) if (task === null && assertion === null && state === "open") loop.put(discovered({ ...seen, what, saw: [what, where && `Where: ${where}`, example].filter(Boolean).join("\n"), severity: severity === "minor" ? 1 : 2, ...held }))
    })
    read.add(`${project}:${id}`)
  }

  /** An engine from before does not give everything. That is no trouble. */
  async function given<T>(project: Id, path: string): Promise<T[]> {
    try { return await engine(project)?.get<T[]>(path) ?? [] } catch (error) {
      if (error instanceof EngineSaidNo && error.status === 404) return []
      throw error
    }
  }

  async function refusals(project: Id): Promise<void> {
    const to = now(), found = await given<Refusal>(project, `/refusals?from=${Math.max(0, to - COMPARE_MS)}&to=${to}`)
    // `last` moves when it happens again, and only that is another time.
    for (const { role, last, ...pattern } of found) loop.put(refused({ project, role, pattern, delivery: `refusal:${project}:${pattern.signature}:${last}` }))
  }

  /** How the team works gets better by a lesson and not by a goal. Once somebody took it over, the improvement about the same mistake is watched. */
  async function lessons(project: Id): Promise<void> {
    for (const { id, title, status, signature, adopted } of await given<Lesson>(project, "/lessons")) {
      if (status !== "current" || signature === null || adopted === null || now() - adopted.at > DELIVERIES_KEPT_MS / 2) continue
      loop.once("engine", `lesson:${project}:${id}:${adopted.at}`, () => {
        const number = ROLES.map(role => loop.find(project, { kind: "refusal", role, reason: signature })).find(one => one !== null)
        if (number !== undefined && ["new", "ready", "quiet"].includes(loop.get(number)!.state)) loop.repaired(number, { how: "lesson", note: title, revision: null }, SERVICE)
      })
    }
  }

  async function look(project: Id, picture: Pick<EngineSnapshot, "goals" | "tasks">): Promise<void> {
    const before = open.get(project) ?? new Set<Id>(), ended = picture.goals.filter(isEnded)
    open.set(project, new Set(picture.goals.filter(goal => !isEnded(goal)).map(({ id }) => id)))
    for (const one of ended) {
      const name = `${project}:${one.id}`
      if (read.has(name)) continue
      if (one.state === "canceled" || old(one, picture.tasks) || loop.seen("tester", `goal:${name}`)) { read.add(name); continue }
      await goal(project, one.id)
    }
    if (now() - (looked.get(project) ?? 0) >= REFUSALS_MS) {
      looked.set(project, now())
      await refusals(project)
      await lessons(project)
    }
    // A repair can be among those that just ended. Then its improvement does not wait for the next look.
    if (ended.some(({ id }) => before.has(id))) await loop.tick()
  }

  return {
    see(project, picture) {
      if (going.has(project)) return
      const work = look(project, picture).catch(error => trouble(project, `What the engine saw could not be read: ${error instanceof Error ? error.message : String(error)}`)).finally(() => going.delete(project))
      going.set(project, work)
    },
    async quiet() { while (going.size) await Promise.all(going.values()) },
  }
}
