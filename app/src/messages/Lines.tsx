import { IconHash, IconMessages } from "@tabler/icons-react"
import { Fragment, useMemo } from "react"
import type { Id } from "@protocol"
import { activeTab } from "../bench/tree"
import { useRead, type Got, type ListName } from "../calls"
import { isName } from "../calls/line"
import type { Factory } from "../factory"
import { useNow } from "../format"
import { useAble, useManyLists, usePlaces, type Places } from "../goals"
import { useApp, useFactory } from "../here"
import { goPage } from "../rooms"
import { Line } from "../shell/Line"
import { useStore } from "../store"
import { splitTab } from "../tabs"
import { AgentFace } from "../ui/Faces"
import { SkeletonRows } from "../ui/Rows"
import { Count } from "../ui/Tag"
import { useHeld } from "../ui/useHeld"
import type { Channel } from "./list"
import { goRoom, inOrder, isUsed, newIn, roomName, RoomLead, useQuinsTab } from "./rooms"
import "../styles/messages.css"

/** So many rooms stand in the column. The rest is on the page of all messages. */
const MOST = 8

export type RoomIn = { factory: Factory; project: Id; projectName: string; name: string; room: Channel }

/** The rooms of several projects at once. `none`: no factory here has rooms yet. */
export function useRoomsIn(places: Places): { rooms: RoomIn[]; loading: boolean; none: boolean } {
  const listed = useAble(places, "channels.list" as never)
  // The same as `useHasRooms`, for many at once.
  const able = useMemo(() => listed.filter(({ project }) => isName("messages.post") && (project.state === "unreachable" || project.can.includes("messages.post"))), [listed])
  const got = useManyLists("channels.list" as ListName, able.map(({ factory, project }) => ({ factory, input: { project: project.id, limit: 200 } as never }))) as unknown as readonly Got<{ items: Channel[] }>[]
  return useMemo(
    () => ({
      rooms: able.flatMap(({ factory, project, name }, i) => (got[i]?.data?.items ?? []).map((room) => ({ factory, project: project.id, projectName: project.name, name, room }))),
      loading: got.some(({ is }) => is === "loading"),
      none: !able.length,
    }),
    [able, got],
  )
}

const keyOf = ({ project, room }: RoomIn): string => `${project}/${room.id}`

/** The number at the end of a line. It stands out only when something in the room is for you. */
export function News({ room }: { room: Channel | undefined }) {
  const now = useNow()
  const count = room ? newIn(room, now) : 0
  if (!room || !count) return null
  return (
    <span className="room-new" data-for-you={(room.forYou ?? 0) > 0 || undefined}>
      <Count of={count} says={`${count} new`} />
    </span>
  )
}

/** The room of each goal, by "<project>/<goal>". They stand under Goals and nowhere else. */
export function useGoalRooms(places: Places): ReadonlyMap<string, Channel> {
  const { rooms } = useRoomsIn(places)
  return new Map(rooms.flatMap((each) => (each.room.kind === "goal" ? [[keyOf(each), each.room] as const] : [])))
}

