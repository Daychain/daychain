// How an operation is written down. Two functions, `reads` and `changes`, fill in what follows from the rest, so that each operation says
// only what is particular to it.

import type { ErrorCode } from "./errors"
import type { NeedId } from "./needs"
import { sample, thing, type Fields, type Json, type JsonSchema, type Schema, type Thing } from "./schema"

export type Role = "viewer" | "member" | "owner"
/** The four ways in. The app uses the client. */
export type Way = "call" | "command" | "agent" | "client"
export const WAYS: readonly Way[] = ["call", "command", "agent", "client"]
/** What does it today. "http": a route of the service. "socket" and "engine": reading and actions of the engine's private socket. "cli": a command. "code": the file with the work itself, for what has no route or command of its own. "screen": planned in the client contract. */
export type Today = `${"http" | "socket" | "engine" | "cli" | "code" | "screen"} ${string}`

export type Operation<I = unknown, O = unknown> = {
  /** One plain sentence. It is the text in the reference, in the help and for the model. */
  does: string
  /** What else somebody has to know before using it. */
  more?: string
  in: Schema<I>
  out: Schema<O>
  example: Json
  /** The lowest role that may do it. */
  role: Role
  effect: "reads" | "changes"
  /** What leaves the factory, and where to. Left out: nothing. */
  outside?: string
  /** Why it cannot be taken back. Left out: it can. */
  final?: string
  /** The operation that takes it back, or how. */
  undo?: string
  /**
   * A person decides this. A program that calls it makes an ask, and nothing happens before the person's yes.
   * `when`: only then; left out: always. `ask: false`: a program cannot even ask for it. `proof: false`: it is small and only touches the
   * person's own things, so their sign-in is enough and nobody types a word for it.
   */
  person?: { why: string; when?: string; ask?: false; proof?: false }
  /** It is about every project at once, so a program that was given only some of them does not get it. */
  whole?: true
  /** "long": it answers with a Job at once and goes on by itself. */
  takes: "moment" | "long"
  /** "safe": doing it twice is the same as once. "key": it needs a key, and the same key never does it twice. */
  repeat: "safe" | "key"
  /** It takes `if`: the version that the caller saw. "must": it is refused without. */
  guard?: "may" | "must"
  /** What an error means here, where that is more than the general sentence. */
  errors: Partial<Record<ErrorCode, string>>
  /** Null when it is no call at a factory: `except.call` says why. */
  http: { method: "GET" | "POST"; path: string } | null
  /** The command: its name when it is another than the operation's, a short one for daily use, and which fields are given without a name.
   * `also`: the field that a word behind them is about. It has its option as well, because a long text is rather read from a file. */
  command: { name?: string; short?: string; args: string[]; also?: string }
  /** Fields that a short answer for a model has. Left out: all of them. */
  brief?: string[]
  /** Answered only on the factory's private socket or from its own computer, which a login on a server reaches through ssh. Never from a page of the web. */
  door?: "private"
  /** The body of the call is a file and not JSON. The fields go in the query. */
  body?: "bytes"
  /** Which kind of answer. "stream": events until the caller goes. "file": bytes. */
  gives: "data" | "stream" | "file"
  /** "service": the factory does it. "computer": the command line does it here. "administrator": somebody who runs the server. */
  at: "service" | "computer" | "administrator"
  now: Today[]
  needs: NeedId[]
  /** Ways that do not have it, each with the reason. */
  except: Partial<Record<Way, string>>
}

type Rest<F, O> = Partial<Omit<Operation, "in" | "out" | "does" | "effect" | "http" | "example" | "command">> & { command?: Partial<Operation["command"]>;  in?: F; out: Schema<O>; path?: string; method?: "GET" | "POST"; example?: Json }

const make = <F extends Fields, O>(effect: "reads" | "changes", does: string, { in: fields, out, path, method, example, ...rest }: Rest<F, O>): Operation<Thing<F>, O> => {
  const input = thing((fields ?? {}) as F) as Schema<Thing<F>>
  return {
    role: effect === "reads" ? "viewer" : "member", takes: "moment", repeat: effect === "reads" ? "safe" : "key", errors: {}, gives: "data", at: "service", now: [], needs: [], except: {},
    ...rest, command: { ...rest.command, args: rest.command?.args ?? params(path ?? "").filter(name => name !== "project") },
    does, in: input, out, effect, http: path === undefined ? null : { method: method ?? (effect === "reads" ? "GET" : "POST"), path }, example: example ?? sample(input),
  }
}
export const reads = <const F extends Fields, O>(does: string, o: Rest<F, O>) => make("reads", does, o)
export const changes = <const F extends Fields, O>(does: string, o: Rest<F, O>) => make("changes", does, o)

export const params = (path: string): string[] => [...path.matchAll(/\{(\w+)\}/g)].map(found => found[1]!)
/** Fields of the input that are not in the address: the query of a GET, the body of a POST. */
export const beside = (operation: { in: JsonSchema; http: { path: string } | null }): string[] => {
  const inPath = new Set(params(operation.http?.path ?? ""))
  return Object.keys(operation.in.properties ?? {}).filter(name => !inPath.has(name))
}
