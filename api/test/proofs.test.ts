// The three ways to show that a person is there, with a passkey made here in software.

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { APP_SIGNS, LIMITS } from "../contract"
import { appHolds, createProofs, rawSignature, type Watch } from "../src/proofs"
import { openApiStore, sha, type ApiStore } from "../src/store"
import { der, mac } from "./app-key"

const b64 = (data: Uint8Array | ArrayBuffer | string): string => Buffer.from(data as never).toString("base64url"), DIGEST = sha("what the person saw"), OTHER = sha("something else"), HERE = "https://factory.example.com"
/** Signs as a browser and a phone do together. */
async function authenticator(o: { host?: string; origin?: string } = {}) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]), id = b64(crypto.getRandomValues(new Uint8Array(32))), host = o.host ?? "factory.example.com", origin = o.origin ?? HERE
  const client = (type: string, challenge: string, over: object): string => b64(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...over }))
  return {
    id, create: async (challenge: string, over = {}) => JSON.stringify({ id, key: b64(await crypto.subtle.exportKey("spki", pair.publicKey)), client: client("webauthn.create", challenge, over) }),
    async get(challenge: string, over: { client?: object; flags?: number; host?: string; type?: string } = {}) {
      const data = new Uint8Array([...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(over.host ?? host))), over.flags ?? 5, 0, 0, 0, 1]), said = client(over.type ?? "webauthn.get", challenge, over.client ?? {})
      const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Buffer.concat([data, Buffer.from(await crypto.subtle.digest("SHA-256", Buffer.from(said, "base64url")))])))
      return JSON.stringify({ id, data: b64(data), client: said, signature: b64(der(signature)) })
    },
  }
}

let folder = "", store: ApiStore, proofs: Watch, time = 0
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "dcq-")); store = openApiStore(join(folder, "api.db")); time = 1_798_000_000_000; proofs = createProofs({ store, now: () => time, addresses: () => [HERE] }) })
afterEach(() => { store.close(); rmSync(folder, { recursive: true, force: true }) })
const passkey = async (person = "anna", o = {}) => { const mine = await authenticator(o); await proofs.add(person, { kind: "passkey", name: "Touch ID", answer: await mine.create(proofs.challenge(person, proofs.ownDigest(person)).challenge) }); return mine }
const wrong = (answer: string, digest = DIGEST, person = "anna"): Promise<string | null> => proofs.wrong(person, digest, { kind: "passkey", answer })

describe("a passkey", () => {
  test("counts for what was shown, once", async () => {
    const mine = await passkey(), { challenge, allow } = proofs.challenge("anna", DIGEST), answer = await mine.get(challenge)
    expect(allow).toEqual([mine.id])
    expect(await wrong(answer)).toBeNull()
    expect(await wrong(answer)).toContain("does not hold")
  })
  test("of many times the same answer at once, one counts", async () => {
    const mine = await passkey(), answer = await mine.get(proofs.challenge("anna", DIGEST).challenge), all = await Promise.all(Array.from({ length: 4 }, () => wrong(answer)))
    expect(all.filter(says => says === null)).toHaveLength(1)
  })
  test("does not count for something else, for somebody else, too late, or from another place", async () => {
    const mine = await passkey(), other = await passkey("ben"), fresh = (digest = DIGEST, person = "anna"): string => proofs.challenge(person, digest).challenge
    expect(await wrong(await mine.get(fresh()), OTHER)).not.toBeNull()
    expect(await wrong(await other.get(fresh()))).not.toBeNull()
    expect(await wrong(await mine.get(fresh(DIGEST, "ben")))).not.toBeNull()
    proofs = createProofs({ store, now: () => time, addresses: () => [HERE] })
    store.run("DELETE FROM wrong")
    for (const over of [{ host: "evil.example" }, { flags: 1 }, { flags: 4 }, { type: "webauthn.create" }, { client: { origin: "https://evil.example" } }, { client: { crossOrigin: true } }]) { expect([over, await wrong(await mine.get(fresh(), over))]).not.toEqual([over, null]); store.run("DELETE FROM wrong") }
    const late = fresh()
    time += LIMITS.proofMs + 1
    expect(await wrong(await mine.get(late))).not.toBeNull()
    store.run("DELETE FROM wrong")
    expect(await wrong(await mine.get(fresh()))).toBeNull()
  })
  test("counts only on the address where the service listens, and never on another page of this computer", async () => {
    let own: string[] = ["http://127.0.0.1:4317"]
    proofs = createProofs({ store, now: () => time, addresses: () => own })
    const mine = await passkey("anna", { host: "localhost", origin: "http://localhost:4317" }), fresh = (): string => proofs.challenge("anna", DIGEST).challenge
    expect(await wrong(await mine.get(fresh()))).toBeNull()
    for (const origin of ["http://localhost:5173", "http://localhost", "https://localhost:4317", "http://127.0.0.1:4317.evil.example"]) expect([origin, await wrong(await mine.get(fresh(), { client: { origin } }))]).not.toEqual([origin, null])
    store.run("DELETE FROM wrong")
    // A service that does not know where it listens cannot tell which page is its own.
    own = []
    expect(await wrong(await mine.get(fresh()))).toContain("no passkey counts here")
    const other = await authenticator({ host: "localhost", origin: "http://localhost:5173" })
    await expect(proofs.add("anna", { kind: "passkey", name: "x", answer: await other.create(proofs.challenge("anna", proofs.ownDigest("anna")).challenge) })).rejects.toThrow("no passkey counts here")
  })
  test("can only be added with an answer to our own question, from our own address, and once", async () => {
    const mine = await authenticator(), own = (): string => proofs.challenge("anna", proofs.ownDigest("anna")).challenge, add = (answer: string): Promise<unknown> => proofs.add("anna", { kind: "passkey", name: "Key", answer })
    await expect(add(await mine.create("A".repeat(64)))).rejects.toThrow("does not belong")
    await expect(add(await mine.create(proofs.challenge("anna", DIGEST).challenge))).rejects.toThrow("does not belong")
    await expect(add(await mine.create(own(), { origin: "https://evil.example" }))).rejects.toThrow("does not belong")
    await add(await mine.create(own()))
    await expect(add(await mine.create(own()))).rejects.toThrow("here already")
  })
  test("tells whose it is on a page without a sign-in", async () => {
    const mine = await passkey(), { challenge } = proofs.challenge("", DIGEST)
    expect(await proofs.who(await mine.get(challenge), challenge)).toBe("anna")
    expect(await proofs.who(await (await authenticator()).get(challenge), challenge)).toBeNull()
  })
  test("what is no signature is not read as one", () => {
    for (const bad of [[], [0x30], [0x30, 2, 2, 0], [0x30, 6, 2, 1, 1, 2, 9, 1], [0x31, 6, 2, 1, 1, 2, 1, 1]]) expect(rawSignature(new Uint8Array(bad))).toBeNull()
    expect(rawSignature(new Uint8Array([0x30, 6, 2, 1, 1, 2, 1, 7]))!.at(-1)).toBe(7)
  })
})

