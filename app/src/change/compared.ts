// The lines that are others between two tries of a task. Many of them come in parts, and the rest is read when somebody
// asks for it.

import { useCallback, useState } from "react"
import type { Id } from "@protocol"
import type { Input, Output } from "../../../api/operations"
import { useCalls, type Got, type Problem, type ReadName } from "../calls"
import { AWAY } from "../calls/read"
import { useReadSoon } from "./soon"
import type { Two } from "./Tries"

type Answer = Output<"attempts.compare">
type Rest = { of: string; text: string; next: string | null; reading: boolean; why: Problem | null }

export type Compared = {
  got: Got<Answer>
  /** All that was read until now. */
  text: string
  /** Null: that is all of it. */
  readOn: (() => void) | null
  reading: boolean
  /** Why it could not be read on. What was read stays. */
  why: Problem | null
}

/** Null: this factory cannot do it. */
export function useCompared(project: Id, two: Two | null): Compared | null {
  const calls = useCalls()
  const input: Input<"attempts.compare"> | null = two && { project, one: two.one, other: two.other }
  const got = useReadSoon("attempts.compare", input, project)
  const [kept, setKept] = useState<Rest | null>(null)
  const of = two ? `${project}/${two.one}/${two.other}` : ""
  const rest = kept?.of === of ? kept : null
  const first = got?.data?.diff
  const next = rest ? rest.next : (first?.next ?? null)
  const readOn = useCallback(async () => {
    if (!input || !next) return
    const now: Rest = { of, text: rest?.text ?? "", next, reading: true, why: null }
    setKept(now)
    const answer = await calls.ask("attempts.compare" as ReadName, { ...input, after: next } as never)
    const more = answer.got === "data" ? (answer.data as unknown as Answer).diff : null
    // Two others can be on the screen by now.
    setKept((was) => (was?.of !== of ? was : more ? { of, text: now.text + more.text, next: more.next, reading: false, why: null } : { ...now, reading: false, why: answer.got === "problem" ? answer.problem : AWAY }))
  }, [calls, of, next, rest?.text])
  if (!got) return null
  return { got, text: (first?.text ?? "") + (rest?.text ?? ""), readOn: next ? () => void readOn() : null, reading: rest?.reading ?? false, why: rest?.why ?? null }
}
