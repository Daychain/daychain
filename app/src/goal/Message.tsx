import { IconArrowRight, IconGitPullRequest } from "@tabler/icons-react"
import type { ReactNode } from "react"
import type { Id } from "@protocol"
import { Proposal } from "../ask/Proposal"
import { useFactory } from "../here"
import { useOpen } from "../place"
import { goGoal } from "../rooms"
import { Button } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { Markdown } from "../ui/Markdown"
import { PointMarks } from "../ui/Points"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { provenOf } from "../words"
import { Shot } from "./Pictures"
import { Face } from "./Who"
import { standsChange } from "./made"
import { pointsOf, provenIn } from "./points"
import type { Said } from "./said"
import type { GoalNow } from "./use"
import { forOwner, noIds, type Agent, type Check, type GoalPicture, type Names } from "./words"

/** Something in a talk that leads to a page: a change, a list, what came of a check. */
export function Card({ lead, title, says, onOpen }: { lead: ReactNode; title: string; says?: ReactNode; onOpen: () => void }) {
  return (
    <button type="button" className="goal-leads" onClick={onOpen}>
      {lead}
      <span>
        <b>{title}</b>
        {says ? <span>{says}</span> : null}
      </span>
      <Icon of={IconArrowRight} size={14} />
    </button>
  )
}

const NONE = () => false
const NO_NAMES: Names = new Map()

type Props = {
  said: Extract<Said, { is: "said" }>
  project: Id
  agents: readonly Agent[]
  /** What stands behind the ids of this goal. Without it a code is still not shown. */
  names?: Names
  onTask?: (id: Id) => void
}

/** What one person or colleague said. The words are only ever words, whoever wrote them. */
export function Message({ said, project, agents, names = NO_NAMES, onTask }: Props) {
  const open = useOpen()
  const { who, at, task, to, change, chat } = said
  // A person's own words stand as they were written. A colleague's lose what only the record calls things.
  const parts = who.kind === "person" || chat ? { says: said.text, more: "" } : forOwner(said.text)
  const text = who.kind === "person" ? parts.says : noIds(parts.says, names)
  // Its eyes are open while it works, now and not when it said this.
  const state = chat ? (chat.state === "streaming" ? "working" : "idle") : agents.find((agent) => agent.id === who.id)?.state
  return (
    <article className="talk-said">
      <Face who={who} size="l" state={state} />
      <div className="talk-words">
        <header>
          <b>{who.name}</b>
          <When at={at} />
          {to ? <span>to {to}</span> : null}
          {task && onTask ? (
            <button type="button" className="talk-task" title={`Open “${task.title}”`} onClick={() => onTask(task.id)}>
              {task.title}
            </button>
          ) : null}
        </header>
        {chat && who.kind !== "person" ? (
          <div className="talk-text">
            {text ? <Markdown text={text} hasTask={NONE} /> : null}
            {chat.state === "streaming" ? <p className="goal-quiet">{text ? "Still writes" : "Thinks about it"}</p> : null}
            {chat.state === "stopped" ? <p className="goal-quiet">This answer was stopped.</p> : null}
            {chat.state === "failed" ? <p className="goal-outcome" role="alert">The answer did not come. Ask again in a moment.</p> : null}
          </div>
        ) : (
          <p className="talk-text talk-plain">{text}</p>
        )}
        {parts.more ? (
          <Fold name="Details for the team">
            <p className="talk-text talk-plain">{noIds(parts.more, names)}</p>
          </Fold>
        ) : null}
        {chat?.proposals.map((proposal) => <Proposal key={proposal.id} of={proposal} inTalk />)}
        {change ? <Card lead={<Icon of={IconGitPullRequest} />} title={change.title} says={`${standsChange(change).says}.`} onOpen={() => open(`review:${change.id}`, { ws: project, beside: true })} /> : null}
      </div>
    </article>
  )
}

/** What came of trying every point, once. The last one shows the pictures and marks of now. */
export function Tried({ project, check, last, read, now }: { project: Id; check: Check; last: boolean; read: GoalPicture; now: GoalNow }) {
  const factory = useFactory()
  const points = last ? now.points : pointsOf({ ...read, validation: check, plan: now.steps, proof: null })
  const go = () => goGoal(factory, project, read.goal.id)
  if (check.ended === null) return <Card lead={<StateMark of="working" />} title="Every point is being tried" says="The way a customer would do it." onOpen={go} />
  const wrong = check.verdicts.filter((each) => each.result === "fail")
  // Some verdicts are taken over from an earlier run, and some points nobody could try. Neither is "every point".
  const fresh = check.verdicts.filter((each) => each.fresh !== false).length
  const unseen = check.verdicts.filter((each) => each.result === "unproven").length
  const some = (n: number, what: string): string => `${n === 1 ? "One point" : `${n} points`} ${what}`
  const title = wrong.length
    ? some(wrong.length, wrong.length === 1 ? "does not hold" : "do not hold")
    : fresh < check.verdicts.length
      ? some(fresh, fresh === 1 ? "was tried again" : "were tried again")
      : unseen
        ? some(unseen, "could not be tried")
        : "Every point was tried"
  if (!last)
    return <Card lead={<StateMark of={wrong.length ? "wrong" : "read"} />} title={title} says={wrong.length ? points.filter((point) => wrong.some((each) => each.assertion === point.id)).map((point) => point.title).join(". ") : (check.says ?? "What was seen then is on the record.")} onOpen={go} />
  const picture = points.flatMap((point) => point.proof).find((seen) => seen.kind === "screenshot")
  return (
    <div className="goal-tried">
      {picture ? (
        <div className="goal-tried-picture">
          <Shot project={project} seen={picture} alt={picture.note} onOpen={go} />
        </div>
      ) : null}
      <div className="goal-tried-words">
        <b>{title}</b>
        {now.known ? <PointMarks states={points.map((point) => point.state)} /> : null}
        <span>
          {now.known ? `${provenOf(provenIn(points), points.length)}, ` : null}
          <When at={check.ended} withTime />
        </span>
      </div>
      <Button onPress={go}>Open</Button>
    </div>
  )
}
