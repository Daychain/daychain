import { useMemo, useState } from "react"
import type { Id } from "@protocol"
import { useFile, useList, useRead } from "../calls"
import type { Change } from "../goal/made"
import { Shot } from "../goal/Pictures"
import type { GoalPicture, Seen } from "../goal/words"
import { usePick } from "../remember"
import { Segments } from "../ui/Choices"
import { Section } from "../ui/Page"
import { When } from "../ui/When"
import type { TaskNow } from "./Head"
import { triesOf } from "./Tries"

type Pair = { point: string; title: string; before: Seen | null; after: Seen }

/** What was seen of a point before anybody worked on it, and what is seen now. */
export function pairsFor(points: readonly { id: string; title: string }[], seen: readonly Seen[], began: number, made: number): Pair[] {
  const shots = seen.filter((each) => each.kind === "screenshot").sort((a, b) => b.at - a.at)
  return points.flatMap(({ id, title }) => {
    const mine = shots.filter((each) => each.assertion === id)
    const after = mine.find((each) => each.at >= made)
    return after ? [{ point: id, title, after, before: mine.find((each) => each.at < began) ?? null }] : []
  })
}

type Way = "beside" | "over"
const isWay = (value: unknown): value is Way => value === "beside" || value === "over"

/** How a page looked before and how it looks now, for each point that this change makes true. */
export function Look({ project, change, goal, task }: { project: Id; change: Change; goal: GoalPicture; task: TaskNow }) {
  const plan = useRead("plans.get", { project, goal: goal.goal.id })
  const [proof] = useList("proof.list", { project, goal: goal.goal.id, limit: 200 })
  const [way, setWay] = usePick<Way>("review/look", "beside", isWay)
  const tries = useMemo(() => triesOf(task?.attempts ?? []), [task])
  const fulfils = plan.data?.tasks.find((each) => each.task === change.id)?.spec.fulfils
  const pairs = useMemo(() => {
    const points = (goal.contract?.assertions ?? []).filter((each) => fulfils?.includes(each.id))
    const first = tries[0]?.started ?? change.updated
    const last = tries.findLast((each) => each.outcome === "accepted")?.ended ?? change.updated
    return pairsFor(points, proof.data?.items ?? [], first, last)
  }, [goal.contract, fulfils, tries, change.updated, proof.data])
  // Whether there are pictures at all is said where the goal shows its proof. Here is only what there is.
  if (!pairs.length) return null
  const both = pairs.some((pair) => pair.before)
  return (
    <Section
      title="How it looks"
      act={
        both ? (
          <Segments
            label="How to compare the pictures"
            of={[
              { id: "beside", name: "Beside each other" },
              { id: "over", name: "One over the other" },
            ]}
            value={way}
            onChoose={setWay}
          />
        ) : undefined
      }
    >
      {pairs.map((pair) => (
        <Two key={pair.point} project={project} pair={pair} way={pair.before ? way : "beside"} />
      ))}
    </Section>
  )
}

function Two({ project, pair: { title, before, after }, way }: { project: Id; pair: Pair; way: Way }) {
  const same = before !== null && before.sha256 === after.sha256
  return (
    <div className="review-look">
      <h3>{title}</h3>
      {way === "over" && before && !same ? (
        <Over project={project} before={before} after={after} />
      ) : (
        <div className="review-look-two">
          {before ? (
            <Shot project={project} seen={before} alt={`${title}, before`} says={<>Before, <When at={before.at} withTime /></>} />
          ) : (
            <p className="review-quiet">There is no picture of this from before.</p>
          )}
          <Shot project={project} seen={after} alt={`${title}, now`} says={<>Now, <When at={after.at} withTime /></>} />
        </div>
      )}
      {same ? <p className="review-quiet">The two pictures are the same.</p> : null}
    </div>
  )
}

/** The new picture lies over the old one, and a slider moves the edge between them. */
function Over({ project, before, after }: { project: Id; before: Seen; after: Seen }) {
  const old = useFile("proof.get", { project, run: before.run, proof: before.id })
  const now = useFile("proof.get", { project, run: after.run, proof: after.id })
  const [at, setAt] = useState(50)
  if (old.why || now.why) return <p className="review-quiet">One of the two pictures could not be loaded.</p>
  return (
    <figure className="review-over">
      <div className="review-over-frame" aria-busy={!old.url || !now.url || undefined}>
        {old.url ? <img src={old.url} alt="Before" draggable={false} /> : null}
        {now.url ? <img src={now.url} alt="Now" draggable={false} style={{ clipPath: `inset(0 0 0 ${at}%)` }} /> : null}
        <span className="review-over-edge" style={{ left: `${at}%` }} />
        <input type="range" min={0} max={100} value={at} aria-label="How much of the picture from before shows" onChange={(event) => setAt(Number(event.target.value))} />
      </div>
      <figcaption>
        <span>Before, <When at={before.at} withTime /></span>
        <span>Now, <When at={after.at} withTime /></span>
      </figcaption>
    </figure>
  )
}
