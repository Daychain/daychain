import { useSyncExternalStore } from "react"
import type { Millis } from "@protocol"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY

/**
 * True for a time the calendar can hold. Times come from engine records, which are not trusted:
 * one in the wrong unit, or one that is no number, must not take a view down.
 */
export const validTime = (at: Millis) => Number.isFinite(at) && Math.abs(at) <= 8.64e15

/** The time for a `dateTime` attribute, or nothing when it is not a time the calendar can hold. */
export const isoTime = (at: Millis) => (validTime(at) ? new Date(at).toISOString() : undefined)

const UNKNOWN = "unknown time"

/** A short age: "now", "4m", "3h", "2d", "1w". A time in the future reads "now". */
export function age(at: Millis, now: Millis): string {
  if (!validTime(at)) return UNKNOWN
  const gone = now - at
  if (gone < MINUTE) return "now"
  if (gone < HOUR) return `${Math.floor(gone / MINUTE)}m`
  if (gone < DAY) return `${Math.floor(gone / HOUR)}h`
  if (gone < WEEK) return `${Math.floor(gone / DAY)}d`
  return `${Math.floor(gone / WEEK)}w`
}

// A clock of 24 hours in every language of the device: the sentences that the factory writes have it, and a page shows one
// form of a time. The nine stands as 09, so times below each other are equally wide.
const exact = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" })
const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" })

export const exactTime = (at: Millis) => (validTime(at) ? exact.format(at) : UNKNOWN)
export const clock = (at: Millis) => (validTime(at) ? time.format(at) : UNKNOWN)

const startOfDay = (at: Millis) => new Date(at).setHours(0, 0, 0, 0)

/** A stable key for the local day a moment falls on. Every time that is no time shares one key. */
export const dayKey = (at: Millis) => (validTime(at) ? startOfDay(at) : Number.NEGATIVE_INFINITY)

export function dayLabel(at: Millis, now: Millis): string {
  if (!validTime(at)) return "Unknown day"
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  return weekday.format(at)
}

export function money(amount: number): string {
  return `$${amount.toFixed(amount >= 100 ? 0 : 2)}`
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

/** A token count in short form: "950", "61.2K", "4.1M". */
export const tokens = (count: number) => compact.format(count)

export const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

// One clock for every age on the page, so they all change together.
let now = Date.now()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

function subscribe(listener: () => void) {
  listeners.add(listener)
  timer ??= setInterval(() => {
    now = Date.now()
    for (const each of [...listeners]) each()
  }, 30_000)
  return () => {
    listeners.delete(listener)
    if (!listeners.size && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}

/** The current time, refreshed every half minute. */
export function useNow(): Millis {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => now,
  )
}
