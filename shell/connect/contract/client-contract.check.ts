// Proves that the contract holds together. `tsc` checks the types, `bun test ./client-contract.check.ts` the few functions, against
// the examples in examples.ts. It fails when vectors.json or calls.json is not what those say. To write both anew:
//   RENEW=1 bun test ./client-contract.check.ts
import { expect, test } from "bun:test"
import { createHash, createPublicKey, verify } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import * as c from "./client-contract"
import type * as T from "./client-contract"
import { vectors } from "./examples"

// ── Types ────────────────────────────────────────────────────────────────────

/** Every state has words, and a switch over the states is complete. */
export function line(state: T.ConnectionState): string {
  switch (state.is) {
    case "off": return "Disconnected by you"
    case "connecting": return "Connecting"
    case "ready": return state.slow ? "Slow" : "Connected"
    case "away": return c.WORDS[state.why].says
    case "stopped": return c.WORDS[state.why].says
    default: return state satisfies never
  }
}

type Keys<V> = V extends readonly (infer I)[] ? Keys<I> : V extends (...a: never[]) => unknown ? never : V extends object ? { [K in keyof V]-?: K | Keys<V[K]> }[keyof V] : never
type No<Found> = [Found] extends [never] ? true : false
// Nothing a screen receives has a field for a sign-in. An invite's secret is meant to be shown; a token is not.
export const noTokens: [No<Extract<Keys<T.ConnectionView>, "token">>, No<Extract<Keys<T.ConnectionRecord>, "token">>, No<Extract<Keys<T.Me>, "token">>, No<Extract<Keys<T.StreamItem>, "token">>, No<Extract<Keys<T.AddStep>, "token">>] = [true, true, true, true, true]
// @ts-expect-error the screens cannot ask for a sign-in
export const refused: T.ScreenCall = "POST /api/join"
// @ts-expect-error an answer has to say what the person saw
export const blind: T.Resolve = { option: "yes" }
// @ts-expect-error engine trouble is not a decision
export const operations: T.HumanClass = "operations"
// @ts-expect-error a connection id is made by the app, a workstream id does not fit
export const mixed: T.ConnectionId = "demo"
// @ts-expect-error the hello of protocol 1 did not say whether it resumed
export const oldHello: T.Live = { type: "hello", protocol: 1, at: 0 }
/** Every server command says what it prints. */
export const prints: No<Exclude<T.ServerCommand, keyof T.ServerPrints>> = true

// ── Functions, against the examples ──────────────────────────────────────────

/** Looks at each example with its input beside it, so a failure names the one that is wrong. */
const all = <E>(examples: E[], of: (example: E) => unknown, gives: (example: E) => unknown) => {
  expect(examples.length).toBeGreaterThan(0)
  for (const e of examples) expect([e, of(e)]).toEqual([e, gives(e)])
}
const nothing = () => null

test("typed addresses, codes, invite links and names of factories", () => {
  const { targets, codes, invites, factoryNames } = vectors
  all(targets.good, (e) => c.readTarget(e.typed), (e) => e.gives)
  all(targets.bad, c.readTarget, nothing)
  all(codes.good, (e) => c.readCode(e.typed), (e) => e.gives)
  all(codes.bad, c.readCode, nothing)
  all(invites.good, (e) => c.readInvite(e.pasted), (e) => e.gives)
  all(invites.bad, c.readInvite, nothing)
  all(factoryNames.good, (e) => c.FACTORY_NAME.test(e), () => true)
  all(factoryNames.bad, (e) => c.FACTORY_NAME.test(e), () => false)
})

test("versions", () => all(vectors.versions, (e) => c.agree(e.app, e.factory), (e) => e.gives))

test("a factory proves who it is, and nothing else passes for it", () => {
  const holds = (nonce: string, { signature, ...said }: T.Identity) =>
    c.FACTORY_KEY.test(said.key) && verify(null, Buffer.from(c.identityText(nonce, said)), createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: said.key }, format: "jwk" }), Buffer.from(signature, "base64url"))
  const { good, bad } = vectors.identity
  all(good, (e) => { const { signature: _, ...said } = e.answer; return c.identityText(e.nonce, said) }, (e) => e.text)
  all(good, (e) => holds(e.nonce, e.answer), () => true)
  all(bad, (e) => holds(e.nonce, e.answer), () => false)
  // The last one has a true signature and the same 32 bytes. Only its spelling is wrong.
  const bytes = (key: string) => Buffer.from(key, "base64url").toString("hex")
  expect(bytes(bad.at(-1)!.answer.key)).toBe(bytes(good[0]!.answer.key))
})

