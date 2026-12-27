import { afterEach, expect, test } from "bun:test"
import type { Owner } from "../contract"
import { endOf, keyAdd, keyChange, keyCheck, keyList, keyRemove, keyReplace, keySet, keyUsed, placeOf } from "../src/commands"
import { asking, person, refusal, stage, type Stage, use, VALUE } from "./stage"

let s: Stage
afterEach(() => s?.end())
const HOST = "mcp.linear.example", owner: Owner = { kind: "factory", factory: "shop" }
const typed = (...values: string[]) => { const asked: string[] = []; return { asked, read: async (question: string) => { asked.push(question); return values.shift()! } } }

test("add, list, check, replace, used and remove, and no value in anything that is shown", async () => {
  s = await stage({ [HOST]: got => new Response(null, { status: got.headers["authorization"] === "Bearer the-second-value" ? 200 : 401 }) })
  s.vault.allow("shop", [use()])
  const shown: unknown[] = [], keep = <T>(said: T): T => { shown.push(said); return said }
  expect(keep(keyList(s.vault, { person, role: "owner" }, "shop")).says[0]).toBe("LINEAR  Asked for by the connector linear. Of the factory shop: has no value yet, for the connector linear.")
  // What the files ask for is known, so only the value is asked.
  const first = typed(`${VALUE}\n`)
  expect(keep(await keyAdd(s.vault, { name: "LINEAR", owner, ends: "90 days" }, first.read, person, () => s.clock.at)).says).toEqual(["LINEAR is stored for the factory shop.", `It goes only to ${HOST}.`])
  expect(first.asked).toEqual(["The value of LINEAR. It is not shown:"])
  const small = { method: "GET", url: `https://${HOST}/me`, put: { header: "authorization", before: "Bearer " } } as const
  expect(keep(await keyCheck(s.vault, "LINEAR", person, small))).toMatchObject({ ok: false, data: { state: "refused" }, says: [`${HOST} does not know this key. Put a new one in.`] })
  keep(await keyReplace(s.vault, "LINEAR", typed("the-second-value").read, person))
  expect(keep(await keyCheck(s.vault, "LINEAR", person, small))).toMatchObject({ ok: true, says: [`${HOST} takes it.`] })
  expect(await refusal(keyCheck(s.vault, "LINEAR", person, { ...small, url: "https://other.example/me" }))).toContain("may not be sent to other.example")
  await s.vault.door.send(asking(), new Request(`https://${HOST}/`))
  expect(keep(keyList(s.vault, { person, role: "owner" }, "shop")).says[0]).toBe("LINEAR  For the connector linear. Of the factory shop: ready, for the connector linear, last used 2027-01-04, until 2027-04-04.")
  expect(keep(keyUsed(s.vault, "LINEAR")).says).toEqual([
    `2027-01-04 09:00  the connector linear to ${HOST} for T1: answered 200`, `2027-01-04 09:00  a person to ${HOST}: answered 200`, "2027-01-04 09:00  replaced by robin", `2027-01-04 09:00  a person to ${HOST}: answered 401`, "2027-01-04 09:00  added by robin",
  ])
  let stops: string[] = []
  expect(keep(await keyRemove(s.vault, "LINEAR", async lines => { stops = lines; return false }, person))).toMatchObject({ ok: false, says: ["Nothing was changed."] })
  expect(stops).toEqual([`The connector linear stops and no longer reaches ${HOST}.`])
  expect(keep(await keyRemove(s.vault, "LINEAR", async () => true, person)).ok).toBe(true)
  expect(await refusal(keyCheck(s.vault, "LINEAR", person))).toContain("There is no secret called LINEAR")
  expect(JSON.stringify(shown)).not.toMatch(/made-up|the-second-value/)
})

test("set adds a key, and puts a new value in its place when it is there", async () => {
  s = await stage({ [HOST]: got => new Response(null, { status: got.headers["authorization"] === "Bearer the-second-value" ? 200 : 401 }), "new.linear.example": () => new Response(null, { status: 200 }) })
  s.vault.allow("shop", [use()])
  const called = (of: Owner): string | null => (of.kind === "factory" ? "the factory Garden" : null), now = () => s.clock.at, small = { method: "GET", url: `https://${HOST}/me`, put: { header: "authorization", before: "Bearer " } } as const
  expect((await keySet(s.vault, { name: "LINEAR", owner, called }, typed(VALUE).read, person, now)).says[0]).toBe("LINEAR is stored for the factory Garden.")
  expect(keyList(s.vault, { person, role: "owner" }, "shop", called).says[0]).toContain("Of the factory Garden: ")
  // Somebody else's of the same name is another one.
  await keySet(s.vault, { name: "LINEAR", owner: { kind: "machine" }, factories: ["shop"], hosts: [HOST], about: "Issues", called }, typed("of-the-machine").read, person, now)
  expect(s.vault.see({ person, role: "owner" }, "shop").filter(secret => secret.name === "LINEAR")).toHaveLength(2)

  // A mistake in what is said about it leaves the value as it was.
  expect(await refusal(keySet(s.vault, { name: "LINEAR", owner, hosts: ["not a host"] }, typed("the-second-value").read, person, now))).toBeTruthy()
  expect(await keyCheck(s.vault, "LINEAR", person, small, owner)).toMatchObject({ ok: false, data: { state: "refused" } })
  const second = typed("the-second-value")
  expect((await keySet(s.vault, { name: "LINEAR", owner, ends: "30 days" }, second.read, person, now)).says).toEqual(["LINEAR has a new value. The next request uses it.", "The old one still works at the service until you end it there.", `LINEAR is changed. It goes only to ${HOST}, until 2027-02-03.`])
  expect(second.asked).toEqual(["The value of LINEAR. It is not shown:"])
  expect(await keyCheck(s.vault, "LINEAR", person, small, owner)).toMatchObject({ ok: true })
  expect(await refusal(keySet(s.vault, { name: "LINEAR", owner, from: "op://Work/Linear/key" }, typed().read, person, now))).toContain("Remove it first")

  expect(await refusal(keyChange(s.vault, "LINEAR", {}, person, owner, now))).toContain("Say what to change")
  expect((await keyChange(s.vault, "LINEAR", { hosts: ["new.linear.example"], about: "Issues" }, person, owner, now)).says).toEqual(["LINEAR is changed. It goes only to new.linear.example, until 2027-02-03."])
  expect(await refusal(keyCheck(s.vault, "LINEAR", person, small, owner))).toContain(`may not be sent to ${HOST}`)
})

