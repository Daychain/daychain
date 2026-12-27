// Protocol 1: who is asking, sign-ins of the first form, pairing, and the record. People, devices and invites are in protocol 2 and in api/.

import { record } from "../audit"
import { claimPairing, createToken, isReservedName, ROLES, startPairing } from "../auth"
import { yesOf } from "../doors/yes"
import { No } from "../no"
import { nameFault } from "../people/book"
import { readWayIn } from "../people/codes"
import { PROTOCOL } from "../protocol"
import type { Me } from "../protocol"
import { NONCE } from "../proof"
import { refuse } from "./answers"
import { name, text, whole } from "./read"
import { type Call, type Change, DELETE, GET, type Inside, POST, type Route } from "./types"

export function accessRoutes({ o, store, people, now }: Inside): Route[] {
  const yes = yesOf(o)
  /** The code of an invite, typed where today's app asks for a pairing code. The device belongs to the person whom the invite is for. */
  function byInvite({ invite, secret }: { invite: string; secret: string }, label: string, c: Call): Change {
    try {
      const came = people.book.use(invite, secret, { name: label, surface: "browser", way: "https", login: null })
      if (came.state !== "in") return refuse(403, "An owner has to let this device in first.")
      const info = store.tokens().find(({ id }) => id === came.device.id)!
      return { reply: { token: came.token, info }, audit: { actor: came.person.name, token: info, action: "device.add", target: info.id, detail: `"${label}", by an invite` } }
    } catch (error) {
      if (error instanceof No && (error.code === "wrong" || error.code === "settled")) record(store, { actor: "unknown", via: "web", from: c.from, action: "invite.wrong", target: invite, detail: "", ok: false }, now())
      throw error
    }
  }
  return [
    GET("/api/health", "public", c => {
      const nonce = c.query.get("nonce")
      const proof = nonce !== null && NONCE.test(nonce) && o.prove ? { proof: o.prove(nonce) } : {}
      // It answers, so it is alive. `record: false` says for whoever watches it that it cannot write down what happens.
      const broken = o.troubles?.list().some(({ id }) => id === "record")
      return { ok: true, version: o.version, protocol: PROTOCOL, ...(broken ? { record: false } : {}), ...proof }
    }),
    GET("/api/me", "viewer", (_, who): Me => ({ user: { id: who.user, name: who.user, role: who.role }, token: { id: who.id, label: who.label }, protocol: PROTOCOL, version: o.version })),

    GET("/api/tokens", "owner", () => store.tokens()),
    POST("/api/tokens", "owner", async (c, who) => {
      const label = name(c.body, "label")
      const role = ROLES.find(r => r === c.body.role) ?? refuse(400, `"role" must be one of: ${ROLES.join(", ")}.`)
      const mine = c.body.user === undefined, user = mine ? who.user : name(c.body, "user")
      const fault = mine ? null : nameFault(user)
      if (fault) refuse(400, fault)
      await yes(who, "tokens.create", { label, role, ...(mine ? {} : { person: user }) }, c.req.signal)
      const made = createToken(store, { label, role, user }, now(), mine ? who.person : undefined)
      return { reply: made, audit: { action: "token.create", target: made.info.id, detail: `${role} token "${label}" for ${user}` } }
    }),
    DELETE("/api/tokens/:id", "owner", async (c, who) => {
      const token = store.tokens().find(t => t.id === c.params.id && !t.revoked) ?? refuse(404, "There is no active token with that id.")
      // Leaving is everybody's own affair.
      if (token.id !== who.id) await yes(who, "devices.sign_out", { device: token.id }, c.req.signal)
      people.signOut(token.id, false)
      return { reply: { ok: true }, audit: { action: "token.revoke", target: token.id, detail: `${token.role} token "${token.label}" of ${token.user}` } }
    }),

    // After the yes the person is shown the code of an invite. /api/pair/claim takes that as well.
    POST("/api/pair/start", "owner", async (c, who) => {
      await yes(who, "invites.create", {}, c.req.signal)
      return { reply: startPairing(store, who.user, now(), { person: who.person, device: who.id }), audit: { action: "pair.start", target: "", detail: "" } }
    }),
    POST("/api/pair/claim", "public", c => {
      // The label becomes the user name of the device's token, so it is held to the same rules as one.
      const label = name(c.body, "label")
      if (isReservedName(label)) refuse(400, `"${label}" is a name the service uses itself. Choose another name for this device.`)
      const typed = text(c.body, "code", 32), invited = readWayIn(typed)
      if (invited) return byInvite(invited, label, c)
      const claim = claimPairing(store, typed, label, c.from, now())
      if ("taken" in claim) return refuse(400, `"${label}" is the name of an owner here. Choose another name for this device. The code still works.`)
      if (claim.ok)
        return { reply: { token: claim.token, info: claim.info }, audit: { actor: claim.info.user, token: claim.info, action: "pair.claim", target: claim.info.id, detail: `member token "${label}", paired by ${claim.by}` } }
      // A refusal is thrown, so the wrong try is written here. Tries against a lock that already holds are not.
      if (claim.counted)
        record(store, { actor: "unknown", via: "web", from: c.from, action: "pair.wrong", target: "", detail: claim.lockedUntil ? "Too many wrong codes. Pairing is locked for five minutes." : "" }, now())
      if (claim.lockedUntil) return refuse(429, "Too many wrong codes. Pairing is locked for five minutes.", { "retry-after": String(Math.max(1, Math.ceil((claim.lockedUntil - now()) / 1000))) })
      return refuse(403, "That code is not right or no longer valid. Ask for a new one.")
    }),

    GET("/api/audit", "owner", c => {
      const before = c.query.get("before") === null ? undefined : whole(c.query, "before", 0, Number.MAX_SAFE_INTEGER)
      return store.auditLog({ before, limit: Math.max(1, whole(c.query, "limit", 100, 500)) })
    }),
  ]
}
