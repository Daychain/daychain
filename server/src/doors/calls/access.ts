// Protocol 2: which factory this is, who came in, and everybody and everything that can.

import { type Device, type Invite, type InviteMade, type Join, type JoinLookAnswer, type Joined, type Person, PROTOCOL, type SignedOut } from "../../../../shell/connect/contract/client-contract"
import { record } from "../../audit"
import { whole } from "../../http/read"
import { type Call, DELETE, GET, type Inside, POST, type Route } from "../../http/types"
import { No, no } from "../../no"
import type { DeviceHere, InviteHere, NewDevice } from "../../people/book"
import { goodName, LINK_HOURS } from "../../people/book"
import { MAY_DO } from "../../people/operations"
import { allows, ROLES } from "../../people/roles"
import { NONCE } from "../../proof"
import type { Role } from "../../protocol"
import type { SignedIn } from "../../auth"
import type { Actions } from "../actions"
import { answerIdentity, isMoved } from "../identity"
import type { Shapes } from "../shapes"
import { yesOf } from "../yes"

/** So many invites are shown. Older ones stay on record. */
const INVITES_SHOWN = 200
const text = (value: unknown): string => (typeof value === "string" ? value : "")
const oneOf = <T extends string>(value: unknown, all: readonly T[], usual: T): T => all.find(one => one === value) ?? usual

/** "command" is newer than the client contract, where a device is a desktop or a browser. */
const device = (one: DeviceHere): Device => ({ ...one, surface: one.surface as Device["surface"] })

