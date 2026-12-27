// Going somewhere. A room is a page or a goal with panes of its own, which are there again when you come back.

import type { Id } from "@protocol"
import type { Factory } from "./factory"
import { activeTab } from "./bench/tree"
import { goalIn, goalPart, goalRoom, tabId, type GoalPart } from "./tabs"
import { current, showFactory, ui, viewport } from "./ui"

/**
 * Watches whether somebody stays where he is. An answer that comes later leads on by itself only when he did: a page that
 * changes under a hand gets a press that was meant for another one. What is drawn does not say it, because a page stays while
 * the next one loads, and neither does the place alone, because he can have gone and come back. Ask once: that ends it.
 */
export function standing(): () => boolean {
  const here = (): string => {
    const factory = current()
    const { ws, room } = factory.bench.store.get()
    // A page belongs to no project, and which one was used last can change without anybody going anywhere.
    const project = room !== "" && goalIn(room) === null ? "" : (ws ?? "")
    return JSON.stringify([factory.id, room, project, activeTab(factory.bench.activePane())?.id ?? ""])
  }
  const then = here()
  let stayed = true
  const look = (): void => void (stayed &&= here() === then)
  const stops = [ui.subscribe(look), current().bench.store.subscribe(look)]
  return () => {
    stops.forEach((stop) => stop())
    return stayed
  }
}

/** Goes to another factory: to the same page there, or to where you were in it. */
export function goFactory(factory: Factory): void {
  const { room } = current().bench.store.get()
  if (room !== "" && goalIn(room) === null) factory.bench.go(room)
  showFactory(factory.id)
}

/** Goes to a page, by the kind of its tab: "home", "work". */
export function goPage(factory: Factory, page: string): void {
  showFactory(factory.id)
  factory.bench.open(page)
}

/**
 * Goes to a goal, as it was left: a new one begins in its talk. A phone shows one part at a time, and begins with the
 * result. `part` brings another one to the front, and `beside` puts a part beside what you see now.
 */
export function goGoal(factory: Factory, project: Id, goal: string, part?: GoalPart, beside = false): void {
  showFactory(factory.id)
  if (!part && !beside && viewport() !== "phone") return void factory.bench.go(goalRoom(goal), project)
  factory.bench.open(tabId(goalPart(part ?? "result")!.kind, goal), { ws: project, beside })
}
