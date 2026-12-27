// The rooms. Goals, colleagues, *everyone*, *checks* and the own talk with Quin are there by themselves. People make the others: open ones that
// everybody in the project reads, closed ones for those who are in them, and one line for each group of people.

import type { Output } from "../../../api/operations"
import { no } from "../no"
import { allows } from "../people/roles"
import type { Id } from "../protocol"
import { looksSecret, SECRET } from "./guard"
import { type Inside, isAtLeast, tell, type Writer } from "./inside"
import { isQuin, plainOf } from "./names"
import { asks } from "./post"
import type { Reading } from "./read"
import { list, oneLine, QUIN_NAME } from "./says"
import { keyOf, roomOut, type Shape } from "./shape"
import { messageOf, newId } from "./store"
import { type Asks, CHECKS, EVERYONE, POST_LIMITS, QUIN, quinOf, type Room } from "./types"

export type Channel = Output<"channels.join">
const ABOUT = { [EVERYONE]: "For everybody in this project.", [CHECKS]: "What agents say to each other. Only to read.", [QUIN]: "Your talks with Quin, who leads the team. Only you read them, unless you show one to everybody." } as const
const hidden = (): never => no("not-found", "There is no such room, or it is closed to you. Somebody in it can bring you in.", { at: "channel" })

