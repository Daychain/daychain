import type { Id } from "@protocol"
import type { Change } from "../goal/made"
import { wordsOfMaker } from "../goal/made"
import { namesOf, noIds, type GoalPicture } from "../goal/words"
import { plural } from "../format"
import { Button } from "../ui/Button"
import { Facts, Fold } from "../ui/Facts"
import { Markdown } from "../ui/Markdown"
import { Section } from "../ui/Page"
import { When } from "../ui/When"
import { Bullets, type TaskNow } from "./Head"
import { Look } from "./Look"
import { useReadSoon } from "./soon"
import { Tries, type Two } from "./Tries"

/** A number in the walk is a number and leads nowhere. */
const noTask = () => false

type Props = { project: Id; change: Change; task: TaskNow; goal: GoalPicture | null; maker: string; onLines: () => void; onCompare: (two: Two) => void }

/** Everything about a change that is no line of it: the walk through it, how it looks now, what is not done, and its tries. */
export function InWords({ project, change, task, goal, maker, onLines, onCompare }: Props) {
  const walk = useReadSoon("changes.explain", { project, change: change.id }, project)
  const last = task?.handoffs[0]
  const words = wordsOfMaker(task?.attempts ?? [])
  const added = change.files.reduce((sum, file) => sum + file.added, 0)
  const removed = change.files.reduce((sum, file) => sum + file.removed, 0)
  const tests = change.files.filter((file) => file.part === "tests").length
  const code = change.files.length - tests
  return (
    <div className="review-words">
      {walk?.data?.text ? (
        <Section title="A walk through it" says={walk.data.of === change.seen ? "Written from its lines, by a model" : "Written by a model, before the last lines changed"}>
          <Markdown text={walk.data.text} hasTask={noTask} />
        </Section>
      ) : null}
      {goal ? <Look project={project} change={change} goal={goal} task={task} /> : null}
      {words && task?.handoffs.some((each) => each.done.length) ? (
        <Section title={maker ? `What ${maker} says about it` : "What its maker says about it"}>
          <p className="review-said">{noIds(words, namesOf({ contract: goal?.contract ?? null, tasks: goal?.tasks ?? [] }))}</p>
        </Section>
      ) : null}
      {last?.notDone.length ? (
        <Section title="Not done">
          <Bullets of={last.notDone} />
        </Section>
      ) : null}
      <Tries task={task} project={project} onCompare={onCompare} />
      <Section title="What was written">
        {change.files.length ? (
          <>
            <p className="review-quiet">
              {[code ? plural(code, "file", "files") : null, tests ? (code ? `${tests} with tests` : plural(tests, "file with tests", "files with tests")) : null].filter(Boolean).join(" and ")}. {plural(added, "new line", "new lines")}
              {removed ? `, ${removed} taken away` : ""}.
            </p>
            <div className="buttons">
              <Button onPress={onLines}>Read it line by line</Button>
            </div>
          </>
        ) : (
          <p className="review-quiet">Nothing was written yet.</p>
        )}
        {change.state === "merged" ? null : <p className="review-quiet">Another colleague reads every change before it counts. You do not have to read any of it.</p>}
      </Section>
      <Fold>
        <Facts
          of={[
            ["Its number", change.id],
            ...(change.commit ? ([["Commit", change.commit]] as const) : []),
            ["Last changed", <When key="at" at={change.updated} withTime />],
            ...(change.url && /^https:\/\//.test(change.url) ? ([["Outside", <a key="url" href={change.url} target="_blank" rel="noreferrer noopener">{new URL(change.url).host}</a>]] as const) : []),
          ]}
        />
      </Fold>
    </div>
  )
}
