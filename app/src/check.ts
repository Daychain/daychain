// The door of a factory: what comes in is checked here, answers and live events alike. Records come from engines and
// agents, and are not trusted. A field of the wrong kind becomes an empty one, a text that is far too long is cut, and a
// row without an id is left out and counted. So a view never meets a value of a kind it does not expect.

import type {
  Agent, Attempt, Attention, AuditEntry, ChatMessage, ChatSession, Decision, Live, Me, Message, Overview, Page, Proposal, Role, Spend, Task, TaskDetail, TokenInfo, Workstream,
} from "@protocol"

const BAD = Symbol("bad")
export type Check<T> = (value: unknown) => T | typeof BAD

const LINE = 2_000
const LONG = 200_000
const PATCH = 4_000_000
const ROWS = 50_000

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)

const text = (most = LINE): Check<string> => (value) => {
  const own = typeof value === "string" ? value : typeof value === "number" ? String(value) : ""
  return own.length > most ? `${own.slice(0, most)}…` : own
}
const id: Check<string> = (value) => (typeof value === "string" && value !== "" && value.length <= LINE ? value : BAD)
const number: Check<number> = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0)
/** A time as a number, or as the calls under /api/v1 write it. */
const moment: Check<number> = (value) => (typeof value === "string" ? Date.parse(value) || 0 : number(value))
const flag: Check<boolean> = (value) => value === true
/** One of these words. A word this version does not know becomes the first. */
const word = <T extends string>(...known: [T, ...T[]]): Check<T> => (value) => (known.includes(value as T) ? (value as T) : known[0])
const orNull = <T>(check: Check<T>): Check<T | null> => (value) => {
  const own = value === null || value === undefined ? BAD : check(value)
  return own === BAD ? null : own
}
const orNot = <T>(check: Check<T>): Check<T | undefined> => (value) => {
  const own = value === null || value === undefined ? BAD : check(value)
  return own === BAD ? undefined : own
}

/** Rows that were left out since `checked` began. */
let left = 0
const list = <T>(check: Check<T>, most = ROWS): Check<T[]> => (value) => {
  if (!Array.isArray(value)) return []
  const rows: T[] = []
  for (const each of value.slice(0, most)) {
    const row = check(each)
    if (row === BAD) left += 1
    else rows.push(row)
  }
  return rows
}
/** Every field has its check. One without its id takes the whole row with it. */
const row = <T>(shape: { [K in keyof T]-?: Check<T[K]> }): Check<T> => {
  const fields = Object.entries(shape) as [string, Check<unknown>][]
  return (value) => {
    if (!isObject(value)) return BAD
    const own: Record<string, unknown> = {}
    for (const [name, check] of fields) {
      const got = check(Object.hasOwn(value, name) ? value[name] : undefined)
      if (got === BAD) return BAD
      if (got !== undefined) own[name] = got
    }
    return own as T
  }
}
/** A part of a row: when it is missing, all of its fields are empty. */
const part = <T>(check: Check<T>): Check<T> => (value) => check(isObject(value) ? value : {})
/** A whole list as an answer. Something else in its place is no answer. */
const answer = <T>(check: Check<T[]>): Check<T[]> => (value) => (Array.isArray(value) ? check(value) : BAD)

const role = word<Role>("viewer", "member", "owner")
const className = word<Decision["class"]>("operations", "engineering", "sensitive_path", "scope", "dependency", "task_budget", "spend_limit", "legal", "promise", "data_policy", "security_lowered", "release", "direction")

const me = row<Me>({ user: row({ id, name: text(200), role }), token: part(row({ id: text(), label: text(200) })), protocol: number, version: text(100) })
const workstream: Check<Held> = row<Held>({
  id, name: text(200), engine: text(200), repo: text(), branch: text(500), state: word("unreachable", "running", "paused", "stopped"), reason: text(),
  counts: part(row({ todo: number, in_progress: number, in_review: number, done: number, canceled: number })), waiting: number, working: number,
  spend: part(row({ today: number, cap: orNull(number), total: number })), synced: number, holds: orNot(list(text(60), 20)),
})
/** What a project is held by, from services that say so. The order is that of LIFTED_BY in the client contract. */
export type Held = Workstream & { holds?: string[] }
const task = row<Task>({
  workstream: text(), id, title: text(), status: word("todo", "in_progress", "in_review", "done", "canceled"), stage: text(200), waiting: flag, reason: text(), blockedBy: list(id, 500), agents: list(id, 500),
  cost: number, tokens: number, tries: number, updated: number,
})
const attempt = row<Attempt>({
  id: number, task: text(), kind: text(100), role: text(100), agent: text(), model: text(300), harness: text(300), started: number, ended: orNull(number), outcome: word("infra", "running", "accepted", "rejected"),
  reason: text(), detail: text(LONG), cost: number, tokens: number,
})
const agent = row<Agent>({
  workstream: text(), id, name: text(200), role: text(100), model: text(300), harness: text(300), state: word("idle", "waiting", "working"), activity: text(), task: orNull(id), since: number, done: number, refused: number,
})
const message = row<Message>({
  id, workstream: text(), thread: text(), kind: word("notice", "kickoff", "progress", "handoff", "finding", "objection", "decision", "done", "question"), author: text(), to: list(id, 500), body: text(LONG),
  evidence: list(row({ kind: word("event", "attempt", "commit", "check"), ref: text() }), 500), at: number,
})
const decision = row<Decision>({ id, workstream: text(), task: orNull(id), class: className, by: text(), summary: text(LONG), why: text(LONG), at: number })
/** What a yes would send. Without a word about whose words they are, they count as those of somebody else. */
const card = row<NonNullable<Attention["card"]>>({
  title: text(), says: list(text(LONG), 50), shows: list(row({ label: text(), text: text(LONG), strange: (value) => value !== false }), 50), mind: list(text(LONG), 50),
  answers: list(row({ key: word("no", "yes", "goal"), label: text() }), 10), needs: word("owner"),
})
const attention = row<Attention>({
  id, workstream: text(), kind: word("question", "approval", "limit", "engine"), class: className, task: orNull(id), title: text(), body: text(LONG), options: list(row({ id, label: text(), detail: text() }), 50),
  opened: number, resolved: orNull(number), resolvedBy: orNull(text()), answer: orNull(text(LONG)), needs: orNot(word<Role>("owner", "member", "viewer")), card: orNot(card),
})
const session = row<ChatSession>({ id, workstream: text(), title: text(), created: number, updated: number })
const proposal = row<Proposal>({ id, kind: text(200), title: text(), detail: text(LONG), text: text(LONG), state: word("failed", "open", "confirmed", "dismissed"), note: text() })
const chat = row<ChatMessage>({
  id, session: text(), role: word("orchestrator", "user"), author: text(200), body: text(LONG), steps: list(row({ id: text(), tool: text(200), input: text(LONG), done: flag, error: flag }), 5_000), proposals: list(proposal, 200),
  state: word("done", "streaming", "stopped", "failed"), error: text(), cost: number, model: text(300), at: number,
})
const tokenInfo = row<TokenInfo>({ id, label: text(200), role, user: text(200), created: number, used: orNull(number), revoked: flag })
const entry = row<AuditEntry>({
  id: number, at: number, actor: text(200), token: orNull(row({ id: text(), label: text(200), role })), via: text(40) as Check<AuditEntry["via"]>, from: text(200), action: text(200), target: text(), detail: text(),
  person: orNot(text(200)), program: orNot(text(200)), for: orNot(text(200)), ask: orNot(text(200)), request: orNot(text(200)), ok: (value) => (value === false ? false : undefined),
})
const page = <T>(check: Check<T>): Check<Page<T>> => row<Page<T>>({ items: answer(list(check)), more: flag })

