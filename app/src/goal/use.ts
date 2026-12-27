// What the parts of a goal have in common: how a goal is read, and how something is changed in it.

import { useEffect, useMemo } from "react"
import type { Id } from "@protocol"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange, useList, useRead, type ChangeName, type Got } from "../calls"
import { pointsOf, type PointNow } from "./points"
import { namesOf, type Agent, type GoalPicture, type Names, type Planned, type Seen } from "./words"

const PART = 200

/** Everybody in the project, and what each does now. */
export function useTeam(project: Id): readonly Agent[] {
  const [agents] = useList("agents.list", { project, limit: PART })
  return agents.data?.items ?? NOBODY
}
const NOBODY: readonly Agent[] = []
const NO_PLAN: readonly Planned[] = []

export type GoalNow = {
  goal: Got<GoalPicture>
  plan: Got<{ state: "none" | "waits-for-yes" | "approved" | "rejected"; tasks: Planned[] }>
  /** Which task makes which point, or nothing while it is not known. */
  steps: readonly Planned[]
  /** What was seen when the points were last tried. Null when nobody has tried them. */
  proof: Got<{ items: Seen[] }> | null
  /** What was seen is here, or nothing was seen yet. Until then nothing is said about how many points are proven. */
  known: boolean
  agents: readonly Agent[]
  names: Names
  points: PointNow[]
}

/**
 * A goal with all that belongs to it. Several parts of a goal can use it at once: it is asked for only once. Null asks
 * nothing: a task does not always belong to a goal.
 */
export function useGoalNow(project: Id, goal: Id | null): GoalNow {
  const read = useRead("goals.get", goal === null ? null : { project, goal })
  const plan = useRead("plans.get", goal === null ? null : { project, goal })
  const run = read.data?.validation?.id
  const [proof] = useList("proof.list", goal === null || run === undefined ? null : { project, goal, run, limit: PART })
  const agents = useTeam(project)
  const names = useMemo(() => (read.data ? namesOf(read.data) : new Map<string, string>()), [read.data])
  const steps = plan.data?.tasks ?? NO_PLAN
  const seen = proof.data?.items ?? null
  const points = useMemo(() => (read.data ? pointsOf({ ...read.data, plan: steps, proof: seen }) : []), [read.data, steps, seen])
  return { goal: read, plan, steps, proof: run === undefined ? null : proof, known: run === undefined || seen !== null, agents, names, points }
}

/** A change, in this project when it is about one: whether it is drawn at all, and why it cannot be pressed right now. */
export function useDoing<N extends ChangeName>(name: N, project?: Id) {
  const can = useCan(name, project)
  const change = useChange(name)
  const factory = useName()
  return { ...change, drawn: can === "yes" || can === "away", off: can === "away" ? offWhileAway(factory) : undefined }
}

/** Whether this person can say something in the talk of a goal. Without it nothing leads there to say something. */
export function useCanSay(project: Id): boolean {
  const begin = useDoing("chats.create", project)
  // A talk has its own address, so whether something can be said in it is no matter of the project.
  const tell = useDoing("chats.send")
  return begin.drawn && tell.drawn
}

/** So much of a list is read at most to find something in it. */
const ENOUGH = 1_000

/** Reads on in a list of the whole project, until what belongs here is in it or nothing more comes. */
export function useMoreUntil(list: Got<{ items: readonly unknown[]; more: boolean }>, readMore: () => void, there: boolean): void {
  const more = list.is === "there" && list.data.more && !there && list.data.items.length < ENOUGH
  const have = list.data?.items.length
  useEffect(() => {
    if (more) readMore()
  }, [more, have, readMore])
}
