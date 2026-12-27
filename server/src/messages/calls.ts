// The operations of the catalogue about messages, rooms, exchanges and holding. Who somebody is comes from the sign-in, and here it becomes who they are
// among messages: a person, an outside agent, or Quin who looks something up.

import type { CallAt, Handlers } from "../../../api/contract"
import { needs } from "../../../api/operations"
import { no } from "../no"
import { QUIN_SIGN_IN } from "../orchestrator/chat"
import { signedIn } from "../people/operations"
import type { Id } from "../protocol"
import type { Holds } from "./holds"
import type { Inside, Writer } from "./inside"
import { asks, type Post } from "./post"
import type { Reading } from "./read"
import type { Rooms } from "./rooms"
import { programKey, type Shape } from "./shape"
import { message, type Kept } from "./store"
import { type Asks, callOrigin, QUIN, type TalkCalls } from "./types"
import type { Wishes } from "./wishes"

/** What a model reads for a person is what everybody may read: no talk between people and no closed room, whoever asked it to look. */
export function asksOf(at: Pick<CallAt, "caller">): Asks {
  const { caller } = { caller: signedIn(at) }
  return caller.kind === "program" ? { is: "program", id: caller.program.id, person: caller.person.id } : caller.signIn.startsWith(QUIN_SIGN_IN) ? { is: "program", id: QUIN, person: caller.person.id } : { is: "person", id: caller.person.id, person: caller.person.id }
}
export function writerOf(at: Pick<CallAt, "caller">): Writer {
  const caller = signedIn(at), { person, signIn, surface } = caller, program = caller.kind === "program" ? { id: caller.program.id, name: caller.program.name } : null
  if (signIn.startsWith(QUIN_SIGN_IN)) no("person-only", "Quin writes nothing in the name of a person.")
  return { person: person.id, role: person.role, program, name: program?.name ?? person.name, principal: `person:${program ? programKey(program.id, person.id) : person.id}`, signIn, through: surface }
}