test("the screens may ask what is on the list, and nothing that the service reads as something else", () => {
  const { good, bad } = vectors.screenCalls
  all(good, (e) => c.screenCall(e.method, e.path), (e) => e.gives)
  all(bad, (e) => c.screenCall(e.method, e.path), nothing)
  // What passes means the same to the service: the address it reads is the one that was checked.
  all(good, (e) => new URL(`http://localhost${e.path}`).pathname, (e) => e.path.split("?")[0])
  expect(new URL("http://localhost/api/workstreams/..\\events").pathname).toBe("/api/events")
})

test("every call on the list is one the native layer can match, and none hands out a sign-in", () => {
  expect(new Set(c.SCREEN_CALLS).size).toBe(c.SCREEN_CALLS.length)
  for (const call of c.SCREEN_CALLS) {
    expect(call).toMatch(/^(GET|POST|DELETE) \/api(\/([a-z]+|\*))+$/)
    expect(call).not.toMatch(/join|identity|token|pair|uploads|events|result|internal/)
    const [method, route] = call.split(" ") as [string, string]
    expect(c.screenCall(method, route.replaceAll("*", "x1"))).toBe(call)
  }
})

test("the road to a server", () => {
  const { ssh, serverKey, greeting } = vectors.bridge
  all(ssh, (e) => c.sshCall(e.known, e.to, e.short), (e) => e.words)
  // Quoted, or ssh takes the space in the app's own folder for the end of the name and finds no server key at all.
  expect(ssh[0]!.words).toContain('UserKnownHostsFile="/Users/anna/Library/Application Support/Daychain 100%%/servers"')
  for (const { words } of ssh) for (const word of ["StrictHostKeyChecking=yes", "KnownHostsCommand=none", "GlobalKnownHostsFile=/dev/null"]) expect(words).toContain(word)
  const [type, bytes] = serverKey.line.split(" ") as [string, string]
  expect({ type, fingerprint: `SHA256:${createHash("sha256").update(Buffer.from(bytes, "base64")).digest("base64").replace(/=+$/, "")}` }).toEqual(serverKey.gives)
  all(greeting, (e) => JSON.parse(e.printed.slice(e.printed.indexOf(c.BRIDGE_MARK) + c.BRIDGE_MARK.length).split("\n")[0]!), (e) => e.gives)
})

test("frames: kind, channel, length, bytes", () => {
  const names = ["open", "data", "end", "gone"] as const
  const read = (hex: string) => {
    const b = Buffer.from(hex, "hex"), found = []
    for (let i = 0; i < b.length; ) {
      const kind = names.find((n) => c.BRIDGE_FRAME[n] === b[i]), channel = b.readUInt32BE(i + 1), length = b.readUInt32BE(i + 5)
      if (!kind || !channel || length > (kind === "data" ? c.BRIDGE_FRAME.mostBytes : 0)) return null
      found.push({ kind, channel, bytes: b.subarray(i + 9, (i += 9 + length)).toString("hex") })
    }
    return found
  }
  const { good, bad } = vectors.bridge.frames
  expect(read(good.bytes)).toEqual(good.gives as ReturnType<typeof read>)
  all(bad, read, nothing)
})

// ── The files for the other language ─────────────────────────────────────────

test.each([["vectors.json", vectors], ["calls.json", c.SCREEN_CALLS]] as const)("%s is up to date", (name, content) => {
  const file = join(import.meta.dir, name), text = `${JSON.stringify(content, null, 2)}\n`
  if (process.env.RENEW) writeFileSync(file, text)
  if (!existsSync(file) || readFileSync(file, "utf8") !== text) throw new Error(`${name} is out of date. Run in ${import.meta.dir}: RENEW=1 bun test ./client-contract.check.ts`)
})
