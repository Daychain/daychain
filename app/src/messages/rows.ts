// What stands in a room, made from what was said: in full what people write and what is written to people, and as one line
// each what the factory did in between. Pure, so that a day with two hundred steps can be tried without a page.

import type { Id } from "@protocol"
import { dayKey } from "../format"
import type { Task } from "../goal/words"
import type { Message } from "./outbox"
import type { Talk } from "./Exchange"

export type Thread = { id: string; title: string; count: number; new: number; forYou?: number; last: number; shared?: boolean }

export type Row<X = never> = { key: string; at: number; /** It is a day by itself, and needs no day above it. */ bare?: boolean; /** The first that you have not read. */ first?: boolean } & (
  | { is: "said"; message: Message; /** The same person goes on: no name and no face a second time. */ follows: boolean }
  | { is: "steps"; of: readonly Message[] }
  | { is: "talk"; talk: Talk }
  | { is: "thread"; thread: Thread; task: Task | undefined }
  | { is: "quiet"; /** What the day holds, for when it is opened. */ rows: readonly Row<X>[]; steps: number; talks: number; /** More of this day is not here yet. */ part: boolean }
  | { is: "extra"; extra: X }
)

type Input<X> = {
  /** The oldest first. */
  messages: readonly Message[]
  threads?: readonly Thread[]
  tasks?: readonly Task[]
  /** Cards of the program that belong between the words: what was agreed, what came of a check. */
  extras?: readonly { key: string; at: number; extra: X }[]
  firstNew?: Id | null
  /** What colleagues say to each other is shown in full, so a day that has some of it is not folded. */
  full?: boolean
  /** Days on which nobody wrote are one line each. Not in a room that is only about that. */
  quiet?: boolean
  /** Something was said before the first of `messages`. */
  more?: boolean
  now: number
}

/** So long the next message of the same person belongs to the one before. */
const GOES_ON_MS = 5 * 60_000

const isStep = (message: Message): boolean => (message.kind as string) === "notice"

export function rowsOf<X = never>({ messages, threads = [], tasks = [], extras = [], firstNew = null, full = false, quiet = true, more = false, now }: Input<X>): Row<X>[] {
  // In its own thread every message of an exchange is there. It is one line all the same, where the last of them stands.
  const ends = new Map(messages.flatMap(({ id, exchange }) => (exchange ? [[exchange.id, id] as const] : [])))
  const all: Row<X>[] = messages.flatMap((message): Row<X>[] => {
    if (message.exchange) return ends.get(message.exchange.id) === message.id ? [{ key: message.exchange.id, at: message.at, is: "talk", talk: message.exchange }] : []
    if (isStep(message)) return [{ key: message.id, at: message.at, is: "steps", of: [message] }]
    return [{ key: message.id, at: message.at, is: "said", message, follows: false }]
  })
  // A thread stands where it was last written in. One whose last word is older than what is here comes with the older part.
  const from = more ? (messages[0]?.at ?? 0) : -Infinity
  for (const thread of threads) if (thread.count > 0 && thread.last >= from) all.push({ key: `thread-${thread.id}`, at: thread.last, is: "thread", thread, task: tasks.find(({ id }) => id === thread.id) })
  for (const each of extras) if (each.at >= from) all.push({ ...each, is: "extra" })
  const sorted = all.map((row, i) => ({ row, i })).sort((a, b) => a.row.at - b.row.at || a.i - b.i).map(({ row }) => row)

  const rows: Row<X>[] = []
  for (const row of sorted) {
    const last = rows.at(-1)
    const sameDay = !!last && dayKey(last.at) === dayKey(row.at)
    if (row.is === "steps" && last?.is === "steps" && sameDay) {
      rows[rows.length - 1] = { ...last, of: [...last.of, ...row.of] }
      continue
    }
    if (row.is === "said") {
      const { message } = row
      const before = last?.is === "said" ? last.message : null
      const follows = !!before && sameDay && before.from.id === message.from.id && before.from.kind === message.from.kind && before.to.join() === message.to.join() && message.at - before.at < GOES_ON_MS && !before.removed && !message.removed && !message.quotes && message.id !== firstNew
      rows.push({ ...row, follows, ...(message.id === firstNew ? { first: true } : {}) })
    } else rows.push(row)
  }
  return quiet ? folded(rows, full, more, now) : rows
}

/** A day before today on which nobody wrote to anybody is one line. */
function folded<X>(rows: readonly Row<X>[], full: boolean, more: boolean, now: number): Row<X>[] {
  const today = dayKey(now)
  const out: Row<X>[] = []
  for (let from = 0; from < rows.length; ) {
    const day = dayKey(rows[from]!.at)
    let to = from
    while (to < rows.length && dayKey(rows[to]!.at) === day) to++
    const own = rows.slice(from, to)
    const isQuiet = day !== today && own.every((row) => row.is === "steps" || (row.is === "talk" && !full))
    if (isQuiet) {
      const steps = own.reduce((sum, row) => sum + (row.is === "steps" ? row.of.length : 0), 0)
      const talks = own.filter((row) => row.is === "talk").length
      out.push({ key: `day-${day}`, at: own[0]!.at, bare: true, is: "quiet", rows: own, steps, talks, part: more && from === 0 })
    } else out.push(...own)
    from = to
  }
  return out
}
