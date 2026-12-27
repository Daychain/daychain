// The one form in which every command answers with --json, whatever it does. A script reads `ok`, then `data` or `error`, and never has to know
// which folder of Daychain a command comes from.

import type { Outcome } from "./context"
import { codes, ends } from "./trouble"

export type Wrong = { message: string; /** What to do about it. */ next: string | null; /** For an answer of a factory: the name of the error in the API, such as "limit". */ code?: string }
/** What stands beside the answer of a command that works with a running factory, when it is known. */
export type Beside = {
  factory: string
  project: string
  /** For --if, and the place in the record for `events:since`. */
  version: string | null
  mark: string | null
  /** Code 3: the request that waits for a person's yes. */
  ask: unknown
  /** Long work that goes on by itself, and with --wait how it ended. */
  job: unknown
  end: unknown
  /** With --try: what would happen. */
  trial: unknown
  /** What is wrong in the files of a factory, line by line. */
  problems: unknown[]
}
export type Answer = {
  /** The same as `code === 0`. */
  ok: boolean
  /** Its whole name, also when the short one was typed. */
  command: string
  code: number
  /** What was asked for. For an operation of the catalogue it is what the API gives. */
  data: unknown
  /** Always there when `ok` is false. */
  error: Wrong | null
} & Partial<Beside>

export function answerOf(command: string, { code = codes.done, data, error, beside }: Outcome): Answer {
  const end = (Object.keys(codes) as (keyof typeof codes)[]).find(name => codes[name] === code) ?? "failed"
  return { ok: code === codes.done, command, code, data: data ?? null, error: code === codes.done ? null : error ?? { message: `${ends[end]}.`, next: null }, ...beside }
}

type Bag = Record<string, unknown>
const isBag = (value: unknown): value is Bag => typeof value === "object" && value !== null && !Array.isArray(value)
const BESIDE = ["factory", "project", "version", "mark", "ask", "job", "end", "trial"] as const satisfies (keyof Beside)[]

/**
 * The commands that work with a factory, and those of a server, give one bag with everything in it. Here it is sorted: what the API answered is the data,
 * the place it came from stands beside it, and a refusal is the error.
 */
export function sorted({ code = codes.done, data: bag }: { code?: number; data: Bag }): Outcome {
  const { data, error, problem, ...rest } = bag, beside: Bag = {}, more: Bag = {}
  for (const [name, value] of Object.entries(rest)) if ((BESIDE as readonly string[]).includes(name)) { if (value !== undefined) beside[name] = value } else more[name] = value
  const given = Object.keys(more).length ? (data === undefined ? more : isBag(data) ? { ...data, ...more } : { given: data, ...more }) : data
  return { code, data: given ?? null, ...(code === codes.done ? {} : { error: wrongOf(code, error, problem, beside) }), beside }
}

function wrongOf(code: number, error: unknown, problem: unknown, { ask, end, trial }: Bag): Wrong | undefined {
  const refused = isBag(problem) ? problem : isBag(trial) && isBag(trial["problem"]) ? trial["problem"] : null, named = refused && typeof refused["code"] === "string" ? { code: refused["code"] } : {}
  if (typeof error === "string") return { message: error, next: null }
  if (isBag(error)) return { message: String(error["message"]), next: typeof error["next"] === "string" ? error["next"] : null, ...named }
  if (refused) return { message: String(refused["detail"]), next: typeof refused["next"] === "string" ? refused["next"] : null, ...named }
  if (code === codes.needsYes && isBag(ask)) return { message: "A person has to say yes first.", next: `daychain confirm ${String(ask["code"])}` }
  return isBag(end) && typeof end["words"] === "string" && end["words"] ? { message: end["words"], next: null } : undefined
}
