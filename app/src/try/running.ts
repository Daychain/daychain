// The running copy of a product. Its address is only kept while this window lives, and never written down: after a reload
// the factory is asked again, and gives the copy that runs.

import { useCallback, useEffect } from "react"
import type { Id } from "@protocol"
import { useName } from "../ask/name"
import { useRead, wordsOf, type Ask, type Can, type Said } from "../calls"
import { useCanSoon, useDoingSoon } from "../change/soon"
import type { Factory } from "../factory"
import { factories, useFactory } from "../here"
import { createStore, own, useStore } from "../store"
import { addressOf } from "./safe"

/** How a copy can begin: empty, with samples. The factory says which ones there are. */
export type Start = { id: string; name: string }
/** With what a copy is to begin. `day`: the day that it is in it, "2026-12-29". */
export type Begin = { start?: string; day?: string }
export type Copy = {
  url: string
  opened: number
  /** From when the product in it is. Null: the factory does not say it. */
  at: number | null
  /** When it closes by itself. */
  ends: number
  starts: readonly Start[]
  start: string | null
  /** Null: it is today in it. */
  day: string | null
  /** Whether another day can be set in it. */
  days: boolean
}

type Now = { is: "none" } | { is: "opening" } | { is: "open"; copy: Copy } | { is: "ended" } | { is: "failed"; said: Said }
const NONE: Now = { is: "none" }
const running = createStore<Record<string, Now>>({})
const placeOf = (factory: Factory, project: Id, goal: Id): string => `${factory.id}/${project}/${goal}`

/** How long a copy stays open. */
export const MINUTES = 60
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null)
const time = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null)

const WHY: Record<"bad" | "ours" | "far", Said> = {
  bad: { what: "The factory gave no address for it that can be opened.", now: "Nothing of the product was changed." },
  ours: { what: "The copy has the address of the factory itself, and there it could read your sign-in.", now: "So it is not shown here." },
  far: { what: "The copy runs on the computer of the factory, and only that one can open it.", now: "Try it there." },
}

/** What a job gave back, read with care: only an address that is safe to show counts. */
export function copyOf(result: unknown, now: number, app: string, wheres: readonly string[]): Copy | { why: Said } {
  const given = (result && typeof result === "object" ? result : { url: result }) as Record<string, unknown>
  const address = addressOf(given.url ?? given.address, app, wheres)
  if ("no" in address) return { why: WHY[address.no] }
  const starts = Array.isArray(given.starts) ? given.starts.flatMap((each: { id?: unknown; name?: unknown } | null) => (text(each?.id) && text(each?.name) ? [{ id: text(each!.id)!, name: text(each!.name)! }] : [])) : []
  return { url: address.url, opened: now, at: time(given.at), ends: time(given.ends) ?? now + MINUTES * 60_000, starts, start: text(given.start), day: text(given.day), days: given.days === true }
}

export type Running = {
  /** A copy can be opened here, by this person. */
  drawn: boolean
  /** The same, with the reason when it is not so, and "unknown" while the factory has not said it yet. */
  can: Can
  off: string | undefined
  now: Now
  /** What the factory says while it opens. */
  says: string
  asks: Ask | null
  open: (begin?: Begin) => Promise<void>
  close: () => Promise<void>
}

export function useRunning(project: Id, goal: Id): Running {
  const factory = useFactory()
  const name = useName()
  const opening = useDoingSoon("products.open", project)
  const closing = useDoingSoon("products.close", project)
  const can = useCanSoon("products.open", project)
  const place = placeOf(factory, project, goal)
  const now = useStore(running, (all) => own(all, place) ?? NONE)
  const job = useRead("jobs.get", opening.now.is === "works" ? { job: opening.now.job.id } : null)
  const put = useCallback((next: Now) => running.set((all) => ({ ...all, [place]: next })), [place])

  const ends = now.is === "open" ? now.copy.ends : null
  useEffect(() => {
    if (ends === null) return
    const over = setTimeout(() => put({ is: "ended" }), Math.max(0, ends - Date.now()))
    return () => clearTimeout(over)
  }, [ends, put])

  return {
    drawn: opening.drawn,
    can,
    off: opening.off,
    now,
    says: job.data?.says ?? "",
    asks: opening.now.is === "asks" ? opening.now.ask : null,
    async open(begin = {}) {
      put({ is: "opening" })
      const sent = await opening.send({ project, goal, minutes: MINUTES, ...begin } as Parameters<typeof opening.send>[0], { says: "the test copy" })
      if (sent.is === "done") {
        const copy = copyOf(sent.data, Date.now(), location.origin === "null" ? "http://localhost" : location.href, [factory, ...factories.get()].map((each) => each.seat.get().where))
        return put("why" in copy ? { is: "failed", said: copy.why } : { is: "open", copy })
      }
      // Pressed twice it was sent once, and the first press says what became of it.
      if (sent.is === "no" || sent.is === "lost") put({ is: "failed", said: wordsOf(sent.why, name) })
    },
    async close() {
      const sent = closing.drawn ? await closing.send({ project, goal }, { says: "that it closes" }) : null
      if (!sent || sent.is === "done") put(NONE)
    },
  }
}
