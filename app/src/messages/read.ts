// Reading a room or a thread. It opens at the first message you have not read, also when that is months back: only the part
// around it is asked for, and the parts before and after come when somebody scrolls there. The latest part is kept fresh all
// the while, and joins what is shown as soon as nothing is missing in between.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Id } from "@protocol"
import { useCalls, type Got, type Problem, type ReadName } from "../calls"
import { useReadSoon } from "../change/soon"
import type { Output } from "../../../api/operations"
import type { Message } from "./outbox"
import type { Thread } from "./rows"

type Page = Output<"messages.list">
export type Which = { channel: Id } | { thread: Id }

const PART = 60

export type Shown = {
  /** The oldest first. */
  items: readonly Message[]
  older: string | null
  /** More was said after the last of `items`, and is not here. */
  newer: string | null
  firstNew: Id | null
}

const inOrder = (items: Iterable<Message>): Message[] => [...items].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
const pageOf = (page: Page): Shown => ({ items: inOrder(page.items), older: page.next, newer: page.newer ?? null, firstNew: page.firstNew ?? null })

/** The latest part over what is shown. What it has counts: a message can have changed, or be gone. */
export function joined(shown: Shown, tail: Page): Shown {
  const fresh = inOrder(tail.items)
  if (!shown.items.length) return { ...shown, items: fresh, older: tail.next, newer: null }
  const byId = new Map(fresh.map((message) => [message.id, message]))
  const known = shown.items.some(({ id }) => byId.has(id))
  if (shown.newer !== null && !known) return shown
  const first = fresh[0]
  const last = shown.items.at(-1)!
  // So much was said meanwhile that something between the two is missing. The latest counts, and the rest comes again on the way back.
  if (!known && first && tail.next !== null && first.at > last.at) return { items: fresh, older: tail.next, newer: null, firstNew: shown.firstNew }
  const before = shown.items.filter(({ id, at }) => !byId.has(id) && (!first || at < first.at))
  return { ...shown, items: [...before, ...fresh], newer: null }
}

/** One message as it is now, wherever it stands. */
export const patched = (shown: Shown, message: Message): Shown => (shown.items.some(({ id }) => id === message.id) ? { ...shown, items: shown.items.map((each) => (each.id === message.id ? message : each)) } : shown)

export const withOlder = (shown: Shown, page: Page): Shown => {
  const had = new Set(shown.items.map(({ id }) => id))
  return { ...shown, items: [...inOrder(page.items).filter(({ id }) => !had.has(id)), ...shown.items], older: page.next }
}
export const withNewer = (shown: Shown, page: Page): Shown => {
  const had = new Set(shown.items.map(({ id }) => id))
  return { ...shown, items: [...shown.items, ...inOrder(page.items).filter(({ id }) => !had.has(id))], newer: page.newer ?? null }
}

export type Reading = {
  is: "loading" | "there" | "old" | "failed"
  why: Problem | null
  at: number | null
  shown: Shown
  threads: readonly Thread[]
  /** What the latest part holds, whether or not it is shown. */
  latest: Message | null
  readOlder?: () => void
  readNewer?: () => void
  /** Lets go of what is shown and goes on with the latest part. */
  toLatest: () => void
  /** Puts one message in its place: the answer to a change that was made here. */
  put: (message: Message) => void
}

const EMPTY: Shown = { items: [], older: null, newer: null, firstNew: null }
const NONE: readonly Thread[] = []

/**
 * `start`: where to open. "new" is the first unread one, a message is that one, and null is the latest. `had`: what was shown before. No
 * `which`: a talk that nobody has begun. */
