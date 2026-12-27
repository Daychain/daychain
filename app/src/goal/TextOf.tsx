import { useEffect, useState } from "react"
import type { Id } from "@protocol"
import { useCalls, type Problem } from "../calls"
import { problem } from "../calls/line"
import { Loading } from "../ui/Loading"
import { NotRead } from "./Reading"
import type { Seen } from "./words"

/** So much is shown. A command can print a whole book. */
const MOST = 100_000
const AWAY = problem("away", "The factory does not answer")

/** What a check wrote down, as plain text. It comes from a program that nobody trusts, so it is never more than text. */
export function TextOf({ project, seen }: { project: Id; seen: Pick<Seen, "run" | "id"> }) {
  const calls = useCalls()
  const { run, id } = seen
  const [end, setEnd] = useState<{ id: string; text: string } | { id: string; why: Problem } | null>(null)
  useEffect(() => {
    const stop = new AbortController()
    void calls.file("proof.get", { project, run, proof: id }, stop.signal).then(async (answer) => {
      const next = answer.got === "file" ? { id, text: await answer.file.text() } : { id, why: answer.got === "problem" ? answer.problem : AWAY }
      if (!stop.signal.aborted) setEnd(next)
    })
    return () => stop.abort()
  }, [calls, project, run, id])
  if (!end || end.id !== id) return <Loading shape="list" what="What was kept" />
  if ("why" in end) return <NotRead why={end.why} what="What was kept" works="Everything else of this goal." inside />
  return (
    <>
      <pre className="goal-proof-text">{end.text.slice(0, MOST) || "It is empty."}</pre>
      {end.text.length > MOST ? <p className="goal-quiet">This is the beginning. The rest is not shown.</p> : null}
    </>
  )
}
