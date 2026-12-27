import { IconHistory, IconPlus } from "@tabler/icons-react"
import { useState } from "react"
import type { Id } from "@protocol"
import { Held } from "../goal/Held"
import { NotRead } from "../goal/Reading"
import { useNow } from "../format"
import { useFactory } from "../here"
import { usePlace, useTabName } from "../place"
import { IconButton } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { AgentFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { sayWhen } from "../ui/When"
import { useReadSoon } from "../change/soon"
import { Nobody, useRoom } from "./Room"
import { useFacts, type Facts } from "./facts"
import type { Channel } from "./list"
import { RoomHead } from "./Head"
import { lineOf, unmarked } from "./plain"
import { QUIN } from "./receiver"
import { beginWith, RoomPane } from "./RoomPane"
import type { Thread } from "./rows"
import { draftOf, NEW } from "./ways"

/** The talk that was begun a moment ago. It takes the place of the empty one, and whoever began it goes on writing. */
let begun: Id | null = null

/** Your talks with Quin about a project. Each is a thread with a title. `arg` is one of them, "new", or nothing for the latest. */
export function QuinRoom({ project, arg }: { project: Id; arg: string }) {
  const facts = useFacts(project)
  const { room, why } = useRoom(project, QUIN)
  // The list of the threads comes with the room, however few messages are asked for.
  const got = useReadSoon("messages.list", { project, channel: QUIN, limit: 1 }, project)
  useTabName("Quin")
  if ((why?.is === "failed" && !room) || (got?.is === "failed" && !arg)) return <NotRead why={(got?.is === "failed" ? got.why : why?.is === "failed" ? why.why : null)!} what="Your talk with Quin" works="The goals and everything in them." until="What you typed is kept." />
  if (room === null) return <Empty title="Quin is not here">This factory has no talk with him for you.</Empty>
  if (!room || !facts.me || (!arg && !got?.data)) return <Loading shape="talk" what="Your talk with Quin" />
  const threads = [...((got?.data?.threads ?? []) as Thread[])].sort((a, b) => b.last - a.last)
  const thread = arg === NEW ? null : arg || threads[0]?.id || null
  return <One key={thread ?? NEW} facts={facts} room={room} thread={thread} threads={threads} />
}

function One({ facts, room, thread, threads }: { facts: Facts; room: Channel; thread: Id | null; threads: readonly Thread[] }) {
  const { project } = facts
  const factory = useFactory()
  const { bench, memory } = factory
  const [goesOn] = useState(() => thread !== null && thread === begun)
  const { tab } = usePlace()
  const now = useNow()
  const go = (to: string) => (tab ? bench.turn(tab, `foreman:${to}`) : bench.open(`foreman:${to}`, { ws: project }))
  const here = threads.find(({ id }) => id === thread)
  const before = (): MenuItem[] => threads.map((one) => ({ id: one.id, label: lineOf(unmarked(one.title), 70) || "Without a title", says: [sayWhen(one.last, now), one.new ? `${one.new} new` : "", one.shared ? "everybody reads it" : ""].filter(Boolean).join(" · "), checked: one.id === thread, onSelect: () => go(one.id) }))
  return (
    <RoomPane
      facts={facts}
      // Quin's room by itself is all talks at once. A new one is a room in which nothing was said.
      spot={{ place: draftOf(project, thread), channel: QUIN, thread }}
      crowd={false}
      host={QUIN}
      unread={here?.new ?? 0}
      silent={room.may?.write === false}
      quiet={false}
      {...(thread === null ? { none: true } : {})}
      head={
        <RoomHead
          lead={<AgentFace id="foreman-1" name="Quin" size="m" state="idle" quiet />}
          name="Quin"
          says={here?.shared ? "leads the team · agent · everybody in this project reads this talk" : "leads the team · agent · only you read this"}
          end={
            <>
              {threads.length > 1 || (threads.length && !thread) ? (
                <MenuButton label="Earlier talks" placement="bottom-end" items={before}>
                  <Icon of={IconHistory} />
                </MenuButton>
              ) : null}
              {thread ? <IconButton icon={IconPlus} label="Begin a new talk" onPress={() => go(NEW)} /> : null}
            </>
          }
        />
      }
      above={<Held project={project} />}
      empty={facts.mute ? <Nobody facts={facts} room="Quin" /> : <Empty title="Ask Quin">How something stands, what it would take, or what should be different. He answers from what is on the record, and asks you before anything is changed.</Empty>}
      onSent={(message) => {
        if (thread !== null) return
        begun = message.thread === "general" ? message.id : message.thread
        // What was typed since goes along.
        const typed = memory.drafts.get()[draftOf(project, null)]
        if (typed) (memory.setDraft(draftOf(project, begun), typed), memory.setDraft(draftOf(project, null), ""))
        beginWith(factory, draftOf(project, begun), message)
        go(begun)
      }}
      autoFocus={thread === null || goesOn}
    />
  )
}
