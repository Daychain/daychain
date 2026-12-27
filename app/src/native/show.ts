// Shows the thing that a message, the menu bar or a link was about, and nothing else: whoever sends one can be any program.

import type { Id } from "@protocol"
import type { Item } from "../../../shell/ui/calls"
import { callsOf } from "../calls"
import type { Factory } from "../factory"
import { factories } from "../here"
import { goGoal, goPage } from "../rooms"
import { nowCalled, tabId } from "../tabs"
import { current, follow, say, showFactory, ui } from "../ui"

const ID = /^(?!\.+$)[A-Za-z0-9._:@~+-]{1,200}$/
/** An id as the desktop app takes it. Null for one that has other signs in it: then only its factory can be opened. */
export const idOf = (id: string): string | null => (ID.test(id) ? id : null)
/** A name for a message, the same for the same thing. */
export const nameFor = (id: string): string => idOf(id) ?? encodeURIComponent(id).replace(/[^A-Za-z0-9._-]/g, "~").slice(0, 200)

/** The room in which something was said. A message does not say what kind of room that is, so it is asked. */
async function showSaid(factory: Factory, project: Id, message: Id): Promise<void> {
  const calls = callsOf(factory)
  const [said, rooms, { goRoom }] = await Promise.all([calls.ask("messages.get", { project, message }), calls.ask("channels.list", { project, limit: 200 }), import("../messages/rooms")])
  const one = said.got === "data" ? said.data : null
  const room = rooms.got === "data" ? rooms.data.items.find(({ id }) => id === one?.channel) : undefined
  if (!one || !room) return follow({ factory: factory.id, ws: project, conv: "everyone", pane: "" })
  // A room opens where the new things begin. Only for something older it has to be told the place.
  const plain = one.new || room.id === "everyone" || room.kind === "quin" || room.kind === "goal"
  goRoom(factory, project, { id: plain ? room.id : `${room.id}/${message}`, kind: room.kind })
}

export function show(item: Item): void {
  if (item.kind === "home") return goPage(current(), "home")
  const factory = factories.get().find((each) => nameFor(each.id) === item.factory)
  if (!factory) return say("That is in a factory this device is not connected to")
  if (item.kind === "factory") return showFactory(factory.id)
  const ws = item.in ?? factory.bench.store.get().ws
  if (item.kind === "goal") return ws ? goGoal(factory, ws, item.id) : showFactory(factory.id)
  if (item.kind === "question") {
    goPage(factory, "home")
    return ui.set((state) => ({ ...state, pointed: { factory: factory.id, in: item.in ?? null, id: item.id } }))
  }
  if (item.kind === "message") return ws ? void showSaid(factory, ws, item.id) : showFactory(factory.id)
  follow({ factory: factory.id, ws, conv: nowCalled(tabId(item.kind, item.id)), pane: "" })
}
