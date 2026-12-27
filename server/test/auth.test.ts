import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { allows, authenticate, bearer, claimPairing, createToken, PAIRING_CEILING, PAIRING_LOCK_MS, PAIRING_MS, startPairing, tokenLive } from "../src/auth"
import { openBook } from "../src/people/book"
import { openStore } from "../src/store"

const T0 = Date.UTC(2026, 0, 15, 12)
const FROM = "192.0.2.1"
const MINUTE = 60_000

test("a token is 32 random bytes, shown once and stored only as its SHA-256", () => {
  const store = openStore(":memory:")
  const { token, info } = createToken(store, { label: "Laptop", role: "member", user: "mel" }, T0)
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(Buffer.from(token, "base64url").length).toBe(32)
  expect(info).toEqual({ id: info.id, label: "Laptop", role: "member", user: "mel", created: T0, used: null, revoked: false })
  expect(info.id).toMatch(/^tok_[0-9a-f]{12}$/)

  const [row] = store.tokenHashes()
  expect(row!.hash).toBe(createHash("sha256").update(token).digest("hex"))
  expect(JSON.stringify(store.tokenHashes())).not.toContain(token)
  expect(createToken(store, { label: "Other", role: "viewer", user: "vic" }, T0).token).not.toBe(token)
})

test("only a live token signs in", () => {
  const store = openStore(":memory:")
  const mel = createToken(store, { label: "Laptop", role: "member", user: "mel" }, T0)
  const vic = createToken(store, { label: "Tablet", role: "viewer", user: "vic" }, T0)

  expect(authenticate(store, mel.token, T0)).toMatchObject({ id: mel.info.id, user: "mel", role: "member" })
  expect(authenticate(store, vic.token, T0)).toMatchObject({ id: vic.info.id, user: "vic", role: "viewer" })
  expect(authenticate(store, null, T0)).toBeNull()
  expect(authenticate(store, "", T0)).toBeNull()
  expect(authenticate(store, mel.token.slice(0, -1) + (mel.token.endsWith("A") ? "B" : "A"), T0)).toBeNull()
  // The stored hash is not a token.
  expect(authenticate(store, store.tokenHashes()[0]!.hash, T0)).toBeNull()

  expect(tokenLive(store, mel.info.id)).toBe(true)
  expect(store.revokeToken(mel.info.id)).toBe(true)
  expect(tokenLive(store, mel.info.id)).toBe(false)
  expect(authenticate(store, mel.token, T0)).toBeNull()
  expect(authenticate(store, vic.token, T0)).not.toBeNull()
})

test("the last-used time is written at most once a minute", () => {
  const store = openStore(":memory:")
  const { token, info } = createToken(store, { label: "Laptop", role: "owner", user: "olive" }, T0)
  const used = () => store.tokens().find(t => t.id === info.id)!.used

  expect(authenticate(store, token, T0 + 1000)!.used).toBe(T0 + 1000)
  expect(used()).toBe(T0 + 1000)
  authenticate(store, token, T0 + 30_000)
  authenticate(store, token, T0 + 60_999)
  expect(used()).toBe(T0 + 1000)
  authenticate(store, token, T0 + 61_000)
  expect(used()).toBe(T0 + 61_000)
})

test("the Authorization header must be a bearer token of the right form", () => {
  const token = "a".repeat(43)
  expect(bearer(`Bearer ${token}`)).toBe(token)
  expect(bearer(`bearer ${token}`)).toBe(token)
  expect(bearer(null)).toBeNull()
  expect(bearer(token)).toBeNull()
  expect(bearer(`Basic ${token}`)).toBeNull()
  expect(bearer(`Bearer ${token}x`)).toBeNull()
  expect(bearer("Bearer short")).toBeNull()
  expect(bearer(`Bearer ${token} more`)).toBeNull()
})

test("each role includes the ones below it", () => {
  expect(allows("owner", "owner")).toBe(true)
  expect(allows("owner", "member")).toBe(true)
  expect(allows("owner", "viewer")).toBe(true)
  expect(allows("member", "owner")).toBe(false)
  expect(allows("member", "member")).toBe(true)
  expect(allows("member", "viewer")).toBe(true)
  expect(allows("viewer", "owner")).toBe(false)
  expect(allows("viewer", "member")).toBe(false)
  expect(allows("viewer", "viewer")).toBe(true)
})

test("a pairing code is eight clear characters and gives one member token", () => {
  const store = openStore(":memory:")
  const { code, expires } = startPairing(store, "olive", T0)
  expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/)
  expect(expires).toBe(T0 + PAIRING_MS)
  expect(PAIRING_MS).toBe(5 * MINUTE)
  expect(startPairing(store, "olive", T0).code).not.toBe(code)

  // Typed in lower case with a dash, as people do.
  const claim = claimPairing(store, `${code.slice(0, 4).toLowerCase()}-${code.slice(4).toLowerCase()}`, "Phone", FROM, T0 + MINUTE)
  if (!claim.ok) throw new Error("the code was refused")
  // The token carries the device's own name, so what the phone does is not logged as the person who paired it.
  expect(claim.info).toMatchObject({ label: "Phone", role: "member", user: "Phone", revoked: false })
  expect(claim.by).toBe("olive")
  expect(authenticate(store, claim.token, T0 + MINUTE)).toMatchObject({ id: claim.info.id, role: "member" })

  // Once only.
  expect(claimPairing(store, code, "Phone again", FROM, T0 + 2 * MINUTE)).toEqual({ ok: false, counted: true, lockedUntil: null })
  expect(store.tokens().length).toBe(1)
})

