// People, devices, invites and the sign-ins of protocol 1 as operations of api/. Each checks the right itself as well, because more than one door leads
// here. What was done is written to the record by whoever called, with the way it came.

import type { CallAt, Caller, Given, Handlers, Output } from "../../../api/contract"
import { readCode } from "../../../shell/connect/contract/client-contract"
import { claimPairing, createToken, isReservedName, personCalled } from "../auth"
import { no } from "../no"
import { pageOf } from "../page"
import type { Id, Millis, Role } from "../protocol"
import type { Store } from "../store"
import type { PeopleHere } from "."
import type { By, DeviceHere, InviteHere, NewDevice, Somebody } from "./book"
import { goodName, LINK_HOURS, nameFault } from "./book"
import { readWayIn } from "./codes"
import { allows } from "./roles"

type PersonOut = Output<"people.change_role">
type DeviceOut = Output<"devices.list">["items"][number]
type InviteOut = Output<"invites.withdraw">

/** Shown once: api/ takes these fields out before it keeps the answer for a repeated call. */
export const given = <T>(data: T, once: (keyof T & string)[]): Given<T> => ({ data, once }) as Given<T>

/** Whoever signed in, or the refusal. */
export function signedIn(at: Pick<CallAt, "caller">): Exclude<Caller, { kind: "nobody" }> {
  return at.caller.kind === "nobody" ? no("signed-out", "Sign in first.") : at.caller
}
export const byOf = (at: Pick<CallAt, "caller">): NonNullable<By> => { const caller = signedIn(at); return { person: caller.person.id, device: caller.signIn } }
export const needRole = (at: Pick<CallAt, "caller">, role: Role): void => { const { person } = signedIn(at); if (!allows(person.role, role)) no("role", `This needs the ${role} role. You have the ${person.role} role.`) }

const a = (role: Role) => `${role === "owner" ? "an" : "a"} ${role}`
/** What an invite is for, in one sentence that says what the person may do. */
export const MAY_DO: Record<Role, string> = {
  viewer: "can look at everything and change nothing",
  member: "can give work, talk with the factory and answer questions of direction",
  owner: "can do everything, also decide about money, law, data and releases, and let others in",
}
export function saysFor(invite: InviteHere, nameOf: (id: Id) => string): string {
  return "device" in invite.for ? `A further device of ${nameOf(invite.for.device)}` : `${invite.for.person}, as ${a(invite.for.role)}: ${MAY_DO[invite.for.role]}`
}

