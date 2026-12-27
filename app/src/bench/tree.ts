// The panes of the workbench as a tree. Everything here is pure: a function takes a tree and returns the next one, and
// a part that did not change stays the same object, so a pane is drawn again only when it changed itself.

import type { Id } from "@protocol"

export type Side = "left" | "right" | "up" | "down"

/** What a pane is for. Something you open goes to a pane that takes its kind, so a list is not replaced by its own result. */
export type PaneRole = "talk" | "list" | "result"

export type Tab = {
  /** Names this tab for as long as it lives. What it shows can change: a chat goes on to the next conversation. */
  uid: string
  /** The workstream it belongs to. Null for a page of the whole factory. */
  ws: Id | null
  /** What it shows: a kind, and what of it. "task:T1-05.1". */
  id: string
  pinned?: boolean
  /** The person's own name for it. */
  name?: string
  /** What the view says that it is called. It counts when the person gave no name. */
  title?: string
  /** The group of its pane that it stands in. */
  group?: string
}

/** Tabs that belong together: they stand beside each other under one name, and fold to it. */
export type TabGroup = { name: string; folded?: true }

export type Pane = { type: "pane"; id: string; role: PaneRole; tabs: Tab[]; active: string | null; name?: string; groups?: Record<string, TabGroup> }
export type Split = { type: "split"; id: string; way: "row" | "column"; parts: Node[]; sizes: number[] }
export type Node = Pane | Split

let made = 0
/** An id that no earlier run of the app has given out either: panes and tabs are kept over a restart. */
export const newId = (kind: "p" | "s" | "t" | "g") => `${kind}${Date.now().toString(36)}${(made++).toString(36)}`

export const newTab = (ws: Id | null, id: string, rest: Partial<Tab> = {}): Tab => ({ uid: newId("t"), ws, id, ...rest })
export const newPane = (role: PaneRole, tabs: Tab[] = [], active = tabs[0]?.uid ?? null): Pane => ({ type: "pane", id: newId("p"), role, tabs, active })
export const newSplit = (way: Split["way"], parts: Node[], sizes = parts.map(() => 1 / parts.length)): Split => ({ type: "split", id: newId("s"), way, parts, sizes: share(sizes) })

const share = (sizes: number[]): number[] => {
  const sum = sizes.reduce((a, b) => a + b, 0)
  return sum > 0 ? sizes.map((size) => size / sum) : sizes.map(() => 1 / sizes.length)
}

/** How far panes may lie inside each other. A split that goes further is refused, so nothing is made that a restart cannot read. */
export const DEEP = 12
export const depth = (node: Node): number => (node.type === "pane" ? 0 : 1 + Math.max(...node.parts.map(depth)))

// ── Finding ──────────────────────────────────────────────────────────────────

/** Every pane, in reading order. */
export const panes = (node: Node): Pane[] => (node.type === "pane" ? [node] : node.parts.flatMap(panes))
export const findPane = (node: Node, id: string | null): Pane | null => panes(node).find((pane) => pane.id === id) ?? null
export const paneOfTab = (node: Node, uid: string): Pane | null => panes(node).find((pane) => pane.tabs.some((tab) => tab.uid === uid)) ?? null
export const activeTab = (pane: Pane | null): Tab | null => pane?.tabs.find((tab) => tab.uid === pane.active) ?? null
export const allTabs = (node: Node): Tab[] => panes(node).flatMap((pane) => pane.tabs)

export type Rect = { x: number; y: number; w: number; h: number }

/** Where each pane lies, in shares of the whole. */
export function rects(node: Node, at: Rect = { x: 0, y: 0, w: 1, h: 1 }): Map<string, Rect> {
  if (node.type === "pane") return new Map([[node.id, at]])
  const all = new Map<string, Rect>()
  let gone = 0
  node.parts.forEach((part, i) => {
    const size = node.sizes[i]!
    const rect = node.way === "row" ? { x: at.x + gone * at.w, y: at.y, w: size * at.w, h: at.h } : { x: at.x, y: at.y + gone * at.h, w: at.w, h: size * at.h }
    for (const [id, each] of rects(part, rect)) all.set(id, each)
    gone += size
  })
  return all
}

