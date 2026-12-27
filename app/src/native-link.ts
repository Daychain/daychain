// The connection with the desktop app. The page tells it what every factory is doing, what is new, and what stands in the
// menu; the app tells the page what was pressed outside of it. Nothing here decides anything: a press in the menu bar is
// asked of the factory like one in the page. Loaded in the desktop app only.
//
// The forms are those of shell/ui/calls.ts, and the app refuses every other one.

import type { Attention, Id } from "@protocol"
import { call, inApp, watch, type Calls, type DesktopEvent, type Factory as Seat, type Item, type Menu, type MenuItem } from "../../shell/ui/calls"
import { ACTIONS, can, contextOf, pauseAll, perform, type Action, type Group } from "./actions"
import { unfinished } from "./derive"
import { liftable, type Factory } from "./factory"
import { factories } from "./here"
import { firstKeys, keysOf, keyStore, orderly } from "./keys"
import { lookStore, scaleOf } from "./look"
import { native } from "./native"
import { keepFar } from "./native/far"
import { keepKeys } from "./native/key"
import { dialogOpen } from "./shell/shortcuts"
import { EXAMPLE } from "./start/begun"
import { stateOfFactory } from "./states"
import { alertsOf, sinceLast, watchAlerts, type Alert } from "./native/alerts"
import { nameOf } from "./native/number"
import { idOf, nameFor, show } from "./native/show"
import { current, ui } from "./ui"
import { waitingAt, watchWaiting } from "./waiting"

// ── Names that the app takes ─────────────────────────────────────────────────

// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/gu
/** One clean line, as words.rs makes it. The app refuses a name that is not. */
export function line(text: string, most: number): string {
  const all = [...text.replace(/\s/g, " ").replace(UNSEEN, "").split(" ").filter(Boolean).join(" ")]
  return all.length <= most ? all.join("") : `${all.slice(0, most - 1).join("").trimEnd()}…`
}

// ── What the factories are doing ─────────────────────────────────────────────

/** The number at the icon is the one at Home. */
export function seatOf(factory: Factory): Seat {
  const { workstreams, connection } = factory.app.get()
  const signedIn = !!factory.login.get().token
  const state = stateOfFactory(signedIn, connection.status, workstreams)
  const reached = signedIn && connection.status === "open"
  const runs = workstreams.some((ws) => ws.state === "running")
  const stuck = workstreams.some((ws) => ws.state === "unreachable" || ws.state === "stopped")
  const held = workstreams.filter((ws) => ws.state === "paused")
  return {
    id: nameFor(factory.id),
    name: line(nameOf(factory), 40) || "Factory",
    state: !reached || state === "out" || state === "away" ? "away" : stuck ? "stuck" : state === "paused" ? "paused" : "running",
    waiting: waitingAt(factory) ?? workstreams.reduce((sum, ws) => sum + ws.waiting, 0),
    // Those of the example are played. Quitting stops nobody there, and must not ask about them.
    working: workstreams.reduce((sum, ws) => sum + (ws.id === EXAMPLE ? 0 : ws.working), 0),
    here: factory === factories.get()[0],
    may: !reached ? null : runs && factory.may("member") ? "pause" : !runs && held.some((ws) => liftable(ws).length) && factory.may("owner") ? "continue" : null,
  }
}

// ── What is new ──────────────────────────────────────────────────────────────

type News = Calls["notice_show"]["form"]
type Known = { open: Set<Id>; left: Map<Id, number>; stuck: Map<Id, string> }
export const nothingKnown = (): Known => ({ open: new Set(), left: new Map(), stuck: new Map() })

function place(factory: Factory, kind: "question" | "task", id: Id, ws: Id): Item {
  const own = nameFor(factory.id), thing = idOf(id), within = idOf(ws)
  return thing && within ? { kind, factory: own, id: thing, in: within } : { kind: "factory", factory: own }
}

