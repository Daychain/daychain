// Every room of the factory you see, on a page of its own: the rest of what the column holds, and the place Messages of a phone.

import { IconPlus, IconSearch } from "@tabler/icons-react"
import { useState } from "react"
import { useRead } from "../calls"
import { useNow } from "../format"
import { usePlaces } from "../goals"
import { useApp, useFactory } from "../here"
import { goPage } from "../rooms"
import { Button } from "../ui/Button"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { Page, PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { Count } from "../ui/Tag"
import { When } from "../ui/When"
import { Elsewhere, useRoomsIn, type RoomIn } from "./Lines"
import { NewRoom } from "./NewRoom"
import { lineOf, unmarked } from "./plain"
import { goRoom, inOrder, isUsed, newIn, roomName, RoomLead } from "./rooms"
import { Whom } from "./Whom"
import { useHasRooms } from "./list"
import "../styles/messages.css"

/** So many of those that are quiet stand there before somebody asks for the rest. */
const MOST = 30

export function All() {
  const projects = useApp((state) => state.workstreams)
  const can = useHasRooms(projects[0]?.id)
  if (!projects.length || can === "unknown") return <Loading shape="list" what="The rooms" />
  return can === "yes" || can === "away" ? <Rooms /> : <Whom />
}

function Rooms() {
  const factory = useFactory()
  const places = usePlaces(factory)
  const { rooms, loading } = useRoomsIn(places)
  const me = useRead("me.get", {}).data?.person?.id
  const now = useNow()
  const [find, setFind] = useState("")
  const [making, setMaking] = useState(false)
  const [all, setAll] = useState(false)
  const words = find.trim().toLowerCase()
  const many = places.length > 1
  const has = ({ room }: RoomIn) => roomName(room, me).toLowerCase().includes(words) || room.about.toLowerCase().includes(words)
  const order = inOrder(rooms.map(({ room }) => room), now)
  const sorted = [...rooms].filter(({ room }) => !room.archived).sort((a, b) => order.indexOf(a.room) - order.indexOf(b.room)).filter(has)
  const own = sorted.filter(({ room }) => room.kind !== "goal" && (words || isUsed(room)))
  const goals = sorted.filter(({ room }) => room.kind === "goal" && (words || room.last))
  const row = (each: RoomIn) => {
    const { room, project, projectName } = each
    const count = newIn(room, now)
    const last = room.last
    const from = last ? (last.from.id === me ? "You" : last.from.name) : ""
    return (
      <Row
        key={`${project}/${room.id}`}
        lead={<RoomLead room={room} me={me} size="m" />}
        title={many ? `${roomName(room, me)}, ${projectName}` : roomName(room, me)}
        says={last ? `${last.from.id === room.id || (from !== "You" && ["direct", "quin"].includes(room.kind)) ? "" : `${from}: `}${lineOf(unmarked(last.body), 160)}` : room.about || "Nobody has written here yet"}
        end={
          <>
            {last ? <When at={last.at} /> : null}
            {count ? <Count of={count} says={`${count} new`} /> : null}
          </>
        }
        onOpen={() => goRoom(factory, project, room)}
      />
    )
  }
  const few = all || words ? own : own.slice(0, MOST)
  return (
    <Page>
      <PageHead
        title="Messages"
        act={
          <>
            <Button kind="bare" onPress={() => goPage(factory, "colleagues")}>
              All of the team
            </Button>
            <Button icon={IconPlus} onPress={() => setMaking(true)}>
              New
            </Button>
          </>
        }
      />
      <Elsewhere />
      <Field label="Find a room" bare icon={IconSearch} type="search" value={find} onChange={setFind} example="Find a room, a colleague or a goal" />
      {loading && !rooms.length ? <Loading shape="list" what="The rooms" /> : null}
      <div className="room-list">
        <RowList label="Rooms">{few.map(row)}</RowList>
      </div>
      {own.length > few.length ? (
        <Button kind="bare" onPress={() => setAll(true)}>
          Show all {own.length}
        </Button>
      ) : null}
      {words && !own.length && !goals.length && !loading ? <p className="talk-first">Nothing here has these words.</p> : null}
      {goals.length ? (
        <Section title="Talks of goals">
          <div className="room-list">
            <RowList label="Talks of goals">{goals.slice(0, 12).map(row)}</RowList>
          </div>
        </Section>
      ) : null}
      {making ? <NewRoom onClose={() => setMaking(false)} /> : null}
    </Page>
  )
}
