// Everything a person can do in the app, as one list. Menus, buttons, the right mouse button, the box for everything, the
// keys and the list of keys in the settings are all made from it, so an action has one name, one sentence and one key
// wherever it stands.
//
// `calls` names the operation of the service that an action stands for, by its name in api/operations. Null: it only
// changes this window or this device, and the service has no part in it.

import type { Id, Role } from "@protocol"
import { READY, type Layout } from "./bench/layouts"
import { activeTab, allTabs, beside, panes, type Pane, type Side, type Tab } from "./bench/tree"
import { liftable, whyHeld, type Factory } from "./factory"
import { enterPane, goPart, settleFocus } from "./focus"
import { factories } from "./here"
import { isHideable, setHidden } from "./hidden"
import { hint } from "./keys"
import { native, newWindow } from "./native"
import { stepText, setLook, toggleTheme } from "./look"
import type { Name } from "./calls"
import type { Operation } from "./operations"
import { goFactory, goGoal } from "./rooms"
import { isPinned, pinGoal, pinKey } from "./goals"
import { toTalk } from "./goal/toTalk"
import { toForeman } from "./messages/ways"
import { dataOf } from "./state"
import { goalIn, goalRoom, pageTypes, splitTab, tabId, typeOf } from "./tabs"
import type { MenuItem } from "./ui/Menu"
import { current, goBack, goForward, linkTo, routeOf, say, setArranging, setKeys, setPalette, setQuestion, setRenaming, showFactory, toggleRail, ui, viewport, way } from "./ui"

/** Something that can be opened, pointed at, or acted on. */
export type Thing = { kind: "goal" | "task" | "change" | "agent" | "workstream" | "page"; ws: Id | null; id: string; arg: string }

/** The tabs that show one thing, by what the thing is. */
const SHOWS: Record<string, Thing["kind"]> = { "goal-task": "task", review: "change", colleague: "agent" }

export function thingOf(ws: Id | null, id: string): Thing {
  const { kind, arg } = splitTab(id)
  if (!id) return { kind: "workstream", ws, id: "foreman", arg: ws ?? "" }
  if (arg && (kind === "goal" || typeOf(id)?.goal)) return { kind: "goal", ws, id: goalRoom(arg), arg }
  return { kind: (arg && SHOWS[kind]) || "page", ws, id, arg }
}

/** How an element says which thing it stands for, so that pointing, right click and the hover card work on it. */
export const thingMark = (ws: Id | null, id: string, factory?: Factory) => ({ "data-thing": `${ws ?? ""}|${id}`, ...(factory ? { "data-of": factory.id } : {}) })
/** Whose thing it is. A list over all factories says it with the mark, everywhere else it is the one that shows. */
export function factoryOf(element: Element | null, otherwise: Factory): Factory {
  const id = element?.closest<HTMLElement>("[data-thing]")?.dataset.of
  return factories.get().find((each) => each.id === id) ?? otherwise
}
export function readThing(element: Element | null): Thing | null {
  const mark = element?.closest<HTMLElement>("[data-thing]")?.dataset.thing
  if (mark === undefined) return null
  const line = mark.indexOf("|")
  return thingOf(mark.slice(0, line) || null, mark.slice(line + 1))
}

export type Context = {
  factory: Factory
  pane: Pane
  tab: Tab | null
  /** What a menu was opened on, or what the tab in front shows. */
  thing: Thing | null
  /** The digit of a key that takes one. */
  digit: number
}

export type Group = "Do" | "Go to" | "Talk" | "Work" | "Tabs" | "Panes" | "Layouts" | "Look" | "App"

export type Action = {
  /** Never changes: keys are kept by it. */
  id: string
  name: string
  /** What it does, in one plain sentence. */
  does: string
  group: Group
  /** Other words that people look for it by: "cost" for the limits, "undo" for taking something back. */
  find?: string
  /** Where it applies. "tab" and "pane": in their menus. A kind of thing: in the menu of such a thing. */
  on: "app" | "pane" | "tab" | "thing" | "goal" | "task" | "change" | "agent" | "workstream"
  /** The least role that may do it. */
  who: Role
  /** The operation of the service it stands for, or null for what stays on this device. */
  calls: Operation | Name | null
  /** The same on every keyboard, or one set for Apple keyboards and one for the others. The first one is printed. */
  keys?: string[] | { mac: string[]; other: string[] }
  /** The key works in the desktop app only: in a browser it belongs to the browser. */
  desktop?: true
  /** The key works over a dialog too. */
  over?: true
  /** The key goes on while it is held. Only for what moves or changes a size. */
  repeats?: true
  /** A view does it, and this is the tab with that view. */
  view?: string
  /** Whether it can be done now. */
  when?: (context: Context) => boolean
  /** The name for now, where it says which way it goes. */
  label?: (context: Context) => string
  run?: (context: Context) => void
}

const open = (id: string) => ({ factory, tab }: Context) => factory.bench.open(id, { ws: tab?.ws ?? factory.bench.store.get().ws })
const several = ({ factory }: Context) => panes(factory.bench.space().root).length > 1
const hasTab = ({ tab }: Context) => !!tab
const inWorkstream = ({ factory }: Context) => !!factory.bench.store.get().ws