/**
 * What happened since the last look: questions that opened and closed, workstreams that finished their last task, and ones that
 * stand still. The app itself remembers what it told, so what is open at a start can be handed over again.
 */
export function newsOf(factory: Factory, known: Known, day = new Date().toLocaleDateString("sv")): { tell: News[]; gone: Id[] } {
  const { workstreams, data, loads } = factory.app.get()
  const own = nameFor(factory.id)
  const tell: News[] = []
  const gone: Id[] = []
  const notice = (id: string, kind: News["kind"], text: string, open: Item) => tell.push({ id: nameFor(id), factory: own, kind, text: line(text, 200) || "Something in this factory", open })
  for (const ws of workstreams) {
    if (loads[`attention:${ws.id}`] === "ready") {
      const items: Attention[] = data[ws.id]?.attention ?? []
      for (const item of items) {
        if (item.resolved === null && !known.open.has(item.id)) {
          known.open.add(item.id)
          notice(item.id, item.kind === "engine" ? "stuck" : "needs_you", item.title, place(factory, "question", item.id, ws.id))
        } else if (item.resolved !== null && known.open.delete(item.id)) gone.push(nameFor(item.id))
      }
    }
    const left = unfinished(ws), before = known.left.get(ws.id)
    known.left.set(ws.id, left)
    if (before && !left && ws.counts.done) notice(`finished:${ws.id}:${ws.counts.done}`, "finished", `Every task in ${ws.name} is done.`, { kind: "factory", factory: own })
    const still = ws.state === "stopped" || ws.state === "unreachable", told = known.stuck.get(ws.id)
    if (still && !told) {
      // Once a day for each workstream: an engine that comes and goes calls nobody ten times.
      const id = `stuck:${ws.id}:${day}`
      known.stuck.set(ws.id, id)
      notice(id, "stuck", `${ws.name}: ${ws.reason || "its engine does not answer."}`, { kind: "factory", factory: own })
    } else if (told && ws.state === "running") {
      known.stuck.delete(ws.id)
      gone.push(nameFor(told))
    }
  }
  return { tell, gone }
}

/** An alert as the app takes it. */
function noticeOf(factory: Factory, { id, kind, says, to }: Alert): News {
  const own = nameFor(factory.id), thing = to && idOf(to.id)
  return { id: nameFor(id), factory: own, kind, text: line(says, 200) || "Something in this factory", open: to && thing ? { kind: to.kind, factory: own, id: thing, in: to.in && idOf(to.in) } : { kind: "factory", factory: own } }
}

// ── The menu ─────────────────────────────────────────────────────────────────

