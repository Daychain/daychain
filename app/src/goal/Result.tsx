import { IconArrowRight } from "@tabler/icons-react"
import { useState } from "react"
import type { ScreenProps } from "../tabs"
import { useFactory } from "../here"
import { Button } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { StateMark } from "../ui/StateMark"
import { isBefore, Steps, Understood } from "../wish/Understood"
import { toTry } from "../try/open"
import { OpenIt } from "./OpenIt"
import { toTalk } from "./toTalk"
import { Asked } from "./Asked"
import { DoneMeans } from "./DoneMeans"
import { Held } from "./Held"
import { Next } from "./Next"
import { Noticed } from "./Noticed"
import { sayGoal } from "./now"
import { Pane } from "./Pane"
import { Large, Shot, type Shown } from "./Pictures"
import { Reading } from "./Reading"
import { By } from "./Who"
import { holdGoal } from "./hold"
import { useCanSay, useDoing, useGoalNow, type GoalNow } from "./use"
import { isOver } from "../states"
import { noIds, seenHow, type GoalPicture, type Seen } from "./words"

const MOST = 3

/** What came of a goal: how it looks, what was agreed and what of it is proven, and what comes next. */
export function Result({ project, arg: goal }: ScreenProps) {
  const now = useGoalNow(project, goal)
  return (
    <Pane keep={`${project}/goal-result/${goal}`}>
      <Reading got={now.goal} shape="result" what="This goal" works="The other goals of the project.">
        {(read) => <Whole project={project} read={read} now={now} />}
      </Reading>
    </Pane>
  )
}

/** Every picture of the last check with the point it belongs to. What holds comes first. */
function picturesOf(now: GoalNow, read: GoalPicture): (Shown & { good: boolean })[] {
  const all = now.points.flatMap((point) =>
    point.proof
      .filter((seen) => seen.kind === "screenshot")
      .map((seen) => ({
        seen,
        title: point.title,
        good: point.state === "done",
        says: (
          <>
            <p>{noIds(point.verdict?.observed ?? "", now.names)}</p>
            <By who={null} at={point.at}>
              {seenHow(read.contract!.assertions[point.n - 1]!.surface)}. {point.state === "done" ? "It holds." : point.verdict?.result === "fail" ? "It does not hold." : "Nobody could see whether it holds."}
            </By>
          </>
        ),
      })),
  )
  return [...all.filter((each) => each.good), ...all.filter((each) => !each.good)]
}

function Whole({ project, read, now }: { project: string; read: GoalPicture; now: GoalNow }) {
  const factory = useFactory()
  const [large, setLarge] = useState<number | null>(null)
  const { goal, tasks, questions } = read
  const pictures = picturesOf(now, read)
  // Two points can have the same picture, which would stand here twice.
  const each = pictures.filter(({ seen }, i) => pictures.findIndex((one) => one.seen.sha256 === seen.sha256) === i)
  const good = each.filter((picture) => picture.good)
  const hero = (good.length ? good : each).slice(0, MOST)
  const show = (seen: Seen) => setLarge(pictures.findIndex((each) => each.seen.id === seen.id))
  const over = goal.state === "canceled"
  const canSay = useCanSay(project)
  const canResume = useDoing("goals.resume", project)

  // Before the first piece of work there is nothing to show. There is a list to agree with, or somebody who writes it.
  if (isBefore(goal))
    return (
      <>
        <Held project={project} />
        <Understood project={project} picture={read} />
        <Steps />
        <Asked project={project} goal={goal} open={canSay} />
      </>
    )
  return (
    <>
      <div className="goal-hero" data-count={hero.length}>
        {hero.length ? (
          <div className="goal-shots" role="group" aria-label="What it looks like">
            {hero.map(({ seen, title }) => (
              <Shot key={seen.id} project={project} seen={seen} alt={title} says={hero.length > 1 ? title : undefined} onOpen={() => show(seen)} />
            ))}
          </div>
        ) : null}
        <div className="goal-hero-words">
          <p>{sayGoal({ goal, points: now.points, known: now.known, tasks, agents: now.agents, names: now.names })}</p>
          {isOver(goal) ? null : <Held project={project} />}
          {goal.state === "paused" && canResume.drawn ? (
            <div className="buttons">
              <Button busy={canResume.busy} off={canResume.off} onPress={() => void holdGoal(factory, project, goal.id, false)}>
                Go on
              </Button>
            </div>
          ) : null}
          {!over && (hero.length || isOver(goal)) ? (
            <div className="buttons">
              <Button kind="main" onPress={() => toTry(factory, project, goal.id)}>
                Try it
              </Button>
              {canSay ? <Button onPress={() => (hero.length ? toTry(factory, project, goal.id, "pictures") : toTalk(factory, project, goal.id))}>Something is not right</Button> : null}
            </div>
          ) : null}
        </div>
      </div>
      {questions.filter(({ answered }) => !answered).map((question) => (
        <button key={question.id} type="button" className="goal-leads" onClick={() => toTalk(factory, project, goal.id)}>
          <StateMark of="waiting" />
          <span>{question.title}</span>
          <Icon of={IconArrowRight} size={14} />
        </button>
      ))}
      <DoneMeans project={project} read={read} now={now} onPicture={show} />
      {isOver(goal) && !over ? <OpenIt project={project} /> : null}
      <Next read={read} agents={now.agents} />
      <Noticed project={project} read={read} names={now.names} />
      <Asked project={project} goal={goal} open={!over && canSay} />
      <Large project={project} of={pictures} at={large} onTurn={setLarge} onClose={() => setLarge(null)} />
    </>
  )
}