export function peopleHandlers(here: PeopleHere, o: { store: Store; now(): Millis; link(): { address: string; key: string } | null; name(): string }): Handlers {
  const { book } = here
  const person = (one: Somebody): PersonOut => ({ id: one.id, name: one.name, role: one.role, added: one.added, removed: one.removed, here: here.presence.isHere(one.id) })
  const device = ({ id, person, name, surface, added, used, ends, signedOut }: DeviceHere): DeviceOut => ({ id, person, name, surface, added, used, ends, signedOut })
  const nameOf = (id: Id) => book.known(id)?.name ?? id
  const invite = (one: InviteHere): InviteOut => ({
    id: one.id, for: saysFor(one, nameOf), form: one.form, ends: one.ends, state: one.state,
    by: one.madeBy === "server" ? { kind: "service", id: "server", name: "the server", for: null, through: "factory" } : { kind: "person", id: one.madeBy.person, name: nameOf(one.madeBy.person), for: null, through: throughOf(one.madeBy.device) },
  })
  const throughOf = (id: Id): "app" | "browser" | "command" => { const surface = book.getDevice(id)?.surface; return surface === "desktop" ? "app" : (surface ?? "browser") }
  const mustPerson = (id: Id) => book.get(id) ?? no("not-found", "There is no person with that id here.", { at: "person" })
  const mustDevice = (id: Id) => book.getDevice(id) ?? no("not-found", "There is no device with that id.", { at: "device" })
  /** What somebody typed or pasted: a code, a whole link, or the secret of a link alone. Null: a pairing code of protocol 1, or nothing at all. */
  const wayIn = (typed: string) => { const invite = /^[A-Za-z0-9_-]{22}$/.test(typed) ? book.inviteOfSecret(typed) : null; return invite ? { invite, secret: typed } : readWayIn(typed) }
  /** Somebody else's things are for an owner. */
  const mine = (at: CallAt, whose: Id) => { if (signedIn(at).person.id !== whose) needRole(at, "owner") }

  return {
    "people.list": { run: async (input, at) => (signedIn(at), pageOf(book.people(input.removed).map(person), input)) },
    "people.change_role": {
      async run(input, at) {
        needRole(at, "owner")
        // `project` is asked for in api/operations. Until it is there the role counts for the whole factory.
        const project = (input as { project?: Id | null }).project ?? null
        if (project === null) return person(book.setRole(mustPerson(input.person).id, input.role, byOf(at)))
        book.setProjectRole(input.person, project, input.role)
        return person({ ...mustPerson(input.person), role: book.role(input.person, project)! })
      },
      async would(input) {
        const who = mustPerson(input.person), last = input.role !== "owner" && book.isLastOwner(who.id)
        return { would: [`${who.name} becomes ${a(input.role)} and ${MAY_DO[input.role]}. Now: ${who.role}.`], possible: !last, costs: null, files: [], ...(last ? { why: `${who.name} is the only owner. Make somebody else an owner first, with people.change_role.` } : {}) }
      },
    },
    "people.remove": {
      async run(input, at) {
        needRole(at, "owner")
        const left = here.remove(mustPerson(input.person).id, byOf(at), (input as { to?: Id | null }).to ?? null)
        return { person: person(left.person), devices: left.devices.length, programs: left.programs }
      },
      async would(input) {
        const who = mustPerson(input.person), devices = book.devices(who.id).filter(one => one.signedOut === null).length
        return { would: [`${who.name} is signed out on ${devices} device${devices === 1 ? "" : "s"} at once, and cannot come back without a new invite.`, `Questions that wait for ${who.name} wait for an owner again. What ${who.name} showed to somebody outside ends.`], possible: !book.isLastOwner(who.id), costs: null, files: [], ...(book.isLastOwner(who.id) ? { why: `${who.name} is the only owner. Make somebody else an owner first, with people.change_role.` } : {}) }
      },
    },
    "people.assign": {
      async run(input, at) {
        needRole(at, "owner")
        for (const id of input.people) mustPerson(id)
        book.assign(input.about, input.people)
        return { ok: true }
      },
      would: async input => ({ would: [input.people.length ? `${input.people.map(nameOf).join(", ")} may decide about "${input.about}" and will be asked. An owner still can.` : `Any owner decides about "${input.about}" again.`], possible: true, costs: null, files: [] }),
    },

    "invites.create": {
      async run(input, at) {
        const by = byOf(at)
        if (at.caller.kind === "program") no("person-only", "A program never makes a way in.")
        if (input.person === undefined && input.role !== undefined) no("wrong", "A further device of yours has your role. Name the person when somebody new comes.", { at: "role" })
        if (input.person !== undefined) needRole(at, "owner")
        const link = input.person === undefined ? null : o.link()
        const made = book.makeInvite(input.person === undefined ? { device: by.person } : { person: input.person, role: input.role ?? "member" }, by, link && { ...link, hours: input.hours ?? LINK_HOURS })
        return given({ invite: invite(made.invite), code: made.code, link: made.link }, ["code", "link"])
      },
    },
    "invites.list": { run: async (input, at) => pageOf(book.invites(allows(signedIn(at).person.role, "owner") ? null : signedIn(at).person.id).map(invite), input) },
    "invites.withdraw": {
      async run(input, at) {
        const found = book.getInvite(input.invite) ?? no("not-found", "There is no invite with that id.", { at: "invite" })
        mine(at, found.madeBy === "server" ? "" : found.madeBy.person)
        return invite(book.withdraw(found.id))
      },
    },
    "invites.look": {
      async run(input) {
        const way = wayIn(input.code.trim()) ?? no("wrong", "That is no code and no link of an invite.", { at: "code" }), found = book.look(way.invite, way.secret)
        return { factory: o.name(), for: saysFor(book.getInvite(way.invite)!, nameOf), by: found.by, ends: found.ends }
      },
    },
    "invites.waiting": {
      async run(input, at) {
        needRole(at, "owner")
        const found = book.getInvite(input.invite) ?? no("not-found", "There is no invite with that id.", { at: "invite" })
        return { invite: invite(found), device: (book.waits(found.id) ?? no("not-found", "Nobody waits with this invite.")).name }
      },
    },
    "invites.approve": {
      async run(input, at) {
        needRole(at, "owner")
        return invite(book.approve(input.invite))
      },
      async would(input) {
        const found = book.getInvite(input.invite) ?? no("not-found", "There is no invite with that id.", { at: "invite" }), waits = book.waits(found.id)
        return { would: [waits ? `"${waits.name}" may come in with this invite. ${saysFor(found, nameOf)}.` : "Nobody waits with this invite."], possible: waits !== null, costs: null, files: [], ...(waits ? {} : { why: "Nobody has used it yet. invites.list shows who waits." }) }
      },
    },
    "invites.accept": {
      async run(input, at) {
        const { caller } = at, surface = caller.surface === "app" ? "desktop" : caller.surface === "browser" ? "browser" : "command"
        const what: NewDevice = { name: goodName(input.name, "The name of the device"), surface, way: caller.kind === "nobody" && caller.here ? "here" : "https", login: null }
        const typed = input.code.trim(), way = wayIn(typed)
        if (!way) return old(typed, what)
        const came = book.use(way.invite, way.secret, what)
        if (came.state === "waits-for-owner") return no("not-now", "An owner has to say yes to this device first. Then use the same link again.")
        return given({ token: came.token, device: device(came.device) }, ["token"])
      },
    },

    "devices.list": {
      async run(input, at) {
        const { person: me } = signedIn(at)
        if (input.person !== undefined) mine(at, input.person)
        return pageOf(book.devices(input.person ?? (allows(me.role, "owner") ? null : me.id)).map(device), input)
      },
    },
    "devices.sign_out": {
      async run(input, at) {
        mine(at, mustDevice(input.device).person)
        const { devices, invites } = here.signOut(input.device, input.alsoWhatItAdded ?? false)
        return { devices, invites }
      },
      async would(input) {
        const found = mustDevice(input.device)
        return { would: [`"${found.name}" of ${nameOf(found.person)} is signed out at once, and its open screens close.`, ...(input.alsoWhatItAdded ? ["So is every device that came in through an invite of it."] : [])], possible: found.signedOut === null, costs: null, files: [], ...(found.signedOut === null ? {} : { why: "It is signed out already." }) }
      },
      decides: async (input, at) => (mustDevice(input.device).person === signedIn(at).person.id ? null : "Somebody loses the way in."),
    },

    "tokens.list": {
      async run(input, at) {
        needRole(at, "owner")
        return pageOf(o.store.tokens().map(({ id, label, role, user, used, revoked }) => ({ id, label, role, person: user, used, revoked })), input)
      },
    },
    "tokens.create": {
      async run(input, at) {
        needRole(at, "owner")
        const me = signedIn(at).person, user = input.person === undefined ? me.name : goodName(input.person, "The name", 120)
        const fault = input.person === undefined ? null : nameFault(user)
        if (fault) no("wrong", fault, { at: "person" })
        const made = createToken(o.store, { label: goodName(input.label, "The name", 120), role: input.role, user }, o.now(), input.person === undefined ? me.id : undefined)
        return given({ token: made.token, id: made.info.id }, ["token"])
      },
      async would(input, at) {
        const whose = personCalled(o.store, input.person ?? signedIn(at).person.id), name = whose?.name ?? input.person!
        return { would: [`Makes a sign-in called ${JSON.stringify(input.label)} for ${name}, with the ${input.role} role.`, whose ? `${name} is here already and stays ${a(whose.role)}.` : `${name} is new here, and becomes ${a(input.role)} who ${MAY_DO[input.role]}.`], possible: whose === null || allows(whose.role, input.role), costs: null, files: [], ...(whose === null || allows(whose.role, input.role) ? {} : { why: `${whose.name} has the ${whose.role} role, and a sign-in does no more than its person. Change that first with people.change_role.` }) }
      },
    },
    "tokens.revoke": {
      async run(input, at) {
        needRole(at, "owner")
        here.signOut(mustDevice(input.token).id, false)
        return { ok: true }
      },
      would: async input => ({ would: [`"${mustDevice(input.token).name}" is signed out at once.`], possible: true, costs: null, files: [] }),
    },
  }

  /** A pairing code of protocol 1: eight letters. It goes with the last app that makes one. */
  function old(typed: string, what: NewDevice): Given<Output<"invites.accept">> {
    if (readCode(`AAAA${typed}`) === null) return no("wrong", "That is no code and no link of an invite.", { at: "code" })
    if (isReservedName(what.name)) no("wrong", `"${what.name}" is a name the service uses itself. Choose another one for this device.`, { at: "name" })
    const claim = claimPairing(o.store, typed, what.name, "", o.now())
    if (claim.ok) return given({ token: claim.token, device: device(mustDevice(claim.info.id)) }, ["token"])
    if ("taken" in claim) return no("wrong", `"${what.name}" is the name of an owner here. Choose another name for this device. The code still works.`, { at: "name" })
    return claim.lockedUntil ? no("slow-down", "Too many wrong codes. Wait five minutes.", { retry: Math.ceil((claim.lockedUntil - o.now()) / 1000) }) : no("wrong", "That code is not right or no longer valid. Ask for a new one.", { at: "code" })
  }
}
