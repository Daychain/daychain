// Arrangements of the panes: what a page and a goal begin with at each width, four with a name that are ready, and those a
// person keeps. An arrangement opens places and never starts work.

import type { Id } from "@protocol"
import { onElsewhere, readJson, writePref } from "../prefs"
import { lookStore, scaleOf } from "../look"
import { createStore } from "../store"
import { goalIn, goalPart, tabId, typeOf, type GoalPart } from "../tabs"
import { newId, newPane, newSplit, newTab, readNode, type Node, type Pane, type PaneRole } from "./tree"

/** What a layout is filled with. */
export type Around = {
  ws: Id | null
  /** Agents that work now, the latest first. */
  working: Id[]
  /** The change that waits longest for a look, or the latest. */
  change: Id | null
  /** The task that changed last. */
  task: Id | null
  /** In the room of a goal: which one. Then its parts are arranged, and not the lists of the project. */
  goal?: string | null
}

export type Layout = { id: string; name: string; does: string; make: (around: Around) => Node }

const colleagueTab = (id: Id): string => tabId("colleague", id)

/** What the room of a project shows: the talks, everything that is to be done, and what was made there. */
const TALKS = ["foreman", "everyone"]
const [PLAN, CHANGES] = ["goal-plan", "goal-changes"] as const

const pinned = { pinned: true }
const pane = (role: PaneRole, ws: Id | null, ids: string[], loose: string[] = []) => newPane(role, [...ids.map((id) => newTab(ws, id, pinned)), ...loose.map((id) => newTab(ws, id))])

export const READY: Layout[] = [
  {
    id: "talk",
    name: "Talk",
    does: "The talk, with the work beside it.",
    make: ({ ws, goal }) => goal ? row([parts("talk", ws, goal, "talk"), 1], [parts("result", ws, goal, "result", "plan", "changes", "team"), 1]) : newSplit("row", [pane("talk", ws, TALKS), pane("list", ws, [PLAN, CHANGES])], [0.62, 0.38]),
  },
  {
    id: "follow",
    name: "Follow",
    does: "Who works now, side by side.",
    make: ({ ws, working, goal }) => {
      const [a, b, c, d] = working.slice(0, 4).map((id) => pane("talk", ws, [], [colleagueTab(id)]))
      if (!a) return (goal && parts("talk", ws, goal, "team")) || pane("talk", ws, ["everyone"])
      if (!b) return a
      if (!c || remOf() > WIDTHS.four) return newSplit("row", [a, b, c, d].filter((each) => each !== undefined))
      return newSplit("column", [newSplit("row", [a, b]), d ? newSplit("row", [c, d]) : c])
    },
  },
  {
    id: "review",
    name: "Review",
    does: "The changes, and the open one line by line.",
    make: ({ ws, change, goal }) =>
      goal ? row([parts("list", ws, goal, "changes", "plan"), 0.6], [pane("result", ws, []), 1.4], [remOf() > WIDTHS.four ? parts("talk", ws, goal, "talk") : null, 0.7]) : newSplit("row", [pane("list", ws, [CHANGES, PLAN]), pane("result", ws, [], change ? [`review:${change}`] : []), pane("talk", ws, TALKS)], [0.25, 0.47, 0.28]),
  },
  {
    id: "wide",
    name: "Wide",
    does: "Plan, talk, result and a colleague beside each other.",
    make: ({ ws, task, goal, working }) =>
      goal ? goalPanes.four(goal, ws, working[0]) : newSplit("row", [pane("list", ws, [PLAN]), pane("talk", ws, TALKS), pane("result", ws, [CHANGES], task ? [`goal-task:${task}`] : [])], [0.26, 0.42, 0.32]),
  },
]

// ── What a page and a goal begin with ────────────────────────────────────────

/** What stands beside, where there is room for it: the goal of the first question, and who works in it. */
export type Lead = { project: Id; goal: string; agent: Id | null }

/** The widths, in rem, at which more fits beside each other. Guesses of the design, in one place so that they can be changed. */
export const WIDTHS = { icons: 68.75, three: 112.5, four: 162.5 }
type Room = "one" | "two" | "three" | "four"
export const roomFor = (rem: number): Room => (rem < WIDTHS.icons ? "one" : rem <= WIDTHS.three ? "two" : rem <= WIDTHS.four ? "three" : "four")

/** The width of the window in rem: larger text needs more of it. */
export const remOf = (width = window.innerWidth): number => width / (16 * scaleOf(lookStore.get().text))

const parts = (role: PaneRole, project: Id | null, goal: string, ...of: GoalPart[]): Pane | null => {
  const ids = of.flatMap((part) => (goalPart(part) ? tabId(goalPart(part)!.kind, goal) : []))
  return ids.length ? pane(role, project, ids) : null
}
/** Whoever works in the goal, as a pane of its own. */
const colleague = (project: Id, agent: Id | null | undefined): Pane | null => (agent ? pane("result", project, [], [colleagueTab(agent)]) : null)

/** The panes that there are, beside each other. */
function row(...of: [Pane | null, number][]): Node {
  const there = of.filter((each): each is [Pane, number] => !!each[0])
  return there.length > 1 ? newSplit("row", there.map(([each]) => each), there.map(([, size]) => size)) : (there[0]?.[0] ?? newPane("talk", []))
}

