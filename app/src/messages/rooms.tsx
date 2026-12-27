// What a room is called and how it looks in a list. People have a round face, colleagues a shape with eyes, and a room a sign.

import { IconEye, IconHash, IconLock, IconMessage } from "@tabler/icons-react"
import { useEffect, type ReactNode } from "react"
import type { Id } from "@protocol"
import { allTabs } from "../bench/tree"
import type { Factory } from "../factory"
import type { Agent } from "../goal/words"
import { AgentFace, PersonFace } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { useFactory } from "../here"
import { goGoal } from "../rooms"
import { useStore } from "../store"
import { showFactory, viewport } from "../ui"
import { splitTab } from "../tabs"
import type { Channel } from "./list"
import { listed } from "./listed"

/** A talk between people is called by the others in it. */
export function roomName(room: Pick<Channel, "kind" | "name" | "who">, me?: Id): string {
  if (room.kind === "quin") return "Quin"
  if (room.kind !== "direct") return room.name
  const others = (room.who ?? []).filter(({ id }) => id !== me).map(({ name }) => name)
  return listed(others) || room.name || "Only you"
}

export function RoomLead({ room, me, agents = [], size = "s" }: { room: Pick<Channel, "id" | "kind" | "name" | "who" | "open">; me?: Id | undefined; agents?: readonly Agent[]; size?: "s" | "m" }): ReactNode {
  if (room.kind === "quin") return <AgentFace id="foreman-1" name="Quin" size={size} state="idle" quiet />
  if (room.kind === "colleague") return <AgentFace id={room.id} name={room.name} size={size} state={agents.find(({ id }) => id === room.id)?.state ?? "idle"} quiet />
  if (room.kind === "direct") return <PersonFace name={roomName(room, me)} size={size} quiet />
  const sign = <Icon of={room.kind === "view" ? IconEye : room.kind === "goal" ? IconMessage : room.open === false ? IconLock : IconHash} size={size === "s" ? 16 : 18} />
  // As wide as a face, so that the words of all rows begin below each other.
  return size === "s" ? sign : <span className="room-sign">{sign}</span>
}

/** The tab in which a room opens. Quin's shows one of your talks with him. */
export const tabOf = (room: Pick<Channel, "id" | "kind">): string => (room.kind === "quin" ? "foreman" : room.id === "everyone" ? "everyone" : `room:${room.id}`)

/** Goes to a room, in the place of its project. A phone shows one thing at a time, and there it stands over the list it came from. */
export function goRoom(factory: Factory, project: Id, room: Pick<Channel, "id" | "kind">): void {
  if (room.kind === "goal") return goGoal(factory, project, room.id, "talk")
  showFactory(factory.id)
  const { bench } = factory
  const { ws, room: at } = bench.store.get()
  const moves = viewport() !== "phone" && (at !== "" || ws !== project)
  if (moves) bench.go("", project)
  bench.open(tabOf(room), { ws: project, replace: moves })
}

/** Before anybody opens it, the tab of his talk has the name that a factory without rooms has for him. */
export function useQuinsTab(there: boolean): void {
  const { bench } = useFactory()
  const state = useStore(bench.store, (now) => now)
  useEffect(() => {
    if (there) for (const tab of allTabs(bench.space().root)) if (splitTab(tab.id).kind === "foreman" && tab.title !== "Quin") bench.titled(tab.uid, "Quin")
  }, [there, state, bench])
}

/** Whether there is a talk in it that you could want to go back to. Everybody of the team has a room, and most are empty. */
export const isUsed = (room: Channel): boolean => room.unread > 0 || !!room.last || room.kind === "channel" || room.kind === "quin"

/** A quiet one counts only when it is about you, and *checks* never: colleagues write there all day, and nobody waits for you to read it. */
export const newIn = (room: Channel, now: number): number => (room.kind === "view" || (room.muted ?? 0) > now ? (room.forYou ?? 0) : room.unread)
/** Those with something new first, then the last used. *checks* is always the last used, so it stands at the end. */
export function inOrder(rooms: readonly Channel[], now: number): Channel[] {
  const at = (room: Channel) => room.last?.at ?? 0
  return [...rooms].sort((a, b) => Number(newIn(b, now) > 0) - Number(newIn(a, now) > 0) || Number(a.kind === "view") - Number(b.kind === "view") || at(b) - at(a) || a.name.localeCompare(b.name))
}
