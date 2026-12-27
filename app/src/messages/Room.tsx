import { IconArrowRight } from "@tabler/icons-react"
import { useEffect, useState, type ReactNode } from "react"
import type { Id } from "@protocol"
import { useDoingSoon } from "../change/soon"
import { useNow } from "../format"
import { NotRead } from "../goal/Reading"
import { useFactory } from "../here"
import { useOpen, useTabName } from "../place"
import { goPage } from "../rooms"
import { usePick } from "../remember"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import type { MenuItem } from "../ui/Menu"
import { jobOf, useFacts, type Facts } from "./facts"
import { useRooms, type Channel } from "./list"
import { RoomHead } from "./Head"
import { Checks } from "./Checks"
import { People } from "./People"
import { lineOf } from "./plain"
import { listed } from "./receiver"
import { roomName, RoomLead, useQuinsTab } from "./rooms"
import { RoomPane } from "./RoomPane"
import { useSay } from "./pressed"
import { draftOf } from "./ways"

/** The room with this id, looked for in all parts of the list. Undefined while that goes on, null when there is none. */
export function useRoom(project: Id, id: Id): { room: Channel | null | undefined; why: ReturnType<typeof useRooms>["got"] } {
  const { rooms, got, more } = useRooms(project)
  const room = rooms.find((each) => each.id === id)
  const goesOn = !room && got?.data?.more === true
  useEffect(() => {
    if (goesOn) more()
  }, [goesOn, more, rooms.length])
  return { room: room ?? (got?.data && !goesOn ? null : undefined), why: got }
}

/** How colleagues among themselves are shown in this room. It is remembered for you. */
export const useFull = (project: Id, room: Id) => usePick(`${project}/room/${room}/full`, false)

/** What the menu of every room has in common. */
export function useRoomItems({ facts, room, onPeople }: { facts: Facts; room: Channel | null; onPeople?: () => void }): MenuItem[] {
  const { project } = facts
  const { bench, memory } = useFactory()
  const [full, setFull] = useFull(project, room?.id ?? "")
  const mute = useDoingSoon("channels.mute", project)
  const post = useDoingSoon("messages.post", project)
  const now = useNow()
  const say = useSay()
  if (!room) return []
  const quiet = (room.muted ?? 0) > now
  const hush = async (hours: number | undefined, words: string) => void say(await mute.send({ project, channel: room.id, ...(hours === undefined ? {} : { hours }) }, { says: "that it stays quiet" }), words)
  const items: MenuItem[] = []
  if (post.drawn && room.kind !== "direct" && room.kind !== "quin")
    items.push({
      id: "missed",
      label: "Ask Quin what I missed",
      says: "In your own talk with him",
      onSelect: () => {
        memory.setDraft(draftOf(project, null), `What did I miss in “${lineOf(room.name, 80)}”?`)
        bench.open("foreman:new", { ws: project, beside: true })
      },
    })
  if (room.kind !== "direct" && room.kind !== "quin" && room.kind !== "view")
    items.push(
      { id: "line", heading: "Colleagues among themselves", divided: items.length > 0, label: "One line each", checked: !full, onSelect: () => setFull(false) },
      { id: "full", label: "In full", checked: full, onSelect: () => setFull(true) },
    )
  if (mute.drawn)
    items.push(
      ...(quiet
        ? [{ id: "loud", label: "Not quiet any more", divided: items.length > 0, disabled: !!mute.off, onSelect: () => void hush(0, "") }]
        : [
            { id: "hush", label: "Quiet for 8 hours", says: "Only what is for you counts as new", divided: items.length > 0, disabled: !!mute.off, onSelect: () => void hush(8, "It is quiet for 8 hours.") },
            { id: "hush-all", label: "Quiet until I say so", disabled: !!mute.off, onSelect: () => void hush(undefined, "It is quiet until you say so.") },
          ]),
    )
  if (onPeople) items.push({ id: "people", label: "Who is here", divided: items.length > 0, onSelect: onPeople })
  return items
}

