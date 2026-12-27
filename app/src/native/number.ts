// The number of Home where Home cannot be seen. In the desktop app it stands in the menu bar and at the picture in the Dock, so the
// title of a window only says what is in it: that is how it is found in the menu Window. A browser has neither, so there the title
// of the page begins with the number.

import { inApp } from "../../../shell/ui/calls"
import { nameIn } from "../ask/name"
import { callsOf } from "../calls"
import type { Factory } from "../factory"
import { factories } from "../here"
import { goalIn, splitTab, typeOf } from "../tabs"
import { current, ui } from "../ui"
import { waitingAt, watchWaiting } from "../waiting"

const NOTHING = {} as const

/** The name of a factory as Home says it. */
export const nameOf = (factory: Factory): string => nameIn(factory, callsOf(factory).reads.get("factory.status", NOTHING).data?.name)

function roomOf(factory: Factory): string {
  const { ws, room } = factory.bench.store.get()
  const state = factory.app.get()
  if (!factory.login.get().token) return ""
  const goal = goalIn(room)
  if (goal !== null) return ws ? (callsOf(factory).reads.get("goals.get", { project: ws, goal }).data?.goal.title ?? "") : ""
  if (room) return typeOf(room)?.title({ workstream: ws ?? "", arg: splitTab(room).arg, state }) ?? ""
  return state.workstreams.find(({ id }) => id === ws)?.name ?? ""
}

export function titleOf(app = inApp()): string {
  const factory = current()
  const count = app ? 0 : (waitingAt(...factories.get()) ?? 0)
  const name = nameOf(factory)
  const last = app || factories.get().length > 1 || name !== "This factory" ? name : "Daychain"
  return `${count ? `(${count}) ` : ""}${[roomOf(factory), last].filter(Boolean).join(" · ")}`
}

/** Keeps the title of this window. Returns the function that ends it. */
export function keepTitle(wait = 150): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = (): void => void (timer ??= setTimeout(() => {
    timer = undefined
    const title = titleOf()
    if (document.title !== title) document.title = title
  }, wait))
  const heard = new Map<Factory, (() => void)[]>()
  const all = (): void => {
    for (const factory of factories.get()) if (!heard.has(factory)) heard.set(factory, [factory.app, factory.login, factory.seat, factory.bench.store].map((store) => store.subscribe(soon)))
    soon()
  }
  all()
  const stops = [factories.subscribe(all), ui.subscribe(soon), watchWaiting(soon)]
  return () => {
    clearTimeout(timer)
    for (const stop of [...stops, ...[...heard.values()].flat()]) stop()
  }
}
