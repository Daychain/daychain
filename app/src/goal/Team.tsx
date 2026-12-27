import type { Id } from "@protocol"
import { useFactory } from "../here"
import { thingMark } from "../actions"
import { useOpen } from "../place"
import type { ScreenProps } from "../tabs"
import { ColleagueMenu } from "../team/ColleagueMenu"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { AgentFace } from "../ui/Faces"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { toTalk } from "./toTalk"
import { Pane } from "./Pane"
import { Reading } from "./Reading"
import { teamOf } from "./steps"
import { useCanSay, useGoalNow } from "./use"
import { isOver } from "../states"
import { doing, workOf, type Agent, type Names, type Task } from "./words"

/** Who works on a goal, and what each does now. Everybody of the factory stands on the page of the team. */
export function Team({ project, arg: goal }: ScreenProps) {
  const factory = useFactory()
  const now = useGoalNow(project, goal)
  const canSay = useCanSay(project)
  return (
    <Pane keep={`${project}/goal-team/${goal}`}>
      <Reading got={now.goal} shape="list" what="The team" works="The result and the talk.">
        {(read) => {
          const team = teamOf(read.tasks, now.agents)
          if (!team.length) return <Empty title="Nobody works on this yet">{read.goal.state === "planned" ? "When the list of points is agreed, the factory chooses who fits." : "The factory chooses who fits when there is something to do."}</Empty>
          const open = !isOver(read.goal)
          return (
            <>
              <RowList label="Who works on it">
                {team.map((agent) => (
                  <One key={agent.id} project={project} agent={agent} tasks={read.tasks} names={now.names} />
                ))}
              </RowList>
              {open && canSay ? (
                <Section title="Something to say about all of it?">
                  <p className="goal-quiet">Write it in the talk of this goal. Quin reads it and answers.</p>
                  <div className="buttons">
                    <Button onPress={() => toTalk(factory, project, goal)}>Write in the talk</Button>
                  </div>
                </Section>
              ) : null}
            </>
          )
        }}
      </Reading>
    </Pane>
  )
}

function One({ project, agent, tasks, names }: { project: Id; agent: Agent; tasks: readonly Task[]; names: Names }) {
  const open = useOpen()
  const task = tasks.find((each) => each.id === agent.task)
  const last = tasks.filter((each) => each.agents.includes(agent.id)).at(-1)
  const more = tasks.filter((each) => each.agents.includes(agent.id)).length - 1
  const away = agent.state === "working" && !task
  const says = task ? doing(agent, names) : [away ? "At something else now" : "Free now", last ? `Was at “${last.title}”${more ? ` and ${more} more here` : ""}` : ""].filter(Boolean).join(". ")
  const work = workOf(agent.role)
  return (
    <Row
      lead={<AgentFace id={agent.id} name={agent.name} size="m" state={agent.state} quiet />}
      title={
        <>
          {agent.name}
          {work ? <span className="goal-job"> {work}</span> : null}
        </>
      }
      says={says}
      act={<ColleagueMenu project={project} agent={agent} />}
      thing={thingMark(project, `colleague:${agent.id}`)}
      onOpen={() => open(`colleague:${agent.id}`, { ws: project, beside: true })}
    />
  )
}
