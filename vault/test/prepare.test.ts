// A name that waits for its value: what it is for and where it may go are there before anybody types anything.

import { afterEach, expect, test } from "bun:test"
import { keyAdd, keyList, keyPrepare, keyRemove, keySet } from "../src/commands"
import { asking, person, refusal, secret, stage, type Stage, use, VALUE } from "./stage"

let s: Stage
afterEach(() => s?.end())
const HOST = "mcp.linear.example", owner = { kind: "factory", factory: "shop" } as const, program = "program:desk.for.robin" as const, me = { person, role: "owner" } as const
const typed = (value: string) => async () => value, prepare = (hosts = [HOST], about = "Issues of the shop.") => keyPrepare(s.vault, { name: "LINEAR", about, hosts, owner }, program)

test("a program prepares a name, a person gives the value, and it goes only where the name was prepared for", async () => {
  s = await stage({ [HOST]: () => new Response("ok"), "other.example": () => new Response("ok") })
  expect((await prepare()).says).toEqual([`LINEAR is prepared for the factory shop. It has no value yet, and can go only to ${HOST}.`, "A person puts the value in with: daychain key:add LINEAR"])
  expect(s.vault.see(me, "shop")).toMatchObject([{ name: "LINEAR", state: "missing", purpose: "Issues of the shop.", hosts: [HOST], uses: [] }])
  // Nothing can use it, also when a rule would let it.
  s.vault.allow("shop", [use()])
  expect(s.vault.see(me, "shop")).toMatchObject([{ name: "LINEAR", state: "missing", uses: [{ by: { name: "linear" } }] }])
  expect(await s.vault.door.send(asking(), new Request(`https://${HOST}/`)).catch(error => error.why)).toBe("missing")
  expect(await refusal(keyAdd(s.vault, { name: "LINEAR", owner, hosts: ["other.example"] }, typed(VALUE), person))).toContain(`was prepared to go only to ${HOST}, and not to other.example`)
  // Only the value is asked for: what for and where to are known.
  await keySet(s.vault, { name: "LINEAR", owner }, typed(VALUE), person)
  expect(s.vault.see(me, "shop")).toMatchObject([{ name: "LINEAR", state: "ready", purpose: "Issues of the shop.", hosts: [HOST] }])
  expect((await s.vault.door.send(asking(), new Request(`https://${HOST}/`))).status).toBe(200)
  expect(s.got.at(-1)!.headers["authorization"]).toBe(`Bearer ${VALUE}`)
  // With a value in it, no program changes where it goes any more.
  expect(await refusal(prepare(["other.example"]))).toContain("There is a secret called LINEAR already")
})

test("a prepared name takes nothing away: the key of the machine goes on being used until there is a value", async () => {
  s = await stage({ [HOST]: () => new Response("ok") })
  await s.vault.add(secret({ owner: { kind: "machine" }, factories: ["shop"] }), "of-the-machine", person)
  s.vault.allow("shop", [use()])
  await prepare()
  await s.vault.door.send(asking(), new Request(`https://${HOST}/`))
  expect(s.got.at(-1)!.headers["authorization"]).toBe("Bearer of-the-machine")
  // Also after the vault was closed and opened again.
  const later = await s.again()
  expect(later.see(me, "shop").map(({ owner, state }) => [owner.kind, state])).toEqual([["machine", "ready"], ["factory", "missing"]])
})

test("it can be prepared anew, taken out, and has no value to change or to try", async () => {
  s = await stage()
  await prepare()
  await prepare(["new.linear.example"], "Another thing.")
  const [one, ...more] = s.vault.see(me, "shop")
  expect(more).toEqual([])
  expect(one).toMatchObject({ purpose: "Another thing.", hosts: ["new.linear.example"], state: "missing" })
  expect(await refusal(s.vault.replace(one!.id, VALUE, person))).toContain("has no value yet")
  expect(await s.vault.check(one!.id, person)).toEqual({ state: "missing", says: "LINEAR has no value yet." })
  expect((await s.vault.change(one!.id, { hosts: [HOST] }, person)).state).toBe("missing")
  expect((await keyRemove(s.vault, "LINEAR", async stops => stops.length === 0, person)).says).toEqual(["LINEAR is not waited for any more. It had no value."])
  expect(keyList(s.vault, me, "shop").says[0]).toContain("There are no secrets yet")
  for (const by of ["agent:coder-1", "system", "program:"] as const) expect(await refusal(s.vault.prepare(secret(), by))).toContain("Only a person, or a program that works for one")
  expect(await refusal(s.vault.prepare(secret({ hosts: [] }), person))).toContain("Say to which hosts it may go")
  expect(await refusal(s.vault.prepare(secret({ owner: { kind: "machine" } }), person))).toContain("for which factory")
  expect(s.vault.record({ secret: "LINEAR", limit: 9 }).changes.map(({ what }) => what)).toEqual(["removed", "changed", "prepared", "prepared"])
})