test("a paired device cannot take the name of an owner, and the code is not used up by trying", () => {
  const store = openStore(":memory:")
  createToken(store, { label: "Desktop app", role: "owner", user: "Olive" }, T0)
  createToken(store, { label: "Old laptop", role: "owner", user: "gone" }, T0)
  store.revokeToken(store.tokens().find(t => t.user === "gone")!.id)
  const { code } = startPairing(store, "Olive", T0)
  for (const name of ["Olive", " olive ", "OLIVE"]) expect(claimPairing(store, code, name, FROM, T0 + 1)).toEqual({ ok: false, taken: true })
  expect(store.tokens().length).toBe(2)
  // Not a wrong try either: nothing counts against the address.
  expect(store.get("pairing:tries")).toBeNull()
  // The same code works with a name of the device's own. An owner who is gone no longer holds a name.
  const claim = claimPairing(store, code, "gone", FROM, T0 + 2)
  if (!claim.ok) throw new Error("the code was refused")
  expect(claim.info).toMatchObject({ role: "member", user: "gone" })
  // Without a right code nobody learns which names are owners.
  expect(claimPairing(store, "WRNGWRNG", "Olive", FROM, T0 + 3)).toEqual({ ok: false, counted: true, lockedUntil: null })
})

test("a pairing code stops working after five minutes", () => {
  const store = openStore(":memory:")
  const late = startPairing(store, "olive", T0)
  expect(claimPairing(store, late.code, "Phone", FROM, T0 + PAIRING_MS)).toEqual({ ok: false, counted: true, lockedUntil: null })
  const inTime = startPairing(store, "olive", T0)
  expect(claimPairing(store, inTime.code, "Phone", FROM, T0 + PAIRING_MS - 1).ok).toBe(true)
})

test("five wrong codes from one address lock pairing for that address for five minutes, the right code included", () => {
  const store = openStore(":memory:")
  const { code } = startPairing(store, "olive", T0)
  for (let i = 0; i < 4; i++) expect(claimPairing(store, "WRNGWRNG", "Phone", FROM, T0 + i)).toEqual({ ok: false, counted: true, lockedUntil: null })
  const until = T0 + 4 + PAIRING_LOCK_MS
  expect(claimPairing(store, "WRNGWRNG", "Phone", FROM, T0 + 4)).toEqual({ ok: false, counted: true, lockedUntil: until })

  expect(claimPairing(store, code, "Phone", FROM, T0 + 10)).toEqual({ ok: false, counted: false, lockedUntil: until })
  expect(claimPairing(store, code, "Phone", FROM, until - 1)).toEqual({ ok: false, counted: false, lockedUntil: until })
  expect(store.tokens().length).toBe(0)

  // The lock ends by itself. The first code is too old by then, a new one works.
  expect(claimPairing(store, code, "Phone", FROM, until)).toEqual({ ok: false, counted: true, lockedUntil: null })
  const again = startPairing(store, "olive", until)
  expect(claimPairing(store, again.code, "Phone", FROM, until + 1).ok).toBe(true)
})

test("wrong codes count together only within five minutes, and a right one clears them", () => {
  const store = openStore(":memory:")
  for (let i = 0; i < 4; i++) claimPairing(store, "WRNGWRNG", "Phone", FROM, T0 + i)
  // The four above are older than five minutes now, so this is a first wrong try again.
  expect(claimPairing(store, "WRNGWRNG", "Phone", FROM, T0 + PAIRING_LOCK_MS + 10)).toEqual({ ok: false, counted: true, lockedUntil: null })

  const at = T0 + PAIRING_LOCK_MS + 20
  for (let i = 0; i < 3; i++) claimPairing(store, "WRNGWRNG", "Phone", FROM, at + i)
  expect(claimPairing(store, startPairing(store, "olive", at).code, "Phone", FROM, at + 5).ok).toBe(true)
  for (let i = 0; i < 4; i++) expect(claimPairing(store, "WRNGWRNG", "Phone", FROM, at + 10 + i)).toMatchObject({ ok: false, lockedUntil: null })
  expect(claimPairing(store, "WRNGWRNG", "Phone", FROM, at + 20)).toMatchObject({ ok: false, lockedUntil: at + 20 + PAIRING_LOCK_MS })
})

