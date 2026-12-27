// Messages for whoever is not in front of the app: a name in the place of an id, one message with what came of it, and waiting for an answer.
// Everything here is read with the rights of whoever asks. So a room that is closed to them is not there, and no sentence says that it is.

import type { Id } from "../contract"
import type { Input, Output } from "../operations"
import type { At, Kit } from "./kit"
import type { Seen } from "./events"
import { asked } from "./handlers/shared"
import { versionOf } from "./fit"
import { refuse } from "./refuse"
import { cut, line, listed, quote } from "./words"
import type { Target } from "./wait"

export type Message = Output<"messages.post">
type Turn = NonNullable<Message["turns"]>[number]

// ── Who and where ────────────────────────────────────────────────────────────

/** Called so by everybody: rooms, and what a project without rooms calls its channels. */
const FIXED = /^(everyone|checks|quin|general|all|reviews|decisions|merges|blockers)$/i, plainly = (name: string): string => name.normalize("NFKC").toLowerCase().replace(/[\s_-]+/g, " ").trim()
/** What can be meant: somebody to write to, somebody who wrote, or a room to look into. */
export type Meant = "to" | "from" | "channel"

/** People write "mara" and not "coder-1". An id stays as it is, and so does everything that cannot be looked up: the service says no to it in its own words. */
export async function addressed(kit: Kit, at: At, project: Id, typed: string, meant: Meant): Promise<string> {
  const word = line(typed).replace(/^[@#](?=\S)/, "")
  if (FIXED.test(word)) return word.toLowerCase()
  if (/^[gt]\d+(?:-[\w.]+)?$/i.test(word)) return word.toUpperCase()
  if (/^[a-z]{1,3}_/.test(word)) return word
  let blind = false
  const all = async (name: "agents.list" | "people.list" | "channels.list", input: object): Promise<{ id: Id; name: string; kind?: string }[]> => (kit.works(name) ? asked(kit, name, { limit: 200, ...input } as Input<typeof name>, at).then(({ items }) => items, () => { blind = true; return [] }) : [])
  const [agents, people, rooms] = await Promise.all([all("agents.list", { project }), meant === "channel" ? [] : all("people.list", {}), meant === "from" ? [] : all("channels.list", { project })])
  // A direct line has the name of the other one. Whoever writes to Ben means him, and whoever looks into "Ben" means the line.
  const known = [...agents, ...people, ...rooms.filter(({ kind }) => meant === "channel" || kind !== "direct")]
  if (known.some(({ id }) => id === word)) return word
  const same = known.filter(({ name }) => plainly(name) === plainly(word)), found = same.length ? same : known.filter(({ name }) => plainly(name).split(" ")[0] === plainly(word)), ids = [...new Set(found.map(({ id }) => id))]
  if (ids.length > 1) refuse("wrong", `${quote(word, 60)} can be ${listed(ids, "or")}. Say which one.`, { at: meant })
  const near = (name: string): number => Number(plainly(name)[0] !== plainly(word)[0])
  if (!ids.length && !blind && known.length) refuse("not-found", `${meant === "channel" ? "No room" : meant === "to" ? "Nobody and no room" : "Nobody"} here is called ${quote(word, 60)}. There are: ${[...new Set(known.map(({ name }) => line(name)))].sort((a, b) => near(a) - near(b)).slice(0, 12).join(", ")}.`, { at: meant })
  return ids[0] ?? word
}

// ── One message ──────────────────────────────────────────────────────────────

const PART = 200, PARTS = 5
/** By its id, or by that of a wish or a promise that stands under it. An event names all three. */
export async function messageOf(kit: Kit, at: At, project: Id, id: Id): Promise<Message> {
  const among = (items: readonly Message[]): Message | undefined => items.find(message => message.id === id) ?? items.find(({ wish, promise }) => wish?.id === id || promise?.id === id)
  if (id.startsWith("m_")) { const near = await asked(kit, "messages.list", { project, around: id, limit: 5 }, at).then(({ items }) => among(items), () => undefined); if (near) return near }
  // Without that, or for a wish: from the newest on. What somebody asks for has mostly just happened.
  for (let after: string | undefined, n = 0; n < PARTS; n++) {
    const { items, next } = await asked(kit, "messages.list", { project, limit: PART, ...(after ? { after } : {}) }, at), found = among(items)
    if (found) return found
    if (!next) break
    after = next
  }
  return refuse("not-found", `There is no message ${quote(id, 60)} here that you can read.`, { at: "message" })
}

/** The lines that stand under a message, in the words of the service. */
export const under = ({ turns, record, wish, promise, held }: Message): string[] => [...(turns ?? []).map(({ says }) => says), record?.says, wish && `${line(wish.says)} (${wish.id})`, promise?.says, held?.says].flatMap(says => (says ? [line(says)] : []))
/** Somebody else's message. That it was for people was told to whoever wrote it. */
const said = (message: Message): string => [`${line(message.from.name)}: ${quote(message.body, 3_000)}`, ...under({ ...message, turns: (message.turns ?? []).filter(({ who }) => who !== null) })].join(" ")

// ── Waiting ──────────────────────────────────────────────────────────────────

const OPEN = ["waits", "read", "looking"], AGAIN_MS = 5_000
/** Somebody else takes it over, and that is not over before there is an answer. */
const isOpen = ({ state, answer }: Turn): boolean => OPEN.includes(state) || (state === "passed" && answer === null)
const isTalk = (seen: Seen): boolean => /^(message|turn|wish)\./.test(seen.event.type)

/** What people wrote to a message that was for nobody by name: it quotes it, stands in its thread, or comes from somebody it was for. */
async function replies(kit: Kit, at: At, message: Message): Promise<Message[]> {
  const list = (input: object): Promise<Message[]> => asked(kit, "messages.list", { project: message.project, limit: 50, ...input }, at).then(({ items }) => items, () => []), room = message.room ?? message.channel
  const all = [...(room ? await list({ channel: room }) : []), ...await list({ thread: message.id })]
  return [...new Map(all.map(one => [one.id, one])).values()].filter(one => one.at >= message.at && one.id !== message.id && one.from.id !== message.from.id && !one.removed && (one.quotes?.message === message.id || one.thread === message.id || message.to.includes(one.from.id))).sort((a, b) => a.at - b.at)
}

/** How to look at a message, a wish, a promise or a room. Null: it is none of these. `project`: finds out where it is. `follow`: how to look at what became of it. */
export async function aimAtTalk(kit: Kit, at: At, of: string, project: () => Promise<Id>, follow: (id: Id, project: Id) => Promise<Target>): Promise<Target | null> {
  if (/^m_/.test(of)) {
    const here = await project()
    return { again: AGAIN_MS, hears: seen => seen.event.project === here && isTalk(seen), look: async () => {
      const message = await asked(kit, "messages.get", { project: here, message: of }, at), turns = (message.turns ?? []).filter(({ who }) => who !== null)
      if (!turns.length) {
        const answers = await replies(kit, at, message)
        return { state: answers.length ? "done" : "waiting", words: answers.map(said).join("\n") || under(message)[0] || "Nobody was asked by name, and nobody has answered yet.", now: { message, answers }, version: versionOf(answers.map(({ id }) => id)) }
      }
      const answers = (await Promise.all(turns.map(({ answer }) => (answer === null ? null : asked(kit, "messages.get", { project: here, message: answer }, at))))).filter(answer => answer !== null)
      const open = turns.some(isOpen) || answers.some(({ writing }) => writing), failed = !open && turns.every(({ state }) => state === "failed"), once = turns.some(turn => turn.again)
      const words = [...answers.map(said), ...turns.flatMap(({ says }) => (says ? [line(says)] : []))].join("\n") || "There is no answer yet."
      return { state: open ? "waiting" : failed ? "failed" : "done", words: once && !open ? `${words} Try it once more with: daychain messages:again ${message.id}` : words, now: { message, answers }, version: versionOf([turns, answers.map(({ id, writing }) => [id, writing])]) }
    } }
  }
  if (/^(w|pr)_/.test(of)) {
    const here = await project()
    let became: Target | null = null
    return { again: AGAIN_MS, hears: seen => seen.event.project === here, look: async () => {
      const message = await asked(kit, "messages.get", { project: here, message: of }, at), { wish, promise } = message
      if (promise?.id === of) return { state: promise.kept === null ? "waiting" : "done", words: line(promise.says), now: promise, version: versionOf(promise) }
      if (!wish) return refuse("not-found", `There is no wish ${quote(of, 60)} here that you can read.`, { at: "of" })
      if (!wish.became) return { state: wish.state === "with-quin" ? "waiting" : wish.state === "work" ? "done" : "failed", words: line(wish.says), now: wish, version: versionOf(wish) }
      // From here on it is that goal or task, and it is done when that is.
      became ??= await follow(wish.became.id, here)
      const now = await became.look()
      return { ...now, words: `${line(wish.says)}\n${now.words}`, version: `${wish.state} ${now.version}` }
    } }
  }
  const named = /^room:(.+)$/.exec(of)?.[1]
  if (named === undefined) return null
  const here = await project(), room = await addressed(kit, at, here, named, "channel"), me = at.caller.kind === "program" ? at.caller.program.id : at.caller.kind === "person" ? at.caller.person.id : ""
  let before: Set<Id> | null = null
  const hears = (seen: Seen): boolean => seen.event.project === here && seen.event.type === "message.posted"
  return { again: AGAIN_MS, hears, until: "changed", look: async after => {
    const { items } = await asked(kit, "messages.list", { project: here, channel: room, limit: 50 }, at)
    if (before === null) {
      // What came after the mark is new, and that may have been before this call. A mark that is not kept any more tells nothing.
      const since = after === undefined ? null : kit.events.since(after, hears, 500), late = new Set(since?.items.map(({ id }) => id))
      before = new Set(items.filter(({ id }) => !late.has(id)).map(({ id }) => id))
    }
    // Nobody waits for what they said themselves.
    const fresh = items.filter(({ id, from }) => !before!.has(id) && from.id !== me).sort((a, b) => a.at - b.at)
    return { state: fresh.length ? "changed" : "waiting", words: cut(fresh.map(said).join("\n"), 4_000) || "Nobody has written there since.", now: { room, messages: fresh }, version: versionOf(fresh.map(({ id }) => id)) }
  } }
}