export function openCalls(inside: Inside, o: { post: Post; rooms: Rooms; reading: Reading; wishes: Wishes; holds: Holds; shape: Shape; catchUp(project: Id): Promise<void>; known(project: Id): Promise<void> }): TalkCalls & Pick<Handlers, "messages.get"> {
  const { t } = inside, { post, rooms, reading, shape } = o
  const person = (at: Pick<CallAt, "caller">, what: string): Id => { const who = asksOf(at); return who.is === "person" ? who.id : no("person-only", `Only a person ${what}.`) }
  const shown = (at: Pick<CallAt, "caller">, id: Id) => { const who = asksOf(at); return reading.one(who, message(t, id)!) }
  /** Everything that somebody wrote is in the answer. Kept for a second call with the same key, it would outlive the message. */
  const signed = (at: CallAt): string | null => { const { key } = at as { key?: string | null }; return key ? callOrigin(signedIn(at).signIn, key) : null }
  const theirs = (at: Pick<CallAt, "caller">, project: Id, id: Id): Kept => post.readable(asksOf(at), project, id)

  async function exchange(kind: "exchange.stop" | "exchange.allow", input: { project: Id; exchange: Id }, at: CallAt) {
    const who = writerOf(at), row = t.one("SELECT * FROM talk_exchange WHERE id = ? AND project = ?", input.exchange, input.project), engine = inside.engine(input.project)
    if (!row || !inside.see.mayRead(asks(who), input.project, row["room"], row["thread"])) return no("not-found", "There is no such exchange here.", { at: "exchange" })
    if (who.role === "viewer") no("role", "This needs the member role in this project. You have the viewer role there.")
    if (!engine?.can()?.includes("exchange")) return no("engine-silent", "The engine of this project does not answer now, or its agents do not talk with each other yet.")
    const { ok, says } = await engine.act({ kind, exchange: input.exchange }, who.principal)
    if (!ok) no("refused", says)
    await o.catchUp(input.project)
    return shape.exchangeOut(t.one("SELECT * FROM talk_exchange WHERE id = ?", input.exchange)!)
  }
  /** A goal or a task that began a moment ago is not in the last picture of the engine yet. */
  async function fresh(project: Id, ...ids: (Id | undefined)[]): Promise<void> {
    const work = inside.work(project), known = (id: Id): boolean => (id.startsWith("G") ? work?.goals : work?.tasks)?.some(one => one.id === id) ?? false
    if (ids.some(id => id !== undefined && /^[GT]\d+$/.test(id) && !known(id))) await inside.look(project).catch(() => null)
  }
  const later = (name: "messages.react" | "messages.forward" | "channels.mute") => async (): Promise<never> => no("not-built", `${name} is not built yet. ${needs["server.extras"].says}`)

  return {
    "messages.list": {
      async run(input, at) {
        await Promise.all([fresh(input.project, input.channel, input.thread), o.known(input.project)])
        const who = asksOf(at), room = input.channel === undefined ? null : rooms.find(who, input.project, input.channel)
        // A thread is found in whatever room it stands, by the id of its task, of the talk with Quin or of its first message.
        const thread = input.thread === undefined || input.thread === "general" || !input.thread.startsWith("m_") ? input.thread : theirs(at, input.project, input.thread).id
        return reading.list(who, { ...input, ...(thread === undefined ? {} : { thread }) }, { room, around: input.around === undefined || input.around === "new" ? null : theirs(at, input.project, input.around) })
      },
    },
    "messages.get": { run: async (input, at) => (await o.known(input.project), reading.one(asksOf(at), theirs(at, input.project, input.message))) },
    "messages.post": {
      ...{
        /** The service stopped in the middle of this call. What was written under its key is there. */
        async found(_: unknown, at: CallAt) { const origin = signed(at), row = origin === null ? null : t.one<{ id: Id }>("SELECT id FROM talk_message WHERE origin = ?", origin); return row && shown(at, row.id) },
      },
      async run(input, at) {
        if (input.files?.length) no("not-built", `Files in a message are not built yet. ${needs["server.extras"].says}`, { at: "files" })
        await fresh(input.project, input.to, input.thread)
        return shown(at, post.say(writerOf(at), { project: input.project, to: input.to, text: input.text, thread: input.thread, quotes: input.quotes, also: input.also, origin: signed(at) }))
      },
      would: async (input, at) => ({ would: post.would(writerOf(at), { project: input.project, to: input.to, text: input.text, thread: input.thread, quotes: input.quotes, also: input.also, origin: null }), possible: true, costs: null, files: [] }),
    },
    "messages.again": { run: async (input, at) => shown(at, post.again(writerOf(at), input.project, input.message, input.to)) },
    "messages.withdraw": {
      async run(input, at) {
        const who = writerOf(at), row = input.message.startsWith("m_") ? theirs(at, input.project, input.message) : null
        return shown(at, o.wishes.withdraw(who, asks(who), input.project, row, input.message))
      },
    },
    "messages.change": { run: async (input, at) => shown(at, post.change(writerOf(at), input.project, input.message, input.text)) },
    "messages.remove": {
      run: async (input, at) => ({ ok: true, says: post.remove(writerOf(at), input.project, input.message) }),
      would: async (input, at) => { const row = post.readable(asks(writerOf(at)), input.project, input.message); return { would: [`Deletes a message by ${row.name}. The line that there was one stays.`], possible: true, costs: null, files: [] } },
    },
    "messages.remind": { async run(input, at) { reading.remind(person(at, "says when a message comes back"), theirs(at, input.project, input.message), input.when ?? null); return { ok: true } } },
    "messages.read": {
      async run(input, at) {
        const who = person(at, "marks what they have read"), room = rooms.find(asksOf(at), input.project, input.channel), row = theirs(at, input.project, input.message)
        if (row.room !== room.id) no("wrong", "That message stands in another room.", { at: "message" })
        reading.read(who, room, row)
        return { ok: true }
      },
    },
    "messages.react": { run: later("messages.react") }, "messages.forward": { run: later("messages.forward") }, "channels.mute": { run: later("channels.mute") },

    "channels.list": {
      async run(input, at) {
        const all = rooms.list(asksOf(at), input.project, signedIn(at).person.role, input.archived ?? false), { limit = 50, after } = input, from = after === undefined ? 0 : Number(/^p_(\d{1,9})$/.exec(after)?.[1] ?? no("wrong", "That is not a part of this list. Give the `next` of the last answer.", { at: "after" }))
        return { items: all.slice(from, from + limit), next: from + limit < all.length ? `p_${from + limit}` : null, mark: null }
      },
    },
    "channels.create": {
      run: async (input, at) => rooms.create(writerOf(at), input),
      would: async (input, at) => { writerOf(at); return { would: [input.direct ? "Opens a line between people. No agent reads it." : `Makes the room "${input.name ?? ""}"${input.open === false ? ", which only those in it can read" : ", which everybody in the project can read"}.`], possible: true, costs: null, files: [] } },
    },
    "channels.change": { run: async (input, at) => rooms.change(writerOf(at), input.project, input.channel, input) },
    "channels.join": { run: async (input, at) => rooms.join(writerOf(at), input.project, input.channel, input.who) },
    "channels.leave": { run: async (input, at) => rooms.leave(writerOf(at), input.project, input.channel) },
    "channels.archive": { run: async (input, at) => rooms.archive(writerOf(at), input.project, input.channel, input.on ?? true) },

    "exchanges.stop": { run: (input, at) => exchange("exchange.stop", input, at) },
    "exchanges.allow": {
      run: (input, at) => exchange("exchange.allow", input, at),
      /** What a person ended, an outside agent begins again only with a person's yes. */
      decides: async (input, at) => (at.caller.kind === "program" && (t.one<{ by: string | null }>("SELECT ended_by by FROM talk_exchange WHERE id = ? AND project = ? AND state = 'stopped'", input.exchange, input.project)?.by?.startsWith("person:") ?? false) ? "A person ended this talk." : null),
    },
    "agents.hold": { run: (input, at) => o.holds.hold(writerOf(at), input.project, Number(input.attempt), input.text ?? "") },
    "agents.go_on": { run: (input, at) => o.holds.goOn(writerOf(at), input.project, Number(input.attempt), input.text ?? "") },
  }
}
