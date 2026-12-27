// What this window shows, whichever factory it is of: which factory, the width of the rail, what lies over the
// workbench. What belongs to one factory is in factory.ts. Text size, colours and motion are in look.ts.

import { useEffect, useState } from "react"
import { formatRoute, parseRoute, takeBootHash, type Route } from "./address"
import { WIDTHS } from "./bench/layouts"
import { activeTab, findPane } from "./bench/tree"
import type { Factory } from "./factory"
import { factories, factoryOf, here, opened } from "./here"
import { lookStore, scaleOf } from "./look"
import { readNumber, readPref, writePref } from "./prefs"
import { createStore, useStore } from "./store"
import { goalIn, homeRoom, splitTab, typeOf } from "./tabs"

export type Viewport = "phone" | "narrow" | "wide"

export type UiState = {
  /** The factory that is showing. */
  factory: string
  /** Running inside the desktop shell: leave room for the window controls. */
  shell: boolean
  /** Of the column at the left. In sixteenths of a rem, so it grows with the text. */
  railWidth: number
  railOpen: boolean
  /** The box for everything, with what stands in it when it opens. */
  palette: string | null
  /** The window that gives the panes a name. */
  arranging: boolean
  /** The list of all keys. */
  keys: boolean
  /** The tab whose name is being changed. */
  renaming: string | null
  /** Something that cannot be taken back, and waits for a yes. */
  question: Question | null
  /** The question or request that a message or a link was about. Home opens it, and then nothing is pointed at any more. */
  pointed: { factory: string; /** Its project, where that is known. */ in: string | null; id: string } | null
  /** Said once to a screen reader, and shown for a moment: what a key just did. */
  said: { text: string; at: number; seen: boolean }
}

export type Question = { title: string; text: string; yes: string; no: string; run: () => void; not?: () => void }

export const RAIL = { min: 180, max: 320, initial: 232 }

function sessionFlag(name: string, set?: boolean): boolean {
  try {
    if (set) sessionStorage.setItem(`daychain.${name}`, "1")
    return sessionStorage.getItem(`daychain.${name}`) === "1"
  } catch {
    return !!set
  }
}

function initial(): UiState {
  const asked = factoryOf(parseRoute(opened.rest).factory) ?? factoryOf(readPref("factory") ?? undefined) ?? here
  return {
    factory: asked.id,
    shell: sessionFlag("shell", opened.shell),
    railWidth: readNumber("rail", RAIL.initial, RAIL.min, RAIL.max),
    railOpen: readPref("rail-open") !== "0",
    palette: null,
    arranging: false,
    keys: false,
    renaming: null,
    question: null,
    pointed: null,
    said: { text: "", at: 0, seen: false },
  }
}

export const ui = createStore<UiState>(initial())

export function useUi<S>(select: (state: UiState) => S): S {
  return useStore(ui, select)
}

const patch = (change: Partial<UiState>) => ui.set((state) => ({ ...state, ...change }))

/** The factory that is showing. For what acts on the app as a whole: a view asks `useFactory`. */
export const current = (): Factory => factoryOf(ui.get().factory) ?? here

export function showFactory(id: string): void {
  if (!factoryOf(id) || ui.get().factory === id) return
  writePref("factory", id)
  patch({ factory: id, renaming: null })
}

// ── Viewport ─────────────────────────────────────────────────────────────────

export const PHONE_MAX = 720
export const NARROW_MAX = WIDTHS.icons * 16
/** A phone that is turned is wide and very low. */
export const LOW_MAX = 500
/** Whether this device is used with a thumb. */
const thumb = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches

/** What kind of window this is. Larger text needs more room, so it counts the width in text and not in pixels. */
export function viewport(width = window.innerWidth, scale = scaleOf(lookStore.get().text), height = window.innerHeight, touch = thumb()): Viewport {
  const room = width / scale
  return room < PHONE_MAX || (touch && height / scale < LOW_MAX) ? "phone" : room < NARROW_MAX ? "narrow" : "wide"
}

