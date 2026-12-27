// Writing to a colleague and reading a room at a terminal, with the real command as its own process. The service's side is a stand-in.

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { DEMO, startStand, type Inner } from "../../api/test/stand"
import { talking } from "../../api/test/talking"
import { throwaway, program } from "./help"

const line = join(import.meta.dir, "line.ts"), { home, env, done } = throwaway(), folder = join(home, "shop")
let s: Inner, door: { stop(now: boolean): unknown }
const talk = talking({ project: DEMO, api: () => s.api })
beforeAll(async () => {
  s = await startStand({ more: talk.handlers })
  const state = env["DAYCHAIN_HOME"]!
  mkdirSync(state, { recursive: true, mode: 0o700 }); mkdirSync(join(folder, ".git"), { recursive: true })
  door = Bun.serve({ unix: join(state, "door.sock"), idleTimeout: 0, async fetch(request: Request) {
    if (new URL(request.url).pathname === "/api/health") return Response.json({ ok: true })
    return await s.api.fetch(request, { from: "", here: true, surface: "command", timeout() {} }) ?? new Response("Not one of ours.", { status: 404 })
  } } as unknown as Parameters<typeof Bun.serve>[0])
  writeFileSync(join(home, "token"), s.people.book.addDevice(s.ids.owner, { name: "Command line", surface: "command", way: "here", login: null }, null).token)
  program(home, "daychaind", `cat "${home}/token"`)
  env["DAYCHAIN_SERVICE"] = join(home, "bin/daychaind")
}, 60_000)
afterAll(async () => { door?.stop(true); await s?.stop(); done() }, 30_000)

const begin = (args: string[], input?: string) => {
  const child = Bun.spawn([process.execPath, "--preload", join(import.meta.dir, "open.ts"), line, ...args], { cwd: folder, env: env as Record<string, string>, stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe", timeout: 30_000 })
  let out = ""
  const read = (async () => { for await (const part of child.stdout) out += new TextDecoder().decode(part) })()
  return {
    child, out: () => out,
    async see(text: string): Promise<void> { for (let i = 0; i < 400 && !out.includes(text); i++) await Bun.sleep(25); expect(out).toContain(text) },
    async end() { const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited, read]); return { out, err, code } },
  }
}
const run = (args: string[], input?: string) => begin(args, input).end()
/** Without the time of day and the ids, which are others each time. */
const plain = (text: string): string => text.replace(/\b\d\d:\d\d\b/g, "10:32").replace(/\b([mwx])_\w+/g, "$1_1").split("\n").map(line => line.trimEnd()).join("\n").trim()

