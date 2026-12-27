// What a room has to know about its project: who I am, who else is there, and how the work stands that somebody can name.

import { createContext, useContext, useMemo } from "react"
import type { Id } from "@protocol"
import type { Item as ItemOf } from "../calls"
import { useList, useRead } from "../calls"
import { useTeam } from "../goal/use"
import { doing, stateOf, workOf, type Agent, type Task } from "../goal/words"
import type { State } from "../states"
import { useListSoon } from "./list"
import { QUIN, type Someone } from "./receiver"
import { namesIn } from "./Words"

export type Facts = {
  project: Id
  me: { id: Id; name: string } | null
  /** Everybody who is here is known. Before that "nobody else" is only not heard yet. */
  known: boolean
  agents: readonly Agent[]
  /** The other people of the project. */
  people: readonly Someone[]
  /** Everybody a text can name, Quin first. */
  among: readonly Someone[]
  tasks: readonly Task[]
  /** The names that stand out in a text after an "@". */
  names: RegExp | null
  /** What a colleague does now, in a few words. */
  doingOf: (id: Id) => string
  stateOf: (kind: string, id: Id) => State | undefined
  /** No model is connected, so nobody can answer. */
  mute: boolean
}

const JOB: Record<string, string> = { quin: "leads the team" }
export const jobOf = (id: Id, agents: readonly Agent[]): string => JOB[id] ?? workOf(agents.find((agent) => agent.id === id)?.role ?? "")

type Person = ItemOf<"people.list">
const NOBODY: readonly Person[] = []
const NOTHING: readonly Task[] = []

export function useFacts(project: Id): Facts {
  const who = useRead("me.get", {})
  const me = who.data?.person ?? who.data?.program ?? null
  const agents = useTeam(project)
  const [persons] = useListSoon<Person>("people.list", { limit: 200 })
  const [work] = useList("tasks.list", { project, limit: 200 })
  const known = persons === null ? false : !!persons.data
  const everybody = persons?.data?.items ?? NOBODY
  const tasks = work.data?.items ?? NOTHING
  return useMemo(() => {
    const people = everybody.filter((person) => person.id !== me?.id && !person.removed).map(({ id, name }): Someone => ({ id, name, kind: "person", says: "person" }))
    const seats = agents.filter(({ role }) => role !== "orchestrator" && role !== "foreman")
    // A factory that is older than its app can have colleagues whom nobody can write to.
    const team = seats.filter(({ can }) => (can as { message?: boolean } | undefined)?.message !== false).map(({ id, name, role }): Someone => ({ id, name, kind: "agent", says: workOf(role) }))
    const among: Someone[] = [{ id: QUIN, name: "Quin", kind: "agent", says: JOB.quin! }, ...team, ...people]
    const names = new Map(tasks.map((task) => [task.id, `“${task.title}”`]))
    return {
      project,
      me: me ? { id: me.id, name: me.name } : null,
      known,
      agents,
      people,
      among,
      tasks,
      names: namesIn([...among.map(({ name }) => name), ...(me ? [me.name] : [])]),
      doingOf: (id) => {
        const agent = agents.find((one) => one.id === id)
        return agent ? doing(agent, names) : ""
      },
      stateOf: (kind, id) => {
        const task = kind === "task" ? tasks.find((one) => one.id === id) : undefined
        return task && stateOf(task)
      },
      mute: seats.length > 0 && seats.every(({ can }) => (can as { answer?: boolean } | undefined)?.answer === false),
    }
  }, [project, me, agents, everybody, known, tasks])
}

export const FactsContext = createContext<Facts | null>(null)
export const useKnownFacts = (): Facts => useContext(FactsContext)!
