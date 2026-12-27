import type { Id } from "@protocol"
import { useRead } from "../calls"
import { useTabName } from "../place"
import type { ScreenProps } from "../tabs"
import { Fold, Facts, type Fact } from "../ui/Facts"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark, StateWord } from "../ui/StateMark"
import { When } from "../ui/When"
import { WORDS } from "../words"
import { AsksAbout } from "./Asks"
import { ChangeRow } from "./ChangeRow"
import { GoalLink } from "./GoalLink"
import { Held } from "./Held"
import { Pane } from "./Pane"
import { Reading } from "./Reading"
import { Tell } from "./Tell"
import { Face } from "./Who"
import { TaskMenu } from "./acts"
import { once } from "./said"
import { atIt } from "./steps"
import { useGoalNow, useTeam, type GoalNow } from "./use"
import { namesOf, standsTask, tidy, toldOf, tried, type Agent } from "./words"

/** One piece of the plan: what it is for, when it is right, who did what for it, and what was said. */
export function Task({ project, arg: id }: ScreenProps) {
  const read = useRead("tasks.get", { project, task: id })
  const agents = useTeam(project)
  const now = useGoalNow(project, read.data?.task.goal ?? null)
  const busy = read.data ? atIt(read.data.task, agents) : undefined
  useTabName(read.data?.task.title)
  return (
    <Pane keep={`${project}/goal-task/${id}`} foot={busy?.attempt != null ? <Tell project={project} to={busy} attempt={busy.attempt} keep={`${project}/goal-task/${id}`} /> : undefined}>
      <Reading got={read} shape="page" what="This task" works="The rest of the goal.">
        {(all) => <Whole project={project} read={all} agents={agents} busy={busy} now={now} />}
      </Reading>
    </Pane>
  )
}

type Read = NonNullable<ReturnType<typeof useRead<"tasks.get">>["data"]>

function Whole({ project, read, agents, busy, now }: { project: Id; read: Read; agents: readonly Agent[]; busy: Agent | undefined; now: GoalNow }) {
  const { task, spec, attempts, findings, change } = read
  const goal = now.goal.data
  const names = goal ? now.names : namesOf({ contract: null, tasks: [task] })
  const stands = standsTask(task, names, busy?.name ?? null, goal?.goal.state === "running")
  const mine = now.points.filter((point) => spec.fulfils?.includes(point.id))
  const faults = findings.filter((each) => each.state === "open")
  return (
    <>
      <PageHead
        title={task.title}
        says={
          <span className="goal-stands">
            <StateWord of={stands.state} />
            {stands.state === "waiting" ? null : <span>{stands.says}</span>}
            {goal ? <GoalLink project={project} goal={goal.goal} /> : null}
          </span>
        }
        act={<TaskMenu project={project} task={task} busy={busy} steps={now.steps} tasks={goal?.tasks ?? [task]} points={now.points} here />}
      />
      {task.status === "done" || task.status === "canceled" ? null : <Held project={project} />}
      {task.waiting ? <AsksAbout project={project} kind="task" id={task.id} /> : null}
      {/* A repair repeats what was found, which stands below. */}
      {spec.goal && !(spec.kind === "fix" && faults.length) ? <p className="goal-lead">{tidy(spec.goal, names)}</p> : null}
      {spec.accept.length ? (
        <Section title="It is right when">
          <ul className="goal-bullets">
            {spec.accept.map((line, i) => (
              <li key={i}>{tidy(line, names)}</li>
            ))}
          </ul>
        </Section>
      ) : null}
      {mine.length ? (
        <Section title={mine.length > 1 ? "The points it is for" : "The point it is for"}>
          <RowList label="Points">
            {mine.map((point) => (
              <Row key={point.id} lead={<StateMark of={point.state} />} title={point.title} says={point.how} />
            ))}
          </RowList>
        </Section>
      ) : null}
      {faults.length ? (
        <Section title="What was found">
          <RowList label="What was found">
            {faults.map((each) => (
              <Row key={each.id} lead={<StateMark of="wrong" />} title={tidy(each.what, names)} says={tidy(each.example, names)} />
            ))}
          </RowList>
        </Section>
      ) : null}
      {change && change.files.length ? (
        <Section title={WORDS.change.one}>
          <RowList label={WORDS.change.one}>
            <ChangeRow project={project} change={change} />
          </RowList>
        </Section>
      ) : null}
      <Happened attempts={attempts} agents={agents} />
      <Words read={read} agents={agents} />
      <Fold>
        <Facts of={factsOf(read)} />
      </Fold>
    </>
  )
}

/** Every try at it, the first at the top, with what whoever did it said about it. */
function Happened({ attempts, agents }: { attempts: Read["attempts"]; agents: readonly Agent[] }) {
  if (!attempts.length) return null
  return (
    <Section title="Who did what">
      <RowList label="Who did what">
        {[...attempts]
          .sort((a, b) => a.id - b.id)
          .map((each) => {
            const agent = agents.find((one) => one.id === each.agent)
            const name = agent?.name ?? each.agent
            return <Row key={each.id} lead={<Face who={{ kind: "agent", id: each.agent, name }} size="m" state={agent?.state} />} title={`${name} ${tried(each)}`} says={toldOf(each) || undefined} end={<When at={each.ended ?? each.started} withTime />} />
          })}
      </RowList>
    </Section>
  )
}

/** What was said about it, without what stands with a try already. */
function Words({ read, agents }: { read: Read; agents: readonly Agent[] }) {
  const told = new Set(read.attempts.map((each) => each.detail).filter(Boolean))
  const said = once(read.messages).filter((each) => !told.has(each.body)).sort((a, b) => a.at - b.at)
  if (!said.length) return null
  return (
    <Section title="What was said">
      <RowList label="What was said">
        {said.map((each) => (
          <Row key={each.id} lead={<Face who={each.from} size="m" state={agents.find((agent) => agent.id === each.from.id)?.state} />} title={each.from.name} says={each.body} end={<When at={each.at} withTime />} />
        ))}
      </RowList>
    </Section>
  )
}

function factsOf({ task, spec, attempts }: Read): Fact[] {
  const facts: Fact[] = [
    ["Number", task.id],
    ["May change", spec.paths.join(", ") || "Nothing"],
  ]
  if (spec.testPaths?.length) facts.push(["Its tests", spec.testPaths.join(", ")])
  if (spec.check) facts.push(["Check", spec.check])
  facts.push(["Tries", String(attempts.length)])
  return facts
}
