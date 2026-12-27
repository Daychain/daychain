// The people of the factory, their devices and their invites, in the service's own record.
//
// A person has one record and one role. A device belongs to a person, has a name and an end date, and never does more than its person. An invite works
// once: a further device of somebody who is here, or somebody new. Everything that changes who may come in happens in one step here, so that no half
// of it can be left out: whoever goes loses the devices, the open invites, what they were named for, and what they showed to somebody outside.

import { randomBytes, timingSafeEqual } from "node:crypto"
import type { HumanClass } from "../../../shell/connect/contract/client-contract"
import { isReservedName } from "../messages/names"
import { no } from "../no"
import type { Id, Millis, Role } from "../protocol"
import type { Row, Store } from "../store"
import { nameHasUnseen } from "../text"
import { asCode, asLink, digest, inviteHash, newInviteId, newSecret } from "./codes"
import { allows, higher, type Named, lower, roleIn, ROLES } from "./roles"
import { idFrom } from "./schema"

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** A sign-in ends so long after it was last used. */
export const UNUSED_MS = 90 * DAY
export const CODE_MS = 15 * MINUTE
export const LINK_HOURS = 24
export const LINK_HOURS_MOST = 7 * 24
/** After so many wrong tries one invite ends. The others are not touched. */
export const WRONG_MOST = 5
/** So many invites of one person can be open at a time. */
const OPEN_MOST = 50
export const NAME_MOST = 60
/** Where the id of the sign-in for the app on this computer is kept. It is made again at every start when it is needed, so it has no end date. */
export const HERE_KEY = "token:desktop"

export type Somebody = { id: Id; name: string; role: Role; added: Millis; removed: Millis | null }
export type DeviceHere = {
  id: Id; person: Id; name: string; surface: "desktop" | "browser" | "command"; way: "here" | "ssh" | "https"; login: string | null
  added: Millis; used: Millis | null; ends: Millis; invitedBy: Id | null; signedOut: Millis | null
}
export type InviteState = "open" | "used" | "ended" | "withdrawn" | "waits-for-owner"
export type InviteHere = {
  id: Id; for: { device: Id } | { person: string; role: Role }; form: "code" | "link"; madeBy: { person: Id; device: Id } | "server"
  made: Millis; ends: Millis; wrong: number; state: InviteState
}
/** Who does it. Null: whoever runs the server. */
export type By = { person: Id; device: Id } | null
export type NewDevice = { name: string; surface: DeviceHere["surface"]; way: DeviceHere["way"]; login: string | null }
export type CameIn = { state: "in"; token: string; device: DeviceHere; person: Somebody; invite: InviteHere } | { state: "waits-for-owner"; ends: Millis; invite: InviteHere }
export type SignedOutHere = { devices: Id[]; invites: Id[] }
export type Left = SignedOutHere & { person: Somebody; questions: number; kinds: HumanClass[]; shares: number }

/** One line of plain text that can be shown as it is. */
export function goodName(value: unknown, what: string, most = NAME_MOST): string {
  if (typeof value !== "string" || !value.trim()) return no("wrong", `${what} is missing.`)
  const name = value.trim()
  if ([...name].length > most) return no("wrong", `${what} is longer than ${most} characters.`)
  if (nameHasUnseen(name)) return no("wrong", `${what} must be plain text on one line, without control characters.`)
  return name
}

/** One word with letters of two alphabets: "Mara" with a Cyrillic letter in it is there to be read as Mara. A name all in one alphabet is a name. */
const MIXED = /(?=\S*\p{Script=Latin})(?=\S*[\p{Script=Cyrillic}\p{Script=Greek}])\S+/u
/** Why nobody can be called so, a person or a program. Null: they can. */
export const nameFault = (name: string): string | null => (isReservedName(name) ? `"${name}" is a name the service uses itself. Choose another one.` : MIXED.test(name) ? `"${name}" has letters of two alphabets in one word, so it looks like the name of somebody else. Write it in one of them.` : null)
const called = (name: string, field: string): string => { const fault = nameFault(name); return fault === null ? name : no("wrong", fault, { at: field }) }

export type Book = ReturnType<typeof openBook>

