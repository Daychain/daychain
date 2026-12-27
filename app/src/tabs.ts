// The tab registry. The shell knows nothing about single tab types: it asks this
// registry what a tab is called and what to render. To add a tab type, write its view
// and register it in tab-types.tsx.

import type { ComponentType } from "react"
import type { Id, Workstream } from "@protocol"
import type { Action } from "./actions"
import type { PaneRole } from "./bench/tree"
import type { AppState } from "./state"
import type { State } from "./states"
import type { TablerIcon } from "./ui/Icon"
import type { Loading } from "./ui/Loading"

export type TabWhere = "conversation" | "pane"

/** What a tab's view receives. `arg` is the part of the tab id after the colon. */
export type TabProps = { workstream: Workstream; arg: string; tabId: string }

/** The same for a view that reads through `calls/`. `project` is what its calls ask for. A page of the whole factory has none: there it is empty. */
export type ScreenProps = { project: Id; arg: string; tabId: string }

/** What a tab's title and count are computed from. */
export type TabInfo = { workstream: Id; arg: string; state: AppState }

/** A part of the room of a goal. The frame puts each where it belongs for the width of the window. */
export type GoalPart = "talk" | "result" | "plan" | "changes" | "team"

/** A page with a place of its own: an address, an arrangement that is kept, and the action `go.<kind>`, which the frame makes. */
export type PageInfo = {
  /** What is there, in one sentence. For the box, and as a hint. */
  does: string
  Icon: TablerIcon
  /** Its line in the column, counted from the top. Without it the page is reached from the box, a menu or another page. */
  column?: number
  /** A sign at the end of that line, when there is something to say. Never a second number. */
  End?: ComponentType
  /** Other words that people look for it by. */
  find?: string
  keys?: Action["keys"]
  /** Only the phone has it, where one page shows at a time. Elsewhere the column or another page shows the same. */
  phone?: true
}

export type TabType = {
  /** The first part of the tab id: "task" in "task:T1-05.1". */
  kind: string
  /** The side it belongs to: what you talk with, or what you look at beside it. */
  where: TabWhere
  /** The room of a project begins with it. Without an `arg` it is about the whole project. */
  project?: true
  /** The kinds of pane it goes to when it is opened, the best first. Without it: talk for a conversation, list for the rest. */
  takes?: PaneRole[]
  /** One tab whose content goes on to something else, like a chat, instead of a new tab for each. */
  moves?: boolean
  /** A page of the whole factory. It does not belong to one workstream. */
  whole?: boolean
  /** It reads through `calls/`: it is drawn at once, without waiting for the old state. */
  calls?: true
  /** It is a part of the room of a goal, and `arg` is the goal. */
  goal?: GoalPart
  /** It has a place of its own. Goes together with `whole`. */
  page?: PageInfo
  /** What shows while a view that is loaded later comes: the same shape as the view shows while it reads. */
  shape?: Parameters<typeof Loading>[0]["shape"]
  title: (info: TabInfo) => string
  /** A small mark before the title. */
  Lead?: ComponentType<{ workstream: Id; arg: string }>
  /** A quiet number after the title. Null or zero shows nothing. */
  count?: (info: TabInfo) => number | null
  /** The state of what it shows, when that is worth a mark on the tab: only what works, waits on you or is stuck. */
  state?: (info: TabInfo) => State | null
  /** Offered on a new tab when set, with this name. */
  addLabel?: string
  View: ComponentType<TabProps & ScreenProps>
}

const types = new Map<string, TabType>()
const typeKey = (where: TabWhere, kind: string) => `${where}/${kind}`

export function registerTab(type: TabType): void {
  types.set(typeKey(type.where, type.kind), type)
}

export const tabId = (kind: string, arg = "") => (arg ? `${kind}:${arg}` : kind)

export function splitTab(id: string): { kind: string; arg: string } {
  const colon = id.indexOf(":")
  return colon === -1 ? { kind: id, arg: "" } : { kind: id.slice(0, colon), arg: id.slice(colon + 1) }
}

export function tabType(where: TabWhere, id: string): TabType | null {
  return types.get(typeKey(where, splitTab(id).kind)) ?? null
}

/** The type of a tab, whichever side it belongs to. */
export const typeOf = (id: string): TabType | null => tabType("conversation", id) ?? tabType("pane", id)

export const rolesOf = (type: TabType | null): PaneRole[] => type?.takes ?? (type?.where === "conversation" ? ["talk"] : ["list"])

export const allTypes = (): TabType[] => [...types.values()]

export const pageTypes = (): TabType[] => allTypes().filter((type) => type.page)
export const goalPart = (part: GoalPart): TabType | null => allTypes().find((type) => type.goal === part) ?? null

// ── Rooms ────────────────────────────────────────────────────────────────────
// A room is a place with panes of its own, which are there again when you come back. A page is one, called by its kind, and
// so is a goal, called "goal:<id>". The panes of a project are the one without a name.

/** The first page. Until there is one, whichever page there is. */
export const homeRoom = (): string => (typeOf("home")?.page ? "home" : (pageTypes().find((type) => !type.page!.phone)?.kind ?? ""))
export const goalRoom = (goal: string): string => `goal:${goal}`
export const goalIn = (room: string): string | null => (room.startsWith("goal:") ? room.slice(5) : null)

/** The room that a tab belongs to. Null for what opens wherever you are. */
export function roomOf(id: string, room: string): string | null {
  const type = typeOf(id)
  if (type?.page) return type.kind
  const { arg } = splitTab(id)
  if (type?.goal && arg) return goalRoom(arg)
  // What belongs to a whole project stands in its own room. There it is open already.
  return type?.project && !arg && room !== "" ? "" : null
}

// ── What tabs were called before ─────────────────────────────────────────────

/** The screens of before, and what took their place. */
const BEFORE: Record<string, string> = {
  chat: "foreman",
  team: "everyone",
  inbox: "foryou",
  agent: "colleague",
  tasks: "goal-plan",
  task: "goal-task",
  agents: "colleagues",
  changes: "goal-changes",
  change: "review",
  "goal-change": "review",
  settings: "setting:project",
  spend: "setting:money",
}
/** A link, an arrangement that was kept and a note of the service can still name a tab as it was called before. It opens what is there now. */
export function nowCalled(id: string): string {
  if (typeOf(id)) return id
  const { kind, arg } = splitTab(id)
  if (!Object.hasOwn(BEFORE, kind)) return id
  const now = BEFORE[kind]!
  // A part of a page has its name already.
  return now.includes(":") ? now : tabId(now, kind === "chat" && arg === "history" ? "" : arg)
}
