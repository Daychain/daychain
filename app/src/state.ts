// Everything one factory told us. The functions that change it are pure:
// they take a state and return the next one, and they keep every object that did not
// change, so lists do not re-render or jump when an update repeats what is known.

import type {
  Agent,
  Attention,
  Channel,
  ChatMessage,
  ChatSession,
  Decision,
  Id,
  Live,
  Me,
  Message,
  Millis,
  Proposal,
  Task,
  Workstream,
} from "@protocol"
import type { LiveStatus } from "./live"
import { own } from "./store"

export type LoadState = "loading" | "ready" | { error: string }

/** Whether a message view has older messages the service still holds. */
export type OlderState = "more" | "loading" | "end" | { error: string }

export type WorkstreamData = {
  tasks: Task[]
  agents: Agent[]
  attention: Attention[]
  decisions: Decision[]
  /** Message lists by view: see threadKey, channelKey and agentKey. Oldest first. */
  messages: Record<string, Message[]>
  sessions: ChatSession[]
}

export type AppState = {
  me: Me | null
  workstreams: Workstream[]
  data: Record<Id, WorkstreamData>
  /** Orchestrator chat messages by session, oldest first. */
  chat: Record<Id, ChatMessage[]>
  /** What has been asked for, by key ("tasks:<workstream>", "chat:<session>", ...). */
  loads: Record<string, LoadState>
  /** Paging of message views, by olderKey. Missing means the first page has not come yet. */
  older: Record<string, OlderState>
  /** `why` is what the service said when it does not let this device listen. */
  connection: { status: LiveStatus; since: Millis; why: string }
  /** Records that could not be read and were left out. */
  left: number
}

export const emptyData: WorkstreamData = Object.freeze({
  tasks: [],
  agents: [],
  attention: [],
  decisions: [],
  messages: {},
  sessions: [],
})

export const initialState: AppState = {
  me: null,
  workstreams: [],
  data: {},
  chat: {},
  loads: {},
  older: {},
  connection: { status: "connecting", since: 0, why: "" },
  left: 0,
}

export const threadKey = (thread: Id) => `thread:${thread}`
export const channelKey = (channel: Channel) => `channel:${channel}`
export const agentKey = (agent: Id) => `agent:${agent}`
export const olderKey = (ws: Id, view: string) => `${ws}:${view}`

/** What is known of one workstream. */
export const dataOf = (state: AppState, ws: Id | null | undefined): WorkstreamData | undefined => (ws ? own(state.data, ws) : undefined)

// ── List helpers ─────────────────────────────────────────────────────────────

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * Puts items into a list by key. Known items are replaced where they are, new ones go
 * to the end in the order given. Returns the list itself when nothing changed.
 */
export function upsert<T>(list: readonly T[], items: readonly T[], key: (item: T) => string): T[] {
  if (!items.length) return list as T[]
  const index = new Map<string, number>()
  list.forEach((item, i) => index.set(key(item), i))
  let next: T[] | null = null
  for (const item of items) {
    const at = index.get(key(item))
    if (at === undefined) {
      next ??= [...list]
      index.set(key(item), next.length)
      next.push(item)
    } else if (!same((next ?? list)[at], item)) {
      next ??= [...list]
      next[at] = item
    }
  }
  return next ?? (list as T[])
}

/**
 * Takes a full snapshot. Items that are gone are dropped, known items keep their place,
 * new ones go to the end.
 */
export function reconcile<T>(list: readonly T[], snapshot: readonly T[], key: (item: T) => string): T[] {
  const keep = new Set(snapshot.map(key))
  const kept = list.some((item) => !keep.has(key(item))) ? list.filter((item) => keep.has(key(item))) : list
  return upsert(kept, snapshot, key)
}

/**
 * An answer says how things were when the question was asked. A row that a live event changed since then is newer than
 * the answer, so it stays as it is, also when the answer does not have it.
 */
export function unlessNewer<T extends { id: Id }>(list: readonly T[], snapshot: readonly T[], newer?: ReadonlySet<Id>): readonly T[] {
  if (!newer?.size) return snapshot
  const known = new Map(list.filter((item) => newer.has(item.id)).map((item) => [item.id, item]))
  if (!known.size) return snapshot
  const asked = new Set(snapshot.map((item) => item.id))
  return [...snapshot.map((item) => known.get(item.id) ?? item), ...[...known.values()].filter((item) => !asked.has(item.id))]
}

