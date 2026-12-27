// All that the list of improvements needs of the engines and the service. server/test/loop/stand-in.ts plays it from a script; the join in service.ts
// makes the real one. Everything here may take long, may fail, and may be asked again after the service was killed in the middle.

import type { Id, Millis } from "../protocol"
import type { Sample } from "./types"

/** What is given to the engine as a goal. */
export type GoalOrder = {
  /**
   * Names this one start. The same pointer twice has to give the same goal, also after a restart of either side: the service asks again whenever it
   * was killed before it wrote the answer down. It is `ref` in the goal's origin, with the kind "signal".
   */
  pointer: string
  title: string
  /** Sentences of the service, and what was reported as quotes. */
  text: string
  /** Null: what this project gives to a goal. */
  budgetUsd: number | null
  /**
   * The person who started it, "person:anna". Null: it starts by itself, and then the engine puts it behind every goal of a person, also behind those that
   * are given later: engine/src/core/schedule.ts, with its test "what nobody asked for waits until
   * everything that somebody asked for has its place".
   */
  by: string | null
}

export type GoalNow = {
  id: Id
  /** partly: it ended and not everything was proven. */
  state: "open" | "done" | "partly" | "canceled"
  /** Only for one that ended: a person ended it, or wanted nothing more to be added. Then nobody begins the same work again by himself. */
  byPerson: boolean
  /** Only for one that is open: why it stands still until a person does something. Null: it goes on. */
  still: string | null
  /** Why it is where it is, in words of the engine. */
  reason: string
  ended: Millis | null
  /** The commit that has the result. */
  revision: string | null
  /** What was agreed, and whether the last check saw it. */
  points: { what: string; proven: boolean }[]
}

export type Limits = {
  /** What one goal gets here when nothing else is said. Null: this project does not say. */
  goalUsd: number | null
  /** The most for a day. */
  dayUsd: number
  spentUsd: number
}

/** `wants`: which way is better. The unit "share" means a value between 0 and 1. `also`: what else changed in that time, in words. */
export type Measured = Sample & { unit: string; wants: "less" | "more"; also: string[] }

/**
 * Something that a person has to hear once. `news` names it, so that telling it again does nothing.
 *   asks     a question: shall this begin now
 *   used     a question: is this repair in use
 *   stopped  nothing begins by itself any more        failed   repairs did not help, or a start got no answer
 *   still    a repair stands still                    worse    something that was put aside got worse
 */
export type News = { news: string; project: Id; number: number; kind: "asks" | "used" | "stopped" | "failed" | "still" | "worse"; says: string }

/** Words that never leave. `people`: whole names; each part of them is looked for as well. `words`: names of models and of other projects, only as they are. */
export type Hide = { people: string[]; words: string[] }

export interface Factory {
  /** Makes the goal, or finds the one with this pointer. `goal: null`: the engine said no, and `note` says why. Throws when nobody knows. */
  start(project: Id, order: GoalOrder): Promise<{ goal: Id | null; note: string }>
  /** The goal with this pointer. Makes nothing. Null: there is none. Throws when nobody knows. */
  begun(project: Id, pointer: string): Promise<Id | null>
  /** Ends a goal whose start was taken back before anybody knew that it was there. Throws when nobody knows whether it ended. */
  cancel(project: Id, goal: Id, by: string, why: string): Promise<void>
  /** Null: the engine answers and has no such goal. Throws when it does not answer. */
  goal(project: Id, goal: Id): Promise<GoalNow | null>
  /**
   * What goes on or waits in this project, in a sentence: a goal of anybody that is not finished, an open question, a hold, an engine that is off.
   * Null: nothing at all, so there is time.
   */
  busy(project: Id): Promise<string | null>
  limits(project: Id): Promise<Limits>
  /** Why a change of these files is a person's decision, or touches what the factory goes by. Null: it is engineering. classify() of the engine knows. */
  guarded(project: Id, paths: string[]): Promise<string | null>
  /** Whether this version has that commit in it. Null: it cannot be said. */
  contains(project: Id, version: string, revision: string): Promise<boolean | null>
  /** Null: it cannot be said, because nobody can read the main branch. */
  onMain(project: Id, revision: string): Promise<boolean | null>
  /** A number of this project over a time. Null: there is none. */
  measure(project: Id, what: string, from: Millis, to: Millis): Promise<Measured | null>
  /** Brings news to the owners. Called again with the same `news` when it is not known whether it arrived. */
  tell(news: News): void
  /** Words that never leave: names of the people here, of models, of customers. Read each time. */
  hide(project: Id): Hide
}
