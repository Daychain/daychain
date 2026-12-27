// What would happen, asked before it happens: the same call with the header Daychain-Try. Nothing is done, nothing is written
// down, and the answer is what the person sees before the button can be pressed.

import { useEffect, useState } from "react"
import { useCalls } from "../calls"
import { createLine, type ChangeName, type Problem } from "../calls/line"
import type { Factory } from "../factory"
import { useFactory } from "../here"
import type { Values } from "./things"

export type Trial = {
  /** What would happen, a sentence for each. */
  would: string[]
  possible: boolean
  /** False: the service could not look, and says so. */
  checked: boolean
  problem: Problem | null
  /** A person has to say yes once more before it counts. */
  asks: boolean
  costs: string | null
  files: { path: string; diff: string }[]
}
export type Tried = { is: "nothing" } | { is: "looking" } | { is: "there"; trial: Trial } | { is: "failed"; why: Problem }

const words = (value: unknown): value is string => typeof value === "string"
/** The answer comes from a program that may be newer or older than the app: what is not there counts as not said. */
export function trialOf(data: unknown): Trial | null {
  if (typeof data !== "object" || data === null || !Array.isArray((data as Trial).would) || typeof (data as Trial).possible !== "boolean") return null
  const it = data as Partial<Trial>
  return {
    would: it.would!.filter(words),
    possible: it.possible!,
    checked: it.checked !== false,
    problem: it.problem ?? null,
    asks: it.asks === true,
    costs: words(it.costs) && it.costs ? it.costs : null,
    files: Array.isArray(it.files) ? it.files.filter((each) => words(each?.path)).map((each) => ({ path: each.path, diff: words(each.diff) ? each.diff : "" })) : [],
  }
}

/** Asks once what would happen. The header is all that tells it from the real call, so it is put on here and nowhere else. */
export async function tryOut(factory: Factory, name: ChangeName, input: Values, version: string | null, stop?: AbortSignal): Promise<{ trial: Trial } | { why: Problem }> {
  const line = createLine((path, init) => factory.door(path, { ...init, headers: { ...init?.headers, "Daychain-Try": "1" } }), () => factory.login.get().token)
  const answer = await line.ask(name, input as never, { ...(version ? { if: version } : {}), stop })
  if (answer.got === "data") {
    const trial = trialOf(answer.data)
    return trial ? { trial } : { why: { code: "protocol", title: "An answer that is none", detail: "The factory did not say what would happen.", next: "", retry: null, request: "" } }
  }
  if (answer.got === "problem") return { why: answer.problem }
  return { why: { code: "away", title: "It does not answer", detail: "", next: "", retry: null, request: "" } }
}

/** How long nobody has to type before it is asked. */
const STILL_MS = 350

/** What would happen with exactly this input. Null: the form is not filled in yet, and nothing is asked. */
export function useTrial(name: ChangeName | null, input: Values | null, version: string | null): Tried {
  const factory = useFactory()
  const away = useCalls().status.get().is === "away"
  const key = name && input ? JSON.stringify([name, input, version, away]) : null
  const [state, setState] = useState<{ key: string | null; tried: Tried }>({ key: null, tried: { is: "nothing" } })
  useEffect(() => {
    if (!key || !name || !input) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      void tryOut(factory, name, input, version, stop.signal).then((answer) => {
        if (!stop.signal.aborted) setState({ key, tried: "trial" in answer ? { is: "there", trial: answer.trial } : { is: "failed", why: answer.why } })
      })
    }, STILL_MS)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
    // The key says everything about the input.
  }, [key, factory])
  if (!key) return { is: "nothing" }
  return state.key === key ? state.tried : { is: "looking" }
}
