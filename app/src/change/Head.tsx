import type { Id } from "@protocol"
import { AsksAbout } from "../goal/Asks"
import { GoalLink } from "../goal/GoalLink"
import { checksOf, standsChange, wordsOfMaker, type Change } from "../goal/made"
import { By } from "../goal/Who"
import { namesOf, noIds, tidy, type GoalPicture, type Names } from "../goal/words"
import type { useRead } from "../calls"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"

export type TaskNow = ReturnType<typeof useRead<"tasks.get">>["data"]

/** What a change is, in words: what it does, who made it and for what, and who looked at it. It always stands first. */
export function Head({ project, change, task, goal }: { project: Id; change: Change; task: TaskNow; goal: GoalPicture | null }) {
  const names = namesOf({ contract: goal?.contract ?? null, tasks: goal?.tasks ?? (task ? [task.task] : []) })
  // What the maker says for whoever uses the product stands first. Without it, what was made or what was asked for.
  const done = change.summary ? [] : (task?.handoffs.find((each) => each.done.length)?.done ?? [])
  const words = change.summary || (done.length ? "" : wordsOfMaker(task?.attempts ?? []) || (task?.spec.goal ?? ""))
  // Who reads it now or read it stands below in a line of its own.
  const read = change.state === "in_review" && !(change.files.length && change.files.every((file) => file.part === "tests"))
  const says = read ? "" : standsChange(change).says
  return (
    <header className="review-head">
      <h1>{change.title}</h1>
      {/* The goal comes last: a long title takes lines of its own, and nothing hangs after it. */}
      <By who={change.by} at={change.updated} joins={goal && !says ? "," : "."}>
        {goal && says ? `${says}, ` : says}
        {goal ? <GoalLink project={project} goal={goal.goal} /> : null}
      </By>
      {change.state === "waits-for-yes" ? <AsksAbout project={project} kind="change" id={change.id} /> : null}
      {words ? <p className="review-lead">{tidy(words, names)}</p> : null}
      {done.length ? <Bullets of={done.map((line) => noIds(line, names))} /> : null}
      <Looked change={change} task={task} names={names} />
    </header>
  )
}

export const Bullets = ({ of }: { of: readonly string[] }) => (
  <ul className="review-bullets">
    {of.map((line, i) => (
      <li key={i}>{line}</li>
    ))}
  </ul>
)

/** Who looked at it before it counts: the checks that run by themselves, then colleagues who read it. */
function Looked({ change, task, names }: { change: Change; task: TaskNow; names: Names }) {
  // The factory's own run on exactly these lines decides. Without it: what the maker ran at the end.
  const own = change.check
  const checks = own ? null : checksOf(task?.handoffs ?? [])
  const waits = change.state === "in_review" || change.state === "waits-for-yes"
  return (
    <RowList label="Who looked at it">
      {own ? (
        <Row lead={<StateMark of={own.passed ? "done" : change.state === "refused" ? "wrong" : "todo"} />} title={own.passed ? "Its check passed" : "Its check has not passed"} says={`“${own.name}”, run by the factory itself on these lines`} />
      ) : null}
      {checks ? (
        <Row
          lead={<StateMark of={checks.bad ? "wrong" : "done"} />}
          title={checks.bad ? "Its checks did not all pass" : "Its checks passed"}
          says={checks.ran === 1 ? "One check, run by the factory itself" : `${checks.ran} checks, run by the factory itself`}
        />
      ) : null}
      {change.judges.map(({ who, verdict, words }, i) => (
        <Row
          key={i}
          lead={<StateMark of={verdict === "accepted" ? "done" : verdict === "rejected" ? "wrong" : "working"} />}
          title={verdict === "running" ? `${who.name} reads it now` : verdict === "accepted" ? `${who.name} read it` : `${who.name} sent it back`}
          says={words ? noIds(words, names) : undefined}
        />
      ))}
      {change.judges.length || !waits ? null : <Row lead={<StateMark of="todo" />} title="Somebody else reads it" says="After its checks, and before it goes into the project" />}
    </RowList>
  )
}
