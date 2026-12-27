// Changing the factory. Every change is looked at first: the factory works it out on its own files as they are, says in
// sentences what would be different, and writes nothing. Then a person takes exactly that, or leaves it. If the files changed
// in between, it is refused and looked at again.

import { useCallback, useEffect, useRef, useState } from "react"
import type { Input, Name } from "../../../api/operations"
import { useName } from "../ask/name"
import { useCalls, wordsOf, type ChangeName, type Said } from "../calls"
import { useDo } from "../connect/use"
import { tryOut, type Trial } from "../every/trial"
import { useFactory } from "../here"
import { useAround } from "../settings/around"

/** The files of the factory are one thing. What one change does shows in all of these. */
const ALL = ["parts", "settings", "routing", "rules", "history"] as const
/** Reads again all that the page has from the files of the factory. `but`: what has just been read. */
export function useFresh(): (but?: (typeof ALL)[number]) => void {
  const { reads } = useCalls()
  return useCallback((but) => ALL.forEach((noun) => noun === but || reads.changed(`${noun}.change` as ChangeName, {})), [reads])
}
/** The settings change in a way of their own. Of what was done after somebody's yes no event tells, so it is read again here. */
export function useSettled({ ask }: { ask: unknown }): void {
  const fresh = useFresh()
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current && !ask) fresh()
    asked.current = !!ask
  }, [ask, fresh])
}
/** A setting was changed by a row that only knows about settings. Then everything beside it is read again. */
export function useFollow(): void {
  const { told } = useAround()
  const fresh = useFresh()
  const last = useRef(told)
  useEffect(() => {
    const before = last.current
    last.current = told
    if (before.size && told.size && before !== told) fresh("settings")
  }, [told, fresh])
}

export type Shape<N extends Name> = {
  /** Whether it can be done here at all, and why not at this moment. */
  drawn: boolean
  off: string | undefined
  is: "idle" | "looking" | "shown"
  trial: Trial | null
  input: Input<N> | null
  /** Why it is not possible, or was not done. */
  why: Said | null
  busy: boolean
  now: ReturnType<typeof useDo<N>>["now"]
  look: (input: Input<N>, version?: string | null) => Promise<Trial | null>
  drop: () => void
  /** Does what was shown. True once it is done. */
  go: (says: string) => Promise<boolean>
}

export function useShape<N extends Name>(name: N): Shape<N> {
  const factory = useFactory()
  const called = useName()
  const { project } = useAround()
  const doing = useDo(name, project?.id)
  const fresh = useFresh()
  const [looking, setLooking] = useState(false)
  const [shown, setShown] = useState<{ input: Input<N>; version: string | null; trial: Trial } | null>(null)
  const [why, setWhy] = useState<Said | null>(null)
  /** The latest question. An answer to one before it says nothing any more. */
  const turn = useRef(0)
  const { send, again } = doing as typeof doing & { again?: () => void }

  const drop = useCallback(() => {
    turn.current += 1
    setLooking(false)
    setShown(null)
    setWhy(null)
    again?.()
  }, [again])

  const look = async (input: Input<N>, version: string | null = null): Promise<Trial | null> => {
    drop()
    const mine = turn.current
    setLooking(true)
    const answer = await tryOut(factory, name as unknown as ChangeName, input as Record<string, unknown>, version)
    if (mine !== turn.current) return null
    setLooking(false)
    if ("why" in answer) return (setWhy(wordsOf({ ...answer.why, change: true }, called)), null)
    const { trial } = answer
    if (!trial.possible) return (setWhy(trial.problem ? wordsOf(trial.problem, called) : { what: trial.would.join(" ") || "Nothing would be different.", now: "Nothing was changed." }), null)
    setShown({ input, version, trial })
    return trial
  }
  const go = async (says: string): Promise<boolean> => {
    if (!shown || doing.busy) return false
    const end = await send(shown.input, { says, ...(shown.version ? { if: shown.version } : {}) })
    if (end.is !== "done") return false
    setShown(null)
    fresh()
    return true
  }
  return { drawn: doing.drawn, off: doing.off, is: looking ? "looking" : shown ? "shown" : "idle", trial: shown?.trial ?? null, input: shown?.input ?? null, why: why ?? doing.why, busy: doing.busy, now: doing.now, look, drop, go }
}
