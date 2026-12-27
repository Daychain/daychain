import { useMemo } from "react"
import type { Id } from "@protocol"
import { useList, useRead, type Item } from "../calls"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { PageHead } from "../ui/Page"
import { RowList } from "../ui/Row"
import { WORDS } from "../words"
import { ChangeRow } from "./ChangeRow"
import { Pane } from "./Pane"
import { Reading } from "./Reading"
import { wordsOfMaker, type Change } from "./made"
import { useGoalNow, useMoreUntil } from "./use"

/** What the team made for a goal, first in words. Each opens with its lines. Without a goal it is everything made in the project. */
export function Changes({ project, arg }: ScreenProps) {
  return <Pane keep={`${project}/goal-changes/${arg}`}>{arg ? <OfGoal project={project} goal={arg} /> : <OfProject project={project} />}</Pane>
}

function OfProject({ project }: { project: Id }) {
  const it = useRead("projects.get", { project })
  const [changes, readMore] = useList("changes.list", { project, limit: 200 })
  const [tries] = useList("attempts.list", { project, limit: 200 })
  return (
    <>
      <PageHead title={WORDS.change.many} says={it.data ? `What was made in ${it.data.name}, the newest first.` : undefined} />
      <Reading got={changes} shape="list" what="The changes" works="Everything else of this project.">
        {({ items, more }) => {
          const shown = items.filter((each) => each.files.length)
          if (!shown.length) return NOTHING
          return (
            <>
              <List project={project} of={shown} tries={tries.data?.items ?? []} />
              {more ? (
                <div className="buttons">
                  <Button onPress={readMore}>Show more</Button>
                </div>
              ) : null}
            </>
          )
        }}
      </Reading>
    </>
  )
}
const NOTHING = <Empty title="No changes yet">What the team makes stands here, first in words and then line by line.</Empty>

const List = ({ project, of, tries }: { project: Id; of: readonly Change[]; tries: readonly Item<"attempts.list">[] }) => (
  <RowList label={WORDS.change.many}>
    {of.map((each) => (
      <ChangeRow key={each.id} project={project} change={each} words={wordsOfMaker(tries.filter((one) => one.task === each.task))} />
    ))}
  </RowList>
)

function OfGoal({ project, goal }: { project: Id; goal: Id }) {
  const now = useGoalNow(project, goal)
  const [changes, readMore] = useList("changes.list", { project, limit: 200 })
  const [tries] = useList("attempts.list", { project, limit: 200 })
  const ours = useMemo(() => new Set(now.goal.data?.tasks.map((task) => task.id)), [now.goal.data])
  const mine = (changes.data?.items ?? []).filter((each) => ours.has(each.task))
  // The list is of the whole project, the newest first, and this goal can be an old one.
  useMoreUntil(changes, readMore, now.goal.data === null || mine.length >= now.goal.data.tasks.filter((task) => task.status === "done").length)
  const shown = mine.filter((each) => each.files.length)
  return (
    <Reading got={now.goal} shape="list" what="The changes" works="The other goals of the project.">
      {() => (
        <Reading got={changes} shape="list" what="The changes" works="The result, the talk and the plan.">
          {() =>
            shown.length ? (
              <>
                <List project={project} of={shown} tries={tries.data?.items ?? []} />
                <p className="goal-quiet">Another colleague reads every change before it counts. You do not have to read any of it.</p>
              </>
            ) : (
              NOTHING
            )
          }
        </Reading>
      )}
    </Reading>
  )
}