export function openBook(store: Store, now: () => Millis) {
  const { all, one, run } = store.sql

  // ── People ──
  const somebody = (row: Row): Somebody => ({ id: row.id, name: row.name, role: row.role, added: row.added, removed: row.removed })
  /** Also somebody who left: the record needs the name. */
  const known = (id: Id): Somebody | null => { const row = one("SELECT * FROM person WHERE id=?", id); return row && somebody(row) }
  const get = (id: Id): Somebody | null => { const found = known(id); return found && found.removed === null ? found : null }
  const must = (id: Id): Somebody => get(id) ?? no("not-found", "There is no person with that id here.")
  const people = (left = false): Somebody[] => all(`SELECT * FROM person ${left ? "" : "WHERE removed IS NULL"} ORDER BY added, rowid`).map(somebody)
  /** The first one first. */
  const owners = (): Somebody[] => people().filter(person => person.role === "owner")

  const add = (name: string, role: Role, at = now()): Somebody => put(called(goodName(name, "The name"), "name"), role, at)
  function put(name: string, role: Role, at: Millis): Somebody {
    const good = goodName(name, "The name")
    const id = idFrom(good, id => known(id) !== null)
    run("INSERT INTO person VALUES(?,?,?,?,NULL)", id, good, role, at)
    return must(id)
  }
  const isLastOwner = (id: Id): boolean => { const all = owners(); return all.length === 1 && all[0]!.id === id }

  function setRole(id: Id, role: Role, by: By): Somebody {
    return store.transaction(() => {
      const person = must(id)
      if (person.role === role) return person
      if (role !== "owner" && isLastOwner(id)) no("not-now", `${person.name} is the only owner. Make somebody else an owner first.`)
      // A sign-in that could do all its person could goes on doing so. One that was limited on purpose stays limited.
      for (const device of all("SELECT id, role FROM token WHERE person=? AND revoked=0", id)) if (allows(device.role, person.role)) run("UPDATE token SET role='owner' WHERE id=?", device.id)
      run("UPDATE person SET role=? WHERE id=?", role, id)
      if (role === "viewer") letGo(id, by)
      if (role !== "owner") run("DELETE FROM pairing WHERE person=?", id)
      return must(id)
    })
  }
  /** What somebody was named for, when they can no longer do it. Open questions wait for an owner again. */
  function letGo(id: Id, by: By, to: Id | null = null): { questions: number; kinds: HumanClass[] } {
    const kinds = all<{ class: HumanClass }>("SELECT class FROM decides WHERE person=?", id).map(row => row.class)
    run("DELETE FROM decides WHERE person=?", id)
    if (to) for (const kind of kinds) run("INSERT OR IGNORE INTO decides VALUES(?,?)", kind, to)
    const questions = run("UPDATE turn SET person=?, given_by=?, at=?, reminded=NULL WHERE person=?", to, by?.person ?? "server", now(), id)
    return { questions, kinds }
  }

  /**
   * Takes somebody out. Every way in ends in the same step. What they were named for goes to `to`, or to any owner again. The record keeps the name.
   */
  function remove(id: Id, by: By, to: Id | null = null): Left {
    return store.transaction(() => {
      const person = must(id), next = to === null ? null : must(to)
      if (isLastOwner(id)) no("not-now", `${person.name} is the only owner and cannot be removed. Make somebody else an owner first.`)
      if (next?.id === id) no("wrong", "Name somebody else to take it over.", { at: "to" })
      if (next && !allows(next.role, "member")) no("not-now", `${next.name} only looks, so nothing can wait for ${next.name}.`)
      const devices = all<{ id: Id }>("SELECT id FROM token WHERE person=? AND revoked=0", id).map(row => row.id)
      const invites = all<{ id: Id }>("SELECT id FROM invite WHERE state IN ('open','waits-for-owner','approved') AND (person=?1 OR by_person=?1)", id).map(row => row.id)
      for (const device of devices) endDevice(device)
      for (const invite of invites) run("UPDATE invite SET state='withdrawn' WHERE id=?", invite)
      run("DELETE FROM pairing WHERE person=?", id)
      const { questions, kinds } = letGo(id, by, to)
      for (const table of ["project_role", "looked", "aside", "mute", "notice_choice"]) run(`DELETE FROM ${table} WHERE person=?`, id)
      const shares = run("UPDATE share SET ended=? WHERE by_person=? AND ended IS NULL", now(), id)
      run("UPDATE person SET removed=? WHERE id=?", now(), id)
      return { person: known(id)!, devices, invites, questions, kinds, shares }
    })
  }

  // ── Roles in one project ──
  const projectRole = (person: Id, project: Id): Role | null => one<{ role: Role }>("SELECT role FROM project_role WHERE person=? AND project=?", person, project)?.role ?? null
  /** The role of somebody here, in the whole factory or in one project. Null: not here. */
  const role = (id: Id, project: Id | null = null): Role | null => { const person = get(id); return person && (project === null ? person.role : roleIn(person.role, projectRole(id, project))) }
  /** Null takes it back, so that the role in the factory counts again. */
  function setProjectRole(id: Id, project: Id, to: Role | null): void {
    const person = must(id)
    if (person.role === "owner" && to !== null && to !== "owner") no("not-now", `${person.name} is an owner of the factory, and so of every project. Change that role first.`)
    if (to === null) run("DELETE FROM project_role WHERE person=? AND project=?", id, project)
    else run("INSERT INTO project_role VALUES(?,?,?) ON CONFLICT DO UPDATE SET role=excluded.role", id, project, to)
  }
  const projectRoles = (id: Id): { project: Id; role: Role }[] => all("SELECT project, role FROM project_role WHERE person=? ORDER BY project", id)

  // ── Who decides about what ──
  /** Everybody named for a kind who is here and may work. Empty: any owner. */
  const deciders = (kind: string, project: Id | null = null): Id[] => all<{ person: Id }>("SELECT person FROM decides WHERE class=? ORDER BY person", kind).map(row => row.person).filter(id => { const has = role(id, project); return has !== null && allows(has, "member") })
  function assign(kind: HumanClass, ids: readonly Id[]): void {
    store.transaction(() => {
      for (const id of ids) if (!allows(must(id).role, "member")) no("not-now", `${must(id).name} only looks. Make ${must(id).name} a member first.`)
      run("DELETE FROM decides WHERE class=?", kind)
      for (const id of new Set(ids)) run("INSERT INTO decides VALUES(?,?)", kind, id)
    })
  }
  // One question has two names: "Q7" is the engine's, "garden-shop:q:Q7:ab12:1798" is that of the item in the Inbox. Whose turn it is counts for both.
  const plain = (project: Id, question: Id): Id => (question.startsWith(`${project}:q:`) ? question.slice(project.length + 3).split(":")[0]! : question)
  const turn = (project: Id, question: Id) => one<{ person: Id | null; given_by: string; at: Millis; reminded: Millis | null }>("SELECT person, given_by, at, reminded FROM turn WHERE project=? AND question=?", project, plain(project, question))
  function named(project: Id, question: Id, kind: string): Named {
    const given = turn(project, question), has = given?.person ? role(given.person, project) : null
    const here = has !== null && allows(has, "member")
    return { kind: deciders(kind, project), item: here ? given!.person : null, right: here && role(given!.given_by, project) === "owner" }
  }
  const giveTurn = (project: Id, question: Id, person: Id, by: Id): void => void run("INSERT INTO turn VALUES(?,?,?,?,?,NULL) ON CONFLICT DO UPDATE SET person=excluded.person, given_by=excluded.given_by, at=excluded.at, reminded=NULL", project, plain(project, question), person, by, now())
  const reminded = (project: Id, question: Id): void => void run("INSERT INTO turn VALUES(?1,?2,NULL,'server',?3,?3) ON CONFLICT DO UPDATE SET reminded=?3", project, plain(project, question), now())

  // ── Devices ──
  const device = (row: Row): DeviceHere => ({
    id: row.id, person: row.person, name: row.label, surface: row.surface, way: row.way, login: row.login, added: row.created, used: row.used,
    ends: (row.used ?? row.created) + UNUSED_MS, invitedBy: row.invited_by, signedOut: row.revoked ? (row.signed_out ?? row.used ?? row.created) : null,
  })
  const getDevice = (id: Id): DeviceHere | null => { const row = one("SELECT * FROM token WHERE id=?", id); return row && device(row) }
  /** The newest first. */
  const devices = (person: Id | null = null): DeviceHere[] => all("SELECT * FROM token WHERE ?1 IS NULL OR person=?1 ORDER BY revoked, created DESC, id", person).map(device)
  const endDevice = (id: Id): void => void run("UPDATE token SET revoked=1, signed_out=? WHERE id=? AND revoked=0", now(), id)
  const newToken = (): string => randomBytes(32).toString("base64url")

  /** A sign-in for a device of somebody who is here. The secret is given once. */
  function addDevice(person: Id, what: NewDevice, invite: { id: Id; device: Id | null } | null): { token: string; device: DeviceHere } {
    const token = newToken(), id = `tok_${randomBytes(6).toString("hex")}`, whose = must(person)
    store.insertToken({ id, label: goodName(what.name, "The name of the device"), role: "owner", user: whose.name, created: now(), used: null, revoked: false }, digest(token), {
      person, surface: what.surface, way: what.way, login: what.login, invite: invite?.id ?? null, invitedBy: invite?.device ?? null,
    })
    return { token, device: getDevice(id)! }
  }
  /** Signs a device out. `added`: also every device that came in through an invite of it, and so on. Its open invites end in any case. */
  function signOut(id: Id, added: boolean): SignedOutHere {
    return store.transaction(() => {
      const first = getDevice(id) ?? no("not-found", "There is no device with that id.")
      const which = new Set<Id>([first.id])
      if (added) for (const one of which) for (const row of all<{ id: Id }>("SELECT id FROM token WHERE invited_by=?", one)) which.add(row.id)
      const out = [...which].filter(one => getDevice(one)!.signedOut === null), invites: Id[] = []
      for (const one of out) endDevice(one)
      for (const one of which) for (const row of all<{ id: Id }>("SELECT id FROM invite WHERE by_device=? AND state IN ('open','waits-for-owner','approved')", one)) invites.push(row.id)
      for (const invite of invites) run("UPDATE invite SET state='withdrawn' WHERE id=?", invite)
      for (const one of which) run("DELETE FROM pairing WHERE device=?", one)
      return { devices: out, invites }
    })
  }

  // ── Invites ──
  /** An invite whose time is over says so, also when nobody came to use it. */
  const age = (): void => void run("UPDATE invite SET state='ended' WHERE state IN ('open','waits-for-owner','approved') AND ends<=?", now())
  const invite = (row: Row): InviteHere => ({
    id: row.id, for: row.person ? { device: row.person } : { person: row.name, role: row.role }, form: row.form, madeBy: row.by_person ? { person: row.by_person, device: row.by_device ?? "" } : "server",
    made: row.made, ends: row.ends, wrong: row.wrong, state: row.state === "approved" ? "open" : row.state,
  })
  const getInvite = (id: Id): InviteHere | null => { age(); const row = one("SELECT * FROM invite WHERE id=?", id); return row && invite(row) }
  /** The newest first. */
  const invites = (by: Id | null = null): InviteHere[] => { age(); return all("SELECT * FROM invite WHERE ?1 IS NULL OR by_person=?1 OR person=?1 ORDER BY made DESC, id", by).map(invite) }

  /** Makes one. `link`: the address and the key that go into it, when there is a way in from outside. The code or the link is given once. */
  function makeInvite(whom: InviteHere["for"], by: By, link: { address: string; key: string; hours: number } | null): { invite: InviteHere; code: string | null; link: string | null } {
    return store.transaction(() => {
      age()
      if ("device" in whom) must(whom.device)
      else if (!ROLES.includes(whom.role)) no("wrong", `The role must be one of: ${ROLES.join(", ")}.`, { at: "role" })
      const name = "device" in whom ? null : called(goodName(whom.person, "The name"), "person")
      if (one<{ n: number }>("SELECT count(*) n FROM invite WHERE state='open' AND by_person IS ?", by?.person ?? null)!.n >= OPEN_MOST) no("slow-down", `${OPEN_MOST} invites are open already. Take back those that nobody needs.`)
      if (link && !(Number.isInteger(link.hours) && link.hours >= 1 && link.hours <= LINK_HOURS_MOST)) no("wrong", `A link works from 1 to ${LINK_HOURS_MOST} hours.`, { at: "hours" })
      let id = newInviteId()
      while (one("SELECT 1 FROM invite WHERE id=?", id)) id = newInviteId()
      const form = link ? "link" : "code", secret = newSecret(form), at = now()
      run("INSERT INTO invite(id, hash, person, name, role, form, by_person, by_device, made, ends, state) VALUES(?,?,?,?,?,?,?,?,?,?,'open')",
        id, inviteHash(id, secret), "device" in whom ? whom.device : null, name, "device" in whom ? null : whom.role, form, by?.person ?? null, by?.device ?? null, at, at + (link ? link.hours * HOUR : CODE_MS))
      return { invite: getInvite(id)!, code: link ? null : asCode(id, secret), link: link ? asLink(link.address, link.key, id, secret) : null }
    })
  }

  const over = () => no("settled", "This code was used, or its time is over. Ask for a new one.")
  /**
   * The open invite that a secret belongs to. A wrong one counts against this invite alone, so nobody can lock the others out, and the count is kept
   * although the call is refused.
   */
  function open(id: Id, secret: string): Row {
    age()
    const row = one("SELECT * FROM invite WHERE id=? AND state IN ('open','approved','waits-for-owner')", id)
    if (!row) return over()
    if (timingSafeEqual(Buffer.from(row.hash), Buffer.from(inviteHash(id, secret)))) return row
    const wrong = row.wrong + 1
    run("UPDATE invite SET wrong=?, state=CASE WHEN ?>=? THEN 'ended' ELSE state END WHERE id=?", wrong, wrong, WRONG_MOST, id)
    return wrong >= WRONG_MOST ? no("settled", "That code was wrong five times, so it has ended. Ask for a new one.") : no("wrong", "That code is not right.")
  }
  /** For `invites.accept`, where a link may come as its secret alone. */
  const inviteOfSecret = (secret: string): Id | null => all<{ id: Id; hash: string }>("SELECT id, hash FROM invite WHERE state IN ('open','approved','waits-for-owner') AND form='link'").find(row => row.hash === inviteHash(row.id, secret))?.id ?? null

  function look(id: Id, secret: string): { person: string; role: Role; by: string; ends: Millis } {
    const row = open(id, secret), who = row.person ? must(row.person) : null
    return { person: who?.name ?? row.name, role: who?.role ?? row.role, by: row.by_person ? (known(row.by_person)?.name ?? "") : "the server", ends: row.ends }
  }

  /** Uses an invite up. A link that makes an owner waits for the yes of an owner first, because a link can be passed on. */
  function use(id: Id, secret: string, what: NewDevice): CameIn {
    const row = open(id, secret)
    goodName(what.name, "The name of the device")
    return store.transaction((): CameIn => {
      if (row.form === "link" && row.role === "owner" && row.state !== "approved") {
        run("UPDATE invite SET state='waits-for-owner', device=? WHERE id=?", JSON.stringify({ name: what.name.trim(), surface: what.surface, way: what.way }), id)
        return { state: "waits-for-owner", ends: row.ends, invite: getInvite(id)! }
      }
      // Whoever made it may have lost the right since. Then it lets nobody in.
      if (row.by_person && !row.person && role(row.by_person) !== "owner") {
        run("UPDATE invite SET state='withdrawn' WHERE id=?", id)
        over()
      }
      run("UPDATE invite SET state='used' WHERE id=?", id)
      const person = row.person ? must(row.person) : add(row.name, row.role)
      const made = addDevice(person.id, what, { id, device: row.by_device })
      run("UPDATE invite SET device=? WHERE id=?", made.device.id, id)
      return { state: "in", ...made, person, invite: getInvite(id)! }
    })
  }
  /** The device that waits, in its own words, when an owner has to say yes to it. */
  const waits = (id: Id): NewDevice | null => { const row = one("SELECT device FROM invite WHERE id=? AND state='waits-for-owner'", id); return row?.device ? (JSON.parse(row.device) as NewDevice) : null }
  function approve(id: Id): InviteHere {
    age()
    if (!run("UPDATE invite SET state='approved' WHERE id=? AND state='waits-for-owner'", id)) no("not-now", "Nobody waits with this invite.")
    return getInvite(id)!
  }
  function withdraw(id: Id): InviteHere {
    const found = getInvite(id) ?? no("not-found", "There is no invite with that id.")
    run("UPDATE invite SET state='withdrawn' WHERE id=? AND state IN ('open','waits-for-owner','approved')", id)
    return found.state === "withdrawn" ? found : getInvite(id)!
  }

  /** The first owner. Asking again gives the same one. */
  /** Called like the account of this computer. Nobody chose that name, so none is refused: a server may well run as "daychain". */
  const firstOwner = (name: string): { person: Somebody; made: boolean } => store.transaction(() => { const first = owners()[0]; return first ? { person: first, made: false } : { person: put(name, "owner", now()), made: true } })

  return {
    known, get, people, owners, add, isLastOwner, setRole, remove, firstOwner,
    role, projectRole, projectRoles, setProjectRole,
    deciders, assign, named, turn, giveTurn, reminded,
    getDevice, devices, addDevice, signOut,
    getInvite, invites, makeInvite, look, use, waits, approve, withdraw, inviteOfSecret,
    lower, higher,
  }
}
