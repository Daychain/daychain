// What was said in a goal, from everything that keeps a part of it: the wish, the messages about its tasks, the talk with
// the foreman, and what was tried. In the order in which it happened.

import type { Item } from "../calls"
import { without } from "./title"
import type { Change } from "./made"
import type { Actor } from "./Who"
import type { Check, GoalPicture, Task } from "./words"

type Message = Item<"messages.list">
type ChatMessage = Item<"chats.get">

export type Said = { key: string; at: number } & (
  | { is: "said"; who: Actor; text: string; /** The task it is about. */ task?: Task; /** For whom it was. */ to?: string; /** What was made, below the words of who made it. */ change?: Change; /** From the talk with the foreman. */ chat?: ChatMessage }
  | { is: "agreed"; points: number }
  | { is: "tried"; check: Check; last: boolean }
)

/** Whoever leads the work. An older service calls it the Orchestrator, and people know it by its first name, with one face everywhere. */
export const known = (who: Actor): Actor => (who.id === "orchestrator" && who.name === "Orchestrator" ? { ...who, id: "foreman-1", name: "Quin" } : who)

// ── All of it together ───────────────────────────────────────────────────────

type Input = {
  read: GoalPicture
  messages: readonly Message[]
  chat: readonly ChatMessage[]
  checks: readonly Check[]
  changes: readonly Change[]
  nameOfAgent: (id: string) => string
}

type Spoken = Pick<Message, "from" | "thread" | "body" | "at">
/** Each thing that was said, once. The engine writes some of it down twice in one moment, and nobody said it twice. */
export function once<T extends Spoken>(messages: readonly T[]): T[] {
  const had = new Set<string>()
  return messages.filter(({ from, thread, body, at }) => {
    const key = JSON.stringify([from.id, thread, at, body])
    return !had.has(key) && had.add(key)
  })
}

/** What colleagues and people said about pieces of work, each with the piece it is about. What belongs to none of them is left out. */
export function wordsOn(messages: readonly Message[], tasks: readonly Task[], changes: readonly Change[], nameOfAgent: (id: string) => string): Said[] {
  return once(messages).flatMap((each): Said[] => {
    const task = tasks.find((one) => one.id === each.thread)
    if (!task || !each.body.trim()) return []
    const made = each.kind === "handoff" ? changes.find((change) => change.task === task.id && change.by?.id === each.from.id && change.files.length) : undefined
    return [{ key: each.id, at: each.at, is: "said", who: known(each.from), text: each.body, task, ...(each.to.length ? { to: each.to.map(nameOfAgent).join(", ") } : {}), ...(made ? { change: made } : {}) }]
  })
}

/** What was said in a talk with the foreman. `plain` takes away what a person did not write there. */
export const wordsIn = (chat: readonly ChatMessage[], plain: (text: string) => string = (text) => text): Said[] =>
  chat.map((each) => ({ key: each.id, at: each.at, is: "said", who: known(each.from), text: each.from.kind === "person" ? plain(each.body) : each.body, chat: each }))

export function saidIn({ read, messages, chat, checks, changes, nameOfAgent }: Input): Said[] {
  const { goal, contract, tasks } = read
  const said: Said[] = [{ key: "wish", at: goal.created, is: "said", who: goal.by, text: goal.text.trim() || goal.title }]
  // As long as nobody agreed, the list waits at the end of the talk, and is no part of what happened.
  if (contract && !["draft", "contract", "planned"].includes(goal.state)) said.push({ key: "agreed", at: contract.frozen ?? goal.created, is: "agreed", points: contract.assertions.length })
  said.push(...wordsOn(messages, tasks, changes, nameOfAgent), ...wordsIn(chat, (text) => without(goal.title, text)))
  const last = checks.reduce<Check | null>((late, each) => (!late || each.started > late.started ? each : late), null)
  for (const check of checks) said.push({ key: check.id, at: check.ended ?? check.started, is: "tried", check, last: check === last })
  // What happened at the same moment stays in the order in which it was put here: the wish before its list.
  return said.map((each, i) => ({ each, i })).sort((a, b) => a.each.at - b.each.at || a.i - b.i).map(({ each }) => each)
}

/** Whether somebody still writes. */
export const writes = (chat: readonly ChatMessage[]): boolean => chat.at(-1)?.state === "streaming"

