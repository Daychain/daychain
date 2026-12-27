// A factory that has no way to customers yet. It says so in a sentence, and what a person can do today: use what is finished,
// and take it along to where the product runs now. It shows nothing that would only work later.

import { useMemo, useState } from "react"
import { useCalls, useCan, useList, useStatus, wordsOf, type Said } from "../calls"
import { useName } from "../ask/name"
import { useNow } from "../format"
import { useFactory } from "../here"
import { Unread } from "../people/Unread"
import { goGoal } from "../rooms"
import { usePlaces } from "../goals"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Facts, Fold } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { moment } from "./words"

const DONE = ["done", "done_with_exceptions"] as const
const MOST = 20

export function Without({ project }: { project: string }) {
  const now = useNow()
  const factory = useFactory()
  const input = useMemo(() => ({ project, state: [...DONE], limit: MOST }), [project])
  // The example has no goals to list. Asking for them would only draw a failure.
  const can = useCan("goals.list", project)
  const [list, more] = useList("goals.list", can === "no" || can === "role" || can === "unknown" ? null : input)
  const place = usePlaces(factory).find((each) => each.project.id === project)
  if (can === "no" || can === "role") return <Empty title="Nothing is live yet">When a goal is proven, you find it here.</Empty>
  if (list.is === "loading") return <Loading shape="list" what="What is finished" />
  if (list.is === "failed") return <Unread title="What is finished could not be read" why={list.why} holds="Your product itself." />
  const goals = list.data.items
  if (!goals.length) return <Empty title="Nothing is live yet">When a goal is proven, you find it here. This factory cannot put it online by itself yet: you take the finished work along to where your product runs.</Empty>
  return (
    <>
      {list.is === "old" ? <LastHeard at={list.at} /> : null}
      <div className="product-bare">
        <h2>Your team cannot put it online yet</h2>
        <p>What is finished stands below. Take it along to where your product runs now, or give it to whoever does that for you.</p>
        <Take project={project} branch={place?.project.branch ?? null} />
      </div>
      <Section title="Finished">
        <RowList label="Finished">
          {goals.map((goal) => (
            <Row
              key={goal.id}
              lead={<StateMark of="done" quiet />}
              title={<bdi>{goal.title}</bdi>}
              says={goal.state === "done_with_exceptions" ? `Not all of it is proven · ${moment(goal.updated, now)}` : `Proven · ${moment(goal.updated, now)}`}
              onOpen={() => goGoal(factory, project, goal.id)}
            />
          ))}
        </RowList>
        {list.data.more ? (
          <Button kind="bare" onPress={more}>
            Show older ones
          </Button>
        ) : null}
      </Section>
    </>
  )
}

/** The finished work as one file, for whoever puts it online by hand. */
function Take({ project, branch }: { project: string; branch: string | null }) {
  const calls = useCalls()
  const name = useName()
  const can = useCan("projects.result", project)
  const away = useStatus().is === "away"
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState<Said | null>(null)
  if (can !== "yes" && can !== "away") return null
  const take = async (): Promise<void> => {
    setBusy(true)
    setWhy(null)
    const answer = await calls.file("projects.result", { project })
    setBusy(false)
    if (answer.got === "file") {
      save(answer.file, `${project}.bundle`)
      return say("The finished work is in your downloads")
    }
    setWhy(answer.got === "problem" ? wordsOf(answer.problem, name) : { what: "The factory did not answer.", now: "Nothing was saved. Try it again." })
  }
  return (
    <>
      <Buttons>
        <Button kind="main" busy={busy} off={away ? "The factory does not answer." : undefined} onPress={() => void take()}>
          Save the finished work
        </Button>
      </Buttons>
      {why ? <Wrong what={why.what} now={why.now} /> : null}
      <Fold>
        <Facts
          of={[
            ["The file", "A git bundle: the finished work with everything that led to it."],
            ...(branch ? ([["Its branch", <bdi key="branch">{branch}</bdi>]] as const) : []),
            ["In a terminal", <code key="line">daychain projects:result</code>],
          ]}
        />
      </Fold>
    </>
  )
}

/** As every/doing.ts does it, which keeps it to itself. */
function save(file: Blob, as: string): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = as
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