/** The pane beside this one on that side: of those that touch the edge, the one that shares most of it. */
export function beside(node: Node, id: string, side: Side): string | null {
  const all = rects(node)
  const from = all.get(id)
  if (!from) return null
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
  let best: { id: string; shared: number } | null = null
  for (const [other, rect] of all) {
    const touches =
      side === "left" ? near(rect.x + rect.w, from.x) : side === "right" ? near(rect.x, from.x + from.w) : side === "up" ? near(rect.y + rect.h, from.y) : near(rect.y, from.y + from.h)
    if (!touches) continue
    const shared =
      side === "left" || side === "right"
        ? Math.min(rect.y + rect.h, from.y + from.h) - Math.max(rect.y, from.y)
        : Math.min(rect.x + rect.w, from.x + from.w) - Math.max(rect.x, from.x)
    if (shared > 1e-6 && (!best || shared > best.shared + 1e-6)) best = { id: other, shared }
  }
  return best?.id ?? null
}

// ── Changing ─────────────────────────────────────────────────────────────────

/** Changes one pane. The tree stays the same object when the pane does. */
export function changePane(node: Node, id: string, change: (pane: Pane) => Pane): Node {
  if (node.type === "pane") return node.id === id ? change(node) : node
  let next: Node[] | null = null
  node.parts.forEach((part, i) => {
    const changed = changePane(part, id, change)
    if (changed !== part) (next ??= [...node.parts])[i] = changed
  })
  return next ? { ...node, parts: next } : node
}

/** Puts a new pane at one side of another. It takes half of the room of that one. */
export function putBeside(node: Node, id: string, side: Side, pane: Node): Node {
  const way = side === "left" || side === "right" ? "row" : "column"
  const before = side === "left" || side === "up"
  if (node.type === "pane") return node.id === id ? newSplit(way, before ? [pane, node] : [node, pane]) : node
  const at = node.parts.findIndex((part) => part.type === "pane" && part.id === id)
  if (at >= 0 && node.way === way) {
    const parts = [...node.parts]
    const sizes = [...node.sizes]
    const half = sizes[at]! / 2
    parts.splice(before ? at : at + 1, 0, pane)
    sizes.splice(at, 1, half, half)
    return { ...node, parts, sizes: share(sizes) }
  }
  const parts = node.parts.map((part) => putBeside(part, id, side, pane))
  return parts.every((part, i) => part === node.parts[i]) ? node : { ...node, parts }
}

/** Puts a new pane along one whole side of the workbench. */
export function putAtEdge(node: Node, side: Side, pane: Node): Node {
  const way = side === "left" || side === "right" ? "row" : "column"
  const before = side === "left" || side === "up"
  if (node.type === "split" && node.way === way) {
    const size = 1 / (node.parts.length + 1)
    const kept = node.sizes.map((each) => each * (1 - size))
    return { ...node, parts: before ? [pane, ...node.parts] : [...node.parts, pane], sizes: share(before ? [size, ...kept] : [...kept, size]) }
  }
  return newSplit(way, before ? [pane, node] : [node, pane])
}

/** Takes a pane away. Its neighbours get its room. Null when it was the only one. */
export function takePane(node: Node, id: string): Node | null {
  if (node.type === "pane") return node.id === id ? null : node
  const kept: { part: Node; size: number }[] = []
  let changed = false
  node.parts.forEach((part, i) => {
    const next = takePane(part, id)
    if (next !== part) changed = true
    if (next) kept.push({ part: next, size: node.sizes[i]! })
  })
  if (!changed) return node
  if (kept.length <= 1) return kept[0]?.part ?? null
  return flat({ ...node, parts: kept.map((each) => each.part), sizes: share(kept.map((each) => each.size)) })
}

/** A split inside a split of the same direction is one split: its parts are drawn in one row, so they are kept in one. */
function flat(node: Split): Split {
  if (!node.parts.some((part) => part.type === "split" && part.way === node.way)) return node
  const parts: Node[] = []
  const sizes: number[] = []
  node.parts.forEach((part, i) => {
    if (part.type === "split" && part.way === node.way) {
      parts.push(...part.parts)
      sizes.push(...part.sizes.map((size) => size * node.sizes[i]!))
    } else {
      parts.push(part)
      sizes.push(node.sizes[i]!)
    }
  })
  return { ...node, parts, sizes: share(sizes) }
}