const MENUS: { name: Menu["name"]; groups: Group[]; ids?: string[] }[] = [
  { name: "app", groups: [], ids: ["app.settings", "app.devices", "app.record"] },
  { name: "file", groups: [], ids: ["chat.new", "tab.new", "window.new", "", "project.add", "", "tab.close", "tab.reopen", "", "app.leave"] },
  { name: "edit", groups: [], ids: ["page.find"] },
  { name: "view", groups: ["Look"] },
  { name: "Go", groups: ["Go to", "Do", "Talk"] },
  { name: "Work", groups: ["Work"] },
  { name: "Tab", groups: ["Tabs"] },
  { name: "Panes", groups: ["Panes", "Layouts"] },
  { name: "help", groups: [], ids: ["app.keys"] },
]
/** They belong to every Mac app and are in the menus already, with what they do there. */
const TAKEN = new Set(["mod+q", "mod+h", "alt+mod+h", "mod+m", "mod+z", "shift+mod+z", "mod+x", "mod+c", "mod+v", "alt+shift+mod+v", "mod+a", "ctrl+mod+f", "shift+mod+w"])
const KEY = /^(?:ctrl\+)?(?:alt\+)?(?:shift\+)?(?:mod\+)?(?:[a-z0-9[\],./;'\\`=-]|enter|escape|space|tab|backspace|up|down|left|right|home|end)$|^(?:shift\+)?f(?:[1-9]|1[0-2])$/

/** In a browser this key is the browser's, so it is only in the menu of the app and not among the keys of the page. */
const ONLY_HERE: Record<string, string> = { "page.find": "mod+f" }

/** A key as the app writes it, or none: a letter alone, a digit that stands for nine, or one the app knows nothing of. */
export function menuKey(key: string): string | undefined {
  const text = orderly(key).toLowerCase()
  return KEY.test(text) && /^(ctrl|alt|shift\+mod|mod|(shift\+)?f\d)/.test(text) && !TAKEN.has(text) ? text : undefined
}

/** The menus, made of the same list as everything else. An action that cannot be done now is there and cannot be chosen. */
export function menusOf(): Menu[] {
  const context = contextOf()
  const covered = dialogOpen()
  const taken = new Set<string>()
  const used = new Set<string>()
  const entry = (action: Action): MenuItem => {
    const key = [ONLY_HERE[action.id], ...keysOf(action, true).map(menuKey)].find((each) => each && !taken.has(each))
    if (key) taken.add(key)
    used.add(action.id)
    return { id: action.id, title: line(action.label?.(context) ?? action.name, 80), ...(key ? { key } : {}), ...(can(action, context) && (!covered || action.over) ? {} : { off: true }) }
  }
  // What takes a digit has nine meanings, and what acts on a thing has none without it.
  const fits = (action: Action) => !!action.run && action.on !== "thing" && action.on !== "task" && action.on !== "change" && action.on !== "agent" && !firstKeys(action, true).some((key) => key.endsWith("#"))
  const listed = new Set(MENUS.flatMap(({ ids = [] }) => ids))
  return MENUS.map(({ name, groups, ids }) => ({
    name,
    items: ids
      ? ids.flatMap((id): Menu["items"] => (id ? ACTIONS.filter((each) => each.id === id && factoryMay(each)).map(entry) : [{ line: true as const }]))
      : groups.flatMap((group, i): Menu["items"] => [...(i ? [{ line: true as const }] : []), ...ACTIONS.filter((each) => each.group === group && fits(each) && !listed.has(each.id) && !used.has(each.id)).map(entry)]),
  }))
}
const factoryMay = (action: Action) => action.who !== "owner" || current().may("owner")

// ── What the app says ────────────────────────────────────────────────────────

export function hear(event: DesktopEvent): void {
  if (event.event === "open") show(event.item)
  else if (event.event === "menu") {
    const action = ACTIONS.find((each) => each.id === event.id)
    if (action && (action.over || !dialogOpen())) perform(action, contextOf())
  } else if (event.event === "factory") {
    const factory = factories.get().find((each) => nameFor(each.id) === event.factory)
    if (factory) void pauseAll(factory, event.do === "pause")
  } else if (event.event === "woke") {
    // The connections of before the sleep can stand and say nothing any more.
    for (const factory of factories.get()) if (factory.login.get().token) factory.tryAgain()
  } else if (event.event === "full") alone(event.on)
  else if (event.event === "choices") void look()
}

/** In full screen the three buttons of the window are away, and the style files give their room back. */
const alone = (on: boolean) => void document.documentElement.toggleAttribute("data-full", on)

/** What the app says about itself, for the settings. */
export async function look(): Promise<void> {
  try {
    const info = await call("desktop_info", {})
    native.set((state) => ({ ...state, on: true, info }))
    alone(!!info.window.full)
  } catch (why) {
    console.error("The desktop app does not answer.", why)
  }
}

// ── Keeping it up to date ────────────────────────────────────────────────────

const quiet = (what: string) => (why: unknown) => console.error(`The desktop app did not take ${what}.`, why)

/** Connects this window. Returns the function that ends it. */
export async function link(wait = 200): Promise<() => void> {
  if (!inApp()) return () => {}
  await look()
  const main = !!native.get().info?.window.main
  // The pages have a size of text of their own, for all windows. Before that each window had one, and the two would add up.
  if ((native.get().info?.window.zoom ?? 1) !== 1) await call("zoom_set", { to: 1 }).catch(quiet("the usual size"))
  let size = 0
  const sized = () => {
    const times = scaleOf(lookStore.get().text)
    if (times !== size) void call("text_size", { times: (size = times) }).catch(quiet("the size of the text"))
  }
  const sizes = native.get().info?.calls.includes("text_size") ? (sized(), [lookStore.subscribe(sized)]) : []
  /** For a factory from before the list of notices. */
  const known = new Map<string, Known>()
  const told = new Map<string, Set<string>>()
  let menus = "", seats = "", timer: ReturnType<typeof setTimeout> | undefined, going = false, again = false

  const tell = async () => {
    const all = factories.get()
    const nextMenus = menusOf()
    if (JSON.stringify(nextMenus) !== menus) {
      menus = JSON.stringify(nextMenus)
      await call("menu_show", { menus: nextMenus }).catch(quiet("the menus"))
    }
    if (!main) return
    const next = all.map(seatOf)
    if (JSON.stringify(next) !== seats) {
      // The names first: a message about a factory the app has no name of goes nowhere.
      await call("status_show", { factories: next }).then(() => (seats = JSON.stringify(next)), quiet("the state of the factories"))
    }
    if (!seats) return
    for (const factory of all) {
      const alerts = alertsOf(factory, "app")
      if (alerts === "unknown") continue
      if (!known.has(factory.id)) (known.set(factory.id, nothingKnown()), told.set(factory.id, new Set()))
      const { tell: news, gone } = alerts === "not-there" ? newsOf(factory, known.get(factory.id)!) : sinceLast(alerts.map((alert) => noticeOf(factory, alert)), told.get(factory.id)!, ({ id }) => id)
      for (const one of news) await call("notice_show", one).catch(quiet("a message"))
      for (let at = 0; at < gone.length; at += 100) await call("notice_take_back", { factory: nameFor(factory.id), ids: gone.slice(at, at + 100) }).catch(quiet("a message that is done"))
    }
  }
  const soon = () => {
    if (going) return void (again = true)
    timer ??= setTimeout(async () => {
      timer = undefined
      going = true
      await tell().finally(() => (going = false))
      if (again) {
        again = false
        soon()
      }
    }, wait)
  }

  // Questions of every workstream count, also of those that no pane shows.
  const asked = new Map<string, { ids: string; stop: () => void }>()
  const listen = (factory: Factory) => {
    const { workstreams } = factory.app.get()
    const ids = workstreams.map((ws) => ws.id).join("\n")
    if (!main || asked.get(factory.id)?.ids === ids) return
    asked.get(factory.id)?.stop()
    for (const ws of workstreams) void factory.loadAttention(ws.id)
    asked.set(factory.id, { ids, stop: factory.show(...workstreams.map((ws) => `attention:${ws.id}`)) })
  }

  const heard = new Map<Factory, (() => void)[]>()
  const all = () => {
    for (const factory of factories.get()) {
      if (heard.has(factory)) continue
      const changed = () => (listen(factory), soon())
      heard.set(factory, [factory.app.subscribe(changed), factory.login.subscribe(changed), factory.seat.subscribe(soon), factory.bench.store.subscribe(soon), ...(main ? [watchWaiting(soon), watchAlerts(factory, soon)] : [])])
      listen(factory)
    }
    soon()
  }
  all()
  // The key of this app is made known early: the first yes at a factory is taken only from a sign-in that is a few minutes old.
  const stops = [...sizes, ...(native.get().info?.calls.includes("connections_watch") ? [keepFar()] : []), keepKeys(factories), factories.subscribe(all), ui.subscribe(soon), keyStore.subscribe(soon)]
  await watch(hear).catch(quiet("this window"))
  return () => {
    clearTimeout(timer)
    for (const stop of [...stops, ...[...heard.values()].flat(), ...[...asked.values()].map((each) => each.stop)]) stop()
  }
}
