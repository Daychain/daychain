// Messages as somebody at a terminal reads them: who, when, what was said, and under it in small what became of it. The newest stands last, next to
// where one types. The lines under a message come ready from the factory. What agents and people wrote is written out by the terminal like all text.

import type { WayContext } from "../../api/contract"
import type { Output } from "../../api/operations"
import { bold, dim } from "../../cli/src/terminal"

export type Message = Output<"messages.get">
export type Page = Output<"messages.list">
type Room = Output<"channels.list">["items"][number]
type Terminal = Pick<WayContext["terminal"], "say">
type Clock = (at: number) => string

/** What stands under it. The same lines in the app and for an outside agent. That it is for people is told to whoever wrote it, and to nobody who reads it. */
export const under = ({ turns, record, wish, promise, held, exchange }: Message): string[] =>
  [...(turns ?? []).filter(({ who }) => who !== null).map(({ says }) => says), record?.says, wish && `${wish.says} (${wish.id})`, promise?.says, held?.says, exchange?.says].flatMap(says => (says ? [says.replace(/\s+/g, " ").trim()] : []))
/** What is said to whoever wrote it. In the first moment nobody knows yet when it is read. */
export const sent = (message: Message): string[] => {
  const people = (message.turns ?? []).flatMap(({ who, says }) => (who === null && says ? [says] : [])), lines = [...people, ...under(message)], names = (message.turns ?? []).flatMap(({ who }) => (who ? [who.name] : []))
  return lines.length ? lines : [`Sent${names.length ? ` to ${names.join(" and ")}` : ""} (${message.id}).`]
}
/** An agent is always called one, and a program names the person it works for. */
const whoOf = ({ name, kind, for: whose }: Message["from"]): string => `${bold(name)}${kind === "agent" ? dim(", agent") : whose ? dim(`, for ${whose}`) : ""}`
/** How rooms are called whose id says nothing: "with Ben", "in launch". */
export type Places = ReadonlyMap<string, string>
/** Where it stands. In the room of a colleague one writes to her, and what she says there needs no place. */
function placeOf({ from, thread, room, channel }: Message, among: readonly Message[], places?: Places): string {
  if (!/^(general|m_|ch_)/.test(thread)) return `in ${thread}`
  const id = (room ?? channel ?? "").replace(/^quin:.*/, "quin"), who = among.flatMap(({ from, turns = [] }) => [from, ...turns.map(({ who }) => who)]).find(who => who?.id === id)
  if (places?.has(id)) return places.get(id)!
  return !id || from.id === id ? "" : who ? `to ${who.name}` : id === "quin" ? "to Quin" : `in ${id}`
}
const roomIn = ({ thread, room, channel }: Message): string => `${/^(general|m_|ch_)/.test(thread) ? "" : thread} ${room ?? channel ?? ""}`

export function printMessage(terminal: Terminal, message: Message, clock: Clock, o: { /** Those it stands with, when somebody has to read where. */ among?: readonly Message[]; places?: Places; note?: string } = {}): void {
  const place = o.among ? placeOf(message, o.among, o.places) : ""
  terminal.say([whoOf(message.from), clock(message.at), ...(place ? [place] : []), dim(message.id), ...(o.note ? [o.note] : [])].join("  "))
  if (message.quotes) terminal.say(dim(`To ${message.quotes.from.name}: ${JSON.stringify(message.quotes.body)}`), 6)
  if (message.removed) terminal.say(dim("Deleted."), 6)
  else for (const line of message.body.split("\n")) terminal.say(line, 6)
  for (const { name, file } of message.files ?? []) terminal.say(dim(`${name}  ${file}`), 6)
  for (const line of under(message)) terminal.say(dim(line), 6)
  if (message.replies) terminal.say(dim(`${message.replies.count === 1 ? "One answer" : `${message.replies.count} answers`} below it: daychain messages ${message.id}`), 6)
}
/** `reads`: somebody opens a room, and wants to know what they have not seen. Whoever waited for an answer knows that it is new. */
export function printMessages(terminal: Terminal, messages: readonly Message[], clock: Clock, o: { reads?: boolean; places?: Places } = {}): void {
  const several = new Set(messages.map(roomIn)).size > 1
  for (const [i, message] of [...messages].sort((a, b) => a.at - b.at).entries()) { if (i) terminal.say(); printMessage(terminal, message, clock, { ...(several ? { among: messages, places: o.places } : {}), ...(o.reads && message.new ? { note: "new" } : {}) }) }
}
export function printPage(terminal: Terminal, { items, next, threads = [] }: Page, clock: Clock, places?: Places): void {
  if (next) { terminal.say(dim(`Older ones: add --after ${next}`)); terminal.say() }
  if (items.length) printMessages(terminal, items, clock, { reads: true, places }); else terminal.say("Nobody has written here yet.")
  if (!threads.length) return
  // What was said about a task stands with that task. Here it is one line.
  terminal.say(); terminal.say(bold("Threads"))
  for (const { id, title, count, new: fresh } of threads) terminal.say(`${bold(id)}  ${title}  ${dim(`${count === 1 ? "1 message" : `${count} messages`}${fresh ? `, ${fresh} new` : ""}`)}`, 4)
  terminal.say(dim(`Read one with: daychain messages ${threads[0]!.id}`), 4)
}