test("wrong codes from one address do not lock pairing for another, until all together pass the ceiling", () => {
  const store = openStore(":memory:")
  const { code } = startPairing(store, "olive", T0)
  for (let i = 0; i < 5; i++) claimPairing(store, "WRNGWRNG", "Phone", "203.0.113.9", T0 + i)
  expect(claimPairing(store, code, "Phone", "203.0.113.9", T0 + 10)).toMatchObject({ ok: false, counted: false, lockedUntil: T0 + 4 + PAIRING_LOCK_MS })
  // The phone that holds the right code comes from elsewhere and gets in.
  expect(claimPairing(store, code, "Phone", "192.0.2.7", T0 + 11).ok).toBe(true)

  // Many addresses, a few tries each: nobody reaches five, but together they reach the ceiling and pairing stops for all.
  const busy = openStore(":memory:")
  const right = startPairing(busy, "olive", T0).code
  let last: ReturnType<typeof claimPairing> | null = null
  for (let i = 0; i < PAIRING_CEILING; i++) last = claimPairing(busy, "WRNGWRNG", "Phone", `198.51.100.${i % 50}`, T0 + i)
  expect(last).toEqual({ ok: false, counted: true, lockedUntil: T0 + PAIRING_CEILING - 1 + PAIRING_LOCK_MS })
  expect(claimPairing(busy, right, "Phone", "192.0.2.7", T0 + 200)).toMatchObject({ ok: false, counted: false })
  // What is kept about the tries does not grow without end: old tries and ended locks are dropped.
  claimPairing(busy, "WRNGWRNG", "Phone", "192.0.2.7", T0 + 3 * PAIRING_LOCK_MS)
  expect(JSON.parse(busy.get("pairing:tries")!)).toEqual({ wrong: { "192.0.2.7": [T0 + 3 * PAIRING_LOCK_MS] }, locked: {} })
})

test("neither the code nor the token of a pairing is stored", () => {
  const store = openStore(":memory:")
  const { code } = startPairing(store, "olive", T0)
  const claim = claimPairing(store, code, "Phone", FROM, T0 + 1)
  if (!claim.ok) throw new Error("the code was refused")
  claimPairing(store, "WRNGWRNG", "Phone", FROM, T0 + 2)
  const everything = JSON.stringify([store.tokenHashes(), store.get("pairing:tries")])
  expect(everything).not.toContain(code)
  expect(everything).not.toContain(claim.token)
})

test("a token gives nobody more than they have, and says so", () => {
  const store = openStore(":memory:"), roles = () => store.sql.all<{ id: string; role: string }>("SELECT id, role FROM person ORDER BY id").map(({ id, role }) => `${id} ${role}`)
  createToken(store, { label: "Tablet", role: "viewer", user: "Vic" }, T0)
  for (const role of ["member", "owner"] as const) expect(() => createToken(store, { label: "x", role, user: "vic" }, T0)).toThrow("Vic has the viewer role here, and a sign-in does no more than its person.")
  expect([roles(), store.tokens().length]).toEqual([["vic viewer"], 1])
  // Less than the person has is fine, and somebody new begins with what was asked for.
  createToken(store, { label: "Desk", role: "owner", user: "Olive" }, T0)
  expect(createToken(store, { label: "Kitchen screen", role: "viewer", user: "olive" }, T0).info).toMatchObject({ role: "viewer", user: "Olive" })
  expect(roles()).toEqual(["olive owner", "vic viewer"])
  // Two people with one name: the name alone does not say who.
  store.sql.run("INSERT INTO person VALUES('vic-2','Vic','owner',?,NULL)", T0)
  expect(() => createToken(store, { label: "x", role: "viewer", user: "Vic" }, T0)).toThrow("Say which one: vic, vic-2.")
  expect(createToken(store, { label: "x", role: "owner", user: "vic-2" }, T0).info).toMatchObject({ role: "owner", user: "Vic" })
})

test("a pairing code ends with whoever made it", () => {
  const store = openStore(":memory:"), book = openBook(store, () => T0)
  createToken(store, { label: "Desk", role: "owner", user: "Olive" }, T0)
  const code = (name: string) => {
    const { id } = book.add(name, "owner"), { device } = book.addDevice(id, { name: "Laptop", surface: "browser", way: "https", login: null }, null)
    return { id, device: device.id, code: startPairing(store, name, T0, { person: id, device: device.id }).code }
  }
  const claims = (code: string) => claimPairing(store, code, "Phone", crypto.randomUUID(), T0 + 1).ok
  const gone = code("Bob"), lower = code("Cleo"), out = code("Dora"), here = code("Eve")
  book.remove(gone.id, null)
  book.setRole(lower.id, "member", null)
  book.signOut(out.device, false)
  expect([gone, lower, out, here].map(({ code }) => claims(code))).toEqual([false, false, false, true])
  // Also when the role went some other way: it is asked again when the code is used.
  const late = code("Finn")
  store.sql.run("UPDATE person SET role='viewer' WHERE id=?", late.id)
  expect(claims(late.code)).toBe(false)
  // One that was made on the server itself belongs to nobody who could leave.
  expect(claims(startPairing(store, "Olive", T0).code)).toBe(true)
})