/** Moves the line after part `at` of a split by a share of its room. No part gets smaller than `least`. */
export function moveLine(node: Node, split: string, at: number, by: number, least = 0.08): Node {
  if (node.type === "pane") return node
  if (node.id !== split) {
    const parts = node.parts.map((part) => moveLine(part, split, at, by, least))
    return parts.every((part, i) => part === node.parts[i]) ? node : { ...node, parts }
  }
  const a = node.sizes[at]
  const b = node.sizes[at + 1]
  if (a === undefined || b === undefined) return node
  const low = Math.min(least, a, b)
  const next = Math.min(a + b - low, Math.max(low, a + by))
  if (Math.abs(next - a) < 1e-6) return node
  const sizes = [...node.sizes]
  sizes[at] = next
  sizes[at + 1] = a + b - next
  return { ...node, sizes }
}

/** Gives every pane beside another the same room. A part that holds several gets as many shares. */
export function evenOut(node: Node): Node {
  if (node.type === "pane") return node
  const parts = node.parts.map(evenOut)
  const across = (part: Node): number => (part.type === "pane" ? 1 : part.way === node.way ? part.parts.reduce((sum, each) => sum + across(each), 0) : Math.max(...part.parts.map(across)))
  return { ...node, parts, sizes: share(parts.map(across)) }
}

/** The line that a pane is moved by when it grows to one side, or on the other side when there is none there. */
export function lineOf(node: Node, id: string, side: Side): { split: string; at: number; sign: 1 | -1 } | null {
  const way = side === "left" || side === "right" ? "row" : "column"
  const after = side === "right" || side === "down"
  let found: { split: string; at: number; sign: 1 | -1 } | null = null
  const walk = (each: Node): boolean => {
    if (each.type === "pane") return each.id === id
    const at = each.parts.findIndex(walk)
    if (at < 0) return false
    // The innermost split of this direction: the walk is on its way out.
    if (!found && each.way === way) {
      const first = after ? at < each.parts.length - 1 : at === 0
      found = { split: each.id, at: first ? at : at - 1, sign: first ? 1 : -1 }
    }
    return true
  }
  walk(node)
  return found
}

// ── Tabs ─────────────────────────────────────────────────────────────────────

/** Pinned tabs stand first. A tab goes in where it is asked for, on its own side of that line. */
export function insertTab(pane: Pane, tab: Tab, at = pane.tabs.length): Pane {
  const line = pane.tabs.filter((each) => each.pinned).length
  const place = tab.pinned ? Math.min(at, line) : Math.max(at, line)
  const tabs = [...pane.tabs]
  // Between two tabs of a group it belongs to the group, and at its edge when it came from there.
  const before = tabs[place - 1]?.group
  const after = tabs[place]?.group
  const { group: was, ...rest } = tab
  const group = before && before === after ? before : was && !tab.pinned && (was === before || was === after) ? was : undefined
  tabs.splice(place, 0, group ? { ...rest, group } : was ? rest : tab)
  return tidy({ ...pane, tabs, active: tab.uid })
}

/** A group without tabs is none. */
function tidy(pane: Pane): Pane {
  if (!pane.groups) return pane
  const left = Object.entries(pane.groups).filter(([id]) => pane.tabs.some((tab) => tab.group === id))
  if (left.length === Object.keys(pane.groups).length) return pane
  const { groups: _, ...rest } = pane
  return left.length ? { ...rest, groups: Object.fromEntries(left) } : rest
}

/** The tabs that show in the row: a folded group keeps only the one in front. */
export const inRow = (pane: Pane): Tab[] => pane.tabs.filter((tab) => tab.uid === pane.active || !(tab.group && pane.groups?.[tab.group]?.folded))

/** Puts a tab into a group, or takes it out of its own with null. A group that is not there yet is made. */
export function groupTab(pane: Pane, uid: string, group: string | null, name = "Group"): Pane {
  const tab = pane.tabs.find((each) => each.uid === uid)
  if (!tab || tab.pinned || (tab.group ?? null) === group) return pane
  const { group: was, ...bare } = tab
  const rest = pane.tabs.filter((each) => each !== tab)
  const last = rest.findLastIndex((each) => each.group === (group ?? was))
  // Into a group: behind its last tab. Out of it: behind the group. Alone in a new one: where it is.
  const at = last < 0 ? pane.tabs.indexOf(tab) : last + 1
  const tabs = [...rest.slice(0, at), group ? { ...bare, group } : bare, ...rest.slice(at)]
  return tidy({ ...pane, tabs, ...(group && !pane.groups?.[group] ? { groups: { ...pane.groups, [group]: { name } } } : {}) })
}

