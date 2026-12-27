import { useMemo } from "react"
import type { Id } from "@protocol"
import { useOpen } from "../place"
import { Button } from "../ui/Button"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Points } from "../ui/Points"
import { provenOf, WORDS } from "../words"
import { NotRead, Outcome } from "./Reading"
import { Proof } from "./Proof"
import type { Actor } from "./Who"
import { atIt } from "./steps"
import { provenIn, type PointNow } from "./points"
import { useDoing, type GoalNow } from "./use"
import { standsTask, type GoalPicture, type Seen } from "./words"

type Props = { project: Id; read: GoalPicture; now: GoalNow; onPicture: (seen: Seen) => void }

/** What was agreed with, point by point, and for each point what was seen. */
export function DoneMeans({ project, read, now, onPicture }: Props) {
  const { goal, contract, validation, findings } = read
  const { points, proof } = now
  const run = useDoing("validations.run", project)
  // What does not hold is open from the beginning: that is what somebody comes for.
  const wrong = useMemo(() => points.filter((point) => point.verdict?.result === "fail").map((point) => point.id), [points])
  if (!contract) return null
  const inside = (id: string) => {
    const point = points.find((each) => each.id === id)!
    if (!point.verdict || !validation) return <Making project={project} point={point} now={now} />
    const finding = findings.find((each) => each.assertion === id)
    return (
      <>
        <Proof project={project} point={point} surface={contract.assertions[point.n - 1]!.surface} check={validation} agents={now.agents} by={finding ? (finding.by as Actor) : null} onPicture={onPicture} />
        {point.verdict.result === "pass" ? null : <Repairs project={project} point={point} now={now} />}
      </>
    )
  }
  return (
    <Section
      title={WORDS.doneMeans.one}
      says={points.length && now.known ? provenOf(provenIn(points), points.length) : undefined}
      act={
        goal.state === "done" && run.drawn ? (
          <Button onPress={() => void run.send({ project, goal: goal.id }, { says: "your wish to try it again" })} busy={run.busy} off={run.off} tip="Somebody tries every point once more, in the product as it is now.">
            Try every point again
          </Button>
        ) : undefined
      }
    >
      {proof?.is === "failed" ? <NotRead why={proof.why} what="The proof of this goal" works="The talk and the plan." until="Until then no point is shown as proven." inside /> : null}
      <Outcome of={run.now} says="your wish to try it again" />
      {/* How a point stands is not known before what was seen is here, and a guess would change under the eyes. */}
      {proof?.is === "loading" ? <Loading shape="list" what="What was seen" /> : <Points key={wrong.join()} label={WORDS.doneMeans.one} points={points} open={wrong} proof={(point) => inside(point.id)} />}
    </Section>
  )
}

/** A point that nobody tried yet: what will be seen, and who is at it. */
function Making({ project, point, now }: { project: Id; point: PointNow; now: GoalNow }) {
  return (
    <div className="goal-proof-words">
      <p>{point.behaviour}</p>
      {point.tasks.length ? <Tasks project={project} of={point.tasks} now={now} /> : <p className="goal-quiet">Nobody has begun with it.</p>}
    </div>
  )
}

/** What is done about a point that does not hold. */
function Repairs({ project, point, now }: { project: Id; point: PointNow; now: GoalNow }) {
  const after = point.tasks.filter((task) => task.updated > (point.at ?? 0))
  if (!after.length) return null
  return (
    <div className="goal-proof-repairs">
      <Tasks project={project} of={after} now={now} />
    </div>
  )
}

function Tasks({ project, of, now }: { project: Id; of: PointNow["tasks"]; now: GoalNow }) {
  const open = useOpen()
  return (
    <ul className="goal-lines">
      {of.map((task) => {
        const who = atIt(task, now.agents)?.name ?? null
        return (
          <li key={task.id}>
            <Button kind="link" onPress={() => open(`goal-task:${task.id}`, { ws: project, beside: true })}>
              {task.title}
            </Button>
            <span>{standsTask(task, now.names, who, true).says}.</span>
          </li>
        )
      })}
    </ul>
  )
}
