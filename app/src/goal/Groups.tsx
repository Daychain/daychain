import type { Id } from "@protocol"
import { thingMark } from "../actions"
import { useOpen } from "../place"
import { AgentFace } from "../ui/Faces"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { TaskMenu } from "./acts"
import { atIt, groupOf, GROUPS, handsOn, pointsFor } from "./steps"
import { pointsSaid, standsTask, type Agent, type Names, type Planned, type Task } from "./words"

type Props = { project: Id; tasks: readonly Task[]; agents: readonly Agent[]; names: Names; steps?: readonly Planned[]; points?: readonly { id: string }[]; /** Whether work goes on. */ going: boolean }

/** Pieces of work in the order in which a person asks for them: what waits, what is at work, what comes, what is there. */
export function Groups({ project, tasks, agents, names, steps = [], points = [], going }: Props) {
  const open = useOpen()
  return GROUPS.map(({ id, title, says }) => {
    const mine = tasks.filter((task) => groupOf(task, !!atIt(task, agents)) === id)
    if (!mine.length) return null
    return (
      <Section key={id} title={title} says={says || undefined}>
        <RowList label={title}>
          {mine.map((task) => {
            const busy = atIt(task, agents)
            const stands = standsTask(task, names, busy?.name ?? null, going)
            const numbers = pointsFor(task.id, steps, points)
            // Whoever is at it now, or whoever finished it.
            const face = busy ?? (id === "done" ? handsOn(task, agents).find((agent) => ["coder", "senior"].includes(agent.role)) : undefined)
            return (
              <Row
                key={task.id}
                lead={<StateMark of={stands.state} />}
                title={task.title}
                says={[stands.says, numbers.length ? `For ${pointsSaid(numbers)}` : ""].filter(Boolean).join(". ")}
                end={face ? <AgentFace id={face.id} name={face.name} size="s" /> : undefined}
                act={<TaskMenu project={project} task={task} busy={busy} steps={steps} tasks={tasks} points={points} />}
                thing={thingMark(project, `goal-task:${task.id}`)}
                onOpen={() => open(`goal-task:${task.id}`, { ws: project, beside: true })}
              />
            )
          })}
        </RowList>
      </Section>
    )
  })
}