/** The rooms in the column: those with something new first, then the last used. */
export function Lines() {
  const factory = useFactory()
  const places = usePlaces(factory)
  const { rooms, loading, none } = useRoomsIn(places)
  const who = useRead("me.get", {})
  const me = who.data?.person?.id
  const now = useNow()
  const { bench } = factory
  const { ws, room: at } = useStore(bench.store, (state) => state)
  useQuinsTab(!none)
  const open = useStore(bench.store, () => activeTab(bench.activePane())?.id ?? "")
  const many = places.length > 1
  const fresh = useMemo(() => {
    const own = rooms.filter(({ room }) => room.kind !== "goal" && !room.archived && isUsed(room))
    const order = inOrder(own.map(({ room }) => room), now)
    const sorted = [...own].sort((a, b) => order.indexOf(a.room) - order.indexOf(b.room))
    return [{ group: "all" as const, ids: sorted.slice(0, MOST).map(keyOf) }]
  }, [rooms, Math.floor(now / 60_000)])
  // Nothing moves under the pointer.
  const { layout, bind } = useHeld(fresh)
  if (none) return places.length ? <Before /> : null
  if (loading && !rooms.length) return <SkeletonRows count={3} height={32} />
  const byKey = new Map(rooms.map((each) => [keyOf(each), each]))
  const isAt = ({ project, room }: RoomIn) => {
    const { kind, arg } = splitTab(open)
    if (at !== "" || ws !== project) return false
    return room.kind === "quin" ? kind === "foreman" : room.id === "everyone" ? kind === "everyone" : kind === "room" && arg.split("/")[0] === room.id
  }
  return (
    <>
      <Elsewhere />
      <div role="list" {...bind}>
        {layout.flatMap(({ ids }) => ids).map((id) => {
          const each = byKey.get(id)
          if (!each) return null
          const { room, project, projectName } = each
          const count = newIn(room, now)
          const name = `${roomName(room, me)}${many ? `, ${projectName}` : ""}`
          return (
            <div role="listitem" key={id} className="room-line" data-new={count > 0 || undefined} data-quiet={(room.muted ?? 0) > now || undefined}>
              <Line name={name} lead={<RoomLead room={room} me={me} />} current={isAt(each)} end={<News room={room} />} says={count ? `${count} new` : ""} onGo={() => goRoom(factory, project, room)} />
            </div>
          )
        })}
      </div>
      <Line quiet name="All messages" icon={IconMessages} current={at === "messages"} onGo={() => goPage(factory, "messages")} />
    </>
  )
}

/** "New for you in Shop (2) and Handbook (1)", when that is in another factory than the one you see. */
export function Elsewhere() {
  const factory = useFactory()
  const all = usePlaces()
  const others = useMemo(() => all.filter((place) => place.factory !== factory), [all, factory])
  const { rooms } = useRoomsIn(others)
  const news = useMemo(() => {
    const by = new Map<string, { each: RoomIn; count: number; name: string }>()
    for (const each of rooms) {
      const count = each.room.forYou ?? 0
      if (!count) continue
      // Two factories can each have a project of this name.
      const twice = others.some((place) => place.factory !== each.factory && place.project.name === each.projectName)
      const key = `${each.factory.id}/${each.project}`
      const had = by.get(key)
      by.set(key, { each: had?.each ?? each, count: (had?.count ?? 0) + count, name: twice ? `${each.projectName} at ${each.name}` : each.projectName })
    }
    return [...by.values()]
  }, [rooms, others])
  if (!news.length) return null
  return (
    <p className="room-elsewhere">
      New for you in{" "}
      {news.map(({ each, count, name }, i) => (
        <Fragment key={name}>
          {i ? (i === news.length - 1 ? " and " : ", ") : ""}
          <button type="button" className="text-button" title={`${count} new for you in ${name}, ${each.name}`} onClick={() => goRoom(each.factory, each.project, each.room)}>
            {name} ({count})
          </button>
        </Fragment>
      ))}
    </p>
  )
}

/** The lines of a factory that has no rooms yet. This goes when every factory has them. */
function Before() {
  const { bench } = useFactory()
  const projects = useApp((state) => state.workstreams)
  const { ws, room } = useStore(bench.store, (state) => state)
  const kind = useStore(bench.store, () => splitTab(activeTab(bench.activePane())?.id ?? "").kind)
  const of = (name: string) => (projects.length > 1 ? `, ${name}` : "")
  const here = (id: string, which: string) => room === "" && ws === id && kind === which
  return (
    <div role="list">
      {projects.map(({ id, name }) => (
        <div role="listitem" key={id}>
          <Line name={`everyone${of(name)}`} icon={IconHash} current={here(id, "everyone")} onGo={() => bench.open("everyone", { ws: id })} />
          <Line name={`Quin${of(name)}`} lead={<AgentFace id="foreman-1" name="Quin" size="s" quiet />} current={here(id, "foreman")} onGo={() => bench.open("foreman", { ws: id })} />
        </div>
      ))}
    </div>
  )
}