/** The words of an empty room. They are the app's own, and nobody of the team greets you. */
export function Nobody({ facts, room, closed }: { facts: Facts; room: string; closed?: boolean }): ReactNode {
  const factory = useFactory()
  if (closed) return <Empty title={room}>Only the people in this talk read it. No colleague and no model does.</Empty>
  if (facts.mute)
    return (
      <Empty title="No model is connected" act={<Button onPress={() => goPage(factory, "setting:models")}>Connect a model</Button>}>
        So nobody can answer yet. What you write is kept.
      </Empty>
    )
  return <Empty title={room}>Here you and the team write to each other. Say something, and {facts.people.length ? "name Quin when you want an answer." : "Quin answers."}</Empty>
}

/** One room: a channel, a colleague, or a talk between people. `arg` is its id, and after a slash the message to open at. */
export function Room({ project, arg }: ScreenProps) {
  const slash = arg.indexOf("/")
  const id = slash < 0 ? arg : arg.slice(0, slash)
  const facts = useFacts(project)
  const { room, why } = useRoom(project, id)
  const known = why !== null
  useTabName(room ? roomName(room, facts.me?.id) : undefined)
  useQuinsTab(!!room)
  if (room === undefined && why?.is === "failed") return <NotRead why={why.why} what="This room" works="The goals and everything in them." />
  // Nobody hears that there is a room which they may not read: it looks the same as none.
  if (!known || room === null) return <Empty title="This room is not there">It was closed, or the address is not right.</Empty>
  if (!room || !facts.me) return <Loading shape="talk" what="The room" />
  if (room.kind === "view") return <Checks facts={facts} room={room} />
  return <One key={room.id} facts={facts} room={room} at={slash < 0 ? null : arg.slice(slash + 1)} />
}

function One({ facts, room, at }: { facts: Facts; room: Channel; at: Id | null }) {
  const { project, agents } = facts
  const open = useOpen()
  const now = useNow()
  const [full] = useFull(project, room.id)
  const [who, setWho] = useState(false)
  const items = useRoomItems({ facts, room, ...(room.kind === "colleague" || room.kind === "view" ? {} : { onPeople: () => setWho(true) }) })
  const agent = room.kind === "colleague" ? agents.find(({ id }) => id === room.id) : undefined
  const direct = room.kind === "direct"
  const name = roomName(room, facts.me?.id)
  const crowd = direct || room.members > 1
  const at_ = agent ? facts.doingOf(agent.id) : ""
  const says = agent
    ? [jobOf(agent.id, agents), "agent"].filter(Boolean).join(" · ")
    : direct
      ? `Only ${listed(["you", ...(room.who ?? []).filter(({ id }) => id !== facts.me?.id).map(({ name }) => name)])} read this`
      : room.about || (room.open === false ? `Only ${listed((room.who ?? []).map(({ id, name }) => (id === facts.me?.id ? "you" : name)))} read this` : "Everybody in this project reads this")
  const quiet = (room.muted ?? 0) > now
  return (
    <>
      <RoomPane
        facts={facts}
        spot={{ place: `${project}/room/${room.id}`, channel: room.id, thread: null }}
        crowd={crowd}
        {...(room.kind === "colleague" ? { host: room.id } : {})}
        closed={direct}
        unread={room.unread}
        silent={room.may?.write === false || room.archived}
        full={full}
        at={at}
        head={
          <RoomHead
            lead={<RoomLead room={room} me={facts.me?.id} agents={agents} size="m" />}
            name={name}
            says={`${says}${quiet ? " · quiet for you" : ""}${room.archived ? " · closed" : ""}`}
            {...(agent && at_
              ? {
                  end: (
                    <button type="button" className="room-work" title={`Open what ${agent.name} does`} onClick={() => open(`colleague:${agent.id}`, { ws: project, beside: true })}>
                      <span className="truncate">{at_}</span>
                      <Icon of={IconArrowRight} size={14} />
                    </button>
                  ),
                }
              : {})}
            items={items}
          />
        }
        empty={<Nobody facts={facts} room={room.kind === "colleague" ? `Your talk with ${name}` : name} closed={direct} />}
        onThread={(thread) => open(`thread:${room.id}/${thread}`, { ws: project, beside: true })}
      />
      {who ? <People facts={facts} room={room} onClose={() => setWho(false)} /> : null}
    </>
  )
}