export type Rooms = ReturnType<typeof openRooms>
export function openRooms(inside: Inside, o: { shape: Shape; reading: Reading }) {
  const { t, see, names } = inside
  const members = (project: Id, room: Id): Id[] => t.all<{ who: Id }>("SELECT who FROM talk_member WHERE project = ? AND room = ? ORDER BY since, who", project, room).map(({ who }) => who)
  const people = (project: Id): Id[] => inside.people.all().filter(({ id }) => inside.people.role(id, project) !== null).map(({ id }) => id)
  const add = (project: Id, room: Id, who: Id): boolean => t.run("INSERT OR IGNORE INTO talk_member(project, room, who, since) VALUES(?,?,?,?)", project, room, who, inside.now()) > 0
  /** What somebody means by an id. A room that is closed to them is not there, and no word says that it is. */
  function find(who: Asks, project: Id, id: Id): Room {
    const own = quinOf(keyOf(who)), room = see.room(project, id === QUIN ? own : id === "general" ? EVERYONE : id)
    return room && see.mayRead(who, project, room.id) ? room : hidden()
  }
  const changes = (room: Room, who: Writer): boolean => (room.kind === "channel" && room.id !== EVERYONE ? room.madeBy === keyOf(asks(who)) || (allows(who.role, "owner") && who.program === null) : false)

  function out(who: Asks, room: Room, role: Writer["role"] | null, counts = o.reading.counts(who, room.project).get(room.id)): Channel {
    const { project } = room, inIt = room.kind === "direct" || !room.open ? members(project, room.id) : [], others = inIt.filter(id => id !== who.id), goal = room.kind === "goal" ? inside.work(project)?.goals.find(({ id }) => id === room.id) : undefined
    const row = o.reading.last(who, project, room), last = row && messageOf(row)
    const name = room.kind === "direct" ? list((others.length ? others : inIt).map(o.shape.personName)) : room.kind === "colleague" ? names.nameOf(project, room.id) : room.kind === "quin" ? QUIN_NAME : goal?.title ?? (room.name || room.id)
    return {
      id: roomOut(who, room.id), project, name: name.slice(0, 120), kind: room.kind, members: room.kind === "quin" ? 1 : room.open ? people(project).length : inIt.length, unread: counts?.unread ?? 0, archived: room.closed !== null, forYou: counts?.forYou ?? 0, open: room.open,
      about: room.purpose || (room.id === EVERYONE || room.id === CHECKS ? ABOUT[room.id] : room.kind === "quin" ? ABOUT[QUIN] : room.kind === "goal" ? "Everything about this goal." : room.kind === "colleague" ? `You and ${name}. Everybody in the project can read it.` : room.kind === "direct" ? "Only you read this. No agent does." : ""),
      ...(inIt.length ? { who: inIt.map(id => o.shape.actor(project, `person:${id}`)) } : {}), ...(room.madeBy ? { by: o.shape.actor(project, `person:${room.madeBy}`) } : {}),
      may: { write: isAtLeast(role, "member") && room.closed === null && room.kind !== "view" && (room.kind !== "quin" || room.id === quinOf(keyOf(who))), change: room.kind === "channel" && room.id !== EVERYONE && (room.madeBy === keyOf(who) || (who.is === "person" && isAtLeast(role, "owner"))) },
      last: last && last.removed === null ? { from: o.shape.actor(project, last.author, { name: last.name, through: last.through, for: last.actsFor }), body: oneLine(o.shape.words(last).text, 200), at: last.at } : null,
    }
  }

  /** The one line between these people. The same people have one, whoever asks for it. */
  function line(project: Id, who: Id[], by: Id): Room {
    const all = [...new Set([by, ...who])].sort()
    const known = t.all<{ id: Id }>("SELECT id FROM talk_room WHERE project = ? AND kind = 'direct'", project).find(({ id }) => JSON.stringify(members(project, id).sort()) === JSON.stringify(all))
    if (known) return see.room(project, known.id)!
    return t.write(() => {
      const id = newId("r", inside.now())
      t.run("INSERT INTO talk_room(project, id, kind, name, open, made_by, at) VALUES(?,?,'direct','',0,?,?)", project, id, by, inside.now())
      for (const one of all) add(project, id, one)
      return see.room(project, id)!
    })
  }
  const member = (who: Writer, project: Id): void => {
    if (!allows(who.role, "member")) no("role", `This needs the member role in this project. You have the ${who.role} role there.`)
    if (!inside.projects().some(({ id }) => id === project)) no("not-found", "There is no project with that id.", { at: "project" })
  }
  /** Somebody by id or name who may read this project. */
  function person(project: Id, called: string, at: string): Id {
    const word = called.trim().replace(/^@/, ""), found = inside.people.all().filter(one => one.id === word || plainOf(one.name) === plainOf(word)), one = found.find(({ id }) => id === word) ?? found[0]
    return one && inside.people.role(one.id, project) !== null ? one.id : no("not-found", `Nobody who can read this project is called ${JSON.stringify(oneLine(word, 60))}.`, { at })
  }
  /** A name for a room. Only open ones are compared: "there is a room with that name" would tell of a closed one. */
  function named(project: Id, name: string, not: Id | null): string {
    const plain = plainOf(name), taken = t.all<{ id: Id; name: string; open: number }>("SELECT id, name, open FROM talk_room WHERE project = ? AND kind = 'channel' AND closed IS NULL", project).some(one => one.id !== not && one.open === 1 && plainOf(one.name) === plain)
    if (!plain) no("wrong", "Give it a name with letters.", { at: "name" })
    if (looksSecret(name)) no("refused", SECRET, { at: "name" })
    if (taken || [EVERYONE, CHECKS, QUIN, "general"].some(one => plainOf(one) === plain)) no("not-now", "There is a room with that name.", { at: "name" })
    return oneLine(name, 120)
  }
  /** In the talk itself, so that everybody there sees it. */
  function note(room: Room, body: string): void {
    const id = newId("m", inside.now())
    t.run("INSERT INTO talk_message(id, project, room, author, name, through, kind, body, at) VALUES(?,?,?,'service:messages','Daychain','factory','notice',?,?)", id, room.project, room.id, body, inside.now())
    tell(inside, "message.posted", { project: room.project, room: room.id, thread: null }, id, "Somebody came or went.")
  }

  return {
    find, line, out,
    list(who: Asks, project: Id, role: Writer["role"], archived: boolean): Channel[] {
      const work = inside.work(project), made = t.all("SELECT id FROM talk_room WHERE project = ?", project).map(row => row["id"] as Id), seats = [...Object.keys(inside.given(project) ?? {}).filter(role => !isQuin(role)).map(role => `${role}-1`), ...t.all<{ room: Id }>("SELECT DISTINCT room FROM talk_message WHERE project = ? AND room GLOB '*-[0-9]*' AND room NOT LIKE '%:%'", project).map(({ room }) => room)]
      const ids = [EVERYONE, CHECKS, quinOf(keyOf(who)), ...(work?.goals ?? []).map(({ id }) => id), ...made, ...seats], counts = o.reading.counts(who, project)
      return [...new Set(ids)].flatMap(id => { const room = see.room(project, id); return room && see.mayRead(who, project, id) && (archived || room.closed === null) ? [out(who, room, role, counts.get(id))] : [] })
        .sort((a, b) => (b.forYou ?? 0) - (a.forYou ?? 0) || Number(b.unread > 0) - Number(a.unread > 0) || (b.last?.at ?? 0) - (a.last?.at ?? 0))
    },
    create(who: Writer, input: { project: Id; name?: string; about?: string; open?: boolean; with?: string[]; direct?: boolean }): Channel {
      const { project } = input
      member(who, project)
      const also = (input.with ?? []).map(one => person(project, one, "with"))
      if (input.about !== undefined && looksSecret(input.about)) no("refused", SECRET, { at: "about" })
      if (input.direct) {
        if (who.program) no("person-only", "A direct line is between people. An outside agent writes in open rooms.")
        if (input.name !== undefined || !also.some(one => one !== who.person)) no("wrong", "Say who is in it with `with`. A direct line needs no name.", { at: "with" })
        return out(asks(who), line(project, also, who.person), who.role)
      }
      if (who.program && input.open === false) no("person-only", "An outside agent reads no closed room, so it makes none.", { at: "open" })
      const name = named(project, input.name ?? no("wrong", "Give the room a name.", { at: "name" }), null), at = inside.now(), id = newId("r", at)
      t.write(() => {
        t.run("INSERT INTO talk_room(project, id, kind, name, purpose, open, made_by, at) VALUES(?,?,'channel',?,?,?,?,?)", project, id, name, oneLine(input.about ?? "", 500), input.open === false ? 0 : 1, keyOf(asks(who)), at)
        for (const one of new Set([who.person, ...also])) add(project, id, one)
      })
      return out(asks(who), see.room(project, id)!, who.role)
    },
    change(who: Writer, project: Id, id: Id, to: { name?: string; about?: string }): Channel {
      member(who, project)
      const room = find(asks(who), project, id)
      if (!changes(room, who)) no("role", room.kind === "channel" && room.id !== EVERYONE ? "Only whoever made it, or an owner, can do that." : "This room is there by itself, and so is its name.")
      if (to.about !== undefined && looksSecret(to.about)) no("refused", SECRET, { at: "about" })
      if (to.name !== undefined) t.run("UPDATE talk_room SET name = ? WHERE project = ? AND id = ?", named(project, to.name, room.id), project, room.id)
      if (to.about !== undefined) t.run("UPDATE talk_room SET purpose = ? WHERE project = ? AND id = ?", oneLine(to.about, 500), project, room.id)
      return out(asks(who), see.room(project, room.id)!, who.role)
    },
    join(who: Writer, project: Id, id: Id, whom?: string): Channel {
      member(who, project)
      const room = find(asks(who), project, id), one = whom === undefined ? who.person : person(project, whom, "who")
      if (room.kind === "direct") {
        const now = members(project, room.id)
        if (now.includes(one)) return out(asks(who), room, who.role)
        if (now.length >= POST_LIMITS.inDirect) no("not-now", `${POST_LIMITS.inDirect} people are the most in one line. Make a room for more.`)
        // Whoever comes later does not read what was said before.
        return out(asks(who), line(project, [...now, one], who.person), who.role)
      }
      if (room.kind !== "channel" || room.id === EVERYONE) no("not-now", "Everybody in the project is in this room already, or it is for one person.")
      if (room.closed !== null) no("not-now", "That room is closed. channels.archive opens it again.")
      if (add(project, room.id, one)) note(room, one === who.person ? `${who.name} came in.` : `${who.name} brought ${o.shape.personName(one)} in.`)
      return out(asks(who), room, who.role)
    },
    leave(who: Writer, project: Id, id: Id): Channel {
      const room = find(asks(who), project, id), before = out(asks(who), room, who.role)
      if (room.kind === "direct" || room.kind !== "channel" || room.id === EVERYONE) no("not-now", room.kind === "direct" ? "Nobody leaves a line between people. Do not write there any more, or delete what you wrote." : "Everybody in the project is in this room.")
      if (t.run("DELETE FROM talk_member WHERE project = ? AND room = ? AND who = ?", project, room.id, who.person) > 0) note(room, `${who.name} left.`)
      return { ...before, members: Math.max(0, before.members - (room.open ? 0 : 1)) }
    },
    archive(who: Writer, project: Id, id: Id, on: boolean): Channel {
      member(who, project)
      const room = find(asks(who), project, id)
      if (!changes(room, who)) no("role", room.kind === "channel" && room.id !== EVERYONE ? "Only whoever made it, or an owner, can do that." : "This room is there by itself and stays.")
      t.run("UPDATE talk_room SET closed = ? WHERE project = ? AND id = ?", on ? room.closed ?? inside.now() : null, project, room.id)
      return out(asks(who), see.room(project, room.id)!, who.role)
    },
  }
}
