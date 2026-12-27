import { afterEach, expect, test } from "bun:test"
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Place } from "../contract"
import type { Items } from "../src/keyplace"
import { asking, person, refusal, secret, stage, type Service, type Stage, use } from "./stage"

let s: Stage
afterEach(() => s?.end())
const HOST = "mcp.linear.example"
const get = (): Promise<string> => s.vault.door.send(asking(), new Request(`https://${HOST}/`)).then(() => s.got.findLast(one => one.host === HOST)!.headers["authorization"]!)

/** A program that counts how often it was started and prints what is in a file. */
function program(name: string, body: string): string {
  const file = join(s.folder, name)
  writeFileSync(file, `#!/bin/sh\necho x >> "${file}.count"\n${body}\n`)
  chmodSync(file, 0o700)
  return file
}
const started = (file: string): number => (existsSync(`${file}.count`) ? readFileSync(`${file}.count`, "utf8").length / 2 : 0)

async function begin(place: (s: Stage) => Place, services: Record<string, Service> = {}, around: Parameters<typeof stage>[2] = {}, options: Parameters<typeof stage>[1] = {}): Promise<void> {
  s = await stage({ [HOST]: () => new Response("fine"), ...services }, options, around)
  s.vault.allow("shop", [use()])
  await s.vault.add(secret({ place: place(s) }), null, person)
}

test("a command gives its first line, is asked again after five minutes, and its value is written nowhere", async () => {
  await begin(() => ({ in: "command", command: [program("get key", 'printf "value %s of-command\\nand more\\n" "$1"'), "$HOME;x"] }))
  // The words go to the program as they are. No shell reads them.
  expect(await get()).toBe("Bearer value $HOME;x of-command")
  await Promise.all([get(), get(), get()])
  const file = join(s.folder, "get key")
  expect(started(file)).toBe(1)
  s.clock.at += 5 * 60_000 + 1
  await get()
  expect(started(file)).toBe(2)
  expect(s.vault.hide("it was value $HOME;x of-command")).toBe("it was [hidden]")
  expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "ready", place: { in: "command" } }])
  expect(await refusal(s.vault.replace(s.vault.see({ person, role: "owner" }, null)[0]!.id, "another-value", person))).toContain("Replace it there")
})

test("when a place is locked, nothing is sent, it is said, and it is not asked for every request", async () => {
  await begin(() => ({ in: "command", command: [program("locked", 'echo "error near made-up-secret" >&2; echo half-a-secret; exit 3')] }))
  const why = await s.vault.door.send(asking(), new Request(`https://${HOST}/`)).catch((error: Error) => error.message)
  expect(why).toContain("ended with 3")
  expect(why).not.toContain("half-a-secret")
  expect(why).not.toContain("made-up")
  expect(await refusal(get())).toBe("closed")
  expect(s.vault.see({ person, role: "owner" }, "shop")).toMatchObject([{ state: "closed" }])
  expect(started(join(s.folder, "locked"))).toBe(1)
  program("locked", "echo open-now-value")
  s.clock.at += 20_000
  expect(await get()).toBe("Bearer open-now-value")
  expect(s.got).toHaveLength(1)
})

test.each([
  ["takes too long", "sleep 30", "did not answer within"],
  ["leaves another program behind that holds the line open", "sleep 30 & echo x; exit 0", "did not answer within"],
  ["never stops writing", "while :; do echo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; done", "more than 64 KB"],
  ["prints nothing", ":", "nothing in it"],
  ["prints something too short", "echo abc", "shorter than 8"],
])("a program that %s is not waited for", async (_what, body, says) => {
  await begin(() => ({ in: "command", command: [program("p", body)] }), {}, { waitMs: 400 })
  const from = Date.now(), why = await s.vault.door.send(asking(), new Request(`https://${HOST}/`)).then(() => "sent", (error: Error) => error.message)
  expect(why).toContain(says)
  expect(Date.now() - from).toBeLessThan(3000)
  expect(s.got).toHaveLength(0)
})

