// Everything one factory needs for its calls, put together: the line, what was read, what happens there, and what is changed.
// The app has one of these for each factory, and nothing is shared between two of them.

import type { Fetcher } from "../api"
import type { Factory } from "../factory"
import { shelf as shelfOf, type Shelf } from "../prefs"
import type { Store } from "../store"
import { createChanges } from "./change"
import { createEvents } from "./events"
import { createEnds } from "./job"
import { createLine, type FileName, type Input, type Output, type Problem, type ReadName, type Status } from "./line"
import { createReads } from "./read"

export type Calls = ReturnType<typeof createCalls>

/** What a factory of the app gives to its calls. */
export type Seat = { door: Fetcher; login: Pick<Store<{ token: string | null }>, "get" | "subscribe">; shelf: Shelf; onSignedOut: () => void }

export function createCalls({ door, login, shelf, onSignedOut }: Seat) {
  const line = createLine(door, () => login.get().token)
  const reads = createReads({ line, onSilence: () => events.check(), onShown: () => events.look(), onSignedOut })
  const events = createEvents({ line, shown: reads.isShown, from: reads.first, onEvent: reads.happened, onGap: reads.gap, onSignedOut })
  const changes = createChanges({ line, shelf, onSilence: events.check, onSignedOut, onChanged: reads.changed, ends: createEnds(reads) })

  let was: Status["is"] = "unknown"
  line.status.subscribe(() => {
    const { is } = line.status.get()
    if (is === "away") reads.away()
    else if (was === "away") reads.again()
    was = is
    events.look()
  })

  function begin(): void {
    events.start()
    changes.resume()
    reads.begin()
  }
  // Whoever signs in begins afresh. What the one before asked for is dropped, also what is still on its way.
  let { token } = login.get()
  login.subscribe(() => {
    const now = login.get().token
    if (now === token) return
    token = now
    events.stop()
    reads.forget()
    changes.forget()
    line.forget()
    if (now) begin()
  })
  if (token) begin()

  return {
    status: line.status,
    /** Answers that stay fresh. In a view: `useRead` and `useList`. */
    reads,
    /** One answer of this moment, that nobody keeps: for what a person types into a search. */
    ask: <N extends ReadName>(name: N, input: Input<N>, stop?: AbortSignal) => line.ask(name, input as Record<string, unknown>, stop ? { stop } : {}) as Promise<Asked<Output<N>>>,
    /** Changes something, once. In a view: `useChange`. */
    change: changes.send,
    /** Shows and follows a request that came of an older call. */
    adopt: changes.adopt,
    /** A file of the factory, such as a picture that proves something. In a view: `useFile`. */
    file: <N extends FileName>(name: N, input: Input<N>, stop?: AbortSignal) => line.file(name, input as Record<string, unknown>, stop),
    bring: line.bring,
    /** Hears everything that happens, until the returned function is called. It keeps a line open, also out of sight: only for what has to tell a person. */
    hear: events.hear,
    /** Changes whose end is not known yet, or was not for a while. */
    fates: changes.fates,
    readFate: changes.read,
    /** Requests of this window that wait for a person's yes. */
    asks: changes.asks,
    /** Whether a request was asked in this browser, in this window or in one before it. */
    askedHere: changes.askedHere,
    /** For "Try now": asks at once whether the factory is there, and for everything on screen that could not be read. */
    tryNow(): void {
      events.check()
      reads.again()
    },
    stop: events.stop,
  }
}
type Asked<T> = { got: "data"; data: T } | { got: "problem"; problem: Problem } | { got: "silence" }

const all = new WeakMap<Factory, Calls>()
/** The calls of a factory. They begin when something first asks for them. */
export function callsOf(factory: Factory): Calls {
  let calls = all.get(factory)
  if (!calls) {
    calls = createCalls({ door: factory.door, login: factory.login, shelf: shelfOf(factory.id), onSignedOut: factory.ended })
    all.set(factory, calls)
  }
  return calls
}