const GROUPS: [title: string, kinds: Room["kind"][]][] = [["Goals", ["goal"]], ["Rooms", ["channel", "view"]], ["Colleagues", ["quin", "colleague"]], ["People", ["direct"]]]
/** The rooms by what they are, each with what is new in it. In the order of the factory, which has those with something new first. */
export function printRooms(terminal: Terminal, { items, next }: Output<"channels.list">, clock: Clock): void {
  if (!items.length) terminal.say("There is no room yet.")
  for (const [title, kinds] of GROUPS) {
    const of = items.filter(({ kind }) => kinds.includes(kind))
    if (!of.length) continue
    terminal.say(bold(title))
    for (const { id, name, unread, forYou = 0, last, archived, open } of of) {
      const more = [unread > 0 && `${unread} new${forYou ? `, ${forYou} for you` : ""}`, open === false && !kinds.includes("quin") && !kinds.includes("direct") && "by invitation", archived && "closed"].filter(Boolean)
      terminal.say([name || id, ...(name && name !== id && !id.startsWith("quin") && !kinds.includes("direct") ? [dim(id)] : []), ...more].join("  "), 4)
      if (last && unread) terminal.say(dim(`${last.from.name}, ${clock(last.at)}: ${last.body}`), 8)
    }
  }
  if (next) terminal.say(dim(`There are more: add --after ${next}`))
  if (items.length) { terminal.say(); terminal.say(`Read one with: daychain messages ${items.find(({ kind }) => kind === "channel")?.id ?? items[0]!.id}`) }
}

/** What a wait on a message or a room found. Null: it was a wait on something else. */
export function foundIn(now: unknown): Message[] | null {
  const { answers, messages } = (typeof now === "object" && now !== null ? now : {}) as { answers?: Message[]; messages?: Message[] }, found = answers ?? messages
  return Array.isArray(found) && found.every(one => typeof one?.body === "string" && typeof one.from?.name === "string" && typeof one.at === "number") ? found : null
}
/** Why one of several did not answer, and how to ask once more. */
export function silentIn(now: unknown): string[] {
  const { message } = now as { message?: Message }, left = (message?.turns ?? []).filter(({ who, answer }) => who !== null && answer === null)
  return [...left.flatMap(({ says }) => (says ? [says] : [])), ...(left.some(({ again }) => again) ? [`Ask once more: daychain messages:again ${message!.id}`] : [])]
}

/** Reads the same place again and again, and tells only what is new in it. `whole`: every change counts, also one that no line speaks of. */
export function openReader(whole = false): (items: readonly Message[]) => { message: Message; fresh: boolean; says: string[] }[] {
  const seen = new Map<string, { what: string; lines: string[] }>()
  return items => [...items].sort((a, b) => a.at - b.at).flatMap(message => {
    // One that is still being written is told when it is whole.
    if (message.writing) return []
    const before = seen.get(message.id), what = whole ? JSON.stringify(message) : `${message.edited ?? ""} ${message.removed ?? ""} ${message.body}`, lines = under(message), says = before ? lines.filter(line => !before.lines.includes(line)) : lines
    seen.set(message.id, { what, lines })
    return !before || before.what !== what || says.length ? [{ message, fresh: before?.what !== what, says }] : []
  })
}