export function accessCalls(inside: Inside, shape: Shapes, actions: Actions): Route[] {
  const { o, store, people, now } = inside, { book } = people, yes = yesOf(o)

  /** Whoever comes in without a sign-in leaves a line as well, also when the code was wrong. */
  const wrong = (c: Call, invite: string, error: unknown): never => {
    if (error instanceof No && (error.code === "wrong" || error.code === "settled")) record(store, { actor: "unknown", via: "web", from: c.from, action: "invite.wrong", target: invite.slice(0, 4), detail: "", ok: false }, now())
    throw error
  }
  const asked = (c: Call) => ({ invite: text(c.body.invite), secret: text(c.body.secret) })

  return [
    // The app of this computer sends its sign-in, a secret or the key for a yes only to a service that proves itself first: ../../proof.ts.
    GET("/api/health", "public", c => {
      const nonce = c.query.get("nonce")
      return { ok: true, ...(nonce !== null && NONCE.test(nonce) && o.prove ? { protocol: PROTOCOL, proof: o.prove(nonce) } : {}) }
    }),
    POST("/api/identity", "public", c => ({ reply: answerIdentity(o.identity!, c.body.nonce, o.home !== undefined && isMoved(o.home)), audit: null })),

    POST("/api/join/look", "public", c => {
      const { invite, secret } = asked(c)
      try {
        const reply: JoinLookAnswer = { factoryName: shape.factory().name, ...book.look(invite, secret) }
        return { reply, audit: null }
      } catch (error) { return wrong(c, invite, error) }
    }),
    POST("/api/join", "public", c => {
      const { invite, secret } = asked(c), said = (typeof c.body.device === "object" && c.body.device !== null ? c.body.device : {}) as Partial<Join["device"]>
      const what: NewDevice = { name: goodName(said.name, "The name of the device"), surface: oneOf(said.surface, ["desktop", "browser", "command"] as const, "browser") as NewDevice["surface"], way: oneOf(said.way, ["here", "ssh", "https"] as const, c.here ? "here" : "https"), login: typeof said.login === "string" ? goodName(said.login, "The login") : null }
      try {
        const came = book.use(invite, secret, what)
        if (came.state === "waits-for-owner") return { reply: { state: "waits-for-owner", ends: came.ends } satisfies Joined, audit: { actor: "unknown", action: "invite.waits", target: came.invite.id, detail: `"${what.name}" waits for an owner's yes.` } }
        const who = people.signedIn(came.token)!, by = came.invite.madeBy === "server" ? "the server" : (book.known(came.invite.madeBy.person)?.name ?? "")
        return { reply: { state: "in", token: came.token, me: shape.me(who) } satisfies Joined, audit: { actor: came.person.name, token: who, action: "device.add", target: came.device.id, detail: `"${what.name}", invited by ${by}` } }
      } catch (error) { return wrong(c, invite, error) }
    }),

    GET("/api/me", "viewer", (_, who) => shape.me(who)),
    GET("/api/actions/:id", "viewer", (c, who) => actions.outcome(who.id, c.params.id!)),

    GET("/api/people", "viewer", (): Person[] => book.people(true)),

    GET("/api/devices", "viewer", (_, who): Device[] => book.devices(allows(who.role, "owner") ? null : who.person).map(device)),
    DELETE("/api/devices/me", "viewer", (_, who) => ({ reply: people.signOut(who.id, false) satisfies SignedOut, audit: { action: "device.sign_out", target: who.id, detail: `"${who.label}", by itself` } })),
    DELETE("/api/devices/:id", "viewer", async (c, who) => {
      const found = book.getDevice(c.params.id!)
      // Somebody who may not know it learns only that it is not theirs.
      if (found?.person !== who.person && !allows(who.role, "owner")) no("role", "You can sign out your own devices. An owner can sign out others.")
      if (!found) return no("not-found", "There is no device with that id.")
      const added = c.body.alsoWhatItAdded === true
      if (found.id !== who.id || added) await yes(who, "devices.sign_out", { device: found.id, alsoWhatItAdded: added }, c.req.signal)
      const reply: SignedOut = people.signOut(found.id, added)
      return { reply, audit: { action: "device.sign_out", target: found.id, detail: `"${found.name}" of ${book.known(found.person)?.name ?? found.person}${added ? `, and what it added: ${reply.devices.length - 1}` : ""}` } }
    }),

    GET("/api/invites", "viewer", (_, who): Invite[] => book.invites(allows(who.role, "owner") ? null : who.person).slice(0, INVITES_SHOWN)),
    POST("/api/invites", "viewer", async (c, who) => {
      const whom = c.body.for, mine = whom === "my-device", other = (typeof whom === "object" && whom !== null ? whom : {}) as { person?: unknown; role?: unknown }
      if (!mine && !allows(who.role, "owner")) no("role", "Only an owner can invite somebody else.")
      const role = ROLES.find(one => one === other.role)
      if (!mine && !role) no("wrong", `Say who comes and as what: "person", and "role" as one of ${ROLES.join(", ")}.`, { at: "for" })
      const address = mine ? null : (o.settings?.now().address ?? null), hours = c.body.hours === undefined ? LINK_HOURS : Number(c.body.hours)
      if (!mine) goodName(other.person, "The name")
      await yes(who, "invites.create", { ...(mine ? {} : { person: String(other.person), role: role as Role }), ...(address ? { hours } : {}) }, c.req.signal)
      const made = book.makeInvite(mine ? { device: who.person } : { person: goodName(other.person, "The name"), role: role as Role }, { person: who.person, device: who.id }, address ? { address, key: o.identity!.key, hours } : null)
      const reply: InviteMade = made.link ? { invite: made.invite, link: made.link } : { invite: made.invite, code: made.code! }
      return { reply, audit: { action: "invite.create", target: made.invite.id, detail: saying(made.invite, who) } }
    }),
    DELETE("/api/invites/:id", "viewer", (c, who) => {
      const found = book.getInvite(c.params.id!)
      if (!allows(who.role, "owner") && (!found || found.madeBy === "server" || found.madeBy.person !== who.person)) no("role", "You can take back your own invites. An owner can take back others.")
      const reply: Invite = book.withdraw(c.params.id!)
      return { reply, audit: { action: "invite.withdraw", target: reply.id, detail: "" } }
    }),
    // Not in the client contract yet: a link that makes an owner lets nobody in before an owner has seen which device waits.
    GET("/api/invites/:id/waits", "owner", c => book.waits(c.params.id!) ?? no("not-found", "Nobody waits with this invite.")),
    POST("/api/invites/:id/approve", "owner", async (c, who) => {
      const waits = book.waits(c.params.id!) ?? no("not-found", "Nobody waits with this invite.")
      await yes(who, "invites.approve", { invite: c.params.id! }, c.req.signal)
      const reply: Invite = book.approve(c.params.id!)
      return { reply, audit: { action: "invite.approve", target: reply.id, detail: `"${waits.name}" may come in as an owner.` } }
    }),

    GET("/api/audit", "owner", c => {
      const before = c.query.get("before") === null ? undefined : whole(c.query, "before", 0, Number.MAX_SAFE_INTEGER)
      return store.auditLog({ before, limit: Math.max(1, whole(c.query, "limit", 100, 500)) })
    }),
  ]
}

const saying = (invite: InviteHere, who: SignedIn): string => ("device" in invite.for ? `a further device of ${who.user}` : `${invite.for.person}, who ${MAY_DO[invite.for.role]}`) + `, as a ${invite.form}`