test("a question to Mara with --wait: who reads it and when, then her answer, and nothing else", async () => {
  const asks = begin(["message", "mara", "How far are you?", "--wait"])
  await asks.see("Mara reads this at the next step.")
  talk.answer("worker-1", "The mail goes out with the new time.\nThe test for it is still missing.")
  const { out, err, code } = await asks.end()
  expect([code, err, plain(out)]).toEqual([0, "", "Mara reads this at the next step.\n\n  Mara, agent  10:32  m_1\n      The mail goes out with the new time.\n      The test for it is still missing."])
  expect(talk.messages.at(-2)).toMatchObject({ from: { name: "Anna", through: "command" }, body: "How far are you?" })
}, 30_000)
test("the words need no quotation marks, they can come from a file, and without --wait the command for the answer stands there", async () => {
  const { out, code } = await run(["message", "greta", "are", "you", "there?"]), id = talk.messages.at(-1)!.id
  expect([code, talk.messages.at(-1)!.body]).toEqual([0, "are you there?"])
  expect(out).toContain(`Greta reads this at the next step.\n  The answer: daychain wait ${id}`)
  // Nobody answers in a second. That is no failure, and it is said how to come back.
  const late = await run(["wait", id, "--at-most", "1s"])
  expect([late.code, plain(late.out)]).toEqual([4, "Greta reads this at the next step."])
  talk.fail()
  const failed = await run(["wait", id])
  expect([failed.code, failed.out]).toEqual([1, expect.stringContaining(`daychain messages:again ${id}`)])
  expect((await run(["message", "greta", "-"], "Two lines\nfrom a file\n")).code).toBe(0)
  expect(talk.messages.at(-1)!.body).toBe("Two lines\nfrom a file")
  const over = await run(["message", "greta", "And now?", "--wait", "--at-most", "1s"])
  expect([over.code, over.out]).toEqual([4, expect.stringContaining(`The answer is not there yet. This waits for it: daychain wait ${talk.messages.at(-1)!.id}`)])
}, 30_000)
test("a wish: what became of it stands under the answer, and it is waited for like a goal", async () => {
  expect((await run(["message", "mara", "Can the button be green?"])).code).toBe(0)
  const asked = talk.messages.at(-1)!.id, { wish } = talk.answer("worker-1", "Yes. I passed it on.", "a green button in the mail")
  const { out } = await run(["wait", asked])
  expect(out).toContain(`With Quin: a green button in the mail. Not started. (${wish!.id})`)
  const waits = begin(["wait", wish!.id])
  await waits.see("Not started.")
  talk.wish(wish!.id, { state: "declined", says: "Not done: the shop has no other green.", back: false })
  const end = await waits.end()
  expect([end.code, plain(end.out)]).toEqual([1, "With Quin: a green button in the mail. Not started.\n  Not done: the shop has no other green."])
}, 30_000)
test("a room reads like a talk, the newest last, and --follow goes on with it", async () => {
  talk.says({ id: s.ids.member, name: "Ben" }, "everyone", "Good morning.")
  talk.says({ id: s.ids.member, name: "Ben" }, "everyone", "The shop opens on Monday.\u001b[2J")
  const page = await run(["messages", "everyone"])
  // A sign that would clear the screen is written out.
  expect([page.code, plain(page.out)]).toEqual([0, "Ben  10:32  m_1\n      Good morning.\n\n  Ben  10:32  m_1\n      The shop opens on Monday.<U+001B>[2J"])
  // Among all that was said, each says where it stands.
  expect(plain((await run(["messages"])).out)).toMatch(/Anna {2}10:32 {2}to Mara {2}m_1[\s\S]*Mara, agent {2}10:32 {2}m_1[\s\S]*Ben {2}10:32 {2}in everyone {2}m_1/)
  expect(plain((await run(["rooms"])).out)).toBe("Goals\n    Customers can change their pickup time  G1\n  Rooms\n    everyone\n  Colleagues\n    Mara  worker-1\n    Greta  reviewer-1\n\n  Read one with: daychain messages everyone")
  const follows = begin(["messages", "everyone", "--follow"])
  await follows.see("Ctrl+C ends this.")
  talk.says({ id: s.ids.member, name: "Ben" }, "everyone", "Who tries the search?")
  await follows.see("Who tries the search?")
  talk.says({ id: s.ids.member, name: "Ben" }, "G1", "This is about something else.")
  talk.says({ id: s.ids.member, name: "Ben" }, "everyone", "Nobody?")
  await follows.see("Nobody?")
  follows.child.kill()
  const { out } = await follows.end()
  expect(out).not.toContain("something else")
  expect(out.split("Good morning.").length).toBe(2)
}, 30_000)
test("what goes on under a message is told as it changes, and with --json every message is a line", async () => {
  const follows = begin(["messages", "mara", "--follow", "--json", "--from", "anna"])
  await follows.see('"body"')
  expect((await run(["message", "mara", "One more thing."])).code).toBe(0)
  await follows.see("One more thing.")
  talk.answer("worker-1", "Done.")
  for (let i = 0; i < 200 && follows.out().split("One more thing.").length < 3; i++) await Bun.sleep(25)
  follows.child.kill()
  const lines = (await follows.end()).out.trim().split("\n").map(line => JSON.parse(line) as { from: { name: string }; body: string; turns: { state: string }[] })
  expect(new Set(lines.map(({ from }) => from.name))).toEqual(new Set(["Anna"]))
  expect(lines.filter(({ body }) => body === "One more thing.").map(({ turns }) => turns[0]!.state)).toEqual(["waits", "answered"])
}, 30_000)
test("a closed room and a wrong name: what is said is what there is to read, and nothing of the rest", async () => {
  const room = talk.line(s.ids.member, s.ids.viewer)
  const { id } = talk.says({ id: s.ids.member, name: "Ben" }, room.id, "Between us.")
  for (const args of [["messages", room.id], ["messages", id], ["messages:get", id], ["message", room.id, "Hello"], ["wait", id], ["wait", `room:${room.id}`]]) {
    const { out, err, code } = await run(args)
    expect([args, `${out}${err}`.includes("Between us"), code === 0 && !out.includes("Nobody has written here yet.")]).toEqual([args, false, false])
  }
  expect((await run(["messages"])).out).not.toContain("Between us")
  const wrong = await run(["message", "marra", "Hello"])
  expect([wrong.code, wrong.err]).toEqual([1, expect.stringMatching(/Nobody and no room here is called "marra"\. There are: .*Mara/)])
}, 30_000)
test("help and completion know the commands by themselves", async () => {
  const help = await run(["help", "message"])
  for (const text of ["daychain message <to> <text...>", "--wait", "Come back when the answer is there", "daychain message mara 'How far are you?' --wait"]) expect(help.out).toContain(text)
  expect((await run(["help", "write", "to", "an", "agent"])).out).toContain("messages:post")
  const words = async (...typed: string[]): Promise<string[]> => { const child = Bun.spawn([process.execPath, "--preload", join(import.meta.dir, "open.ts"), line, "completion", "words"], { env: { ...env, DAYCHAIN_WORDS: typed.join("\n") } as Record<string, string>, stdout: "pipe" }); return (await new Response(child.stdout).text()).trim().split("\n").map(line => line.split("\t")[0]!) }
  expect(await words("mess")).toEqual(expect.arrayContaining(["message", "messages", "messages:again", "messages:withdraw"]))
  expect(await words("message", "mara", "--")).toEqual(expect.arrayContaining(["--wait", "--at-most", "--thread"]))
  expect(await words("messages", "everyone", "--fol")).toEqual(["--follow"])
}, 30_000)
