// Who calls: sign-ins and the pairing codes of protocol 1. People, devices and invites are in people/.
// A token or pairing code is shown once. Only its SHA-256 is kept.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { HERE_KEY, UNUSED_MS } from "./people/book"
import { allows, ROLES } from "./people/roles"
import { idFrom } from "./people/schema"
import { no } from "./no"
import type { Id, Millis, Role, TokenInfo } from "./protocol"
import type { Pairing, Store, TokenOf } from "./store"

export { allows, ROLES }

const MINUTE = 60_000
/** How long a pairing code works. */
export const PAIRING_MS = 5 * MINUTE
/** This many wrong codes from one address lock pairing for that address. */
export const PAIRING_TRIES = 5
/**
 * This many wrong codes from all addresses together lock pairing for everyone. A code has 40 bits and
 * lives five minutes, so this many guesses are still nowhere near finding one.
 */
export const PAIRING_CEILING = 100
/** How long pairing stays locked, and how long a wrong code counts. */
export const PAIRING_LOCK_MS = 5 * MINUTE
/** Letters and digits that are hard to mix up when read aloud or typed: no I, O, 0 or 1. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const CODE_LENGTH = 8
/** The last-used time of a token is written at most this often. */
const TOUCH_MS = MINUTE
/** 32 bytes in base64url. */
const TOKEN_FORM = /^[A-Za-z0-9_-]{43}$/

const TRIES_KEY = "pairing:tries"
/** Stands for every address in the lock list. */
const EVERYONE = "*"

/** Names the service uses for itself in the audit log and next to answers. A token may not carry one. */
const RESERVED = new Set(["system", "orchestrator", "unknown"])
export const isReservedName = (name: string) => RESERVED.has(name.trim().toLowerCase())

const hashOf = (secret: string) => createHash("sha256").update(secret).digest("hex")

/** Whoever is here with this id or under this name. Null: nobody yet. Refused when the name alone does not say who is meant. */
export function personCalled(store: Store, called: string): { id: Id; name: string; role: Role } | null {
  const found = store.sql.all<{ id: Id; name: string; role: Role }>("SELECT id, name, role FROM person WHERE removed IS NULL AND (id=?1 OR lower(trim(name))=lower(trim(?1))) ORDER BY id=?1 DESC, added, rowid", called)
  if (found.length > 1 && found[0]!.id !== called) no("wrong", `Several people here are called "${called}". Say which one: ${found.map(({ id }) => id).join(", ")}.`, { at: "person" })
  return found[0] ?? null
}

/**
 * Makes a token for the person called `user` and stores its hash. The token itself is returned once and never again. `person`: who that is, when the
 * name alone does not say it. Somebody who is here keeps the role they have, and a token that asks for more than that is refused.
 */
export function createToken(store: Store, input: { label: string; role: Role; user: string }, now: Millis, person?: Id, of: Pick<TokenOf, "surface" | "way"> = {}): { token: string; info: TokenInfo } {
  const whose = personCalled(store, person ?? input.user)
  if (whose && !allows(whose.role, input.role)) no("not-now", `${whose.name} has the ${whose.role} role here, and a sign-in does no more than its person. Give ${whose.name} the ${input.role} role first.`, { at: "role" })
  if (whose) { person = whose.id; input = { ...input, user: whose.name } }
  const token = randomBytes(32).toString("base64url")
  const info: TokenInfo = { id: `tok_${randomBytes(6).toString("hex")}`, ...input, created: now, used: null, revoked: false }
  store.insertToken(info, hashOf(token), { person, ...of })
  return { token, info }
}

/** The token named by an Authorization header, or null when the header is missing or not a bearer token. */
export function bearer(header: string | null): string | null {
  const token = /^Bearer (\S+)$/i.exec(header ?? "")?.[1]
  return token && TOKEN_FORM.test(token) ? token : null
}

/** Whoever signed in. `role` is what this sign-in may do in the factory: never more than its person. */
export type SignedIn = TokenInfo & { person: Id; surface: "desktop" | "browser" | "command" }

/** The live sign-in that `token` is, or null. Every stored hash is compared, each in constant time. */
export function authenticate(store: Store, token: string | null, now: Millis): SignedIn | null {
  if (!token) return null
  const given = Buffer.from(hashOf(token))
  let found: TokenInfo | null = null
  for (const row of store.tokenHashes()) if (timingSafeEqual(given, Buffer.from(row.hash))) found = row.info
  const of = found && live(store, found, now)
  if (!found || !of) return null
  if (now - (found.used ?? 0) >= TOUCH_MS) {
    // When it cannot be written down, as with a full disk, nobody is locked out for that.
    try { store.touchToken(found.id, now) } catch {}
    found.used = now
  }
  return { ...found, ...of }
}

/** Whose device it is. Null when it was signed out, was not used for 90 days, or its person is not here any more. The one of this computer has no end. */
function live(store: Store, token: TokenInfo, now: Millis): Pick<SignedIn, "person" | "surface"> | null {
  if (token.revoked || (now - (token.used ?? token.created) >= UNUSED_MS && store.get(HERE_KEY) !== token.id)) return null
  return store.sql.one<Pick<SignedIn, "person" | "surface">>("SELECT t.person, t.surface FROM token t JOIN person p ON p.id=t.person WHERE t.id=? AND p.removed IS NULL", token.id)
}

