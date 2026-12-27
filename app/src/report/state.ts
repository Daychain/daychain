// What lies over the window: the report, the news, or the tour, and at which of its cards it is. It is small, because the
// first page of the app carries it. What it opens is loaded when it is opened.

import { readPref, writePref } from "../prefs"
import { createStore } from "../store"

export type Open = "report" | "news" | "tour" | null
export const over = createStore<{ open: Open; card: number }>({ open: null, card: 0 })

export const show = (open: Open): void => over.set((state) => ({ ...state, open }))
/** Whoever reads the news has no need to be told that there are some. */
export const showNews = (): void => (seen("news"), show("news"))
export const hide = (): void => show(null)

// ── The tour, which can be left and found again ──────────────────────────────

const TOUR = "tour"
/** Where it was left. After its end it begins again. */
export const leftAt = (): number => Number(/^\d$/.exec(readPref(TOUR) ?? "")?.[0] ?? 0)

export function goTo(card: number): void {
  writePref(TOUR, String(card))
  over.set({ open: "tour", card })
}
export function beginTour(): void {
  if (due.get() === "tour") due.set(null)
  goTo(leftAt())
}
export function endTour(): void {
  writePref(TOUR, "0")
  hide()
}

// ── What this device was not told yet ────────────────────────────────────────

/** The version whose news stand first in versions.ts. */
export const NEWEST = "0.1"
const NEWS = "news"
export type Due = "news" | "tour" | null
export const due = createStore<Due>(null)

/** After an update there is something new. On a device that never had Daychain everything is, so there it is the tour. */
export function lookDue(): void {
  const told = readPref(NEWS)
  if (told === null) writePref(NEWS, NEWEST)
  due.set(told !== null && told !== NEWEST ? "news" : readPref(TOUR) === null ? "tour" : null)
}
export function seen(what: Exclude<Due, null>): void {
  if (what === "news") writePref(NEWS, NEWEST)
  else if (readPref(TOUR) === null) writePref(TOUR, "0")
  due.set(null)
}