/**
 * Adds messages to a list ordered by time. A known message is updated where it is, unless its time
 * changed: the service moves a progress message along while work goes on, and lists by time, so the
 * message moves here too and the list reads the same as after a reload.
 */
export function insertMessages(list: readonly Message[], items: readonly Message[]): Message[] {
  if (!items.length) return list as Message[]
  const index = new Map<string, number>()
  list.forEach((item, i) => index.set(item.id, i))
  let next: Message[] | null = null
  // The last version of each message that has to be placed by its time.
  const place = new Map<string, Message>()
  const moved = new Set<string>()
  for (const item of items) {
    const at = index.get(item.id)
    if (at === undefined || place.has(item.id)) place.set(item.id, item)
    else if ((next ?? list)[at]!.at !== item.at) {
      place.set(item.id, item)
      moved.add(item.id)
    } else if (!same((next ?? list)[at], item)) {
      next ??= [...list]
      next[at] = item
    }
  }
  if (!place.size) return next ?? (list as Message[])
  next = moved.size ? (next ?? list).filter((item) => !moved.has(item.id)) : (next ?? [...list])
  for (const item of place.values()) {
    let at = next.length
    while (at > 0 && next[at - 1]!.at > item.at) at--
    next.splice(at, 0, item)
  }
  return next
}

/** The saved views a message belongs to, as the service defines them. */
export function channelsOf(message: Message): Channel[] {
  const channels: Channel[] = ["all"]
  if (message.kind === "finding") channels.push("reviews")
  if (message.kind === "decision") channels.push("decisions")
  if (message.kind === "done" && message.evidence.some((e) => e.kind === "commit")) channels.push("merges")
  if (message.kind === "objection" || message.kind === "question") channels.push("blockers")
  return channels
}

// ── Chat ─────────────────────────────────────────────────────────────────────

/**
 * While a reply is streaming, a snapshot can be a little behind the text that already
 * arrived piece by piece: the longer text stays. Returns the known object when equal.
 */
function settle(known: ChatMessage | undefined, message: ChatMessage): ChatMessage {
  if (!known) return message
  const ahead = message.state === "streaming" && known.body.length > message.body.length && known.body.startsWith(message.body)
  const next = ahead ? { ...message, body: known.body } : message
  return same(known, next) ? known : next
}

/** Takes one chat message from the service: replaced where it is, or added at the end. */
export function upsertChat(list: readonly ChatMessage[], message: ChatMessage): ChatMessage[] {
  const at = list.findIndex((m) => m.id === message.id)
  if (at === -1) return [...list, message]
  const next = settle(list[at], message)
  if (next === list[at]) return list as ChatMessage[]
  const copy = [...list]
  copy[at] = next
  return copy
}

/** Adds text to the reply that is streaming. Text for an unknown or finished message is dropped. */
export function appendDelta(list: readonly ChatMessage[], message: Id, text: string): ChatMessage[] {
  const at = list.findIndex((m) => m.id === message)
  const known = list[at]
  if (!known || known.state !== "streaming" || !text) return list as ChatMessage[]
  const copy = [...list]
  copy[at] = { ...known, body: known.body + text }
  return copy
}

// ── State changes ────────────────────────────────────────────────────────────

const byId = (item: { id: Id }) => item.id

function withData(state: AppState, ws: Id, change: (data: WorkstreamData) => WorkstreamData): AppState {
  const current = own(state.data, ws) ?? emptyData
  const next = change(current)
  return next === current ? state : { ...state, data: { ...state.data, [ws]: next } }
}

function setList<K extends "tasks" | "agents" | "attention" | "decisions" | "sessions">(
  state: AppState,
  ws: Id,
  field: K,
  next: (list: WorkstreamData[K]) => WorkstreamData[K],
): AppState {
  return withData(state, ws, (data) => {
    const list = next(data[field])
    return list === data[field] ? data : { ...data, [field]: list }
  })
}

export function setMe(state: AppState, me: Me | null): AppState {
  return same(state.me, me) ? state : { ...state, me }
}

export function setWorkstreams(state: AppState, snapshot: Workstream[], newer?: ReadonlySet<Id>): AppState {
  const workstreams = reconcile(state.workstreams, unlessNewer(state.workstreams, snapshot, newer), byId)
  return workstreams === state.workstreams ? state : { ...state, workstreams }
}