const goalPanes: Record<Room, (goal: string, project: Id | null, agent: Id | null | undefined) => Node> = {
  one: (goal, project) => row([parts("result", project, goal, "result", "talk", "plan", "changes", "team"), 1]),
  two: (goal, project) => row([parts("talk", project, goal, "talk"), 0.84], [parts("result", project, goal, "result", "plan", "changes", "team"), 1.16]),
  three: (goal, project) => row([parts("list", project, goal, "plan", "team"), 0.6], [parts("talk", project, goal, "talk"), 0.9], [parts("result", project, goal, "result", "changes"), 1.1]),
  four: (goal, project, agent) => row([parts("list", project, goal, "plan", "team"), 0.6], [parts("talk", project, goal, "talk"), 0.86], [parts("result", project, goal, "result", "changes"), 1.1], [project ? colleague(project, agent) : null, 1]),
}

/** The lists of goals that have the first one beside them where there is much room, and how wide they are next to it. */
const WITH_LEAD: Record<string, number> = { work: 1.2, foryou: 1.1 }

/**
 * What a room begins with, for the width that there is. `id` says which of them it is: with another width a room that
 * nobody arranged gets the panes of that width.
 */
export function firstRoom(room: string, ws: Id | null, rem = remOf(), lead: Lead | null = null): { id: string; make: () => Node } {
  const size = roomFor(rem)
  const goal = goalIn(room)
  if (goal) return { id: `${size}${size === "four" && lead?.agent ? "+" : ""}`, make: () => goalPanes[size](goal, ws, lead?.goal === goal ? lead.agent : null) }
  const page = (kind: string) => (typeOf(kind)?.page ? pane("talk", null, [kind]) : null)
  const alone = { id: "one", make: () => row([page(room), 1]) }
  if (size === "one" || size === "two") return alone
  if (room !== "home") {
    const share = WITH_LEAD[room]
    return share && lead ? { id: `${size}+`, make: () => row([page(room), share], [parts("result", lead.project, lead.goal, "result", "plan"), 1]) } : alone
  }
  const beside = size === "four" && lead ? lead : null
  return { id: `${size}${beside ? "+" : ""}${beside?.agent ? "+" : ""}`, make: () => row([page("home"), 0.95], [page("work"), 0.9], [beside && parts("result", beside.project, beside.goal, "result", "plan", "talk"), 1.15], [beside && colleague(beside.project, beside.agent), 1]) }
}

/** From this width on, in rem, list, conversation and result have room beside each other and nothing gets narrow. */
const VERY_WIDE = 130

/** The talks of a project alone, as a page is alone where there is no room for more. The rest is a step away. */
const ALONE: Layout = { id: "alone", name: "The talks", does: "What is said, and nothing beside it.", make: ({ ws }) => pane("talk", ws, TALKS) }

/** What the room of a project begins with, before anybody arranged it. */
export const firstLayout = (width = remOf()): Layout => (width > WIDTHS.three ? READY.find((layout) => layout.id === (width >= VERY_WIDE ? "wide" : "talk"))! : ALONE)

// ── The person's own ─────────────────────────────────────────────────────────

/** Tabs of the workstream it was kept in stand without one, so the layout works for every workstream. */
export type Kept = { id: string; name: string; root: Node }

const HERE = ""
const isList = (value: unknown): value is unknown[] => Array.isArray(value)
/** Each by itself: one that cannot be read is left out, and costs none of the others. */
export const readKept = (value: unknown): Kept[] =>
  (isList(value) ? value : []).flatMap((each): Kept[] => {
    const { id, name, root } = (each ?? {}) as Partial<Kept>
    const read = typeof id === "string" && typeof name === "string" && name ? readNode(root) : null
    return read ? [{ id: id!, name: name!, root: read }] : []
  })
const kept = (): Kept[] => readKept(readJson("layouts", [], isList))

const change = (node: Node, tab: (ws: Id | null) => Id | null): Node =>
  node.type === "split"
    ? { ...node, id: newId("s"), parts: node.parts.map((part) => change(part, tab)) }
    : (() => {
        const tabs = node.tabs.map((each) => ({ ...each, uid: newId("t"), ws: tab(each.ws) }))
        return { ...node, id: newId("p"), tabs, active: tabs[node.tabs.findIndex((each) => each.uid === node.active)]?.uid ?? tabs[0]?.uid ?? null }
      })()

export const keptLayouts = createStore<Kept[]>(kept())
/** Another window kept or dropped one. */
onElsewhere((name) => {
  if (name !== null && name !== "layouts") return
  const next = kept()
  if (JSON.stringify(next) !== JSON.stringify(keptLayouts.get())) keptLayouts.set(next)
})
/** On top of what is kept now, which another window can have changed a moment ago. */
const keepAs = (next: (all: Kept[]) => Kept[]) => {
  const all = next(kept())
  writePref("layouts", all.length ? JSON.stringify(all) : null)
  keptLayouts.set(all)
}

/** Keeps an arrangement under a name. The same name again replaces it. */
export function keepLayout(name: string, root: Node, ws: Id | null): void {
  const made: Kept = { id: `own-${newId("s")}`, name, root: change(root, (each) => (each === ws ? HERE : each)) }
  keepAs((all) => (all.some((each) => each.name === name) ? all.map((each) => (each.name === name ? { ...made, id: each.id } : each)) : [...all, made]))
}

export const setKept = (all: Kept[]) => keepAs(() => all)
export const dropLayout = (id: string) => keepAs((all) => all.filter((each) => each.id !== id))

export const fillLayout = (kept: Kept, ws: Id | null): Node => change(kept.root, (each) => (each === HERE ? ws : each))
