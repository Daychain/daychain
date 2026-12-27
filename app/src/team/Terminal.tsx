import { useMemo } from "react"
import type { Id } from "@protocol"
import { NotRead } from "../goal/Reading"
import { useStick } from "../stick"
import { Loading } from "../ui/Loading"
import { StateMark } from "../ui/StateMark"
import { rowsOf } from "./ansi"
import { Late } from "./Late"
import { useLook } from "./look"
import { shown } from "./plain"

const LINES = 400
const EVERY_MS = 1_000

type Props = { project: Id; attempt: number; who: string; keep: string }

/** The last lines of a colleague's terminal, read again every second. Nobody can write in it here. */
export function Terminal({ project, attempt, who, keep }: Props) {
  const look = useLook("agents.terminal", { project, attempt, lines: LINES }, EVERY_MS)
  const text = look.data?.lines ?? ""
  const rows = useMemo(() => rowsOf(text.replace(/\n+$/, "")), [text])
  const running = look.data?.running ? shown(look.data.running) : null
  // The same lines are the same place, and a new last line leads on to the end for whoever is there.
  const { ref } = useStick<HTMLDivElement>(`${keep}/terminal`, { first: null, last: text.slice(-80) }, look.data)
  if (look.is === "loading") return <Loading shape="list" what="The terminal" />
  if (look.is === "failed") return <NotRead why={look.why!} what="The terminal" works="The story of the work, and the work itself." inside />
  if (look.is === "none") return <p className="mate-none">{who} has no terminal open now.</p>
  if (!text.trim() && !running) return <p className="mate-none">Nothing was run yet.</p>
  return (
    <div className="mate-terminal" ref={ref} tabIndex={0} role="region" aria-label={`The terminal of ${who}`}>
      {look.is === "late" ? <Late at={look.at} /> : null}
      <pre>
        {rows.map((row, i) => (
          <span key={i}>
            {row.map(({ text: piece, tone }, j) =>
              tone ? (
                <span key={j} data-tone={tone}>
                  {piece}
                </span>
              ) : (
                piece
              ),
            )}
            {"\n"}
          </span>
        ))}
      </pre>
      {running ? (
        <p className="mate-running">
          <StateMark of="working" quiet />
          <span>
            Runs now: <code>{running}</code>
          </span>
        </p>
      ) : null}
    </div>
  )
}
