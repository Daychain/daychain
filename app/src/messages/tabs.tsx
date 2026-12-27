// The talks that belong to no goal: the rooms of a project, the one with Quin, and what colleagues say to each other. Their
// lines under "Messages" in the column belong to them, and the page that holds all of them.

import { IconHash, IconMessage, IconMessageCircle } from "@tabler/icons-react"
import { lazy } from "react"
import { registerTab } from "../tabs"
import { fillSlot } from "../slots"
import { AgentFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { useRooms } from "./list"
import { RoomLead } from "./rooms"
import { useRead } from "../calls"
import { Lines } from "./Lines"
import { NewMessage } from "./NewMessage"

/** The same sign as in the column. */
function RoomTab({ workstream, arg }: { workstream: string; arg: string }) {
  const id = arg.split("/")[0]!
  const room = useRooms(workstream).rooms.find((each) => each.id === id)
  const me = useRead("me.get", {}).data?.person?.id
  return room ? <RoomLead room={room} me={me} /> : <Icon of={IconHash} size={14} />
}

registerTab({
  kind: "foreman",
  where: "conversation",
  project: true,
  calls: true,
  // It goes on to another talk in the same place.
  moves: true,
  shape: "talk",
  title: () => "Quin",
  Lead: () => <AgentFace id="foreman-1" name="Quin" size="s" quiet />,
  View: lazy(() => import("./Foreman").then((all) => ({ default: all.Foreman }))),
})

registerTab({
  kind: "everyone",
  where: "conversation",
  project: true,
  calls: true,
  shape: "talk",
  title: () => "everyone",
  Lead: () => <Icon of={IconHash} size={14} />,
  View: lazy(() => import("./Everyone").then((all) => ({ default: all.Everyone }))),
})

/** A room by its id: "room:launch", "room:coder-1". The one of a goal is a part of that goal, and *everyone* has a tab of its own. */
registerTab({
  kind: "room",
  where: "conversation",
  calls: true,
  shape: "talk",
  title: () => "Room",
  Lead: RoomTab,
  View: lazy(() => import("./Room").then((all) => ({ default: all.Room }))),
})

/** What is said about one task or below one message, beside its room: "thread:G12/T41". */
registerTab({
  kind: "thread",
  where: "conversation",
  calls: true,
  // Beside its room, so in the place where the other things are looked at.
  takes: ["list", "result", "talk"],
  shape: "talk",
  title: () => "Thread",
  Lead: () => <Icon of={IconMessage} size={14} />,
  View: lazy(() => import("./Thread").then((all) => ({ default: all.Thread }))),
})

registerTab({
  kind: "messages",
  where: "conversation",
  whole: true,
  calls: true,
  shape: "list",
  title: () => "Messages",
  page: { does: "Every room of this factory: talks with people and colleagues, and your own rooms.", Icon: IconMessageCircle, find: "chat talk rooms channels direct write" },
  View: lazy(() => import("./All").then((all) => ({ default: all.All }))),
})

fillSlot("messages", Lines)
fillSlot("newMessage", NewMessage)
