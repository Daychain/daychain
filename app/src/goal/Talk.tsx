import { IconArrowRight, IconListCheck } from "@tabler/icons-react"
import { useMemo, useState } from "react"
import type { Id } from "@protocol"
import { formOf } from "../ask/classes"
import { useList } from "../calls"
import { useFactory } from "../here"
import { useFacts } from "../messages/facts"
import { RoomBar } from "../messages/Head"
import { People } from "../messages/People"
import { Nobody, useFull, useRoom, useRoomItems } from "../messages/Room"
import { RoomPane, type Extra } from "../messages/RoomPane"
import { Wish } from "../messages/Said"
import { useOpen } from "../place"
import { goGoal } from "../rooms"
import type { ScreenProps } from "../tabs"
import { Empty } from "../ui/Empty"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { Page } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { Asks, useAsked } from "./Asks"
import { Before } from "./Before"
import { Card, Tried } from "./Message"
import { Reading } from "./Reading"
import { useGoalNow, type GoalNow } from "./use"
import { draftOf } from "./toTalk"
import type { GoalPicture } from "./words"
import { useHasRooms } from "../messages/list"

/** What was said in a goal, by people and colleagues, and the field to say something. */
export function Talk({ project, arg: goal }: ScreenProps) {
  const now = useGoalNow(project, goal)
  const rooms = useHasRooms(project)
  if (!now.goal.data || rooms === "unknown")
    return (
      <div className="goal-pane">
        <div className="goal-body">
          <Page>
            <Reading got={now.goal} shape="talk" what="The talk" works="The other goals of the project.">
              {() => <Loading shape="talk" what="The talk" />}
            </Reading>
          </Page>
        </div>
      </div>
    )
  const Whole = rooms === "yes" || rooms === "away" ? Room : Before
  return <Whole project={project} read={now.goal.data} now={now} />
}

/** The room of a goal: its own words, the line of each task, and what was agreed and tried in between. */
function Room({ project, read, now }: { project: Id; read: GoalPicture; now: GoalNow }) {
  const { goal, tasks } = read
  const factory = useFactory()
  const open = useOpen()
  const facts = useFacts(project)
  const { room } = useRoom(project, goal.id)
  const [checks] = useList("validations.list", { project, goal: goal.id, limit: 200 })
  const [full] = useFull(project, goal.id)
  const [who, setWho] = useState(false)
  const items = useRoomItems({ facts, room: room ?? null })
  const asked = useAsked(project, read.questions, ({ about }) => about?.id === goal.id || tasks.some(({ id }) => id === about?.id))
  // The list to agree with stands in full on the page of the result. Here a line leads to it.
  const list = read.questions.find((question) => !question.answered && formOf(question) === "agree")
  const extras = useMemo((): Extra[] => {
    const { contract } = read
    const words = goal.text.trim() || goal.title
    const tried = [...(checks.data?.items ?? [])].sort((a, b) => a.started - b.started)
    return [
      { key: "wish", at: goal.created, unless: words, extra: <Wish from={goal.by} at={goal.created} text={words} /> },
      // As long as nobody agreed, the list waits at the end of the talk, and is no part of what happened.
      ...(contract && !["draft", "contract", "planned"].includes(goal.state)
        ? [{ key: "agreed", at: contract.frozen ?? goal.created, extra: <Card lead={<Icon of={IconListCheck} />} title={`${contract.assertions.length} points were agreed`} says="They say when it is done. Each is tried at the end." onOpen={() => goGoal(factory, project, goal.id)} /> }]
        : []),
      ...tried.map((check, i) => ({ key: check.id, at: check.ended ?? check.started, extra: <Tried project={project} check={check} last={i === tried.length - 1} read={read} now={now} /> })),
    ]
  }, [read, checks.data, now, factory, project, goal])
  if (!room || !facts.me)
    return (
      <div className="goal-pane">
        <div className="goal-body">
          <Page>{room === null ? <Empty title="This talk is not there">The result, the plan and the changes still are.</Empty> : <Loading shape="talk" what="The talk" />}</Page>
        </div>
      </div>
    )
  return (
    <>
      <RoomPane
        facts={facts}
        spot={{ place: draftOf(project, goal.id), channel: goal.id, thread: null }}
        talk={goal.id}
        crowd={room.members > 1}
        unread={room.unread}
        silent={room.may?.write === false || room.archived}
        full={full}
        extras={extras}
        head={<RoomBar facts={facts} items={items} onPeople={() => setWho(true)} />}
        below={
          <>
            {list ? <ToAgree project={project} goal={goal.id} points={read.contract?.assertions.length ?? 0} /> : null}
            <Asks of={asked.filter((question) => formOf(question) !== "agree")} />
          </>
        }
        empty={<Nobody facts={facts} room={goal.title} />}
        onThread={(thread) => open(`thread:${goal.id}/${thread}`, { ws: project, beside: true })}
      />
      {who ? <People facts={facts} room={room} onClose={() => setWho(false)} /> : null}
    </>
  )
}

export function ToAgree({ project, goal, points }: { project: Id; goal: Id; points: number }) {
  const factory = useFactory()
  return (
    <button type="button" className="goal-leads" onClick={() => goGoal(factory, project, goal)}>
      <StateMark of="waiting" />
      <span>
        <b>{points} points to agree with</b>
        <span>Change what is not right. Work starts when you agree.</span>
      </span>
      <Icon of={IconArrowRight} size={14} />
    </button>
  )
}
