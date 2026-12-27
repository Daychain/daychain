// What was asked of one factory and what it answered, kept by the name and the input. A view that shows an answer keeps it
// fresh: it is asked again when something happened that touches it, when the line came back, and now and then where nothing
// tells of a change. What is there stays there while it is asked again.
//
// An answer is one of four things, and a view has to show each of them:
//   loading  nothing came yet            there   this is how it is
//   old      this is how it was, and `why` it could not be read again          failed   nothing came, and `why`
// A failed one never looks like an empty list.

import { AGAIN_MS } from "./events"
import { changedBy, isHeard, touches, type Happening } from "./fresh"
import { problem, type Answer, type ChangeName, type Input, type Line, type Output, type Problem, type ReadName } from "./line"

export type Got<T> =
  | { is: "loading"; data: null }
  | { is: "there"; data: T; version: string | null }
  /** `at` is when it was last so. */
  | { is: "old"; data: T; version: string | null; at: number; why: Problem }
  | { is: "failed"; data: null; why: Problem }

/** The answers that are lists, which come in parts. */
export type ListName = { [N in ReadName]: Output<N> extends { items: unknown[]; next: string | null } ? N : never }[ReadName]
export type Item<N extends ListName> = Output<N> extends { items: (infer T)[] } ? T : never
/** A list with everything of it that was asked for so far, and whether there is more. */
export type Listed<T> = { items: T[]; more: boolean }

export type Reads = ReturnType<typeof createReads>

/** What happens together is asked for together, and one answer is asked for at most this often. */
const TOGETHER_MS = 80
const APART_MS = 1_000
/** How often an answer is asked for again that no event tells about. */
const QUIET_MS = 30_000
/** Answers that no view shows any more are kept for coming back to them, the last ones used. */
const KEPT = 200

/** How many a list brings at once, and at most. */
const PART = 50
const PART_MOST = 200

const LOADING: Got<never> = { is: "loading", data: null }
/** After these the thing is not there, or not for this person. What was read before must not stand there any more. */
const OVER = new Set(["not-found", "gone", "role", "not-allowed", "signed-out"])
export const AWAY = problem("away", "The factory does not answer")

type Given = Record<string, unknown>
type Entry = {
  name: ReadName
  input: Given
  list: boolean
  got: Got<unknown>
  /** The place in the record that the answer is from. Whatever happened before is in it. */
  mark: string | null
  views: Set<() => void>
  asking: boolean
  /** Something happened since it was last asked. */
  stale: boolean
  asked: number
  /** When it was last known to be so. */
  at: number
  fails: number
  want: number
  used: number
  timer: ReturnType<typeof setTimeout> | undefined
}

const partOf = ({ input }: Entry): number => Number(input.limit ?? PART)

/** The same input gives the same words, in whichever order its fields were written. */
export const keyOf = (name: string, input: Given): string =>
  `${name} ${JSON.stringify(input, (_, value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : value))}`

/** Whether the first place in the record is before the second one. Null when they cannot be compared. */
export function before(one: string | null, other: string | null): boolean | null {
  const [a, b] = [one, other].map((mark) => /^(.*_)(\d+)$/.exec(mark ?? ""))
  return a && b && a[1] === b[1] ? Number(a[2]) < Number(b[2]) : null
}

