// One press of the button, whatever the operation is: something is looked up, a file is saved, or something is changed. A change
// may need a yes first or go on for a while, and the form shows where it is until its end.

import { useCallback, useEffect, useRef, useState } from "react"
import { useCalls, useChange, type Ask, type Job, type Problem } from "../calls"
import { isName, problem, wayOf as wayAsked, type ChangeName, type FileName, type ReadName } from "../calls/line"
import type { Name, Operation } from "../../../api/operations"
import { useFactory } from "../here"
import { operation } from "./book"
import { ended, keepAnswer, remember, type Ended } from "./kept"
import { onceIn } from "./said"
import { pressOf } from "./sentences"
import { at, type Values } from "./things"

export type Now =
  | { is: "idle" }
  | { is: "sending" }
  | { is: "unsure" }
  | { is: "asks"; ask: Ask }
  | { is: "works"; job: Job }
  | { is: "done"; data: unknown }
  | { is: "saved" }
  | { is: "no"; why: Problem }
  | { is: "lost"; why: Problem }

/** What the browser puts a file under. The factory says what kind it is, and the operation what it was. */
const NAMES: Record<string, string> = { "text/csv": "csv", "application/json": "json", "application/jsonl": "jsonl", "application/x-ndjson": "jsonl", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "video/webm": "webm", "video/mp4": "mp4", "text/plain": "txt", "application/zip": "zip", "application/pdf": "pdf" }
export const fileName = (name: Name, type: string): string => `${name.replace(/[._]/g, "-")}.${NAMES[type.split(";")[0]!.trim()] ?? "bin"}`

function save(file: Blob, as: string): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = as
  link.click()
  // The browser takes it from the address, so the address stays a moment longer than the press.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** How it ended, for the list of the last ones. Null while it is on its way. */
export const endOf = (now: Now): Ended | null => (now.is === "done" || now.is === "saved" ? "done" : now.is === "asks" ? "waits" : now.is === "works" ? "works" : now.is === "no" ? "no" : now.is === "lost" ? "lost" : null)

/** What is kept of what was filled in. A mark of something that was shown counts once, and a file is gone after its use. */
const keepable = (it: Operation, input: Values): Values => Object.fromEntries(Object.entries(input).filter(([field]) => !["seen", "offer", "digest", "file", "files"].includes(field) && !it.in.properties?.[field]?.["x-secret"]))

export function useDoing(name: Name): { now: Now; busy: boolean; id: string | null; run: (input: Values, version: string | null) => Promise<void>; more: (() => void) | null; /** Why the next part of a list did not come. */ moreWhy: Problem | null; again: () => void } {
  const calls = useCalls()
  const factory = useFactory()
  const it = operation(name)
  const way = isName(name) ? wayAsked(name).way : null
  const change = useChange((way === "once" || way === "safe" ? name : "projects.rename") as ChangeName)
  const [read, setRead] = useState<Now>({ is: "idle" })
  const [last, setLast] = useState<Values>({})
  const [adding, setAdding] = useState(false)
  const [moreWhy, setMoreWhy] = useState<Problem | null>(null)
  const id = useRef<string | null>(null)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const changes = way === "once" || way === "safe"
  const now: Now = changes ? (change.now as Now) : read

  // Every state on the way is kept, so that somebody who closes the window finds where it is.
  const end = endOf(now)
  const input = useRef<Values>({})
  useEffect(() => {
    if (end === null) return
    if (id.current === null) id.current = remember(factory, { name, ended: end, input: keepable(it, input.current) })
    else ended(factory, id.current, end)
    if (now.is === "done" && !onceIn(name, now.data).length) keepAnswer(id.current, now.data)
  }, [end, now])

  const run = useCallback(
    async (given: Values, version: string | null): Promise<void> => {
      if (!isName(name)) return
      id.current = null
      input.current = given
      setLast(given)
      if (changes) {
        await change.send(given as never, { says: `"${pressOf(name)}"`, ...(version ? { if: version } : {}) } as never)
        return
      }
      stop.current?.abort()
      const mine = (stop.current = new AbortController())
      setRead({ is: "sending" })
      const answer = way === "file" ? await calls.file(name as FileName, given as never, mine.signal) : await calls.ask(name as ReadName, given as never, mine.signal)
      if (mine.signal.aborted) return
      if (answer.got === "file") {
        save(answer.file, fileName(name, answer.file.type))
        setRead({ is: "saved" })
      } else if (answer.got === "data") setRead({ is: "done", data: answer.data })
      else setRead({ is: "no", why: answer.got === "problem" ? answer.problem : problem("away", "It does not answer") })
    },
    [calls, change, changes, name, way],
  )

  const next = !changes && read.is === "done" && it.in.properties?.after ? at(read.data, "next") : null
  const more = typeof next === "string" && next && !adding ? () => {
    setAdding(true)
    setMoreWhy(null)
    void calls.ask(name as ReadName, { ...last, after: next } as never).then((answer) => {
      setAdding(false)
      if (answer.got !== "data") return setMoreWhy(answer.got === "problem" ? answer.problem : problem("away", "It does not answer"))
      const part = answer.data as { items: unknown[] }
      setRead((before) => (before.is === "done" ? { is: "done", data: { ...(part as object), items: [...((before.data as { items: unknown[] }).items ?? []), ...part.items] } } : before))
    })
  } : null

  const again = useCallback(() => {
    setMoreWhy(null)
    change.again()
    setRead({ is: "idle" })
  }, [change])
  return { now, busy: now.is === "sending" || now.is === "unsure", id: id.current, run, more, moreWhy, again }
}
