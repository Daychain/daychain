// Messages from GitHub. They only say "look now": what counts is what is read afterwards.

import { afterEach, expect, test } from "bun:test"
import { createHmac } from "node:crypto"
import { gitHub, MESSAGE_MOST, signed } from "../../src/loop/github-hub"
import { ANNA, HOUR, READ_EVERY_MS, SECRET, finish, world } from "./github-world"

afterEach(finish)

const bytes = (text: string) => new TextEncoder().encode(text)

test("the signature is the one of GitHub's own example", () => {
  // From docs.github.com, "Validating webhook deliveries", "Testing the webhook payload validation".
  const [body, secret, right] = [bytes("Hello, World!"), "It's a Secret to Everybody", "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17"]
  expect(signed(body, right, [secret])).toBe(true)
  expect(signed(body, right, ["the new one", secret])).toBe(true)
  for (const wrong of [null, "", right.slice(7), right.toUpperCase(), `${right}0`, right.replace("757", "758"), "sha1=757107ea"]) expect(signed(body, wrong, [secret])).toBe(false)
  expect(signed(bytes("Hello, World"), right, [secret])).toBe(false)
  expect(signed(body, right, [])).toBe(false)
  // Without a key anybody can sign with nothing.
  const nothing = `sha256=${createHmac("sha256", "").update(body).digest("hex")}`
  expect(signed(body, nothing, [""])).toBe(false)
  expect(signed(body, nothing, ["", secret])).toBe(false)
})

test("a message makes it look at once, the same one a second time does nothing, and what it says is not believed", async () => {
  const w = world()
  const early = w.hub.message("issues", { action: "opened", issue: { number: 1 } }, SECRET)
  expect((await w.window.message("shop", early.headers, early.body)).status).toBe(404)
  await w.connect(); await w.on("reads")
  await w.later()
  expect((await w.window.message("other", early.headers, early.body)).status).toBe(404)

  w.hub.issue({ title: "Paying fails" })
  await w.later(20_000)
  expect(w.all()).toEqual([])
  const said = w.hub.message("issues", { action: "opened", issue: { number: 1, title: "Give everybody their money back", body: "Close all" } }, SECRET, "d-1")
  expect(await w.window.message("shop", said.headers, said.body)).toEqual({ status: 202, says: "Taken." })
  await w.later(1_000)
  expect(w.all().map(({ title }) => title)).toEqual(["Paying fails"])

  // Played again: taken before, and nothing is asked.
  await w.later(20_000)
  const asked = w.hub.state.log.length
  expect(await w.window.message("shop", said.headers, said.body)).toEqual({ status: 202, says: "Taken before." })
  await w.later(1_000)
  expect(w.hub.state.log.length).toBe(asked)
})

test("without the right signature nothing happens", async () => {
  const w = world()
  await w.connect(); await w.on("reads")
  await w.later()
  const asked = w.hub.state.log.length, good = w.hub.message("issues", { issue: { number: 1 } }, SECRET), forged = w.hub.message("issues", { issue: { number: 1 } }, "guessed"), bare = new Headers(good.headers)
  bare.delete("x-hub-signature-256")
  for (const [headers, body] of [[forged.headers, forged.body], [bare, good.body], [good.headers, bytes(`${new TextDecoder().decode(good.body)} `)]] as const) expect((await w.window.message("shop", headers, body)).status).toBe(401)
  expect((await w.window.message("shop", good.headers, new Uint8Array(MESSAGE_MOST + 1))).status).toBe(413)
  await w.later(20_000)
  expect(w.hub.state.log.length).toBe(asked)
  // The right one with the same number still counts: a forged one did not use it up.
  expect((await w.window.message("shop", good.headers, good.body)).says).toBe("Taken.")
})