export const reads = {
  health: row<{ ok: true; version: string; protocol: number }>({ ok: () => true, version: text(100), protocol: number }),
  me,
  /** Its key is what a factory is known by. The address can be the same for another one. */
  about: row<{ key: string | null }>({ key: orNull(text(100)) }),
  workstream,
  workstreams: answer(list(workstream)),
  overview: row<Overview>({ workstream, agents: list(agent), attention: list(attention), decided: list(decision), direction: text(LONG) }),
  tasks: answer(list(task)),
  task: row<TaskDetail>({ task, goal: text(LONG), accept: list(text(LONG), 1_000), paths: list(text(), 5_000), attempts: list(attempt), commit: text(200), hasPatch: flag, hasTests: flag }),
  patch: row<{ patch: string; tests: string }>({ patch: text(PATCH), tests: text(PATCH) }),
  agents: answer(list(agent)),
  messages: page(message),
  attention: answer(list(attention)),
  item: attention,
  decisions: answer(list(decision)),
  spend: row<Spend>({
    today: number, cap: orNull(number), total: number, days: list(row({ day: text(40), cost: number, merged: number })), wasted: number,
    roles: list(row({ role: text(100), model: text(300), cost: number, tokens: number, attempts: number, accepted: number })),
  }),
  sessions: answer(list(session)),
  session,
  chat: answer(list(chat)),
  said: row<{ user: ChatMessage; reply: ChatMessage }>({ user: chat, reply: chat }),
  proposal,
  tokens: answer(list(tokenInfo)),
  newToken: row<{ token: string; info: TokenInfo }>({ token: id, info: tokenInfo }),
  pair: row<{ code: string; expires: number }>({ code: id, expires: number }),
  audit: answer(list(entry)),
  hits: row<{ items: SearchHit[] }>({ items: list(row<SearchHit>({ kind: text(60), id, project: id, title: text(300), part: text(600), at: moment }), 200) }),
  done: (() => ({ ok: true })) as Check<{ ok: true }>,
}

/** Something that was found by its words. See search.all in api/operations. */
export type SearchHit = { kind: string; id: string; project: string; title: string; part: string; at: number }

const events: { [K in Live["type"]]: Check<Extract<Live, { type: K }>> } = {
  hello: row({ type: () => "hello" as const, protocol: number, at: number }),
  workstream: row({ type: () => "workstream" as const, workstream }),
  tasks: row({ type: () => "tasks" as const, workstream: id, tasks: list(task) }),
  agents: row({ type: () => "agents" as const, workstream: id, agents: list(agent) }),
  messages: row({ type: () => "messages" as const, workstream: id, messages: list(message) }),
  attention: row({ type: () => "attention" as const, workstream: id, items: list(attention) }),
  decisions: row({ type: () => "decisions" as const, workstream: id, decisions: list(decision) }),
  chat: row({ type: () => "chat" as const, session: id, message: chat }),
  "chat.delta": row({ type: () => "chat.delta" as const, session: id, message: id, text: text(LONG) }),
}

/** The value as the app may use it, and how many rows had to be left out. Null when it is not at all what was expected. */
export function checked<T>(check: Check<T>, value: unknown): { data: T | null; left: number } {
  left = 0
  const own = check(value)
  return own === BAD ? { data: null, left: left + 1 } : { data: own, left }
}

/** One live event. Null for a kind this version does not know, and for one that says nothing it can use. */
export function checkedEvent(value: unknown): { data: Live | null; left: number } {
  const type = isObject(value) ? value.type : null
  if (typeof type !== "string" || !Object.hasOwn(events, type)) return { data: null, left: 0 }
  return checked(events[type as Live["type"]] as Check<Live>, value)
}
