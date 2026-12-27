// The calls of the app at a factory: reading that stays fresh, and changes that are sent once. How to use it stands in README.md.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { Factory } from "../factory"
import { useFactory } from "../here"
import { useStore } from "../store"
import { callsOf, type Calls } from "./calls"
import { canOf, type Can } from "./can"
import type { ChangeOptions, End, Fate, Heard, Sent } from "./change"
import type { Happening } from "./fresh"
import { faultOf } from "./job"
import { problem, type Ask, type ChangeName, type FileName, type Input, type Job, type Name, type Output, type Problem, type ReadName, type Status } from "./line"
import { keyOf, type Got, type Item, type Listed, type ListName } from "./read"

export type { Ask, Calls, Can, ChangeName, ChangeOptions, Fate, Got, Happening, Heard, Input, Item, Job, Listed, ListName, Name, Output, Problem, ReadName, Sent, Status }
export { callsOf } from "./calls"
export { needsYes } from "./can"
export { detailsOf, fateOf, lastHeard, offWhileAway, wordsOf, type Said } from "./words"

// ── In a screen ──────────────────────────────────────────────────────────────

const LOADING: Got<never> = { is: "loading", data: null }
export const useCalls = (): Calls => callsOf(useFactory())
/** Whether the factory answers, and when something was last heard. */
export const useStatus = (): Status => useStore(useCalls().status, (status) => status)

/** Reads something and keeps it fresh while the view is there. `null` as the input: nothing is asked yet. */
export function useRead<N extends ReadName>(name: N, input: Input<N> | null): Got<Output<N>> {
  const { reads } = useCalls()
  const key = input && keyOf(name, input as Record<string, unknown>)
  // The key says everything about the input. A new object with the same fields is the same question.
  const asked = useMemo(() => input, [key])
  const subscribe = useCallback((view: () => void) => (asked ? reads.watch(name, asked, view) : () => {}), [reads, name, asked])
  return useSyncExternalStore(subscribe, () => (asked ? reads.get(name, asked) : LOADING))
}

/** The same for a list, part after part. `readMore` brings the next part. */
export function useList<N extends ListName>(name: N, input: Input<N> | null): [list: Got<Listed<Item<N>>>, readMore: () => void] {
  const { reads } = useCalls()
  const key = input && keyOf(name, input as Record<string, unknown>)
  const asked = useMemo(() => input, [key])
  const subscribe = useCallback((view: () => void) => (asked ? reads.watchList(name, asked, view) : () => {}), [reads, name, asked])
  const list = useSyncExternalStore(subscribe, () => (asked ? reads.getList(name, asked) : LOADING))
  return [list, useCallback(() => asked && reads.more(name, asked), [reads, name, asked])]
}

/** The same question to several factories at once. Each has its own state, so one that does not answer holds up none of the others. */
export function useEach<N extends ReadName>(factories: readonly Factory[], name: N, input: Input<N>): { factory: Factory; got: Got<Output<N>> }[] {
  const key = keyOf(name, input as Record<string, unknown>)
  const asked = useMemo(() => input, [key])
  const last = useRef<{ factory: Factory; got: Got<Output<N>> }[]>([])
  const subscribe = useCallback(
    (view: () => void) => {
      const stops = factories.map((factory) => callsOf(factory).reads.watch(name, asked, view))
      return () => stops.forEach((stop) => stop())
    },
    [factories, name, asked],
  )
  return useSyncExternalStore(subscribe, () => {
    const now = factories.map((factory) => ({ factory, got: callsOf(factory).reads.get(name, asked) }))
    // The same rows are the same list, or React would draw for ever.
    if (now.length !== last.current.length || now.some((row, i) => row.got !== last.current[i]!.got || row.factory !== last.current[i]!.factory)) last.current = now
    return last.current
  })
}

/** Whether something can be done here now. Ask before drawing the button. */
export function useCan(name: Name, project?: string): Can {
  const status = useStatus()
  const me = useRead("me.get", {})
  const it = useRead("projects.get", project === undefined ? null : { project })
  return canOf(name, status, me, project === undefined ? null : it)
}

/** Where a change is. `unsure`: the line broke, and it is found out whether it arrived. */
export type Going<T> =
  | { is: "idle" }
  | { is: "sending" }
  | { is: "unsure" }
  | { is: "asks"; ask: Ask }
  | { is: "works"; job: Job }
  | { is: "done"; data: T }
  | { is: "no"; why: Problem }
  | { is: "lost"; why: Problem }

/**
 * One change of a view, and where it is until its end. `send` resolves with the same states, for what has to happen once.
 * While it is on its way a second press sends nothing.
 */
export function useChange<N extends ChangeName>(name: N): { now: Going<Output<N>>; busy: boolean; send: (input: Input<N>, options?: ChangeOptions) => Promise<Going<Output<N>>>; again: () => void } {
  const calls = useCalls()
  const [now, setNow] = useState<Going<Output<N>>>({ is: "idle" })
  const latest = useRef(0)
  useEffect(() => () => void (latest.current = -1), [calls])

  const send = useCallback(
    async (input: Input<N>, options?: ChangeOptions): Promise<Going<Output<N>>> => {
      const mine = (latest.current = Math.max(0, latest.current) + 1)
      const show = (next: Going<Output<N>>): Going<Output<N>> => {
        if (latest.current === mine) setNow(next)
        return next
      }
      show({ is: "sending" })
      let heard = await calls.change(name, input, options)
      if (heard.got === "unsure") {
        show({ is: "unsure" })
        heard = await heard.end
      }
      let sent: End<Output<N>> | Sent<Output<N>> = heard
      if (sent.got === "ask") {
        show({ is: "asks", ask: sent.ask })
        sent = await sent.end
      }
      if (sent.got === "job") {
        show({ is: "works", job: sent.job })
        const job = await sent.end
        return show(job.state === "done" ? { is: "done", data: job.result as Output<N> } : { is: "no", why: problem("job", "It did not work", faultOf(job)) })
      }
      if (sent.got === "data") return show({ is: "done", data: sent.data })
      return show(sent.got === "lost" ? { is: "lost", why: sent.why } : { is: "no", why: (sent as { why: Problem }).why })
    },
    [calls, name],
  )
  const again = useCallback(() => setNow({ is: "idle" }), [])
  return { now, busy: now.is === "sending" || now.is === "unsure" || now.is === "asks" || now.is === "works", send, again }
}

/** A file as an address for an `img`. Null while it comes, and `why` when it does not. The address is given back with the view. */
export function useFile<N extends FileName>(name: N, input: Input<N> | null): { url: string | null; why: Problem | null } {
  const calls = useCalls()
  const key = input && keyOf(name, input as Record<string, unknown>)
  const [state, setState] = useState<{ key: string | null; url: string | null; why: Problem | null }>({ key, url: null, why: null })
  const here = useStatus().is !== "away"
  useEffect(() => {
    if (!input) return
    const stop = new AbortController()
    let url: string | null = null
    void calls.file(name, input, stop.signal).then((answer) => {
      if (stop.signal.aborted) return
      if (answer.got === "file") url = URL.createObjectURL(answer.file)
      setState({ key, url, why: answer.got === "file" ? null : answer.got === "problem" ? answer.problem : problem("away", "The factory does not answer") })
    })
    return () => {
      stop.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [calls, name, key, here])
  return state.key === key ? { url: state.url, why: state.why } : { url: null, why: null }
}