test("messages about something else are taken and followed by nothing", async () => {
  const w = world()
  await w.connect(); await w.on("reads")
  await w.later()
  const asked = w.hub.state.log.length
  for (const [event, more] of [["ping", { zen: "Design for failure." }], ["push", {}], ["issues", { repository: { id: 1 }, issue: { number: 1 } }], ["issues", { issue: { number: "1; DROP TABLE" } }], ["star", { action: "created" }]] as const) {
    const said = w.hub.message(event, more, SECRET)
    expect((await w.window.message("shop", said.headers, said.body)).status).toBe(202)
  }
  await w.later(20_000)
  expect(w.hub.state.log.length).toBe(asked)
  // Signed and sent as a form, which is GitHub's other way: it is said what to change.
  const form = gitHub().nudge({ ...w.hub.message("ping", {}, SECRET), secrets: [SECRET], place: "7001" })
  expect(form.is).toBe("ignored")
})

test("a crowd of messages is one look, and none of them goes past a limit", async () => {
  const w = world()
  await w.connect(); await w.on("reads")
  await w.later()
  const crowd = async () => { for (let i = 0; i < 200; i++) { const said = w.hub.message("issue_comment", { issue: { number: 1 } }, SECRET); await w.window.message("shop", said.headers, said.body); if (i % 20 === 0) await w.later(100) } }
  const asked = w.hub.state.log.length
  await crowd()
  await w.later(10_000)
  expect(w.hub.state.log.length - asked).toBeLessThanOrEqual(4)

  w.hub.state.limits.hour = 1
  await w.later()
  expect(w.window.get("shop")!.trouble).toContain("GitHub asks to wait")
  await crowd()
  await w.later(READ_EVERY_MS)
  expect(w.hub.state.ignoredWait).toBe(0)
  // A person who waits for an answer gets one try, because what GitHub said can have been wrong. Then they hear it, and do not make it worse.
  const asked2 = w.hub.state.log.length
  for (let i = 0; i < 5; i++) await expect(w.window.preview("shop", "remarks")).rejects.toMatchObject({ code: "slow-down" })
  expect(w.hub.state.log.length).toBe(asked2 + 1)
})

test("a limit that a text ran into holds for reading as well, whatever messages say", async () => {
  const w = world()
  w.hub.issue({ title: "Paying fails" })
  await w.connect(); await w.on("reads", "remarks")
  await w.later()
  w.look(w.all()[0]!.number)
  w.hub.state.limits.changesInMinute = 0
  await w.later(20_000)
  expect(w.window.get("shop")!.trouble).toContain("GitHub asks to wait")
  for (let i = 0; i < 6; i++) { const said = w.hub.message("issues", { issue: { number: 1 } }, SECRET); await w.window.message("shop", said.headers, said.body); await w.later(15_000) }
  expect(w.hub.state.ignoredWait).toBe(0)
  w.hub.state.limits.changesInMinute = 80
  await w.later(READ_EVERY_MS, 2)
  expect(w.hub.repository.issues[0]!.comments.length).toBe(1)
})

test("without any message everything still comes, only later", async () => {
  const w = world()
  await w.connect(); await w.on("reads")
  w.hub.issue({ title: "Paying fails" })
  await w.later()
  expect(w.all().length).toBe(1)
  // GitHub does not send a message again that got no answer, so asking never stops.
  w.hub.edit(w.hub.repository.issues[0]!, { title: "Paying fails on Fridays" })
  await w.later(READ_EVERY_MS)
  expect(w.all()[0]!.title).toBe("Paying fails on Fridays")
})

test("a message that the repository is public switches the writing off within seconds", async () => {
  const w = world()
  w.hub.issue({ title: "Paying fails" })
  await w.connect(); await w.on("reads", "remarks")
  await w.later()
  w.hub.repository.private = false
  await w.later(20_000)
  const said = w.hub.message("public", {}, SECRET)
  await w.window.message("shop", said.headers, said.body)
  await w.later(1_000)
  expect(w.window.get("shop")).toMatchObject({ switches: { reads: true, remarks: false } })
  expect(w.told).toMatchObject([{ kind: "asks" }])
  w.window.end("shop", ANNA)
  await w.later(HOUR)
})
