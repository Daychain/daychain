// What the parts of the service give each other. Nothing here runs.

import type { Answer, ApiOptions, CallAt, Caller, Given, Id, Millis, Name, Program, ProjectPort, Role, Trial } from "../contract"
import type { CheckRun, Usage } from "../../engine/src/contract"
import type { Input, Output } from "../operations"
import type { Shapes } from "./ports/shape"
import type { Asks } from "./asks"
import type { Events, Seen } from "./events"
import type { Files } from "./files"
import type { Jobs } from "./jobs"
import type { Made } from "./made"
import type { Programs } from "./programs"
import type { Watch } from "./proofs"
import type { ApiStore } from "./store"
import type { Webhooks } from "./webhooks"

export type Actor = Shapes["actor"]
/** A call as a handler sees it. `from`: the network address, or "". `body`: for the one operation that takes a file. */
export type At = CallAt & {
  from: string; body: ReadableStream<Uint8Array> | null; ask: Id | null
  /** It came over the private socket. Only programs of the same account on the factory's own computer reach that. */
  door: boolean
  /** For a program: what a goal without a budget gets, worked out in the moment in which it was set aside. */
  budget: number | null
  /** The yes was given to a program that waits outside and fetches its own sign-in. */
  fetches: boolean
  /** The key that came with the call. */
  key: string | null
  /** A name for this very call, from who made it, with which key, and what it says. The same call again has the same one, also after the service was started anew. Null: it came without a key. */
  once: string | null
  /** The caller with the rights of this moment, for what stays open for a while. Null: signed out or shut out. */
  still(): Caller | null
}
/** `once`: fields that are shown this one time. They are taken out before the answer is kept for a repeated call. */
export type Gives<T> = Given<T> & { once?: string[] }
/** The handlers of this folder know a little more than those of the contract. */
export type Own<N extends Name> = {
  run(input: Input<N>, at: At): Promise<Output<N> | Gives<Output<N>>>
  /**
   * `why`: the reason when it is not possible. `stands`: the fields with the number of a thing that the sentences say in its own words. The number
   * tells a person nothing, so it is not written under them. Also a whole list or task, when the sentences write out in full every part of it that
   * would be another one than now.
   */
  would?(input: Input<N>, at: At): Promise<Omit<Trial, "asks" | "problem"> & { why?: string; stands?: readonly string[] }>
  decides?(input: Input<N>, at: At): Promise<string | null>
  /** The lowest role whose yes counts, when that depends on the call. Otherwise the role of the operation. */
  needs?(input: Input<N>, at: At): Promise<Role>
  /** What a program would use up: goals, and dollars at most. */
  spends?(input: Input<N>, at: At): Promise<{ goals: number; usd: number | null }>
  /** After a break in the middle: what became of it, when that can be seen. Null: it was not done, so it is done now. Without this the caller is told to look. */
  found?(input: Input<N>, at: At, since: Millis): Promise<Output<N> | null>
  /** It checks by itself that a person is there, or nobody is signed in yet. As a question: whether this call brings what it takes for that. */
  proves?: true | ((input: Input<N>, at: At) => boolean)
  /** Throws when this caller was not given what the call is about, before anything is tried, asked or done. */
  within?(input: Input<N>, at: At): Promise<void>
}
export type Owns = { [N in Name]?: Own<N> }

/** What a port can know besides. Nothing breaks when it does not. */
export type Port = ProjectPort & {
  /** The bytes of one file of proof. */
  file?(run: Id, proof: Id, signal: AbortSignal): Promise<{ proof: Output<"proof.get">; body: ReadableStream<Uint8Array> }>
  /** Every use of a model, the oldest first. */
  usage?(): Promise<readonly Usage[]>
  /** One check that was run by itself. Null: the engine does not know it. */
  checked?(run: Id, signal: AbortSignal): Promise<CheckRun | null>
  /** Whether its engine does a call that has a name only once, however often it comes. */
  once?(): Promise<boolean>
}

export type Kit = {
  o: ApiOptions
  /** This start of the service. */
  run: string
  now(): Millis
  store: ApiStore
  programs: Programs
  proofs: Watch
  asks: Asks
  events: Events
  jobs: Jobs
  files: Files
  made: Made
  hooks: Webhooks
  /** Projects that this caller may see. */
  ports(caller: Caller): Port[]
  /** What works in this project now: its own list of the engine, and what the service does for every project. */
  can(port: Port): Name[]
  /** Under which name keys, files and jobs of this caller are kept. */
  who(caller: Caller): string
  /** This one, or "not-found". */
  port(at: CallAt): Port
  sees(caller: Caller, project: Id): boolean
  /** Whether it can be called here at all: there is a handler, and this project's engine can do it. */
  works(name: Name, port?: ProjectPort | null): boolean
  /** One call from inside another one. It has its own right, its own key and its own line on the record. */
  call(name: string, input: unknown, at: At, o?: { key?: string; if?: string; try?: boolean }): Promise<Answer>
  /** Whether this event is for them. */
  hears(caller: Caller, seen: Seen): boolean
  may(caller: Caller, name: Name, project: Id | null): "yes" | "makes-an-ask" | "not-allowed" | "not-here" | "not-built"
  actor(caller: Caller): Actor
  /** Somebody whom an engine names, with the name that people know. */
  known(actor: Actor): Actor
  /** What this person is, in one project or in the whole factory. */
  role(caller: Caller, project: Id | null): Role
  /** Since when this person is here, as far as the service tells. */
  added(person: Id, at: At): Promise<Millis>
  /** The device behind this sign-in, where the service knows devices. */
  device(at: At): Promise<Output<"me.get">["device"]>
  /** What the service's own parts answer, for pictures that need it. Null where there is no such part. */
  own<N extends Name>(name: N, input: Input<N>, at: At): Promise<Output<N> | null>
  /** The service's own handler, for putting something around it. */
  brought<N extends Name>(name: N): Own<N> | null
  /** The factory as people know it. */
  about(at: At): Promise<{ name: string; zone: string; key: string | null }>
  /** What the factory needs on its own computer, looked at now. */
  checks(signal: AbortSignal): Promise<Output<"factory.doctor">["lines"]>
  /** Shuts a program out: its calls, its open requests, its long work. */
  shut(program: Id, forGood: boolean): Program
  log(line: string): void
}
export type MakeOwns = (kit: Kit) => Owns

/** Whether Q3 alone can mean two questions for the person who types it. A program that sees one project does not know how many its person has. */
export const isAmbiguous = (kit: Pick<Kit, "ports">, at: Pick<At, "caller">): boolean => at.caller.kind === "program" || kit.ports(at.caller).length > 1
