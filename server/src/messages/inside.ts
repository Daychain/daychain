// What the parts of this folder know of the rest of the service. index.ts gets it from service.ts, and a test gives stand-ins.

import type { Goal, Principal, Task } from "../../../engine/src/contract"
import type { Hold, TalkRules } from "../../../engine/src/talk/types"
import type { Output } from "../../../api/operations"
import type { Joined } from "../../../api/src/index"
import type { News } from "../parts"
import { allows } from "../people/roles"
import type { Id, Millis, Role } from "../protocol"
import type { Names } from "./names"
import type { See } from "./see"
import type { Tables } from "./store"
import type { Things } from "./things"
import type { TalkEngine } from "./types"

/** Whoever writes. `principal` is what stands as the author, and it comes from the sign-in and never from a text. */
export type Writer = { person: Id; name: string; role: Role; principal: Principal; /** Set for an outside agent. */ program: { id: Id; name: string } | null; signIn: Id; through: "app" | "browser" | "command" | "agent" | "call" | "webhook" }
export type Work = { goals: Goal[]; tasks: Task[]; held: Hold[]; working: number }
export type Event = Parameters<Joined["tell"]>[0]

export type Deps = {
  now(): Millis
  log(line: string): void
  projects(): { id: Id; name: string }[]
  /** The engine of a project. Null: it has none of its own, as the demo, and then nobody but Quin can answer. */
  engine(project: Id): TalkEngine | null
  /** What the engine said last about its work. Null: it was not heard yet. */
  work(project: Id): Work | null
  /** Asks it anew. For a task that is not in the last picture. */
  look(project: Id): Promise<Work | null>
  /** What another engine reports of its work, or the example, as it was copied. Only for a project without an engine of ours. */
  steps?(project: Id, after: number): { n: number; id: Id; thread: Id; body: string; at: Millis }[]
  /** The attempt of a colleague who is at work now. For "stop". */
  attempt(project: Id, seat: Id): Promise<number | null>
  /** Everybody who was at work there so far. */
  seats(project: Id): Promise<Id[]>
  people: {
    all(): { id: Id; name: string; /** Since when they are here. What was said before is not new for them. */ added: Millis }[]
    /** What somebody may do in a project. Null: not here, or not any more. */
    role(person: Id, project: Id): Role | null
    /** Whether they look at a screen of theirs now. An app that waits behind others to call them does not count. */
    isHere(person: Id): boolean
  }
  /** Whether this person programs, as they said it themselves. Then names of files help. */
  programs(person: Id): boolean
  /** The names and rules that an owner approved for this project. */
  given: Parameters<typeof import("./names").openNames>[1]["given"]
  rules(project: Id): TalkRules
  factory(): { name: string; zone: string }
  tell(event: Event): void
  notice(news: News): void
  /** What the codes in the words of agents stand for. Without it they stay as they were written. */
  things?: Pick<Things, "look" | "known">
}
export type Inside = Deps & {
  t: Tables; names: Names; see: See
  /** What Quin proposes in one of his messages. */
  cards(message: Id): Output<"proposals.confirm">[]
}

/** Tells everybody who may read the room, and nobody else, that something is there. `says` never holds what was written. */
export function tell(inside: Inside, type: Event["type"], at: { project: Id; room: Id; thread: Id | null }, id: Id, says: string): void {
  const readers = inside.see.readers(at.project, at.room, at.thread)
  if (readers === null) return inside.tell({ type, project: at.project, id, says, only: null })
  // The talk of an outside agent with Quin is there for it and for its person.
  const programs = readers.flatMap(who => (who.includes(".for.") ? [who.slice(0, who.indexOf(".for."))] : [])), people = readers.map(who => (who.includes(".for.") ? who.slice(who.indexOf(".for.") + 5) : who))
  inside.tell({ type, project: at.project, id, says, only: { people, program: programs[0] ?? null, closed: true } })
}

/** Null: not here, or not any more. Then nobody is anything. */
export const isAtLeast = (role: Role | null, needed: Role): boolean => role !== null && allows(role, needed)
/** "10:32", as the factory counts its hours. */
export const clock = (inside: Pick<Deps, "factory">, at: Millis): string => new Intl.DateTimeFormat("en-GB", { timeZone: inside.factory().zone, hour: "2-digit", minute: "2-digit" }).format(at)
