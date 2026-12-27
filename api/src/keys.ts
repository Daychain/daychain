// The same key never does the same thing twice. The row is written before the work begins, in one step, so of many calls with one key that come
// at the same moment only one does it. What it answered is kept for 24 hours, without secrets that are shown once.

import { LIMITS, type Answer, type Id, type Millis } from "../contract"
import { problem } from "../ends"
import type { Name } from "../operations"
import { sameCall } from "./hidden"
import { isRefusal, Unsure } from "./refuse"
import type { ApiStore, Row } from "./store"

type Job = Extract<Answer, { got: "job" }>["job"]
type Kept = { got: "data"; data: unknown; version: string | null } | { got: "ask"; id: Id } | { got: "job"; id: Id; job: Job } | { got: "problem"; problem: Extract<Answer, { got: "problem" }>["problem"] }
export type KeyOptions = {
  store: ApiStore; now: Millis; run: string
  who: string; key: string; operation: Name
  /** The digest of what was asked, as `digestOf` makes it: operation, input and version. */
  body: string
  /** Told before anything is done or looked for: when the first call with this key came. */
  since(at: Millis): void
  /** A job and an ask are read again, because they go on changing. */
  read(kept: { got: "ask" | "job"; id: Id }): Answer | null
  /** A call before this one broke off in the middle. The answer when it can be seen what became of it, null when it was not done. Throws `Unsure` when nobody can say. */
  broke(since: Millis): Promise<Answer | null>
  /** Whether `broke` can find out what became of it. */
  looks: boolean
}
/** `once`: the names of fields that are shown this one time. */
export type Done = { answer: Answer; once?: string[]; /** Kept in the place of the answer, for one that must not stay here. */ kept?: unknown }

const STATUS = { data: 200, ask: 202, job: 202, problem: 0 } as const
/** After these nothing was done, so the same key may try again. */
const free = (answer: Answer): boolean => answer.got === "problem"

export async function withKey(o: KeyOptions, work: () => Promise<Done>): Promise<Answer> {
  const { store, who, key } = o
  const mine = store.write((): "new" | Row => {
    store.run("DELETE FROM key WHERE at <= ?", o.now - LIMITS.keyMs)
    const row = store.one("SELECT * FROM key WHERE who = ? AND key = ?", who, key)
    if (row && (row.state !== "running" || row.run === o.run || row.operation !== o.operation || !sameCall(row.body, o.body))) return row
    // From an earlier start of the service, or put aside as broken: this call takes it over.
    if (row) { store.run("UPDATE key SET run = ? WHERE who = ? AND key = ?", o.run, who, key); return { ...row, state: "broke" } }
    store.run("INSERT INTO key(who, key, operation, body, state, run, at) VALUES(?, ?, ?, ?, 'running', ?, ?)", who, key, o.operation, o.body, o.run, o.now)
    return "new"
  })
  if (mine !== "new") {
    if (mine.operation !== o.operation || !sameCall(mine.body, o.body)) return { got: "problem", problem: problem("key-used", `This key belongs to another call: ${mine.operation}.`) }
    if (mine.state === "running") return { got: "problem", problem: problem("running", "The same call came before and is not finished.", { retry: 1 }) }
    if (mine.state === "done") return again(JSON.parse(mine.answer) as Kept, o)
  }
  const keep = (answer: Answer, once: string[] = [], instead?: unknown): void => {
    const kept: Kept | null = answer.got === "data" ? { got: "data", data: instead ?? without(answer.data, once), version: answer.version } : answer.got === "ask" ? { got: "ask", id: answer.ask.id } : answer.got === "job" ? { got: "job", id: answer.job.id, job: answer.job } : answer.got === "problem" ? answer : null
    if (kept) store.run("UPDATE key SET state = 'done', status = ?, answer = ? WHERE who = ? AND key = ?", kept.got === "problem" ? kept.problem.status : STATUS[kept.got], JSON.stringify(kept), who, key)
    else drop()
  }
  const drop = (): void => void store.run("DELETE FROM key WHERE who = ? AND key = ?", who, key)
  const broken = (): void => void store.run("UPDATE key SET run = 'broke' WHERE who = ? AND key = ?", who, key)
  try {
    o.since(mine === "new" ? o.now : mine.at)
    const seen = mine === "new" ? null : await o.broke(mine.at)
    const { answer, once, kept }: Done = seen ? { answer: seen, once: [] } : await work()
    if (free(answer)) drop()
    else keep(answer, once, kept)
    return answer
  } catch (error) {
    if (error instanceof Unsure) { const answer: Answer = { got: "problem", problem: problem(error.code, error.message) }; if (o.looks) broken(); else keep(answer); return answer }
    // Something of ours broke, and it is not known how far it had come. The next try with this key looks first.
    if (isRefusal(error)) drop()
    else broken()
    throw error
  }
}

function again(kept: Kept, o: KeyOptions): Answer {
  // Long work that the service keeps by itself is told as it was when it began.
  if (kept.got === "ask" || kept.got === "job") return o.read(kept) ?? (kept.got === "job" ? { got: "job", job: kept.job } : null) ?? { got: "problem", problem: problem("gone", "What this call began is not kept any more.") }
  return kept.got === "data" ? { ...kept, mark: null } : kept as Extract<Answer, { got: "problem" }>
}
/** Takes out fields: by their name wherever they are, or by a path with dots from the top. */
export function without(value: unknown, names: readonly string[]): unknown {
  if (!names.length || typeof value !== "object" || value === null) return value
  if (Array.isArray(value)) return value.map(item => without(item, names.filter(name => !name.includes("."))))
  return Object.fromEntries(Object.entries(value).map(([name, field]) => [name, names.includes(name) ? null : without(field, names.flatMap(path => (!path.includes(".") ? [path] : path.startsWith(`${name}.`) ? [`${path.slice(name.length + 1)}`] : [])))]))
}

export function keyOf(store: ApiStore, who: string, key: string): { known: boolean; done: boolean; status: number | null; answer: Kept | null } {
  const row = store.one("SELECT * FROM key WHERE who = ? AND key = ?", who, key)
  return row ? { known: true, done: row.state === "done", status: row.status, answer: row.answer ? JSON.parse(row.answer) as Kept : null } : { known: false, done: false, status: null, answer: null }
}