export async function copy(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    say(`${what} copied`)
  } catch {
    say("This window may not use the clipboard")
  }
}

const inGroup = ({ tab }: Context) => !!tab?.group
/** The group beside a tab: the nearest at its left, or else at its right. */
function nearestGroup(pane: Pane, tab: Tab): string | null {
  const at = pane.tabs.indexOf(tab)
  return pane.tabs.slice(0, at).findLast((each) => each.group)?.group ?? pane.tabs.slice(at).find((each) => each.group)?.group ?? null
}

/** `tab`: where it stands, when its action has the name of the screen of before. */
const place = (id: string, name: string, does: string, calls: Operation, tab = id): Action => ({
  id: `go.${id}`,
  name,
  does,
  group: "Go to",
  on: "app",
  who: "viewer",
  calls,
  when: inWorkstream,
  run: open(tab),
})

const SIDES: { side: Side; to: string; key: string }[] = [
  { side: "left", to: "at the left", key: "Left" },
  { side: "right", to: "at the right", key: "Right" },
  { side: "up", to: "above", key: "Up" },
  { side: "down", to: "below", key: "Down" },
]
const GROW: Record<Side, string> = { left: "Wider to the left", right: "Wider to the right", up: "Taller to the top", down: "Taller to the bottom" }

/** Goes to a page, whichever the action was asked for from. */
const page = (kind: string) => ({ factory }: Context) => factory.bench.open(kind)

/** Arranges the goal you are in. From a page it goes to the goal that was opened last, or else to the lists of the project. */
function arrange(factory: Factory, layout: Layout): void {
  const { ws, room } = factory.bench.store.get()
  const last = factory.bench.lastGoal()
  if (room !== "" && goalIn(room) === null) {
    if (last && layout.id !== "follow") factory.bench.go(goalRoom(last.goal), last.ws)
    else factory.bench.enter(ws)
  }
  factory.bench.apply(layout)
  say(`Arranged as “${layout.name}”`, false)
}

/** Those who work are asked for first. When nobody does, the panes are arranged around the talk. */
function follow(factory: Factory, layout: Layout): void {
  void import("./team/following")
    .then(({ followWork }) => followWork(factory))
    .then(
      (arranged) => (arranged ? say(`Arranged as “${layout.name}”`, false) : arrange(factory, layout)),
      () => arrange(factory, layout),
    )
}

/** What the first page does itself: it goes there, and asks it once it is there. */
const atHome = (id: string) => (context: Context): void => {
  page("home")(context)
  soon(id)
}

