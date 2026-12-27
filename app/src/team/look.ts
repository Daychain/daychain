// Looking into a closed computer: what is asked for every second or two while somebody looks at it, and not a moment longer.
// It is no reading of the record, so nothing of it is kept.

import { useCallback, useEffect, useRef, useState } from "react"
import type { Input, Name, Output } from "../../../api/operations"
import { useCalls, type Problem } from "../calls"
import { isName, problem } from "../calls/line"
import { AGAIN_MS, inSight, pause } from "./beat"

export type Look<T> = {
  /** "none": there is nothing of that kind now, for example no window that is open. */
  is: "loading" | "there" | "late" | "failed" | "none"
  data: T | null
  /** When it was so. */
  at: number
  why: Problem | null
}
const BEGIN: Look<never> = { is: "loading", data: null, at: 0, why: null }
/** With these the computer or the thing in it is not there. Everything else is trouble. */
const NONE = new Set(["not-found", "not-now", "gone"])

type Answer<T> = { got: "data"; data: T } | { got: "problem"; problem: Problem } | { got: "silence" }

/** Asks again and again. What is still the same is not drawn again. */
function useAgain<T>(key: string | null, every: number, ask: (stop: AbortSignal) => Promise<Answer<T>>, same: (a: T, b: T) => boolean): Look<T> & { again: () => void } {
  const [look, setLook] = useState<{ key: string | null; look: Look<T> }>({ key, look: BEGIN })
  const [round, setRound] = useState(0)
  const latest = useRef({ ask, same })
  const heard = useRef(0)
  latest.current = { ask, same }
  useEffect(() => {
    if (key === null) return
    const stop = new AbortController()
    const follow = async () => {
      while (!stop.signal.aborted) {
        await inSight(stop.signal)
        const answer = await latest.current.ask(stop.signal)
        if (stop.signal.aborted) return
        const at = Date.now()
        if (answer.got === "data") heard.current = at
        const none = answer.got === "problem" && NONE.has(answer.problem.code)
        setLook((before) => {
          const was = before.key === key ? before.look : BEGIN
          if (answer.got === "data") {
            // The same picture is the same row on screen. Only the time goes on, and nobody has to see that.
            if (was.is === "there" && was.data !== null && latest.current.same(was.data, answer.data)) return before
            return { key, look: { is: "there", data: answer.data, at, why: null } }
          }
          const why = answer.got === "problem" ? answer.problem : problem("away", "The factory does not answer")
          if (none) return { key, look: { is: "none", data: null, at, why } }
          return { key, look: { ...was, is: was.data === null ? "failed" : "late", at: heard.current, why } }
        })
        await pause(answer.got === "data" || none ? every : AGAIN_MS, stop.signal)
      }
    }
    void follow()
    return () => stop.abort()
  }, [key, every, round])
  return { ...(look.key === key ? look.look : BEGIN), again: useCallback(() => setRound((n) => n + 1), []) }
}

const sameData = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** What a computer says of itself, asked for every so often. Null: nobody looks. */
export function useLook<N extends Name>(name: N, input: Input<N> | null, every: number): Look<Output<N>> & { again: () => void } {
  const calls = useCalls()
  const key = input === null || !isName(name) ? null : `${name} ${JSON.stringify(input)}`
  return useAgain<Output<N>>(key, every, (stop) => calls.ask(name as never, input as never, stop) as Promise<Answer<Output<N>>>, sameData)
}

/** Kinds of pictures that are only a picture. Everything else is not shown. */
const PICTURES = new Set(["image/png", "image/jpeg", "image/webp"])

/** The picture of a screen, as an address for an `img`. The one before stays until the next one can be drawn, so nothing flickers. */
export function useScreen(input: Input<"agents.screen"> | null, every: number): Look<string> & { again: () => void } {
  const calls = useCalls()
  const key = input === null || !isName("agents.screen") ? null : `screen ${JSON.stringify(input)}`
  const held = useRef<{ url: string; bytes: Uint8Array } | null>(null)
  const old = useRef<string[]>([])
  const look = useAgain<string>(
    key,
    every,
    async (stop) => {
      const answer = await calls.file("agents.screen" as never, input as never, stop)
      if (answer.got !== "file") return answer
      if (!PICTURES.has(answer.file.type)) return { got: "problem", problem: problem("protocol", "This is no picture") }
      const bytes = new Uint8Array(await answer.file.arrayBuffer())
      const was = held.current
      if (was && was.bytes.length === bytes.length && was.bytes.every((byte, i) => byte === bytes[i])) return { got: "data", data: was.url }
      const url = URL.createObjectURL(answer.file)
      const picture = new Image()
      picture.src = url
      const drawn = await picture.decode().then(() => true, () => false)
      if (stop.aborted || !drawn) {
        URL.revokeObjectURL(url)
        return { got: "problem", problem: problem("protocol", "The picture could not be shown") }
      }
      if (was) old.current.push(was.url)
      held.current = { url, bytes }
      return { got: "data", data: url }
    },
    Object.is,
  )
  // What is not on the page any more is given back.
  useEffect(() => {
    for (const url of old.current.splice(0)) if (url !== look.data) URL.revokeObjectURL(url)
  }, [look.data])
  useEffect(
    () => () => {
      for (const url of old.current.splice(0)) URL.revokeObjectURL(url)
      if (held.current) URL.revokeObjectURL(held.current.url)
      held.current = null
    },
    [key],
  )
  return look
}
