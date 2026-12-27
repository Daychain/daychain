import { IconPlus } from "@tabler/icons-react"
import { useMemo } from "react"
import type { Id } from "@protocol"
import { useList, useRead } from "../calls"
import { useFactory } from "../here"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { PageHead } from "../ui/Page"
import { WORDS } from "../words"
import { toTalk } from "./toTalk"
import { Groups } from "./Groups"
import { Held } from "./Held"
import { Pane } from "./Pane"
import { NotRead, Reading } from "./Reading"
import { useCanSay, useGoalNow, useTeam } from "./use"
import { isOver } from "../states"
import { namesOf } from "./words"

/** The plan of a goal. Without a goal it is everything that is to be done in the project, so a project without goals has a page too. */
export function Plan({ project, arg }: ScreenProps) {
  return <Pane keep={`${project}/goal-plan/${arg}`}>{arg ? <OfGoal project={project} goal={arg} /> : <OfProject project={project} />}</Pane>
}

function OfGoal({ project, goal }: { project: Id; goal: Id }) {
  const factory = useFactory()
  const now = useGoalNow(project, goal)
  const canSay = useCanSay(project)
  return (
    <Reading got={now.goal} shape="list" what="The plan" works="The other goals of the project.">
      {(read) => {
        const { state } = read.goal
        if (!read.tasks.length)
          return state === "planned" ? (
            <Empty title="No plan yet">The team makes it when the list of points is agreed.</Empty>
          ) : state === "draft" || state === "contract" ? (
            <Empty title="No plan yet">First the team writes down what has to be true when it is done. The plan comes after that.</Empty>
          ) : (
            <Empty title="No plan yet">The team makes it now. You see each piece of work here, and who is at it.</Empty>
          )
        const over = isOver(read.goal)
        return (
          <>
            {over || !canSay ? null : (
              <div className="goal-tools">
                <Button icon={IconPlus} onPress={() => toTalk(factory, project, goal)} tip="Say it in the talk of this goal, in your own words.">
                  Add something to the plan
                </Button>
              </div>
            )}
            {over ? null : <Held project={project} />}
            {now.plan.is === "failed" ? <NotRead why={now.plan.why} what="Which piece belongs to which point" works="The pieces themselves, and the result." inside /> : null}
            <Groups project={project} tasks={read.tasks} agents={now.agents} names={now.names} steps={now.steps} points={now.points} going={state === "running"} />
          </>
        )
      }}
    </Reading>
  )
}

function OfProject({ project }: { project: Id }) {
  const [tasks, readMore] = useList("tasks.list", { project, limit: 200 })
  const it = useRead("projects.get", { project })
  const agents = useTeam(project)
  const names = useMemo(() => namesOf({ contract: null, tasks: tasks.data?.items ?? [] }), [tasks.data])
  return (
    <>
      <PageHead title={WORDS.task.many} says={it.data ? `Everything that is done in ${it.data.name}.` : undefined} />
      <Held project={project} />
      <Reading got={tasks} shape="list" what="The tasks" works="Everything else of this project.">
        {(all) =>
          all.items.length ? (
            <>
              <Groups project={project} tasks={all.items} agents={agents} names={names} going={it.data?.state === "running"} />
              {all.more ? (
                <div className="buttons">
                  <Button onPress={readMore}>Show more</Button>
                </div>
              ) : null}
            </>
          ) : (
            <Empty title="No tasks yet">What the team has to do stands here, and who is at it.</Empty>
          )
        }
      </Reading>
    </>
  )
}