/** The size of the window, kept current. */
export function useWindowSize(): { width: number; height: number } {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useEffect(() => {
    const update = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener("resize", update)
    return () => window.removeEventListener("resize", update)
  }, [])
  return size
}

export function useViewport(): Viewport {
  const { width, height } = useWindowSize()
  const text = useStore(lookStore, (look) => look.text)
  return viewport(width, scaleOf(text), height)
}

// ── The address ──────────────────────────────────────────────────────────────

/** Where the window is: the factory, the page, the goal or the project whose panes show, and the tab in front. */
export function routeOf(factory: Factory): Route {
  const { ws: project, room } = factory.bench.store.get()
  const page = room !== "" && goalIn(room) === null
  const ws = page ? null : project
  if (!ws && !page) return { factory: factory.id, ws: null, conv: "", pane: "" }
  const { root, active } = factory.bench.space()
  const tab = activeTab(findPane(root, active))
  // What a room shows by itself does not have to be said: the page, and the result of a goal.
  const own = !tab || tab.id === "new" || (page ? tab.id === room : room !== "" && typeOf(tab.id)?.goal === "result" && `goal:${splitTab(tab.id).arg}` === room)
  if (own && room === homeRoom()) return { factory: factory.id, ws: null, conv: "", pane: "" }
  return { factory: factory.id, ws, ...(room ? { room } : {}), conv: own ? "" : tab.id, pane: "", ...(!own && tab.ws && tab.ws !== ws ? { of: tab.ws } : {}) }
}

/** Goes to a place in an address. */
export function follow(route: Route): void {
  // Another factory can have a workstream with the same id. It is not the one that was meant.
  if (route.factory && !factoryOf(route.factory)) return say("That link is for a factory this device is not connected to")
  if (route.factory) showFactory(route.factory)
  const { bench, app } = current()
  const { workstreams, loads } = app.get()
  const known = !!route.ws && workstreams.some((each) => each.id === route.ws)
  if (route.ws && !known && loads.workstreams === "ready") return say("That link is for a project that is not in this factory")
  const room = route.room ?? ""
  if (room && goalIn(room) === null && !typeOf(room)?.page) return say("That link is for a page that this app does not have")
  bench.quietly(() => {
    // Nothing said is the first page.
    if (!route.ws && !room) return void bench.go(homeRoom())
    if (room && (!route.ws || goalIn(room) !== null)) {
      bench.go(room, route.ws ?? undefined, !!route.ws && !known)
      if (route.conv) bench.open(route.conv, { ws: route.of ?? route.ws, here: true })
      return
    }
    if (!route.ws) return
    // Before the factory said what it has, the link may be right: it is shown, and not kept.
    bench.enter(route.ws, !known)
    // The second tab first, so the one the address is about ends up in front.
    if (route.pane) bench.open(route.pane, { ws: route.ws })
    if (route.conv) bench.open(route.conv, { ws: route.of ?? route.ws })
  })
}

/**
 * Whether there is a place to go back to, or forward. A browser does not say so, therefore each place in its history carries
 * its number. The highest one is kept for this window, so it is still known after a reload.
 */
export const way = createStore({ back: false, forward: false })
let at = 0
let last = 0
function stand(now: number, highest = Math.max(now, last)): void {
  at = now
  last = highest
  try {
    sessionStorage.setItem("daychain.way", String(last))
  } catch {
    // Without it the way forward is only not known after a reload.
  }
  if (way.get().back !== at > 0 || way.get().forward !== at < last) way.set(() => ({ back: at > 0, forward: at < last }))
}
const numberOf = (state: unknown): number | null => {
  const number = (state as { at?: unknown } | null)?.at
  return typeof number === "number" && Number.isInteger(number) && number >= 0 ? number : null
}
/** The window came to a place by itself: one it knows, or an address that somebody typed. */
function arrive(): void {
  const known = numberOf(history.state)
  if (known !== null) return stand(known)
  history.replaceState({ at: at + 1 }, "")
  stand(at + 1, at + 1)
}
function beginWay(): void {
  const known = numberOf(history.state)
  if (known === null) history.replaceState({ at: 0 }, "")
  let highest = 0
  try {
    highest = Number(sessionStorage.getItem("daychain.way")) || 0
  } catch {
    // See above.
  }
  stand(known ?? 0, known === null ? 0 : Math.max(known, highest))
}
export const goBack = (): void => void (way.get().back && history.back())
export const goForward = (): void => void (way.get().forward && history.forward())