export function createReads({ line, onSilence, onShown, onSignedOut }: { line: Line; onSilence: () => void; onShown: () => void; onSignedOut: () => void }) {
  const entries = new Map<string, Entry>()
  /** Which sign-in this is. An answer for the one before is not for whoever is here now. */
  let turn = 0
  let first: string | null = null
  let shown = 0

  function entryOf(name: ReadName, input: Given, list: boolean): Entry {
    const key = `${list ? "all " : ""}${keyOf(name, input)}`
    let entry = entries.get(key)
    if (!entry) {
      entry = { name, input, list, got: LOADING, mark: null, views: new Set(), asking: false, stale: true, asked: 0, at: 0, fails: 0, want: 0, used: 0, timer: undefined }
      entries.set(key, entry)
      if (entries.size > KEPT) thin()
    }
    return entry
  }
  function thin(): void {
    const idle = [...entries].filter(([, entry]) => !entry.views.size && !entry.asking).sort(([, a], [, b]) => a.used - b.used)
    for (const [key] of idle.slice(0, KEPT / 4)) entries.delete(key)
  }

  function put(entry: Entry, got: Got<unknown>): void {
    entry.got = got
    for (const view of [...entry.views]) view()
  }

  // ── Asking ───────────────────────────────────────────────────────────────────

  /** A list is read from its beginning, up to as many as were there: parts of different moments would not fit together. */
  async function askList(entry: Entry): Promise<Answer> {
    const limit = Math.min(PART_MOST, Math.max(partOf(entry), entry.want))
    const items: unknown[] = []
    let after: string | null = null
    for (;;) {
      const answer: Answer = await line.ask(entry.name, { ...entry.input, limit, ...(after ? { after } : {}) })
      if (answer.got !== "data") return answer
      const { items: some, next } = answer.data as { items?: unknown; next?: string | null }
      if (!Array.isArray(some)) return { got: "problem", problem: problem("protocol", "It does not know this", "What came is no list.") }
      items.push(...some)
      after = next ?? null
      if (after === null || items.length >= entry.want || !some.length) return { ...answer, data: { items, more: after !== null } satisfies Listed<unknown>, version: null }
    }
  }

  async function ask(entry: Entry): Promise<void> {
    if (entry.asking) return
    clearTimeout(entry.timer)
    entry.timer = undefined
    // Without a sign-in nothing can be known. It is asked for as soon as somebody signs in.
    if (!line.signedIn()) return void (entry.stale = true)
    // Nobody is there to ask. It is asked when the factory answers again.
    if (line.status.get().is === "away") return fail(entry, AWAY)
    entry.asking = true
    entry.stale = false
    entry.asked = Date.now()
    const mine = turn
    const answer = entry.list ? await askList(entry) : await line.ask(entry.name, entry.input, { not: entry.got.is === "there" || entry.got.is === "old" ? entry.got.version : null })
    if (mine !== turn) return
    entry.asking = false
    if (answer.got === "data" || answer.got === "same") {
      entry.fails = 0
      entry.at = Date.now()
      entry.mark = answer.mark
      // The events begin at the first answer. One that is from before it can lack something that no event tells any more.
      first ??= answer.mark
      if (before(answer.mark, first)) entry.stale = true
      if (answer.got === "data") put(entry, { is: "there", data: answer.data, version: answer.version })
      else if (entry.got.is === "old") put(entry, { is: "there", data: entry.got.data, version: entry.got.version })
      if (entry.stale) soon(entry)
    } else {
      const happened = entry.stale
      const why = answer.got === "problem" ? answer.problem : answer.got === "silence" ? AWAY : problem("protocol", "It does not know this", "It answered a question with a request.")
      if (why.code === "signed-out") return onSignedOut()
      fail(entry, why)
      if (answer.got === "silence") onSilence()
      if (happened) soon(entry)
      else if (why.retry !== null || answer.got === "silence") later(entry, Math.max((why.retry ?? 0) * 1_000, Math.min(AGAIN_MS, 1_000 * 2 ** ++entry.fails)))
    }
  }
  function fail(entry: Entry, why: Problem): void {
    const { got } = entry
    entry.stale = true
    put(entry, (got.is === "there" || got.is === "old") && !OVER.has(why.code) ? { is: "old", data: got.data, version: got.version, at: entry.at, why } : { is: "failed", data: null, why })
  }

  /** Only what somebody looks at is asked again. The rest is asked when it is looked at. */
  function later(entry: Entry, ms: number): void {
    if (!entry.views.size) return void (entry.stale = true)
    entry.timer ??= setTimeout(() => {
      entry.timer = undefined
      if (entry.views.size && line.status.get().is !== "away") void ask(entry)
      else entry.stale = true
    }, ms)
  }
  function soon(entry: Entry): void {
    entry.stale = true
    if (!entry.asking) later(entry, Math.max(TOGETHER_MS, entry.asked + APART_MS - Date.now()))
  }
  function all(which: (entry: Entry) => boolean): void {
    for (const entry of entries.values()) if (which(entry)) soon(entry)
  }

  // Where no event tells of a change, somebody who looks at it sees it a little later.
  const visible = (): boolean => typeof document === "undefined" || document.visibilityState !== "hidden"
  let quiet: ReturnType<typeof setInterval> | undefined
  const lookAgain = (): void => {
    if (visible() && line.status.get().is === "here") all((entry) => entry.views.size > 0 && !isHeard(entry.name))
  }

  function watch(entry: Entry, view: () => void): () => void {
    entry.views.add(view)
    entry.used = Date.now()
    shown += 1
    onShown()
    quiet ??= setInterval(lookAgain, QUIET_MS)
    if (entry.stale || (!isHeard(entry.name) && Date.now() - entry.asked > APART_MS)) void ask(entry)
    return () => {
      if (!entry.views.delete(view)) return
      entry.used = Date.now()
      shown -= 1
      if (!shown) {
        clearInterval(quiet)
        quiet = undefined
      }
      onShown()
    }
  }

  return {
    /** How it is known now. Asks nothing. */
    get: <N extends ReadName>(name: N, input: Input<N>): Got<Output<N>> => entryOf(name, input as Given, false).got as Got<Output<N>>,
    /** Asks for it and keeps it fresh until the returned function is called. `view` is told of every new state. */
    watch: <N extends ReadName>(name: N, input: Input<N>, view: () => void): (() => void) => watch(entryOf(name, input as Given, false), view),
    getList: <N extends ListName>(name: N, input: Input<N>): Got<Listed<Item<N>>> => entryOf(name, input as Given, true).got as Got<Listed<Item<N>>>,
    watchList: <N extends ListName>(name: N, input: Input<N>, view: () => void): (() => void) => watch(entryOf(name, input as Given, true), view),
    /** The next part of a list, if there is one. */
    more<N extends ListName>(name: N, input: Input<N>): void {
      const entry = entryOf(name, input as Given, true)
      const { data } = entry.got as Got<Listed<unknown>>
      if (!data?.more) return
      entry.want = data.items.length + partOf(entry)
      if (entry.asking) entry.stale = true
      else void ask(entry)
    },
    /** Asks for this one again soon. */
    look: <N extends ReadName>(name: N, input: Input<N>): void => soon(entryOf(name, input as Given, false)),
    /** Asks for everything on screen that is not as it should be. */
    again(): void {
      for (const entry of entries.values()) if (entry.views.size && entry.got.is !== "there") void ask(entry)
    },
    isShown: (): boolean => shown > 0,
    /** Where the events have to begin so that nothing between them and the first answer is lost. */
    first: (): string | null => first,

    // ── What makes an answer old ───────────────────────────────────────────────
    happened(event: Happening): void {
      all((entry) => touches(event, entry.name, entry.input) && before(entry.mark, event.mark) !== false)
    },
    /** Something may have happened that nobody told of. */
    gap(): void {
      all((entry) => entry.asking || entry.got.is !== "loading")
    },
    changed(change: ChangeName, input: Given): void {
      all((entry) => changedBy(change, input, entry.name, entry.input))
    },
    /** The factory does not answer. Everything stays readable, as how it was. When it answers again: `again`. */
    away(): void {
      for (const entry of entries.values()) if (entry.got.is === "there") fail(entry, AWAY)
    },
    /** Another person, or nobody. */
    forget(): void {
      turn += 1
      first = null
      for (const [key, entry] of entries) {
        clearTimeout(entry.timer)
        if (!entry.views.size) entries.delete(key)
        else {
          Object.assign(entry, { mark: null, asking: false, stale: true, fails: 0, want: 0, timer: undefined })
          put(entry, LOADING)
        }
      }
    },
    /** What a view shows is asked for with the new sign-in. */
    begin(): void {
      for (const entry of entries.values()) if (entry.views.size) void ask(entry)
    },
  }
}