export const setTasks = (state: AppState, ws: Id, snapshot: Task[], newer?: ReadonlySet<Id>) =>
  setList(state, ws, "tasks", (list) => reconcile(list, unlessNewer(list, snapshot, newer), byId))

export const setAgents = (state: AppState, ws: Id, snapshot: Agent[], newer?: ReadonlySet<Id>) =>
  setList(state, ws, "agents", (list) => reconcile(list, unlessNewer(list, snapshot, newer), byId))

/** Attention and decisions are loaded in part (open items, last days), so they are merged. */
export const mergeAttention = (state: AppState, ws: Id, items: Attention[]) =>
  setList(state, ws, "attention", (list) => upsert(list, items, byId))

/**
 * Takes the full list of open items, as loaded. An item this app still holds as open and the
 * service no longer lists was answered elsewhere while events were missed, so it goes. Answered
 * items stay: the service was not asked about them.
 */
export const setOpenAttention = (state: AppState, ws: Id, answered: Attention[], newer?: ReadonlySet<Id>) =>
  setList(state, ws, "attention", (list) => {
    const open = unlessNewer(list, answered, newer)
    const listed = new Set(open.map(byId))
    const kept = list.some((item) => item.resolved === null && !listed.has(item.id)) ? list.filter((item) => item.resolved !== null || listed.has(item.id)) : list
    return upsert(kept, open, byId)
  })

export const mergeDecisions = (state: AppState, ws: Id, items: Decision[], newer?: ReadonlySet<Id>) =>
  setList(state, ws, "decisions", (list) => upsert(list, unlessNewer(list, items, newer), byId))

export const setSessions = (state: AppState, ws: Id, snapshot: ChatSession[]) =>
  setList(state, ws, "sessions", (list) => reconcile(list, snapshot, byId))

export const addSession = (state: AppState, session: ChatSession) =>
  setList(state, session.workstream, "sessions", (list) => upsert(list, [session], byId))

/** Adds messages to one view, for example a page of a thread that was just loaded. */
export function mergeMessages(state: AppState, ws: Id, key: string, items: Message[], newer?: ReadonlySet<Id>): AppState {
  return withData(state, ws, (data) => {
    const list = data.messages[key] ?? []
    const next = insertMessages(list, unlessNewer(list, items, newer))
    return next === list && key in data.messages ? data : { ...data, messages: { ...data.messages, [key]: next } }
  })
}

/** Keeps the latest `keep` messages of a view. The service has the others. */
export function dropMessages(state: AppState, ws: Id, key: string, keep: number): AppState {
  const list = dataOf(state, ws)?.messages[key]
  if (!list || list.length <= keep) return state
  const next = withData(state, ws, (data) => ({ ...data, messages: { ...data.messages, [key]: list.slice(-keep) } }))
  return setOlder(next, olderKey(ws, key), "more")
}

/** Files live messages under every view they belong to. */
function routeMessages(state: AppState, ws: Id, items: Message[]): AppState {
  const buckets = new Map<string, Message[]>()
  const add = (key: string, message: Message) => {
    const bucket = buckets.get(key)
    if (bucket) bucket.push(message)
    else buckets.set(key, [message])
  }
  for (const message of items) {
    add(threadKey(message.thread), message)
    // An agent's view holds what it said and what was said to it, as the service lists it.
    for (const agent of new Set([message.author, ...message.to])) add(agentKey(agent), message)
    for (const channel of channelsOf(message)) add(channelKey(channel), message)
  }
  let next = state
  for (const [key, bucket] of buckets) next = mergeMessages(next, ws, key, bucket)
  return next
}

/** Takes a loaded session. Messages that arrived live and are newer than the load stay at the end. */
export function setChat(state: AppState, session: Id, answered: ChatMessage[], newer?: ReadonlySet<Id>): AppState {
  const known = own(state.chat, session) ?? []
  const snapshot = unlessNewer(known, answered, newer)
  const before = new Map(known.map((message) => [message.id, message]))
  const loaded = new Set(snapshot.map((message) => message.id))
  const list = [
    ...snapshot.map((message) => settle(before.get(message.id), message)),
    ...known.filter((message) => !loaded.has(message.id)),
  ]
  const unchanged = Object.hasOwn(state.chat, session) && list.length === known.length && list.every((message, i) => message === known[i])
  return unchanged ? state : { ...state, chat: { ...state.chat, [session]: list } }
}