test("a key typed in the place of a name is not repeated, and is not stored", async () => {
  s = await stage()
  const mistake = "ghp_madeUpMadeUpMadeUpMadeUp1234"
  const why = await refusal(keyAdd(s.vault, { name: mistake, owner, about: "x", hosts: [HOST] }, typed(VALUE).read, person))
  expect(why).toContain("looks like the secret itself")
  expect(why).not.toContain(mistake)
  expect(s.vault.record({ limit: 5 })).toEqual({ uses: [], changes: [] })
})

test("an app of one's own is asked for in two questions", async () => {
  s = await stage()
  const two = typed("my-app", "made-up-app-secret")
  await keyAdd(s.vault, { name: "NOTES_APP", kind: "client", owner, about: "Sign in to the notes.", hosts: ["login.example"] }, two.read, person)
  expect(two.asked).toHaveLength(2)
  expect(keyList(s.vault, { person, role: "owner" }, null).says[0]).toContain("NOTES_APP  Sign in to the notes.")
  // Also for one that belongs to a person: two questions, and not one.
  await keyAdd(s.vault, { name: "MY_APP", kind: "client", owner: { kind: "person", person }, factories: ["shop"], about: "My own.", hosts: ["login.example"] }, typed("mine", "made-up-app-secret").read, person)
  const again = typed("mine", "another-app-secret")
  await keyReplace(s.vault, "MY_APP", again.read, person)
  expect(again.asked).toHaveLength(2)
  expect(await refusal(keyAdd(s.vault, { name: "HOUSE", owner: { kind: "machine" }, about: "For all.", hosts: [HOST] }, typed(VALUE).read, person))).toContain("which factories")
})

test("a value that stays elsewhere is only pointed to, and a place that does not answer is found out at once", async () => {
  s = await stage()
  const never = async (): Promise<string> => { throw new Error("the value was asked for") }
  const said = await keyAdd(s.vault, { name: "SHOP", owner, about: "The shop.", hosts: [HOST], from: "command:/not/there --name shop" }, never, person)
  expect(said.says).toEqual(["SHOP is stored for the factory shop. The value stays where it is and comes from the command /not/there each time.", `It goes only to ${HOST}.`, "SHOP is behind a command, and that cannot be read now. The command /not/there is not on this machine, or cannot be started."])
})

test("where a value is, as it is typed", () => {
  expect(placeOf("op://Work/Linear/key")).toEqual({ in: "1password", ref: "op://Work/Linear/key" })
  expect(placeOf("keychain:Linear/robin@shop.example")).toEqual({ in: "keychain", service: "Linear", account: "robin@shop.example" })
  expect(placeOf("https://vault.house.example/v1/secret/data/shop#stripe", "HOUSE")).toEqual({ in: "hashicorp", url: "https://vault.house.example", path: "secret/data/shop", field: "stripe", token: "HOUSE" })
  expect(placeOf("command:aws-key --name shop")).toEqual({ in: "command", command: ["aws-key", "--name", "shop"] })
  expect(placeOf('command:["aws-key", "my $shop"]')).toEqual({ in: "command", command: ["aws-key", "my $shop"] })
  for (const wrong of ["", "sk-made-up", "keychain:Linear", "https://vault.house.example/secret/data/shop", "command:", "command:cat $HOME/key", "command:a | b", 'command:["a", 1]', "http://vault.house.example/a#b"]) expect(() => placeOf(wrong, "HOUSE")).toThrow()
  expect(() => placeOf("https://vault.house.example/a#b")).toThrow("--token")
})

test("when a key ends, as it is typed", () => {
  const now = Date.parse("2027-01-04T09:00:00Z")
  expect(endOf("never", now)).toBeNull()
  expect(new Date(endOf("90 days", now)!).toISOString()).toBe("2027-04-04T09:00:00.000Z")
  expect(new Date(endOf("2027-03-01", now)!).toISOString()).toBe("2027-03-01T23:59:59.000Z")
  for (const wrong of ["soon", "2027-13-01", "2027-02-31", ""]) expect(() => endOf(wrong, now)).toThrow()
})