describe("a word", () => {
  test("has to be long and one's own, and is never kept as it is", async () => {
    for (const answer of ["short", "aaaaaaaaaaaaaaaa", "an example of a long sentence"]) await expect(proofs.add("anna", { kind: "word", name: "Word", answer })).rejects.toThrow()
    await proofs.add("anna", { kind: "word", name: "Word", answer: "seven yellow boats" })
    expect(JSON.stringify(store.all("SELECT * FROM proof"))).not.toContain("yellow")
    expect(await proofs.wrong("anna", DIGEST, { kind: "word", answer: "  seven yellow boats " })).toBeNull()
    // A new one takes the place of the old one.
    await proofs.add("anna", { kind: "word", name: "Word", answer: "nine green bicycles" })
    expect(await proofs.wrong("anna", DIGEST, { kind: "word", answer: "seven yellow boats" })).toContain("4 tries are left")
  })
  test("a hundred guesses at the same moment are five, and the lock ends by itself", async () => {
    await proofs.add("anna", { kind: "word", name: "Word", answer: "seven yellow boats" })
    const guesses = await Promise.all(Array.from({ length: 100 }, (_, n) => proofs.wrong("anna", DIGEST, { kind: "word", answer: n === 99 ? "seven yellow boats" : `guess number ${n}` })))
    expect(guesses.filter(says => says?.startsWith("Too many"))).toHaveLength(95)
    expect(guesses).not.toContain(null)
    time += LIMITS.lockMs + 1
    expect(await proofs.wrong("anna", DIGEST, { kind: "word", answer: "seven yellow boats" })).toBeNull()
  }, 30_000)
  test("never counts for more than the one thing it was typed for", () => {
    proofs.shown("s1", "word")
    expect(proofs.fresh("s1")).toBe(false)
    proofs.shown("s1", "passkey")
    expect([proofs.fresh("s1"), proofs.fresh("s2")]).toEqual([true, false])
    time += LIMITS.proofMs
    expect(proofs.fresh("s1")).toBe(false)
  })
})
test("the app signs the digest with a key of its own", async () => {
  const { key, bare } = await mac(), sign = (text: string): Promise<string> => bare(APP_SIGNS + text)
  await proofs.add("anna", { kind: "app", name: "Daychain", answer: key })
  expect(await proofs.wrong("anna", DIGEST, { kind: "app", answer: await sign(DIGEST) })).toBeNull()
  expect(await proofs.wrong("anna", OTHER, { kind: "app", answer: await sign(DIGEST) })).toContain("does not hold")
  expect(await appHolds("nonsense", DIGEST, await sign(DIGEST))).toBe(false)
})
test("nobody can guess a signature, so wrong ones lock nobody out", async () => {
  const { key, bare } = await mac(), touch = await passkey()
  await proofs.add("anna", { kind: "app", name: "Daychain", answer: key })
  for (let n = 0; n < 2 * LIMITS.wrongProofs; n++) {
    expect(await proofs.wrong("anna", DIGEST, { kind: "app", answer: "nonsense" })).toBe("That does not hold for what was shown.")
    expect(await wrong("{}")).toBe("That does not hold for what was shown.")
  }
  expect(await proofs.wrong("anna", DIGEST, { kind: "app", answer: await bare(APP_SIGNS + DIGEST) })).toBeNull()
  expect(await wrong(await touch.get(proofs.challenge("anna", DIGEST).challenge))).toBeNull()
})
test("somebody without a way hears how to get one", async () => expect(await proofs.wrong("ben", DIGEST, { kind: "word", answer: "anything at all" })).toContain("daychain proofs:add"))
