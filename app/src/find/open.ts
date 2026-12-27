import { goTo } from "../actions"
import { goGoal, goPage } from "../rooms"
import { splitTab, typeOf } from "../tabs"
import { showFactory } from "../ui"
import type { Entry } from "./search"

/** Opens something that was found, in its own factory. */
export function openFound({ factory, ws, id }: NonNullable<Entry["open"]>, beside: boolean): void {
  showFactory(factory.id)
  if (!id && ws) return goTo(factory, ws)
  const type = typeOf(id)
  if (type?.goal && ws) return goGoal(factory, ws, splitTab(id).arg, type.goal, beside)
  if (type?.page) return goPage(factory, type.kind)
  factory.bench.open(id, { ws, beside })
}