export const editGroup = (pane: Pane, id: string, edit: (group: TabGroup) => TabGroup): Pane => (pane.groups?.[id] ? { ...pane, groups: { ...pane.groups, [id]: edit(pane.groups[id]!) } } : pane)

/** Takes a tab out. The one after it comes to the front, or the one before. */
export function removeTab(pane: Pane, uid: string): Pane {
  const at = pane.tabs.findIndex((tab) => tab.uid === uid)
  if (at < 0) return pane
  const tabs = pane.tabs.filter((tab) => tab.uid !== uid)
  return tidy({ ...pane, tabs, active: pane.active === uid ? ((tabs[at] ?? tabs[at - 1])?.uid ?? null) : pane.active })
}

/** Where a tab is dropped: among the tabs of a pane, at one side of a pane, or along a side of everything. */
export type Drop = { pane: string; at?: number } | { pane: string; side: Side } | { edge: Side }

/** Moves a tab. A pane that is left without tabs goes, unless it is the only one. */
export function moveTab(node: Node, uid: string, drop: Drop): Node {
  const from = paneOfTab(node, uid)
  const tab = from?.tabs.find((each) => each.uid === uid)
  if (!from || !tab) return node
  const alone = from.tabs.length === 1
  if ("pane" in drop && !("side" in drop)) {
    const target = findPane(node, drop.pane)
    if (!target) return node
    if (target.id === from.id) {
      const was = from.tabs.indexOf(tab)
      const at = drop.at === undefined ? from.tabs.length : drop.at > was ? drop.at - 1 : drop.at
      const next = insertTab(removeTab(from, uid), tab, at)
      const still = next.active === from.active && next.tabs.every((each, i) => each === from.tabs[i])
      return still ? node : changePane(node, from.id, () => next)
    }
    const added = changePane(node, target.id, (pane) => insertTab(pane, tab, drop.at))
    return without(added, from.id, uid)
  }
  // Beside itself there is nothing to split off when it is the only tab.
  if ("pane" in drop && drop.pane === from.id && alone) return node
  if ("edge" in drop && alone && panes(node).length === 1) return node
  const pane = newPane(from.role, [tab])
  const placed = "edge" in drop ? putAtEdge(node, drop.edge, pane) : putBeside(node, drop.pane, drop.side, pane)
  return placed === node ? node : without(placed, from.id, uid)
}

const without = (node: Node, pane: string, uid: string): Node => {
  const next = changePane(node, pane, (each) => removeTab(each, uid))
  return findPane(next, pane)?.tabs.length ? next : (takePane(next, pane) ?? next)
}

// ── What fits ────────────────────────────────────────────────────────────────

export type Least = { w: number; h: number }

/**
 * The part of the tree that there is room for. A row that does not fit shows the panes around the active one; the others
 * stay in the tree and come back with the room. The same object when all of it fits.
 */
export function fitting(node: Node, active: string, w: number, h: number, least: Least): Node {
  if (node.type === "pane") return node
  const need = (part: Node): number => (part.type === "pane" ? least[node.way === "row" ? "w" : "h"] : part.way === node.way ? part.parts.reduce((sum, each) => sum + need(each), 0) : Math.max(...part.parts.map(need)))
  const room = node.way === "row" ? w : h
  const needs = node.parts.map(need)
  let from = 0
  let to = node.parts.length
  if (needs.reduce((a, b) => a + b, 0) > room) {
    const mine = Math.max(0, node.parts.findIndex((part) => panes(part).some((pane) => pane.id === active)))
    from = mine
    to = mine + 1
    let used = needs[mine]!
    // Those after it first: what you opened last stands at the right.
    for (let grown = true; grown; ) {
      grown = false
      if (to < node.parts.length && used + needs[to]! <= room) (used += needs[to++]!), (grown = true)
      if (from > 0 && used + needs[from - 1]! <= room) (used += needs[--from]!), (grown = true)
    }
  }
  const sizes = from === 0 && to === node.parts.length ? node.sizes : share(node.sizes.slice(from, to))
  // A small share of the room can still be less than a pane needs: then it gets what it needs and the others give way.
  const fair = atLeast(sizes, needs.slice(from, to).map((each) => each / room))
  const parts = node.parts.slice(from, to).map((part, i) => fitting(part, active, node.way === "row" ? w * fair[i]! : w, node.way === "column" ? h * fair[i]! : h, least))
  if (parts.length === 1) return parts[0]!
  const same = fair === node.sizes && parts.every((part, i) => part === node.parts[i])
  return same ? node : { ...node, parts, sizes: fair }
}

