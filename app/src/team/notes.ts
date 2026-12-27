// What people said to a colleague while it worked, for its place in the story.

import { useMemo } from "react"
import type { Id } from "@protocol"
import { useList, type Item } from "../calls"
import { once } from "../goal/said"
import { useFactory } from "../here"
import { createStore, useStore } from "../store"
import type { Line } from "./steps"

export type Note = {
  key: string
  who: string
  /** It is the reader's own. */
  mine: boolean
  text: string
  at: number
  /** After which line it was sent. Null: nobody knows, because the story says no times. */
  after: number | null
}

type Sent = Note & { /** Of which factory, project and try. A number of a try means nothing without the other two. */ of: string }
const ofTry = (factory: string, project: Id, attempt: number): string => `${factory}/${project}/${attempt}`
/** What this window sent itself. It shows at once, and then the record has it. */
const sent = createStore<readonly Sent[]>([])
let count = 0
export function noted(factory: string, project: Id, attempt: number, text: string, after: number | null): void {
  sent.set([...sent.get().slice(-50), { key: `mine-${++count}`, of: ofTry(factory, project, attempt), who: "You", mine: true, text, at: Date.now(), after }])
}

/** The same words at almost the same time are one note. */
const NEAR_MS = 60_000

type Message = Item<"messages.list">
export function notesOf(o: { messages: readonly Message[]; mine: readonly Sent[]; agent: Id; me: Id | null; from: number; until: number | null; lines: readonly Line[] }): Note[] {
  const place = (at: number): number | null => {
    const timed = o.lines.filter((line) => line.at !== undefined)
    if (!timed.length) return null
    const before = timed.findLast((line) => line.at! <= at)
    // Older than the first line with a time. Among lines that say none, its place is not known.
    return before ? before.place : timed[0] === o.lines[0] ? -1 : null
  }
  const kept = once(o.messages)
    .filter(({ from, to, at }) => from.kind === "person" && to.includes(o.agent) && at >= o.from && (o.until === null || at <= o.until))
    .map((each): Note => {
      const own = o.mine.find((mine) => mine.text === each.body && Math.abs(mine.at - each.at) < NEAR_MS)
      const mine = !!own || each.from.id === o.me
      return { key: own?.key ?? each.id, who: mine ? "You" : each.from.name, mine, text: each.body, at: each.at, after: own?.after ?? place(each.at) }
    })
  const known = new Set(kept.map(({ key }) => key))
  return [...kept, ...o.mine.filter(({ key }) => !known.has(key))].sort((a, b) => a.at - b.at)
}

export function useNotes(project: Id, agent: Id, attempt: { id: number; task: Id | null; started: number; ended: number | null } | null, me: Id | null, lines: readonly Line[]): Note[] {
  const [messages] = useList("messages.list", attempt?.task ? { project, thread: attempt.task, limit: 200 } : null)
  const all = useStore(sent, (list) => list)
  const { id: factory } = useFactory()
  return useMemo(
    () => (attempt ? notesOf({ messages: messages.data?.items ?? [], mine: all.filter(({ of }) => of === ofTry(factory, project, attempt.id)), agent, me, from: attempt.started, until: attempt.ended, lines }) : []),
    [messages.data, all, factory, project, agent, me, attempt, lines],
  )
}