export const ACTIONS: Action[] = [
  // ── Go to ──
  { id: "box.open", name: "Find or do anything", does: "Opens the box that finds everything and does everything.", group: "Go to", on: "app", who: "viewer", calls: null, keys: ["Mod+K"], over: true, run: () => setPalette(ui.get().palette === null) },
  place("tasks", "Tasks", "Everything that is to be done in this project, by how it stands.", "tasks.list", "goal-plan"),
  place("changes", "Changes", "What was made in this project, the newest first.", "tasks.list", "goal-changes"),
  place("team", "What everybody says", "What colleagues say to each other about the work on this project.", "messages.list", "everyone"),
  place("settings", "How this project is set up", "Its folder, and how it is prepared and checked.", "projects.list", "setting:project"),
  place("spend", "Spend", "What this project cost, and where it went.", "spending.get", "setting:money"),
  { id: "go.back", name: "Back", does: "Goes to where you were before.", group: "Go to", on: "app", who: "viewer", calls: null, keys: ["Mod+["], when: () => way.get().back, run: goBack },
  { id: "go.forward", name: "Forward", does: "Goes on to where you came back from.", group: "Go to", on: "app", who: "viewer", calls: null, keys: ["Mod+]"], when: () => way.get().forward, run: goForward },
  {
    id: "factory.go",
    name: "Factory by number",
    does: "Shows the first to the ninth factory of your list.",
    group: "Go to",
    on: "app",
    who: "viewer",
    calls: null,
    keys: ["Mod+#"],
    when: ({ digit }) => factories.get().length > 1 && !!factories.get()[digit - 1],
    run: ({ digit }) => goFactory(factories.get()[digit - 1]!),
  },

  // ── Do ──
  {
    id: "waits.next",
    name: "Go to what waits for you",
    does: "The first question, ready to answer.",
    group: "Do",
    find: "approve answer decide inbox",
    on: "app",
    who: "viewer",
    calls: "questions.list",
    keys: ["Mod+Shift+A"],
    run: atHome("waits.next"),
  },
  {
    id: "goal.keep",
    name: "Keep at the top of the column",
    does: "It stands first among the goals, on this device.",
    group: "Work",
    find: "pin favourite star",
    on: "goal",
    who: "viewer",
    calls: null,
    when: ({ thing }) => !!thing?.ws,
    label: (context) => (isPinned(keyOfGoal(context)) ? "Let go from the top of the column" : "Keep at the top of the column"),
    run: (context) => pinGoal(keyOfGoal(context), !isPinned(keyOfGoal(context))),
  },

  {
    id: "pause.all",
    name: "Pause everything in this factory",
    does: "Whoever is at work finishes the step. Nothing new starts.",
    group: "Do",
    find: "stop halt emergency",
    on: "app",
    who: "member",
    calls: "work.pause",
    when: ({ factory }) => factory.app.get().workstreams.some((ws) => ws.state === "running" || (ws.state === "paused" && factory.may("owner") && liftable(ws).length > 0)),
    label: ({ factory }) => (runs(factory) ? "Pause everything in this factory" : "Let everything in this factory go on"),
    run: ({ factory }) => void pauseAll(factory, runs(factory)),
  },

  // ── Talk ──
  { id: "chat.open", name: "Talk with Quin", does: "The latest talk about this project.", group: "Talk", on: "app", who: "viewer", calls: "chats.get", when: inWorkstream, run: open("foreman") },
  { id: "chat.new", name: "New talk with Quin", does: "Begins a new one. Earlier talks stay.", group: "Talk", on: "app", who: "member", calls: "chats.create", keys: { mac: ["Mod+N", "Ctrl+Shift+N"], other: ["Mod+N", "Alt+Shift+N"] }, when: inWorkstream, run: open("foreman:new") },
  { id: "chat.stop", name: "Stop the answer", does: "Quin stops writing. What is written stays.", group: "Talk", on: "app", who: "member", calls: "chats.stop", keys: ["Mod+."], view: "foreman" },

  // ── Work ──
  {
    id: "work.pause",
    name: "Pause the project",
    does: "Nothing new starts there. What is being done goes on to its end.",
    group: "Work",
    on: "workstream",
    who: "member",
    calls: "work.pause",
    when: ({ factory, thing }) => streamOf(factory, thing)?.state === "running",
    run: ({ factory, thing }) => void pauseWork(factory, thing!.ws!, true),
  },
  {
    id: "work.resume",
    name: "Let the project go on",
    does: "Shows why it stands still, and starts it again when you say so.",
    group: "Work",
    on: "workstream",
    who: "owner",
    calls: "work.resume",
    when: ({ factory, thing }) => streamOf(factory, thing)?.state === "paused",
    run: ({ factory, thing }) => void pauseWork(factory, thing!.ws!, false),
  },
  { id: "tasks.filter", name: "Filter the tasks", does: "Shows only tasks with a state, or of one colleague.", group: "Work", on: "app", who: "viewer", calls: "tasks.list", keys: ["F"], view: "work" },
  { id: "tasks.clear", name: "Clear the filter", does: "Shows all tasks again.", group: "Work", on: "app", who: "viewer", calls: null, keys: ["Shift+F"], view: "work" },
  { id: "thing.open", name: "Open", does: "Opens it in the pane for its kind.", group: "Work", on: "thing", who: "viewer", calls: null, when: (context) => !isOpenGoal(context), run: ({ factory, thing }) => thing && openThing(factory, thing) },
  { id: "thing.beside", name: "Open beside", does: "Opens it in a pane of its own, beside this one.", group: "Work", on: "thing", who: "viewer", calls: null, when: (context) => viewport() !== "phone" && !isOpenGoal(context), run: ({ factory, thing }) => thing && openThing(factory, thing, true) },
  { id: "task.change", name: "Open its change", does: "What was written for this task, and what others said about it.", group: "Work", on: "task", who: "viewer", calls: "changes.diff", run: ({ factory, thing }) => thing && factory.bench.open(tabId("review", thing.arg), { ws: thing.ws }) },
  { id: "change.task", name: "Open its task", does: "What was asked for, and when it is done.", group: "Work", on: "change", who: "viewer", calls: "tasks.get", run: ({ factory, thing }) => thing && factory.bench.open(tabId("goal-task", thing.arg), { ws: thing.ws }) },
  { id: "thing.ask", name: "Ask Quin about it", does: "Goes to the talk, with its name in the field. Nothing is sent yet.", group: "Work", on: "thing", who: "member", calls: "chats.send", when: ({ thing }) => !!thing?.ws && thing.kind !== "page" && thing.kind !== "goal", run: ({ factory, thing }) => thing && askAbout(factory, thing) },
  { id: "thing.link", name: "Copy a link to it", does: "A link that opens it for everybody who may see it.", group: "Work", on: "thing", who: "viewer", calls: null, run: ({ factory, thing }) => thing && void copy(linkTo({ factory: factory.id, ws: thing.ws ?? factory.bench.store.get().ws, ...(thing.kind === "goal" ? { room: thing.id, conv: "" } : { conv: thing.id }), pane: "" }), "Link") },
  { id: "thing.id", name: "Copy its id", does: "The short name that agents and the command line use for it.", group: "Work", on: "thing", who: "viewer", calls: null, when: ({ thing }) => !!thing?.arg, run: ({ thing }) => thing && void copy(thing.arg, thing.arg) },

  // ── Tabs ──
  { id: "tab.new", name: "New tab", does: "A tab with what you opened lately and a field to search in.", group: "Tabs", on: "pane", who: "viewer", calls: null, keys: { mac: ["Mod+T", "Ctrl+Shift+T"], other: ["Mod+T", "Alt+Shift+T"] }, run: ({ factory, pane }) => newTabIn(factory, pane.id) },
  { id: "tab.close", name: "Close the tab", does: "Closes it. It can be brought back.", group: "Tabs", on: "tab", who: "viewer", calls: null, keys: { mac: ["Mod+W", "Ctrl+Shift+W"], other: ["Mod+W", "Alt+Shift+W"] }, when: ({ tab }) => !!tab && !tab.pinned, run: ({ factory, tab }) => tab && factory.bench.close(tab.uid) },
  {
    id: "tab.others",
    name: "Close the others",
    does: "Closes every other tab of this pane that is not pinned.",
    group: "Tabs",
    on: "tab",
    who: "viewer",
    calls: null,
    when: ({ pane, tab }) => pane.tabs.some((each) => each !== tab && !each.pinned),
    run: ({ factory, pane, tab }) => factory.bench.close(...pane.tabs.filter((each) => each !== tab && !each.pinned).map((each) => each.uid)),
  },
  {
    id: "tab.reopen",
    name: "Bring back the closed tab",
    does: "Opens the tab you closed last, where it was. Again for the one before.",
    group: "Tabs",
    on: "app",
    who: "viewer",
    calls: null,
    keys: { mac: ["Mod+Shift+T", "Ctrl+Shift+Z"], other: ["Mod+Shift+T", "Alt+Shift+R"] },
    when: ({ factory }) => factory.bench.store.get().closed.length > 0,
    run: ({ factory }) => void factory.bench.reopen(),
  },
  { id: "tab.rename", name: "Rename the tab", does: "Your own name for it, on this device. Empty gives the first name back.", group: "Tabs", on: "tab", who: "viewer", calls: null, keys: ["F2"], when: hasTab, run: ({ tab }) => tab && setRenaming(tab.uid) },
  { id: "tab.pin", name: "Pin the tab", does: "A pinned tab stands first and cannot be closed by accident.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: ({ tab }) => !!tab && tab.id !== "new", label: ({ tab }) => (tab?.pinned ? "Unpin the tab" : "Pin the tab"), run: ({ factory, tab }) => tab && factory.bench.pin(tab.uid, !tab.pinned) },
  { id: "tab.next", name: "Next tab", does: "The next tab of this pane.", group: "Tabs", on: "app", who: "viewer", calls: null, keys: { mac: ["Ctrl+Tab", "Mod+Shift+]"], other: ["Mod+Tab", "Mod+PageDown"] }, when: ({ pane }) => pane.tabs.length > 1, repeats: true, run: ({ factory }) => factory.bench.turnTab(1) },
  { id: "tab.last", name: "Previous tab", does: "The tab before this one.", group: "Tabs", on: "app", who: "viewer", calls: null, keys: { mac: ["Ctrl+Shift+Tab", "Mod+Shift+["], other: ["Shift+Mod+Tab", "Mod+PageUp"] }, when: ({ pane }) => pane.tabs.length > 1, repeats: true, run: ({ factory }) => factory.bench.turnTab(-1) },
  {
    id: "tab.go",
    name: "Tab by number",
    does: "The first to the ninth tab of this pane.",
    group: "Tabs",
    on: "app",
    who: "viewer",
    calls: null,
    keys: { mac: ["Ctrl+#"], other: ["Alt+#"] },
    when: ({ pane, digit }) => !!pane.tabs[digit - 1],
    run: ({ factory, pane, digit }) => factory.bench.select(pane.id, pane.tabs[digit - 1]!.uid),
  },
  { id: "tab.earlier", name: "Move the tab to the left", does: "One place earlier among its neighbours.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: ({ pane, tab }) => !!tab && pane.tabs[0] !== tab, repeats: true, run: ({ factory, tab }) => tab && factory.bench.shift(tab.uid, -1) },
  { id: "tab.later", name: "Move the tab to the right", does: "One place later among its neighbours.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: ({ pane, tab }) => !!tab && pane.tabs[pane.tabs.length - 1] !== tab, repeats: true, run: ({ factory, tab }) => tab && factory.bench.shift(tab.uid, 1) },
  { id: "tab.group", name: "Begin a group with the tab", does: "Tabs of a group stand beside each other under one name, and fold to it.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: ({ tab }) => !!tab && !tab.pinned && !tab.group, run: ({ factory, tab }) => tab && setRenaming(factory.bench.group(tab.uid, "new")) },
  {
    id: "tab.join",
    name: "Add the tab to a group",
    does: "Puts it into the group that stands nearest.",
    group: "Tabs",
    on: "tab",
    who: "viewer",
    calls: null,
    when: ({ pane, tab }) => !!tab && !tab.pinned && !tab.group && !!nearestGroup(pane, tab),
    label: ({ pane, tab }) => `Add the tab to “${pane.groups?.[(tab && nearestGroup(pane, tab)) ?? ""]?.name ?? "a group"}”`,
    run: ({ factory, pane, tab }) => tab && void factory.bench.group(tab.uid, nearestGroup(pane, tab)),
  },
  { id: "tab.ungroup", name: "Take the tab out of its group", does: "It stands behind the group then.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: inGroup, run: ({ factory, tab }) => tab && void factory.bench.group(tab.uid, null) },
  { id: "tab.group-name", name: "Name the group", does: "A name of your own for the group of this tab.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: inGroup, run: ({ tab }) => tab && setRenaming(tab.group!) },
  { id: "tab.group-fold", name: "Fold the group", does: "Only its name and the tab in front stay. The same again shows all of it.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: inGroup, label: ({ pane, tab }) => (pane.groups?.[tab?.group ?? ""]?.folded ? "Show the whole group" : "Fold the group"), run: ({ factory, pane, tab }) => tab && factory.bench.fold(pane.id, tab.group!) },
  { id: "tab.group-close", name: "Close the group", does: "Closes all its tabs. They can be brought back.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: inGroup, run: ({ factory, pane, tab }) => factory.bench.close(...pane.tabs.filter((each) => each.group === tab?.group).map((each) => each.uid)) },
  {
    id: "tab.hide",
    name: "Hide this page",
    does: "For a page you do not use. The search box still finds it, and the settings show it again.",
    group: "Tabs",
    on: "tab",
    who: "viewer",
    calls: null,
    when: ({ tab }) => !!tab?.pinned && isHideable(`page.${tab.id}`),
    run: ({ factory, pane, tab }) => {
      const page = `page.${tab?.id}`
      if (!tab || !isHideable(page)) return
      const next = pane.tabs.find((each) => each !== tab)
      if (pane.active === tab.uid && next) factory.bench.select(pane.id, next.uid)
      setHidden(page, true)
      say("Hidden. Settings, Look shows it again")
    },
  },
  { id: "tab.window", name: "Open the tab in a new window", does: "The same in a window of its own. This one stays as it is.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: ({ tab }) => !!tab && tab.id !== "new", run: ({ factory, tab }) => tab && newWindow({ ...routeOf(factory), conv: tab.id, pane: "", ...(tab.ws ? { of: tab.ws } : {}) }) },
  ...SIDES.map(
    ({ side, to, key }): Action => ({
      id: `tab.to-${side}`,
      name: `Move the tab to the pane ${to}`,
      does: "Without a pane there it gets one of its own.",
      group: "Tabs",
      on: "tab",
      who: "viewer",
      calls: null,
      keys: { mac: [`Alt+Shift+Mod+${key}`], other: [`Alt+Shift+Mod+${key}`] },
      when: ({ factory, pane, tab }) => !!tab && (pane.tabs.length > 1 || !!beside(factory.bench.space().root, pane.id, side)),
      run: ({ factory, tab }) => tab && factory.bench.push(tab.uid, side),
    }),
  ),
  { id: "tab.link", name: "Copy a link to this tab", does: "A link that opens it for everybody who may see it.", group: "Tabs", on: "tab", who: "viewer", calls: null, when: ({ tab }) => !!tab && tab.id !== "new", run: ({ factory, tab }) => tab && void copy(linkTo({ ...routeOf(factory), conv: tab.id, pane: "", ...(tab.ws ? { of: tab.ws } : {}) }), "Link") },

  // ── Panes ──
  { id: "pane.right", name: "Split to the right", does: "A new pane at the right of this one.", group: "Panes", on: "pane", who: "viewer", calls: null, keys: ["Mod+D"], run: ({ factory, pane }) => splitTo(factory, "right", pane.id) },
  { id: "pane.down", name: "Split down", does: "A new pane below this one.", group: "Panes", on: "pane", who: "viewer", calls: null, keys: ["Shift+Mod+D"], run: ({ factory, pane }) => splitTo(factory, "down", pane.id) },
  {
    id: "pane.full",
    name: "Full size",
    does: "Shows this pane alone, and puts the others back when you do it again.",
    group: "Panes",
    on: "pane",
    who: "viewer",
    calls: null,
    keys: ["Shift+Mod+Enter"],
    when: (context) => several(context) && viewport() === "wide",
    label: ({ factory }) => (factory.bench.space().full ? "Show all panes" : "Full size"),
    run: ({ factory, pane }) => factory.bench.full(factory.bench.space().full ? null : pane.id),
  },
  {
    id: "pane.talk",
    name: "Only the conversation",
    does: "Shows the conversation alone, and puts the others back when you do it again.",
    group: "Panes",
    on: "app",
    who: "viewer",
    calls: null,
    keys: { mac: ["Alt+Mod+B"], other: ["Alt+Shift+B"] },
    when: (context) => several(context) && viewport() === "wide",
    run: ({ factory }) => {
      const talk = panes(factory.bench.space().root).find((pane) => pane.role === "talk")
      factory.bench.full(factory.bench.space().full ? null : (talk?.id ?? null))
    },
  },
  ...SIDES.map(
    ({ side, to, key }): Action => ({
      id: `pane.go-${side}`,
      name: `Go to the pane ${to}`,
      does: "Moves you there, and the keys with you.",
      group: "Panes",
      on: "app",
      who: "viewer",
      calls: null,
      keys: { mac: [`Alt+Mod+${key}`, `Ctrl+Shift+${key}`], other: [`Alt+Shift+${key}`] },
      repeats: true,
      when: ({ factory }) => !!beside(factory.bench.space().root, factory.bench.space().active, side),
      run: ({ factory }) => void (factory.bench.step(side) && enterPane(factory.bench.space().active)),
    }),
  ),
  { id: "part.next", name: "To the next part of the window", does: "From the column to the top bar, and on through the panes.", group: "Panes", on: "app", who: "viewer", calls: null, keys: ["F6"], find: "focus keyboard", run: () => goPart(1) },
  { id: "part.before", name: "To the part before", does: "The same way, back.", group: "Panes", on: "app", who: "viewer", calls: null, keys: ["Shift+F6"], find: "focus keyboard", run: () => goPart(-1) },
  { id: "pane.back", name: "Back to the last pane", does: "The pane you were in before this one.", group: "Panes", on: "app", who: "viewer", calls: null, when: ({ factory }) => !!factory.bench.before(true), run: ({ factory }) => void (factory.bench.back(true) && enterPane(factory.bench.space().active)) },
  ...SIDES.map(
    ({ side, key }): Action => ({
      id: `pane.grow-${side}`,
      name: GROW[side],
      does: "Moves the line between this pane and the one beside it.",
      group: "Panes",
      on: "app",
      who: "viewer",
      calls: null,
      keys: { mac: [`Ctrl+Mod+${key}`], other: [`Alt+Mod+${key}`] },
      repeats: true,
      when: several,
      run: ({ factory }) => factory.bench.grow(side),
    }),
  ),
  { id: "pane.even", name: "Even out", does: "Gives every pane the same room.", group: "Panes", on: "pane", who: "viewer", calls: null, keys: { mac: ["Alt+Mod+E"], other: ["Alt+Shift+E"] }, when: several, run: ({ factory }) => factory.bench.even() },
  { id: "pane.rename", name: "Name the pane", does: "A name of your own at the head of the pane.", group: "Panes", on: "pane", who: "viewer", calls: null, run: ({ pane }) => setRenaming(pane.id) },
  { id: "pane.close", name: "Close the pane", does: "Closes it with its tabs. They can be brought back.", group: "Panes", on: "pane", who: "viewer", calls: null, keys: ["Shift+Mod+X"], when: several, run: ({ factory, pane }) => factory.bench.closePane(pane.id) },

  // ── Layouts ──
  ...READY.map(
    (layout, i): Action => ({
      id: `layout.${layout.id}`,
      name: `Arrange: ${layout.name}`,
      does: layout.does,
      group: "Layouts",
      find: "layout panes",
      on: "app",
      who: "viewer",
      calls: null,
      keys: { mac: [`Alt+Mod+${i + 1}`], other: [`Alt+Shift+${i + 1}`] },
      when: inWorkstream,
      run: ({ factory }) => (layout.id === "follow" ? follow(factory, layout) : arrange(factory, layout)),
    }),
  ),
  { id: "layout.keep", name: "Keep this arrangement", does: "Gives the panes and tabs a name, so one click brings them back for any goal.", group: "Layouts", on: "app", who: "viewer", calls: null, when: inWorkstream, run: () => setArranging(true) },
  { id: "layout.begin", name: "Arrange as it was in the beginning", does: "The panes that this page or goal begins with. What you opened can be brought back.", group: "Layouts", find: "reset layout", on: "app", who: "viewer", calls: null, when: () => viewport() === "wide", run: ({ factory }) => (factory.bench.begin(), say("As it was in the beginning")) },
  { id: "layout.back", name: "Put back as it was", does: "The panes as they were before the last change of them. Again for the one before.", group: "Layouts", on: "app", who: "viewer", calls: null, keys: { mac: ["Alt+Mod+Z"], other: ["Alt+Shift+Z"] }, when: ({ factory }) => factory.bench.space().past.length > 0, run: ({ factory }) => void (factory.bench.putBack() && (say("Put back as it was", false), true)) },

  // ── Look ──
  { id: "rail.toggle", name: "Show or hide the column", does: "The column at the left.", group: "Look", on: "app", who: "viewer", calls: null, keys: ["Mod+B"], when: () => viewport() === "wide", run: toggleRail },
  { id: "look.theme", name: "Dark or light", does: "Changes between dark and light.", group: "Look", on: "app", who: "viewer", calls: null, run: toggleTheme },
  { id: "look.larger", name: "Larger text", does: "One size up. Everything grows with it.", group: "Look", on: "app", who: "viewer", calls: null, keys: ["Mod+=", "Shift+Mod+="], desktop: true, over: true, repeats: true, run: () => stepText(1) },
  { id: "look.smaller", name: "Smaller text", does: "One size down.", group: "Look", on: "app", who: "viewer", calls: null, keys: ["Mod+-"], desktop: true, over: true, repeats: true, run: () => stepText(-1) },
  { id: "look.normal", name: "Normal text size", does: "The size the app came with.", group: "Look", on: "app", who: "viewer", calls: null, keys: ["Mod+0"], desktop: true, over: true, run: () => setLook("text", "normal") },

  // ── App ──
  { id: "window.new", name: "New window", does: "Another window with what you see now. Each keeps its own panes.", group: "App", on: "app", who: "viewer", calls: null, find: "second", run: ({ factory }) => newWindow(routeOf(factory)) },
  { id: "page.find", name: "Find in this window", does: "Marks the places where a word stands.", group: "App", on: "app", who: "viewer", calls: null, when: () => native.get().on, run: () => native.set((state) => ({ ...state, finding: true })) },
  { id: "app.keys", name: "All keys", does: "Every key and what it does.", group: "App", on: "app", who: "viewer", calls: null, keys: ["?", "Mod+/"], run: () => setKeys(true) },
  { id: "app.leave", name: "Sign out", does: "Signs this device out of the factory. What you typed and arranged here is thrown away.", group: "App", on: "app", who: "viewer", calls: null, run: ({ factory }) => leave(factory) },
]

/** The actions of a screen, from its `tabs.tsx`. One with the same id takes the place of the first. */
export function registerActions(actions: readonly Action[]): void {
  for (const action of actions) {
    const at = ACTIONS.findIndex((each) => each.id === action.id)
    if (at < 0) ACTIONS.push(action)
    else ACTIONS[at] = action
  }
}

export const actionOf = (id: string): Action => {
  const action = ACTIONS.find((each) => each.id === id)
  if (!action) throw new Error(`There is no action ${id}.`)
  return action
}

/** The goal whose room you are in. It is open already. */
const isOpenGoal = ({ factory, thing }: Context): boolean => {
  const { ws, room } = factory.bench.store.get()
  return thing?.kind === "goal" && thing.ws === ws && goalIn(room) === thing.arg
}
const keyOfGoal = ({ factory, thing }: Context): string => pinKey({ factory, project: { id: thing?.ws ?? "" }, goal: { id: thing?.arg ?? "" } })

/** The action `go.<kind>` of every page that a screen brought. The one of before with the same name makes room for it. */
export function registerPages(): void {
  registerActions(
    pageTypes()
      .filter(({ page: info }) => !info!.phone)
      .map(({ kind, title, page: info }): Action => ({
        id: `go.${kind}`,
        name: title({ workstream: "", arg: "", state: current().app.get() }),
        does: info!.does,
        group: "Go to",
        ...(info!.find ? { find: info!.find } : {}),
        on: "app",
        who: "viewer",
        calls: null,
        ...(info!.keys ? { keys: info!.keys } : kind === "home" ? { keys: ["Mod+Shift+H"] } : {}),
        run: page(kind),
      })),
  )
}

const runs = (factory: Factory): boolean => factory.app.get().workstreams.some((ws) => ws.state === "running")
const streamOf = (factory: Factory, thing: Thing | null) => (thing?.ws ? factory.app.get().workstreams.find((each) => each.id === thing.ws) : undefined)

/** Pauses at once. Before it goes on, the person sees what held it. Resolves when the factory answered or nobody wants it. */
export async function pauseWork(factory: Factory, ws: Id, paused: boolean): Promise<void> {
  const stream = factory.app.get().workstreams.find((each) => each.id === ws)
  const send = async () => {
    const failure = await factory.setPaused(ws, paused)
    say(failure ? failure.error : `${stream?.name ?? ws} ${paused ? "is paused" : "goes on"}`)
  }
  if (paused) return send()
  const why = whyHeld(stream)
  setQuestion({ title: `Let ${stream?.name ?? ws} go on?`, text: `${why ? `It stands still because ${why}.` : stream?.reason || "The factory does not say why it stands still."} New work starts at once.`, yes: "Go on", no: "Leave it paused", run: () => void send() })
}

/** Everything in a factory at once, as the menu bar asks for it. Whoever lets it go on sees first what held it. */
export async function pauseAll(factory: Factory, paused: boolean): Promise<void> {
  const all = factory.app.get().workstreams.filter((ws) => (paused ? ws.state === "running" : ws.state === "paused" && liftable(ws).length))
  const send = async () => {
    const failures = (await Promise.all(all.map((ws) => factory.setPaused(ws.id, paused)))).filter((failure) => failure !== null)
    say(failures[0]?.error ?? `${factory.seat.get().name} ${paused ? "is paused" : "goes on"}`)
  }
  if (!all.length) return say(paused ? "Nothing runs there" : "Nothing there can go on from here")
  if (paused) return send()
  showFactory(factory.id)
  setQuestion({ title: `Let ${factory.seat.get().name} go on?`, text: `${all.map((ws) => `${ws.name} stands still because ${whyHeld(ws)}.`).join(" ")} New work starts at once.`, yes: "Go on", no: "Leave it paused", run: () => void send() })
}

function splitTo(factory: Factory, side: Side, pane: string): void {
  if (!factory.bench.split(side, pane)) say("No more panes fit inside each other here")
}

/** Asks before the way out: what is only on this device goes with it. */
export function leave(factory: Factory): void {
  const texts = Object.keys(factory.memory.drafts.get()).length
  const lost = texts === 1 ? "One text that you did not send, your tabs and your panes" : texts ? `${texts} texts that you did not send, your tabs and your panes` : "Your tabs and your panes"
  setQuestion({ title: `Sign out of ${factory.seat.get().name}?`, text: `${lost} are thrown away on this device. Nothing changes in the factory.`, yes: "Sign out", no: "Stay", run: () => factory.signOut() })
}

// ── Doing it ─────────────────────────────────────────────────────────────────

export function contextOf(factory = current(), over: { pane?: Pane; tab?: Tab | null; thing?: Thing | null; digit?: number } = {}): Context {
  const pane = over.pane ?? factory.bench.activePane()
  const tab = over.tab === undefined ? activeTab(pane) : over.tab
  const thing = over.thing === undefined ? (tab && tab.id !== "new" ? thingOf(tab.ws, tab.id) : null) : over.thing
  return { factory, pane, tab, thing, digit: over.digit ?? 0 }
}

/** Arranges panes beside each other, which a phone with its one column has no use for. */
const arranges = ({ id, group }: Action) => group === "Panes" || group === "Layouts" || id.startsWith("tab.to-")

/** Whether an action can be done here and now by this person. */
export function can(action: Action, context: Context): boolean {
  if (arranges(action) && viewport() === "phone") return false
  if (!context.factory.may(action.who) && action.who !== "viewer") return false
  if (action.when && !action.when(context)) return false
  return !!action.run || !!action.view
}

export const labelOf = (action: Action, context: Context) => action.label?.(context) ?? action.name

/** Does it. False when it cannot be done now, so a key that means nothing here stays with the page. */
export function perform(action: Action, context = contextOf()): boolean {
  if (!can(action, context)) return false
  if (action.run) {
    action.run(context)
    settleFocus()
    return true
  }
  if (poke(action.id)) return true
  if (!action.view || !(typeOf(action.view)?.whole || inWorkstream(context))) return false
  // The view that does it is not there yet: open it, and ask it once it is.
  open(action.view)(context)
  soon(action.id)
  return true
}

/** Asks a view that is still being fetched, until it is there to do it. After two seconds nobody waits for it any more. */
function soon(id: string, until = Date.now() + 2000): void {
  setTimeout(() => poke(id) || (Date.now() < until && soon(id, until)), 40)
}

function openThing(factory: Factory, thing: Thing, besides = false): void {
  if (thing.kind === "goal" && thing.ws) return goGoal(factory, thing.ws, thing.arg, undefined, besides)
  if (thing.kind === "workstream" && !besides && thing.ws) factory.bench.enter(thing.ws)
  else factory.bench.open(thing.id, { ws: thing.ws, beside: besides })
}

function newTabIn(factory: Factory, pane: string): void {
  const blank = allTabs(factory.bench.space().root).find((tab) => tab.id === "new")
  if (blank && factory.bench.activePane().tabs.includes(blank)) return factory.bench.select(factory.bench.activePane().id, blank.uid)
  factory.bench.newTab(pane)
}

/** What a thing is called in a sentence. Its id says nothing to a person, and the foreman knows it by its title. */
function calledOf(factory: Factory, thing: Thing): string {
  const data = thing.ws ? dataOf(factory.app.get(), thing.ws) : undefined
  if (thing.kind === "agent") return data?.agents.find(({ id }) => id === thing.arg)?.name ?? thing.arg
  const title = data?.tasks.find(({ id }) => id === thing.arg)?.title
  return title ? `“${title}”` : thing.arg
}
function askAbout(factory: Factory, thing: Thing): void {
  toForeman(factory, thing.ws!, thing.kind === "workstream" ? "" : `${calledOf(factory, thing)}: `)
}

/** Says something to whoever leads: in the talk of the goal you are in, or else in one with the foreman. It is the person who sends it. */
export function ask(factory: Factory, ws: Id | null, text: string): void {
  const { ws: now, room } = factory.bench.store.get()
  const goal = goalIn(room)
  const space = ws ?? now
  if (goal && space === now && now) return toTalk(factory, now, goal, text)
  if (space) toForeman(factory, space, text)
}

// ── What a view does itself ──────────────────────────────────────────────────

type Hand = { id: string; run: () => void; ready: () => boolean }
const hands = new Set<Hand>()

/** Says that a view can do an action. The one in the pane you are in is asked. Returns the function that ends it. */
export function offer(hand: Hand): () => void {
  hands.add(hand)
  return () => void hands.delete(hand)
}

function poke(id: string): boolean {
  const hand = [...hands].findLast((each) => each.id === id && each.ready())
  hand?.run()
  return !!hand
}

// ── Menus ────────────────────────────────────────────────────────────────────

/** The talk with the foreman of a project, where it is open already. */
export function goTalk(factory: Factory, ws: Id): void {
  factory.bench.enter(ws)
  const { root } = factory.bench.space()
  const tab = allTabs(root).find((each) => each.ws === ws && splitTab(each.id).kind === "foreman")
  const pane = tab && panes(root).find((each) => each.tabs.includes(tab))
  if (tab && pane) factory.bench.select(pane.id, tab.uid)
  else factory.bench.open("foreman", { ws })
}

/** Shows a workstream as it was left. From a page of the whole factory it goes to the conversation. */
export function goTo(factory: Factory, ws: Id): void {
  factory.bench.enter(ws)
  const tab = activeTab(factory.bench.activePane())
  if (tab && typeOf(tab.id)?.whole) goTalk(factory, ws)
}

/** The actions for the menu of something, in the order of the list, each group apart. */
export function menuOf(places: readonly Action["on"][], context: Context, groups?: readonly Group[]): MenuItem[] {
  let last: string | null = null
  return places.flatMap((on) =>
    ACTIONS.filter((action) => action.on === on && (!groups || groups.includes(action.group)) && can(action, context)).map((action): MenuItem => {
      const part = `${on}/${action.group}`
      const divided = last !== null && last !== part
      last = part
      return { id: action.id, label: labelOf(action, context), hint: hint(action.id), title: action.does, divided, onSelect: () => void perform(action, context) }
    }),
  )
}