function atLeast(sizes: number[], needs: number[]): number[] {
  if (sizes.every((size, i) => size >= needs[i]! - 1e-6)) return sizes
  if (needs.reduce((a, b) => a + b, 0) >= 1) return share(needs)
  const next = [...sizes]
  const fixed = new Set<number>()
  for (;;) {
    const short = next.findIndex((size, i) => !fixed.has(i) && size < needs[i]! - 1e-6)
    if (short < 0) return next
    fixed.add(short)
    next[short] = needs[short]!
    const left = 1 - [...fixed].reduce((sum, i) => sum + next[i]!, 0)
    const open = sizes.reduce((sum, size, i) => (fixed.has(i) ? sum : sum + size), 0)
    sizes.forEach((size, i) => !fixed.has(i) && (next[i] = (size / open) * left))
  }
}

// ── What was kept ────────────────────────────────────────────────────────────

const text = (value: unknown): value is string => typeof value === "string"

/** Reads a tree from storage. Anything that is not one gives null: a damaged file must not cost the window. */
export function readNode(value: unknown, deep = 0): Node | null {
  if (!value || typeof value !== "object" || deep > DEEP) return null
  const raw = value as Record<string, unknown>
  if (raw.type === "pane") {
    if (!text(raw.id) || !Array.isArray(raw.tabs) || !["talk", "list", "result"].includes(raw.role as string)) return null
    const groups = Object.fromEntries(
      Object.entries((raw.groups ?? {}) as Record<string, TabGroup>).flatMap(([id, group]): [string, TabGroup][] => (group && text(group.name) ? [[id, { name: group.name, ...(group.folded === true ? { folded: true } : {}) }]] : [])),
    )
    const tabs = raw.tabs.flatMap((each): Tab[] => {
      const tab = each as Tab
      if (!tab || !text(tab.uid) || !text(tab.id) || !(tab.ws === null || text(tab.ws))) return []
      return [{ uid: tab.uid, ws: tab.ws, id: tab.id, ...(tab.pinned === true ? { pinned: true } : {}), ...(text(tab.name) ? { name: tab.name } : {}), ...(text(tab.title) ? { title: tab.title } : {}), ...(text(tab.group) && Object.hasOwn(groups, tab.group) && tab.pinned !== true ? { group: tab.group } : {}) }]
    })
    const active = tabs.some((tab) => tab.uid === raw.active) ? (raw.active as string) : (tabs[0]?.uid ?? null)
    return tidy({ type: "pane", id: raw.id, role: raw.role as PaneRole, tabs, active, ...(text(raw.name) ? { name: raw.name } : {}), ...(Object.keys(groups).length ? { groups } : {}) })
  }
  if (raw.type !== "split" || !text(raw.id) || (raw.way !== "row" && raw.way !== "column") || !Array.isArray(raw.parts) || !Array.isArray(raw.sizes)) return null
  const parts = raw.parts.flatMap((part) => readNode(part, deep + 1) ?? [])
  if (parts.length < 2) return parts[0] ?? null
  const given = raw.sizes as number[]
  const fine = given.length === parts.length && given.every((size) => typeof size === "number" && size > 0 && size <= 1)
  const whole = fine && Math.abs(given.reduce((a, b) => a + b, 0) - 1) < 1e-6
  const sizes = whole ? given : fine ? share(given) : parts.map(() => 1 / parts.length)
  return { type: "split", id: raw.id, way: raw.way, parts, sizes }
}
