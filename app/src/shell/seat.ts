import { useCallback, useSyncExternalStore } from "react"
import { callsOf, lastHeard, useRead } from "../calls"
import type { Factory } from "../factory"
import { useFactory } from "../here"
import { nameIn } from "../ask/name"
import { useStore } from "../store"
import { sayWaits, waitingAt, watchWaiting } from "../waiting"

const NOTHING = {} as const
const HERE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
/** Where a factory runs, as a person would say it. An address of this computer says nothing to anybody. */
export const placeOf = (where: string): string => {
  // A factory can be reached through the one that serves this page. Then its own address stands last.
  const own = where.slice(where.lastIndexOf("//") + 1).replace(/^\//, "")
  return HERE.test(own) ? (/Mac/.test(navigator.platform) ? "This Mac" : "This computer") : own
}

/** What a factory is called and where it is. It is asked for its own name as long as nobody gave it one here. */
export const seatOf = (factory: Factory): { name: string; where: string } => ({ name: nameIn(factory, callsOf(factory).reads.get("factory.status", NOTHING).data?.name), where: placeOf(factory.seat.get().where) })

export function useSeat(): { name: string; where: string } {
  const factory = useFactory()
  useStore(factory.seat, (seat) => seat)
  useRead("factory.status", NOTHING)
  return seatOf(factory)
}

/** How another factory is, in a few words: only what somebody has to know before going there. */
export function stateIn(factory: Factory): string {
  const { where } = seatOf(factory)
  if (!factory.login.get().token) return "Nobody is signed in there"
  const { is, heard } = callsOf(factory).status.get()
  if (is === "away") return heard ? `Does not answer. ${lastHeard(heard)}` : "Does not answer"
  return [where, sayWaits(waitingAt(factory) ?? 0)].filter(Boolean).join(". ")
}

/** The same for a line that stays on the page, and so has to follow it. */
export function useStateIn(factory: Factory): string {
  const subscribe = useCallback(
    (tell: () => void) => {
      const stops = [factory.login.subscribe(tell), factory.seat.subscribe(tell), callsOf(factory).status.subscribe(tell), watchWaiting(tell)]
      return () => stops.forEach((stop) => stop())
    },
    [factory],
  )
  return useSyncExternalStore(subscribe, () => stateIn(factory))
}
