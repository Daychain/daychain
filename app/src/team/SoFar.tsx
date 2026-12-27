import type { Id } from "@protocol"
import type { Got, Output } from "../calls"
import { isGone, NotRead } from "../goal/Reading"
import { useOpen } from "../place"
import { Button } from "../ui/Button"
import { Loading } from "../ui/Loading"
import { Late } from "./Late"
import { shown } from "./plain"

type Read = Output<"changes.get">

/** What was made for this piece of work until now, as far as somebody handed it in. `null`: the work is about no piece. */
export function SoFar({ project, task, who, got }: { project: Id; task: Id | null; who: string; got: Got<Read> }) {
  const open = useOpen()
  if (task !== null && got.is === "loading") return <Loading shape="list" what="The change" />
  if (task !== null && got.is === "failed" && !isGone(got.why)) return <NotRead why={got.why} what="The change" works="The story of the work, and the work itself." inside />
  const files = got.data?.files ?? []
  // The factory only knows a change once it was handed in. That nothing is there does not mean that nothing was done.
  if (task === null || !files.length) return <p className="mate-none">{who} has handed nothing in yet. Lines that are new or gone show here as soon as that happens.</p>
  const read = () => open(`review:${task}`, { ws: project, beside: true })
  return (
    <div className="mate-so-far">
      {got.is === "old" ? <Late at={got.at} /> : null}
      <p>{files.length === 1 ? "One file has" : `${files.length} files have`} changed. This was handed in last.</p>
      <ul>
        {files.map((file) => (
          <li key={`${file.part}/${file.path}`}>
            <span title={shown(file.path)}>{shown(file.path)}</span>
            <span className="mate-count" data-tone="good">
              +{file.added}
            </span>
            <span className="mate-count" data-tone="bad">
              −{file.removed}
            </span>
          </li>
        ))}
      </ul>
      <Button onPress={read}>Read the lines</Button>
    </div>
  )
}