function writeAddress(): void {
  const factory = current()
  const hash = formatRoute(routeOf(factory))
  const { ws, room } = factory.bench.store.get()
  if (hash === location.hash || (!ws && !room && !location.hash)) return
  if (factory.bench.how() === "replace") return history.replaceState({ at }, "", hash)
  history.pushState({ at: at + 1 }, "", hash)
  stand(at + 1, at + 1)
}

/** Keeps the address and the window the same, whichever of the two changes. */
export function watchAddress(): () => void {
  const read = () => {
    arrive()
    // A sign-in link opened in a tab that is already running arrives as a change of address.
    // It signs in a tab that has no token. A tab that has one ignores it: a link in a reply or
    // another page can change the address of a running tab, and must not change who it is.
    const boot = takeBootHash()
    if (boot.token) here.offer(boot.token)
    if (boot.shell) patch({ shell: sessionFlag("shell", true) })
    follow(parseRoute(boot.rest))
  }
  // Going back changes the address too, and then both are heard. Reading it twice changes nothing.
  window.addEventListener("popstate", read)
  window.addEventListener("hashchange", read)
  let shown = ui.get().factory
  // A factory can come while the app runs.
  const heard = new Map<Factory, () => void>()
  const hear = () => {
    for (const factory of factories.get()) if (!heard.has(factory)) heard.set(factory, factory.bench.store.subscribe(() => factory === current() && writeAddress()))
  }
  hear()
  const stops = [
    factories.subscribe(hear),
    () => heard.forEach((stop) => stop()),
    ui.subscribe(() => {
      if (ui.get().factory === shown) return
      shown = ui.get().factory
      writeAddress()
    }),
  ]
  return () => {
    window.removeEventListener("popstate", read)
    window.removeEventListener("hashchange", read)
    for (const stop of stops) stop()
  }
}

/** Runs once the tab types are registered, so what was kept and the first address can be checked against them. */
export function settleRoute(): void {
  for (const factory of factories.get()) {
    factory.bench.settle()
    const { ws, room } = factory.bench.store.get()
    // Where nobody was yet, the first page is what you come to.
    if (!ws && !room) factory.bench.go(homeRoom())
  }
  beginWay()
  follow(parseRoute(opened.rest))
}

/** A link to a place, as another person at the same factory can open it. */
export const linkTo = (route: Route): string => `${location.origin}${location.pathname}${formatRoute(route)}`

// ── What lies around and over the workbench ──────────────────────────────────

/** Shows or hides the column. A narrow window always has it as a row of signs, and a phone has its bar. */
export function toggleRail(): void {
  const state = ui.get()
  writePref("rail-open", state.railOpen ? "0" : "1")
  patch({ railOpen: !state.railOpen })
}

/** Opens the box for everything, with a sign or a word in it. False closes it. */
export const setPalette = (open: boolean | string) => patch({ palette: open === false ? null : open === true ? "" : open, keys: false })
export const setArranging = (open: boolean) => patch({ arranging: open })
export const setKeys = (open: boolean) => patch({ keys: open })
export const setQuestion = (question: Question | null) => patch({ question })
export const setRenaming = (uid: string | null) => patch({ renaming: uid })
/** Says what was done. `seen` is false when the window shows it already: then only a screen reader needs the words. */
export const say = (text: string, seen = true) => patch({ said: { text, at: Date.now(), seen } })

export function setRailWidth(width: number): void {
  const railWidth = Math.min(RAIL.max, Math.max(RAIL.min, Math.round(width)))
  writePref("rail", String(railWidth))
  patch({ railWidth })
}