test("1Password is asked with its own command and its own words", async () => {
  s = await stage({ [HOST]: () => new Response("fine") })
  const op = program("op", 'echo "$@" > "$0.words"; printf "value-from-1password"')
  s.vault = await s.again({}, { op })
  s.vault.allow("shop", [use()])
  await s.vault.add(secret({ place: { in: "1password", ref: "op://Work/Linear key/credential" } }), null, person)
  expect(await get()).toBe("Bearer value-from-1password")
  expect(readFileSync(`${op}.words`, "utf8")).toBe("read --no-newline op://Work/Linear key/credential\n")
  s.vault = await s.again({}, { op: join(s.folder, "not-there") })
  s.vault.allow("shop", [use()])
  expect(await s.vault.door.send(asking(), new Request(`https://${HOST}/`)).catch((error: Error) => error.message)).toBe("LINEAR is in 1Password, and that cannot be read now. 1Password is not on this machine, or cannot be started.")
})

test("a server of HashiCorp gives the field, in both versions of its store, and gets its key at the door", async () => {
  const HOUSE = "vault.house.example"
  await begin(() => ({ in: "hashicorp", url: `https://${HOUSE}`, path: "secret/data/shop", field: "linear", token: "HOUSE" }), {
    [HOUSE]: got => (got.headers["x-vault-token"] !== "made-up-house-token" ? new Response("{}", { status: 403 }) : Response.json(got.path === "/v1/secret/data/shop" ? { data: { data: { linear: "value-from-version-two" }, metadata: { version: 3 } } } : { data: { linear: "value-from-version-one" } })),
  })
  expect(await refusal(get())).toBe("closed")
  const own = { name: "HOUSE", owner: { kind: "machine" } as const, factories: [], purpose: "Opens the vault of the house." }
  const { id } = await s.vault.add(secret({ ...own, hosts: ["elsewhere.example"] }), "made-up-house-token", person)
  s.clock.at += 20_000
  expect(await refusal(get())).toBe("closed")
  expect(s.got).toHaveLength(0)
  await s.vault.change(id, { hosts: [HOUSE] }, person)
  s.clock.at += 20_000
  expect(await get()).toBe("Bearer value-from-version-two")
  expect(s.vault.record({ secret: "HOUSE", limit: 5 }).uses).toMatchObject([{ host: HOUSE, by: { kind: "connector", name: "linear" }, result: 200 }])
  await s.vault.add(secret({ name: "OLD", place: { in: "hashicorp", url: `https://${HOUSE}`, path: "kv/shop", field: "linear", token: "HOUSE" } }), null, person)
  s.vault.allow("shop", [use({ secret: "OLD" })])
  expect((await s.vault.door.send(asking({ secret: "OLD" }), new Request(`https://${HOST}/`))).status).toBe(200)
  expect(s.got.at(-1)!.headers["authorization"]).toBe("Bearer value-from-version-one")
})

test("an item of the Keychain is read, and waiting for a yes on the screen is said", async () => {
  const items: Items = { get: async ({ service, name }) => (service === "Linear" && name === "robin" ? "value-from-keychain" : service === "Slow" ? new Promise<string>(() => {}) : null), set: async () => { throw new Error("never written") } }
  await begin(() => ({ in: "keychain", service: "Linear", account: "robin" }), {}, { items, waitMs: 200 })
  expect(await get()).toBe("Bearer value-from-keychain")
  const { id } = await s.vault.add(secret({ name: "SLOW", place: { in: "keychain", service: "Slow", account: "robin" } }), null, person)
  expect(await s.vault.check(id, person)).toMatchObject({ state: "closed", says: expect.stringContaining("Always Allow") })
})

test("when the service refuses a value, the place is asked once more: it may have a newer one", async () => {
  await begin(s => ({ in: "command", command: [program("p", `cat "${join(s.folder, "now")}"`)] }), { [HOST]: got => new Response(null, { status: got.headers["authorization"] === "Bearer the-newer-value" ? 200 : 401 }) })
  writeFileSync(join(s.folder, "now"), "the-older-value\n")
  expect((await s.vault.door.send(asking(), new Request(`https://${HOST}/`))).status).toBe(401)
  writeFileSync(join(s.folder, "now"), "the-newer-value\n")
  expect((await s.vault.door.send(asking(), new Request(`https://${HOST}/`, { method: "POST", body: "once" }))).status).toBe(200)
  expect(s.got.map(one => one.body)).toEqual(["", "once", "once"])
})