/** True while this sign-in still lets somebody in. */
export function tokenLive(store: Store, id: Id, now: Millis = 0): boolean {
  const token = store.tokens().find(t => t.id === id)
  return token !== undefined && live(store, token, now) !== null
}

/** Starts pairing for `by`: a code that works once, for five minutes. `who`: the person and the sign-in it ends with. Null: whoever runs the server. */
export function startPairing(store: Store, by: string, now: Millis, who: { person: Id; device: Id } | null = null): { code: string; expires: Millis } {
  store.prunePairings(now)
  // 32 letters, so the low five bits of a random byte pick one evenly.
  const code = Array.from(randomBytes(CODE_LENGTH), b => CODE_ALPHABET[b & 31]).join("")
  const expires = now + PAIRING_MS
  store.insertPairing({ hash: hashOf(code), created: now, expires, by, person: who?.person ?? null, device: who?.device ?? null })
  return { code, expires }
}

export type Claim =
  /** `by` is the person who started the pairing. */
  | { ok: true; token: string; info: TokenInfo; by: string }
  /** The code is right, but the name the device chose is an owner's. Nothing was used up: the same code works with another name. */
  | { ok: false; taken: true }
  /** `counted` is false when the try met a lock that already held. `lockedUntil` is set while pairing is locked for this address. */
  | { ok: false; counted: boolean; lockedUntil: Millis | null }

/** Wrong tries of the last five minutes by address, and locks that still hold. */
type Tries = { wrong: Record<string, Millis[]>; locked: Record<string, Millis> }

function readTries(store: Store, now: Millis): Tries {
  const kept: Tries = { wrong: {}, locked: {} }
  const stored = JSON.parse(store.get(TRIES_KEY) ?? "{}") as Partial<Tries>
  for (const [from, times] of Object.entries(stored.wrong ?? {})) {
    const recent = times.filter(at => now - at < PAIRING_LOCK_MS)
    if (recent.length) kept.wrong[from] = recent
  }
  for (const [from, until] of Object.entries(stored.locked ?? {})) if (now < until) kept.locked[from] = until
  return kept
}

/**
 * Trades a pairing code for a member token. The token carries the device's own name, `label`, as its
 * user, so what the device does is told apart from what the person who paired it does.
 *
 * A wrong, used or expired code counts as a wrong try of the address it came from. Five of them within
 * five minutes lock pairing for that address for five minutes, and while it is locked even the right
 * code from there is refused. Other addresses go on, so nobody can switch pairing off for the rest,
 * until all addresses together pass a far higher ceiling.
 *
 * A device may not call itself what an owner is called: its lines in the log and in chat would read as
 * the owner's. That is only said to someone who holds a right code, so it tells a stranger nothing.
 */
export function claimPairing(store: Store, code: string, label: string, from: string, now: Millis): Claim {
  try {
    return claim(store, code, label, from, now)
  } catch (e) {
    if (e === NAME_TAKEN) return { ok: false, taken: true }
    throw e
  }
}

/** A code lets a new person in, which only an owner may do. Whoever made it may have lost that right since, and then it is worth nothing. */
function mayStill(store: Store, pairing: Pairing | null): Pairing | null {
  if (!pairing?.person) return pairing
  const role = store.sql.one<{ role: Role }>("SELECT role FROM person WHERE id=? AND removed IS NULL", pairing.person)?.role
  return role === "owner" && (!pairing.device || !store.sql.one("SELECT 1 FROM token WHERE id=? AND revoked=1", pairing.device)) ? pairing : null
}

/** Thrown inside the claim to undo it, so the code is not used up. */
const NAME_TAKEN = new Error("The name belongs to an owner.")

function claim(store: Store, code: string, label: string, from: string, now: Millis): Claim {
  return store.transaction((): Claim => {
    const tries = readTries(store, now)
    const locked = Math.max(tries.locked[from] ?? 0, tries.locked[EVERYONE] ?? 0)
    if (now < locked) return { ok: false, counted: false, lockedUntil: locked }

    const typed = code.toUpperCase().replace(/[^A-Z0-9]/g, "")
    const pairing = typed.length === CODE_LENGTH ? mayStill(store, store.claimPairing(hashOf(typed), now)) : null
    if (pairing) {
      const name = label.trim().toLowerCase()
      if (store.tokens().some(t => !t.revoked && t.role === "owner" && t.user.trim().toLowerCase() === name)) throw NAME_TAKEN
      delete tries.wrong[from]
      store.set(TRIES_KEY, JSON.stringify(tries))
      // Somebody else may have that name already. Then this is another person with the same name, and never a further device of the first.
      const person = idFrom(label, id => store.sql.one("SELECT 1 FROM person WHERE id=?", id) !== null)
      store.sql.run("INSERT INTO person VALUES(?,?,'member',?,NULL)", person, label, now)
      return { ok: true, ...createToken(store, { label, role: "member", user: label }, now, person), by: pairing.by }
    }

    const mine = (tries.wrong[from] = [...(tries.wrong[from] ?? []), now])
    const all = Object.values(tries.wrong).reduce((n, times) => n + times.length, 0)
    let lockedUntil: Millis | null = null
    if (mine.length >= PAIRING_TRIES) lockedUntil = tries.locked[from] = now + PAIRING_LOCK_MS
    if (all >= PAIRING_CEILING) lockedUntil = tries.locked[EVERYONE] = now + PAIRING_LOCK_MS
    store.set(TRIES_KEY, JSON.stringify(tries))
    return { ok: false, counted: true, lockedUntil }
  })
}
