// The service's side of messages, as small as it can be: rooms, who reads them, turns that a test answers by hand, and wishes. It stands in for
// server/src/messages where a test is about the calls around it. The real one has to pass server.test.ts.

import type { Caller, Handlers, Id } from "../contract"
import type { Output } from "../operations"
import { Refused } from "../src/refuse"
import type { Joined } from "../src/index"

export type Message = Output<"messages.post">
type Room = { id: Id; name: string; kind: Output<"channels.create">["kind"]; /** Null: everybody in the project. */ who: Id[] | null }
type Turn = NonNullable<Message["turns"]>[number]
const NAMES: Record<Id, string> = { "worker-1": "Mara", "reviewer-1": "Greta" }

export function talking(o: { project: Id; api(): Joined; now?: () => number }) {
  const messages: Message[] = [], wishes = new Map<Id, NonNullable<Message["wish"]>>()
  const rooms: Room[] = [{ id: "everyone", name: "everyone", kind: "channel", who: null }, { id: "G1", name: "Customers can change their pickup time", kind: "goal", who: null }, ...Object.entries(NAMES).map(([id, name]) => ({ id, name, kind: "colleague" as const, who: null }))]
  const agent = (id: Id): Message["from"] => ({ kind: "agent", id, name: NAMES[id] ?? "Quin", for: null, through: "factory" })
  let n = 0, last = 0
  const id = (kind: string): Id => `${kind}_01J${String(++n).padStart(4, "0")}`, at = (): number => (last = Math.max(last + 1, (o.now ?? Date.now)()))
  /** A program is asked as itself. It is in no closed room, also when its person is. */
  const reads = (caller: Caller, room: Room | undefined): room is Room => room !== undefined && (room.who === null || (caller.kind === "person" && room.who.includes(caller.person.id)))
  const roomOf = (id: Id | undefined): Room | undefined => rooms.find(room => room.id === id)
  const tell = (type: "message.posted" | "turn.changed" | "wish.changed", id: Id, room: Room, says: string): void => o.api().tell({ type, project: o.project, id, says, only: room.who && { people: room.who, program: null, closed: true } })
  const shown = (message: Message): Message => (message.wish ? { ...message, wish: wishes.get(message.wish.id)! } : message)
  const write = (message: Omit<Message, "id" | "project" | "evidence" | "at" | "channel" | "kind"> & { room: Id }): Message => {
    const made: Message = { id: id("m"), project: o.project, evidence: [], at: at(), channel: message.room, kind: "word", ...message }
    messages.push(made)
    tell("message.posted", made.id, roomOf(made.room)!, `${made.from.name} wrote.`)
    return made
  }
  const none = (field: string): never => { throw new Refused("not-found", "There is no such room, agent or person, or you may not read there.", { at: field }) }
  const mine = (input: { message: Id }, caller: Caller): Message => messages.find(message => message.id === input.message && reads(caller, roomOf(message.room))) ?? none("message")

  const handlers: Handlers = {
    "messages.list": { async run(input, { caller }) {
      const all = messages.filter(message => reads(caller, roomOf(message.room)) && (input.channel === undefined || message.room === input.channel) && (input.thread === undefined || message.thread === input.thread) && (input.from === undefined || message.from.id === input.from) && (!input.find || message.body.includes(input.find))).map(shown).reverse()
      if (input.channel !== undefined && !reads(caller, roomOf(input.channel))) none("channel")
      const from = input.after === undefined ? 0 : Number(input.after.slice(2)), to = from + (input.limit ?? 50)
      return { items: all.slice(from, to), next: to < all.length ? `p_${to}` : null, mark: null }
    } },
    "messages.post": { async run(input, { caller }) {
      if (caller.kind === "nobody") return none("to")
      const to = NAMES[input.to] ? input.to : null, person = rooms.find(room => room.kind === "direct" && room.who!.includes(input.to) && room.who!.includes(caller.person.id) && caller.kind === "person"), room = roomOf(input.thread && roomOf(input.thread) ? input.thread : input.to) ?? person
      if (!reads(caller, room)) return none("to")
      const turn: Turn = to ? { id: id("t"), who: agent(to), state: "waits", reason: "next-step", says: `${NAMES[to]} reads this at the next step.`, answer: null, again: false, at: at() } : { id: null, who: null, state: "people", reason: null, says: "For the people here.", answer: null, again: false, at: at() }
      return write({ room: room.id, thread: "general", from: caller.kind === "program" ? { kind: "program", id: caller.program.id, name: caller.program.name, for: caller.person.name, through: "agent" } : { kind: "person", id: caller.person.id, name: caller.person.name, for: null, through: caller.surface }, to: to ? [to] : person ? person.who!.filter(who => who !== caller.person.id) : [], body: input.text, turns: [turn] })
    } },
    "messages.again": { async run(input, { caller }) { const message = mine(input, caller), who = input.to ?? message.to[0]!; message.turns = [{ ...message.turns![0]!, who: agent(who), state: "looking", says: `${agent(who).name} looks it up.`, answer: null, again: false }]; tell("turn.changed", message.id, roomOf(message.room)!, "An answer is on its way."); return message } },
    "messages.withdraw": { async run(input, { caller }) { const message = mine(input, caller); wish(message.wish!.id, { state: "back", says: `Taken back: ${message.wish!.line}.`, back: false }); return shown(message) } },
    "channels.list": { async run(_, { caller }) { return { items: rooms.filter(room => reads(caller, room)).map(room => ({ id: room.id, project: o.project, name: room.kind === "direct" ? "Ben" : room.name, about: "", kind: room.kind, members: room.who?.length ?? 3, unread: 0, archived: false })), next: null, mark: null } } },
  }
  /** What comes of a wish. */
  function wish(id: Id, more: Partial<NonNullable<Message["wish"]>>): void {
    wishes.set(id, { ...wishes.get(id)!, ...more })
    tell("wish.changed", id, roomOf(messages.find(message => message.wish?.id === id)!.room)!, "Something became of a wish.")
  }
  return {
    handlers, messages, rooms, wish,
    /** Two people, and nobody else. */
    line: (one: Id, other: Id): Room => { const room: Room = { id: id("r"), name: "", kind: "direct", who: [one, other] }; rooms.push(room); return room },
    /** The agent says something to the last message that was for her, with a wish when there is one in it. */
    answer(who: Id, body: string, line?: string): Message {
      const asked = messages.findLast(message => message.turns?.some(turn => turn.who?.id === who))!, made = line ? { id: id("w"), state: "with-quin" as const, line, via: agent(who), became: null, says: `With Quin: ${line}. Not started.`, back: true } : null
      if (made) wishes.set(made.id, made)
      const answer = write({ room: asked.room!, thread: "general", from: agent(who), to: [asked.from.id], body, answers: asked.turns![0]!.id!, ...(made ? { wish: made } : {}) })
      asked.turns = asked.turns!.map(turn => ({ ...turn, state: "answered", says: "", answer: answer.id }))
      tell("turn.changed", asked.id, roomOf(asked.room)!, "The answer is there.")
      return answer
    },
    fail(): void { const asked = messages.findLast(message => message.turns?.some(turn => turn.who))!; asked.turns = asked.turns!.map(turn => ({ ...turn, state: "failed", says: "Not answered: the model did not reply.", again: true })); tell("turn.changed", asked.id, roomOf(asked.room)!, "There is no answer.") },
    says: (who: { id: Id; name: string }, room: Id, body: string): Message => write({ room, thread: "general", from: { kind: "person", ...who, for: null, through: "app" }, to: [], body, turns: [] }),
  }
}