export function putChat(state: AppState, session: Id, message: ChatMessage): AppState {
  const known = own(state.chat, session) ?? []
  const list = upsertChat(known, message)
  if (list === known) return state
  return touchSession({ ...state, chat: { ...state.chat, [session]: list } }, session, message.at)
}

function touchSession(state: AppState, session: Id, at: Millis): AppState {
  for (const [ws, data] of Object.entries(state.data)) {
    const known = data.sessions.find((s) => s.id === session)
    if (!known) continue
    if (known.updated >= at) return state
    return setList(state, ws, "sessions", (list) => upsert(list, [{ ...known, updated: at }], byId))
  }
  return state
}

/** Replaces one proposal wherever it is shown. */
export function putProposal(state: AppState, proposal: Proposal): AppState {
  for (const [session, list] of Object.entries(state.chat)) {
    const message = list.find((m) => m.proposals.some((p) => p.id === proposal.id))
    if (!message) continue
    const proposals = message.proposals.map((p) => (p.id === proposal.id ? proposal : p))
    return putChat(state, session, { ...message, proposals })
  }
  return state
}

export function setLoad(state: AppState, key: string, load: LoadState): AppState {
  return same(state.loads[key], load) ? state : { ...state, loads: { ...state.loads, [key]: load } }
}

/** Forgets that these were loaded, so the views that show them ask again when they open. What is held stays until then. */
export function forgetLoads(state: AppState, keys: readonly string[]): AppState {
  const gone = keys.filter((key) => key in state.loads)
  if (!gone.length) return state
  const loads = { ...state.loads }
  for (const key of gone) delete loads[key]
  return { ...state, loads }
}

export function setOlder(state: AppState, key: string, older: OlderState): AppState {
  return same(state.older[key], older) ? state : { ...state, older: { ...state.older, [key]: older } }
}

export function setConnection(state: AppState, status: LiveStatus, now: Millis, why = ""): AppState {
  const known = state.connection
  if (known.status === status && known.why === why) return state
  return { ...state, connection: { status, since: known.status === status ? known.since : now, why } }
}

/** The ids of the rows that an event changes, by the load that asks for the same list. */
export function changedBy(event: Live): { key: string; ids: Id[] }[] {
  switch (event.type) {
    case "workstream":
      return [{ key: "workstreams", ids: [event.workstream.id] }]
    case "tasks":
      return [{ key: `tasks:${event.workstream}`, ids: event.tasks.map(byId) }]
    case "agents":
      return [{ key: `agents:${event.workstream}`, ids: event.agents.map(byId) }]
    case "attention":
      return [{ key: `attention:${event.workstream}`, ids: event.items.map(byId) }]
    case "decisions":
      return [{ key: `decisions:${event.workstream}`, ids: event.decisions.map(byId) }]
    case "messages":
      return [{ key: `messages:${event.workstream}`, ids: event.messages.map(byId) }]
    case "chat":
      return [{ key: `chat:${event.session}`, ids: [event.message.id] }]
    default:
      return []
  }
}

/** Applies one event from the live stream. */
export function applyLive(state: AppState, event: Live): AppState {
  switch (event.type) {
    case "hello":
      return state
    case "workstream": {
      const workstreams = upsert(state.workstreams, [event.workstream], byId)
      return workstreams === state.workstreams ? state : { ...state, workstreams }
    }
    case "tasks":
      return setList(state, event.workstream, "tasks", (list) => upsert(list, event.tasks, byId))
    case "agents":
      return setList(state, event.workstream, "agents", (list) => upsert(list, event.agents, byId))
    case "attention":
      return mergeAttention(state, event.workstream, event.items)
    case "decisions":
      return mergeDecisions(state, event.workstream, event.decisions)
    case "messages":
      return routeMessages(state, event.workstream, event.messages)
    case "chat":
      return putChat(state, event.session, event.message)
    case "chat.delta": {
      const known = own(state.chat, event.session)
      if (!known) return state
      const list = appendDelta(known, event.message, event.text)
      return list === known ? state : { ...state, chat: { ...state.chat, [event.session]: list } }
    }
  }
}
