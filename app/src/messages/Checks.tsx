import { IconEye } from "@tabler/icons-react"
import { useOpen } from "../place"
import { Empty } from "../ui/Empty"
import { Icon } from "../ui/Icon"
import type { Facts } from "./facts"
import type { Channel } from "./list"
import { RoomHead } from "./Head"
import { useRoomItems } from "./Room"
import { RoomPane } from "./RoomPane"

/** What colleagues say to each other in all tasks of a project. It is only read: an answer goes into the thread of that task. */
export function Checks({ facts, room }: { facts: Facts; room: Channel }) {
  const open = useOpen()
  const items = useRoomItems({ facts, room })
  return (
    <RoomPane
      facts={facts}
      spot={{ place: `${facts.project}/room/${room.id}`, channel: room.id, thread: null }}
      crowd
      unread={0}
      silent
      quiet={false}
      head={<RoomHead lead={<Icon of={IconEye} size={18} />} name={room.name} says="What colleagues say to each other about the work" items={items} />}
      empty={<Empty title="Nobody has said anything yet">When colleagues look at the work of others, they say here what they found and what comes of it.</Empty>}
      onThread={(thread) => open(`goal-task:${thread}`, { ws: facts.project, beside: true })}
    />
  )
}
