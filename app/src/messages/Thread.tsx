import { IconArrowRight, IconMessage } from "@tabler/icons-react"
import type { Id } from "@protocol"
import { useReadSoon } from "../change/soon"
import { stateOf } from "../goal/words"
import { useFactory } from "../here"
import { useOpen, useTabName } from "../place"
import { goGoal } from "../rooms"
import { STATES } from "../states"
import type { ScreenProps } from "../tabs"
import { Empty } from "../ui/Empty"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { StateMark } from "../ui/StateMark"
import { useFacts, type Facts } from "./facts"
import { RoomHead } from "./Head"
import { lineOf, unmarked } from "./plain"
import { QUIN } from "./receiver"
import { roomName } from "./rooms"
import { goRoom } from "./rooms"
import { RoomPane } from "./RoomPane"
import { useRoom } from "./Room"

/** A thread beside its room: what is said about one task, or below one message. `arg` is the room, a slash, and the thread. */
export function Thread({ project, arg }: ScreenProps) {
  const [channel = "", thread = ""] = arg.split("/")
  const facts = useFacts(project)
  if (!channel || !thread) return <Empty title="This thread is not there">The address is not right.</Empty>
  return <One key={arg} facts={facts} channel={channel} thread={thread} />
}

function One({ facts, channel, thread }: { facts: Facts; channel: Id; thread: Id }) {
  const { project, agents, tasks } = facts
  const factory = useFactory()
  const open = useOpen()
  const { room } = useRoom(project, channel)
  const task = tasks.find(({ id }) => id === thread)
  const isMessage = /^m_/.test(thread)
  const root = useReadSoon("messages.get", isMessage ? { project, message: thread } : null, project)
  const title = task?.title ?? (root?.data ? lineOf(unmarked(root.data.body), 80) : "")
  useTabName(title || undefined)
  if (room === null) return <Empty title="This thread is not there">It was closed, or the address is not right.</Empty>
  if (!room || !facts.me) return <Loading shape="talk" what="The thread" />
  // Whoever is at it now, or was last.
  const works = task ? (agents.find((agent) => agent.task === task.id && agent.state === "working")?.id ?? task.agents.at(-1) ?? null) : root?.data?.from.kind === "agent" ? root.data.from.id : null
  const state = task && stateOf(task)
  const direct = room.kind === "direct"
  return (
    <RoomPane
      facts={facts}
      spot={{ place: `${project}/thread/${channel}/${thread}`, channel, thread }}
      crowd={direct || room.members > 1}
      {...(room.kind === "quin" ? { host: QUIN } : {})}
      closed={direct}
      unread={room.unread}
      silent={room.may?.write === false || room.archived}
      works={works}
      quiet={false}
      head={
        <RoomHead
          lead={state ? <StateMark of={state} quiet /> : <Icon of={IconMessage} />}
          name={title || "Thread"}
          says={
            <button type="button" className="talk-task" onClick={() => (room.kind === "goal" ? goGoal(factory, project, room.id, "talk") : goRoom(factory, project, room))}>
              {state ? `${STATES[state].word} · ` : ""}In {room.kind === "goal" ? `“${room.name}”` : roomName(room, facts.me.id)}
            </button>
          }
          {...(task
            ? {
                end: (
                  <button type="button" className="room-work" onClick={() => open(`goal-task:${task.id}`, { ws: project })}>
                    <span>Open the task</span>
                    <Icon of={IconArrowRight} size={14} />
                  </button>
                ),
              }
            : {})}
        />
      }
      empty={<Empty title={task ? "Nobody has written about this yet" : "No answers yet"}>{task ? "What you write here is about this piece of work. Whoever is at it reads it." : "Answers to one message stand here, so the talk beside it goes on."}</Empty>}
      autoFocus
    />
  )
}
