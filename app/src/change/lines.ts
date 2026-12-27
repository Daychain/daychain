// The lines of a change, all parts of them. While somebody reads, the change can become another one. Then what is on the
// screen stays, and the new lines wait until the reader wants them: nothing moves away under a note.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Id } from "@protocol"
import { useCalls, useStatus, type Problem } from "../calls"
import { AWAY } from "../calls/read"
import { parseDiff, type DiffFile } from "../diff"
import type { Change } from "../goal/made"
import { printOf } from "./since"

export type Part = "code" | "tests"
export type File = DiffFile & { part: Part; /** Another one as soon as somebody changes a line of it. */ print: string }
export type Read = {
  /** Which change it is, by the mark that the service gives it. */
  of: string
  seen: string
  files: readonly File[]
  /** There is more than was read. */
  more: boolean
}

const PARTS = ["code", "tests"] as const
/** So many pieces are read by themselves, about three million letters. More than that is read when somebody asks for it. */
const PIECES = 30

const filesOf = (text: string, part: Part): File[] => parseDiff(text).map((file) => ({ ...file, part, print: printOf(file) }))
type Text = Record<Part, string>
type Next = Record<Part, string | undefined>

export type Lines =
  | { is: "loading" }
  | { is: "failed"; why: Problem; again: () => void }
  | {
      is: "there"
      now: Read
      /** The change is another one now. `take` shows it. */
      newer: boolean
      take: () => void
      /** Reads on in a change that is too long to be read at once. */
      readOn: () => void
      reading: boolean
      /** Why the newest lines could not be read, while older ones are on the screen. */
      why: Problem | null
      again: () => void
    }

export function useLines(project: Id, change: Pick<Change, "id" | "seen"> | null): Lines {
  const calls = useCalls()
  const answers = useStatus().is === "here"
  const [now, setNow] = useState<Read | null>(null)
  const [newer, setNewer] = useState<Read | null>(null)
  const [why, setWhy] = useState<Problem | null>(null)
  const [reading, setReading] = useState(false)
  const [tries, setTries] = useState(0)
  const held = useRef<{ of: string; text: Text; next: Next } | null>(null)
  const latest = useRef(now)
  latest.current = now
  const id = change?.id
  const seen = change?.seen

  /** Reads from where `from` ends, up to so many pieces, and shows what is there as it comes. */
  const read = useCallback(
    async (from: { text: Text; next: Next } | null, of: string, stamp: string, show: (read: Read) => void, stop: AbortSignal): Promise<void> => {
      const text: Text = { ...(from?.text ?? { code: "", tests: "" }) }
      const next: Next = { ...(from?.next ?? { code: "", tests: "" }) }
      const files = () => [...filesOf(text.code, "code"), ...filesOf(text.tests, "tests")]
      for (let pieces = 0; pieces < PIECES; pieces++) {
        // First the beginning of both, then the rest: the list of files is soon complete.
        const part = PARTS.find((each) => next[each] === "") ?? PARTS.find((each) => next[each])
        if (!part) break
        const answer = await calls.ask("changes.diff", { project, change: of, part, ...(next[part] ? { after: next[part] } : {}) }, stop)
        if (stop.aborted) return
        if (answer.got !== "data") {
          setWhy(answer.got === "problem" ? answer.problem : AWAY)
          setReading(false)
          return
        }
        text[part] += answer.data.text
        next[part] = answer.data.next ?? undefined
      }
      held.current = { of, text, next }
      setWhy(null)
      setReading(false)
      show({ of, seen: stamp, files: files(), more: !!(next.code || next.tests) })
    },
    [calls, project],
  )

  useEffect(() => {
    if (!id || seen === undefined) return
    const stop = new AbortController()
    setReading(true)
    void read(null, id, seen, (got) => {
      const old = latest.current
      // Something else about the change became another one, and not its lines.
      if (old && old.of === id && !sameLines(old, got)) setNewer(got)
      else (setNow(got), setNewer(null))
    }, stop.signal)
    return () => stop.abort()
  }, [id, seen, tries, read])

  // What failed because nobody answered is asked for again as soon as somebody does.
  const failed = why !== null
  useEffect(() => {
    if (failed && answers) setTries((n) => n + 1)
    // Only when it answers again. Whatever else it was, a person asks for it with the button.
  }, [answers])

  const again = useCallback(() => (setWhy(null), setTries((n) => n + 1)), [])
  const take = useCallback(() => (setNow(newer), setNewer(null)), [newer])
  const readOn = useCallback(() => {
    const from = held.current
    if (!from || !id || !latest.current) return
    setReading(true)
    void read(from, id, latest.current.seen, setNow, new AbortController().signal)
  }, [id, read])

  return useMemo<Lines>(() => {
    if (now && now.of === id) return { is: "there", now, newer: !!newer && newer.of === id, take, readOn, reading, why, again }
    return why ? { is: "failed", why, again } : { is: "loading" }
  }, [now, newer, id, take, readOn, reading, why, again])
}

/** Two readings of a change with the same lines in the same files. */
export const sameLines = (a: Read, b: Read): boolean => a.files.length === b.files.length && a.more === b.more && a.files.every((file, i) => file.path === b.files[i]!.path && file.print === b.files[i]!.print)