export function useSaid(project: Id, which: Which | null, start: "new" | Id | null, full = false, had?: Shown): Reading {
  const calls = useCalls()
  const key = JSON.stringify([which, full])
  const input = useMemo(() => ({ project, ...which, ...(full ? { full: true } : {}), limit: PART }), [project, key])
  const tail = useReadSoon("messages.list", which && input, project) as Got<Page> | null
  const [state, setState] = useState<{ of: unknown; shown: Shown; open: boolean }>({ of: input, shown: had ? { ...had, firstNew: null } : EMPTY, open: !!had && start === null })
  // Another room in the same view begins from nothing.
  const mine = state.of === input ? state : { of: input, shown: EMPTY, open: false }
  const shown = mine.shown
  const change = useCallback((next: (shown: Shown) => Shown, open?: boolean) => setState((was) => {
    const now = was.of === input ? was : { of: input, shown: EMPTY, open: false }
    const after = next(now.shown)
    return after === now.shown && (open === undefined || open === now.open) && now === was ? was : { of: input, shown: after, open: open ?? now.open }
  }), [input])
  const ask = useCallback((more: object, stop?: AbortSignal) => calls.ask("messages.list" as ReadName, { ...input, ...more } as never, stop) as unknown as Promise<{ got: "data"; data: Page } | { got: string }>, [calls, input])

  // Only once, when it opens: what is read later does not move the line above the first new one.
  const [begin] = useState(start)
  useEffect(() => {
    if (begin === null) return change((now) => now, true)
    const stop = new AbortController()
    void ask({ around: begin }, stop.signal).then((heard) => {
      if (stop.signal.aborted) return
      // Without an answer the latest part is still better than nothing.
      if (heard.got !== "data" || !("data" in heard)) return change((now) => now, true)
      const { data } = heard
      change(() => pageOf(data), true)
    })
    return () => stop.abort()
  }, [ask, begin, change])
  const fresh = tail?.data ?? null
  useEffect(() => {
    if (fresh && mine.open) change((now) => joined(now, fresh))
  }, [fresh, mine.open, change])

  const busy = useRef(false)
  const more = (more: string, join: (shown: Shown, page: Page) => Shown) => {
    if (busy.current) return
    busy.current = true
    // Many steps are one line, so where most of it is steps a part has to be larger to show anything.
    const steps = shown.items.filter(({ kind }) => (kind as string) === "notice").length
    void ask({ after: more, limit: steps > shown.items.length / 2 ? 200 : PART }).then((heard) => {
      busy.current = false
      if ("data" in heard) change((now) => join(now, heard.data))
    })
  }
  const put = useCallback((message: Message) => change((now) => patched(now, message)), [change])

  // The latest part is asked again by itself. One that stands further back is asked for alone.
  const now = useRef({ shown, fresh })
  now.current = { shown, fresh }
  useEffect(
    () =>
      calls.hear((event) => {
        if (event.project !== project || !event.id || !/^(message|turn|exchange|wish)\.changed$/.test(event.type)) return
        const { shown, fresh } = now.current
        const one = shown.items.find(({ id, exchange, wish }) => id === event.id || exchange?.id === event.id || wish?.id === event.id)
        if (!one || fresh?.items.some(({ id }) => id === one.id)) return
        void (calls.ask("messages.get" as ReadName, { project, message: one.id } as never) as unknown as Promise<{ got: string; data?: Message }>).then((heard) => heard.data && put(heard.data))
      }),
    [calls, project, put],
  )

  const ready = !which || (mine.open && (shown.items.length > 0 || !!fresh))
  return {
    is: ready ? (tail?.is === "old" ? "old" : "there") : tail?.is === "failed" ? "failed" : "loading",
    why: tail?.is === "failed" ? tail.why : null,
    at: tail?.is === "old" ? tail.at : null,
    shown,
    threads: (fresh?.threads as readonly Thread[] | undefined) ?? NONE,
    latest: useMemo(() => (fresh ? (inOrder(fresh.items).at(-1) ?? null) : null), [fresh]),
    ...(shown.older ? { readOlder: () => more(shown.older!, withOlder) } : {}),
    ...(shown.newer ? { readNewer: () => more(shown.newer!, withNewer) } : {}),
    toLatest: () => fresh && change((was) => ({ ...pageOf(fresh), newer: null, firstNew: was.firstNew })),
    put,
  }
}
