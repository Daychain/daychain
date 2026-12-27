// The world of a promise: what the machine may do to make it, what is kept of
// it, and that nothing counts as shown in a world that is not the agreed one.

import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Assertion, Computer, ExecResult } from "../../src/computer/contract.ts"
import { freshComputers } from "../../src/run/fresh.ts"
import { verifyEvidence } from "../../src/validate/evidence.ts"
import { mailsAsText, readMail } from "../../src/validate/mail.ts"
import { worldFault } from "../../src/validate/rules.ts"
import { type Known, type Missing, NoWay, run, type UserTestingOptions } from "../../src/validate/user-testing.ts"
import { looking, openWorld, pick, prepare, strange, strangeSetting, type World } from "../../src/validate/world.ts"
import { hostedProduct, type Script, scriptedTester } from "./support.ts"

const root = mkdtempSync(join(tmpdir(), "daychain-world-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const readme = `# Barber
Set your password on the server with \`node bin/barber.js set-password <password>\`, or set BARBER_PASSWORD.
\`npm run invite <name>\` prints a code. Other programs ask with POST /api/bookings.
Backups: \`barberctl backup\`.
`

describe("what is a way of the product's own", () => {
  test("a command that its instructions name, and nothing that could write its data behind its back", () => {
    for (const command of [["node", "bin/barber.js", "set-password", "Chair-482!"], ["npm", "run", "invite", "Ana"], ["barberctl", "backup"], ["barberctl", "backup", "--to", "/tmp/x"]]) expect(strange(command, readme)).toBeNull()
    for (const [command, why] of [
      [["sh", "-c", "node bin/barber.js"], "sh is not part of the product"], [["/bin/bash", "x"], "bash is not part"], [["sqlite3", "data.db", "insert"], "sqlite3 is not part"], [["env", "node", "bin/barber.js"], "env is not part"],
      [["node", "-e", "require('fs')"], "written on the command line"], [["python3", "-c", "1"], "written on the command line"], [["node", "--print", "1"], "written on the command line"],
      [["node", "bin/other.js"], 'do not say "node bin/other.js"'], [["npm", "run", "seed"], 'do not say "npm run seed"'], [["curl", "localhost"], 'do not say "curl"'],
    ] as const) expect(strange([...command], readme)).toContain(why)
    // Without instructions there is no way at all.
    expect(strange(["node", "bin/barber.js"], "")).toContain("do not say")
  })
  test("a setting that its instructions name, and none that changes the computer", () => {
    expect(strangeSetting("BARBER_PASSWORD", readme)).toBeNull()
    // Also when the instructions name them.
    for (const name of ["barber_password", "LD_PRELOAD", "PATH", "NODE_OPTIONS", "SMTP_URL", "TZ"]) expect(strangeSetting(name, `${readme} ${name}`)).toContain("not a setting of the product")
    for (const name of ["BARBER_COLOUR", "BARBER_PASS"]) expect(strangeSetting(name, readme)).toContain("do not name the setting")
  })
  test("a new value is the text right after its mark", () => {
    expect(pick('{"code":"A-17","for":"Ana"}', { name: "code", after: '"code":' })).toBe("A-17")
    expect(pick("Your code: A-17\nKeep it.", { name: "code", after: "Your code:" })).toBe("A-17")
    expect(() => pick("No code today", { name: "code", after: "Your code:" })).toThrow('"code" was not found')
  })
})

/** A small product with a server part: it keeps a password, hands out codes and takes requests. */
function barber(o: { programs?: () => { name: string; why: string | null }[]; readme?: string; badly?: boolean; codes?: number; /** How long a new computer takes. */ slow?: () => Promise<void> } = {}) {
  const log: string[] = []
  let away = 0, password = "", settings: Record<string, string> = {}, number = o.codes ?? 0
  const answered = (exitCode: number, stdout: string): ExecResult => ({ command: [], exitCode, stdout, stderr: "", truncated: false, timedOut: false, ms: 1 })
  const { computer, stop } = hostedProduct(async request => {
    const { pathname } = new URL(request.url), day = new Date(Date.now() + away)
    const heads = { date: day.toUTCString() }
    if (request.method === "POST") { const { code, time } = await request.json() as { code: string; time: string }; return code === `C-${number}` ? new Response(JSON.stringify({ booked: time }), { status: 201, headers: heads }) : new Response("no", { status: 403, headers: heads }) }
    return new Response(pathname === "/now" ? day.toISOString() : `password ${password || settings["BARBER_PASSWORD"] || "none"}`, { headers: heads })
  }, {
    start: async () => void log.push("start"),
    readFile: async path => { if (!path.endsWith("/README.md")) throw new Error("There is no such file."); return new TextEncoder().encode(o.readme ?? readme) },
    configure: (name, value) => { settings = { ...settings, [name]: value }; log.push(`${name}=${value}`) },
    exec: async command => {
      // Whether it is still there at all.
      if (command[0] === "perl") return answered(0, "")
      log.push(command.join(" "))
      if (command.includes("set-password")) { if (o.badly) return answered(1, "The disk is full."); password = command.at(-1)!; return answered(0, "Done.") }
      if (command.includes("invite")) return answered(0, `Your code: C-${++number}\n`)
      return answered(127, "not found")
    },
    clock: { set: async offset => { await o.slow?.(); away = offset(); log.push("clock") }, pass: async ms => (away += ms), programs: async () => o.programs?.() ?? [{ name: "web", why: null }] },
  })
  return { computer, stop, log, forget: () => { password = ""; settings = {}; away = 0 } }
}

describe("finding the way", () => {
  test("the session uses the product's own ways, and says which steps did what", async () => {
    const { computer, stop } = barber()
    const { list, found } = looking(computer, ["The owner set the password Chair-482!.", "Another program booked 10:00 with a new code."], readme, ["web"])
    const use = (name: string, input: object) => list.call(name, input as never)
    expect(list.tools.map(({ name }) => name)).toEqual(["run", "set", "ask", "finish"])
    expect((await use("run", { command: ["sh", "-c", "echo hi"] })).ok).toBe(false)
    expect((await use("ask", { method: "GET", path: "/admin" })).text).toContain("do not name this path")
    expect((await use("ask", { method: "GET", path: "//somewhere.example/api" })).ok).toBe(false)
    expect((await use("run", { command: ["node", "bin/barber.js", "set-password", "Chair-482!"] })).text).toBe("Step 1. Exit code 0\nDone.")
    expect((await use("run", { command: ["npm", "run", "invite", "Ana"], keep: [{ name: "code", after: "Your code:" }] })).text).toContain("C-1")
    expect((await use("ask", { method: "POST", path: "/api/bookings", body: '{"code":"{{code}}","time":"10:00"}' })).text).toContain("Status 201")
    expect((await use("finish", { ways: [{ steps: [1], cannot: "" }] })).text).toContain("each of the 2 sentences")
    expect((await use("finish", { ways: [{ steps: [1], cannot: "" }, { steps: [], cannot: "" }] })).text).toContain("Sentence 2 needs either steps or a reason")
    expect((await use("finish", { ways: [{ steps: [1], cannot: "" }, { steps: [2, 9], cannot: "" }] })).text).toBe("There is no step 9.")
    expect((await use("finish", { ways: [{ steps: [1], cannot: "" }, { steps: [2, 3], cannot: "" }] })).ok).toBe(true)
    const ways = found()!
    expect(ways.map(({ results, cannot }) => [results, cannot])).toEqual([[[0], null], [[0, 201], null]])

    // The machine does the same in a fresh one, where the code is another.
    const again = barber({ codes: 40 }), made = await prepare(again.computer, ways)
    expect(made.map(({ why }) => why)).toEqual([null, null])
    expect(made[1]!.steps.map(({ result }) => result)).toEqual([0, 201])
    expect(made[1]!.steps[0]!.answer).toContain("C-41")
    // The first step that ends otherwise stops everything, because the rest would stand on it.
    const broken = barber({ badly: true }), half = await prepare(broken.computer, ways)
    expect(half).toHaveLength(1)
    expect(half[0]!.why).toBe("node bin/barber.js set-password Chair-482! ended with 1, and with 0 when it was tried out before.")
    expect(broken.log).toHaveLength(1)
    for (const one of [{ stop }, again, broken]) one.stop()
  })
})

const sentence = "On the server, the owner set the password Chair-482!."
const promise = (given: Assertion["given"], over: Partial<Assertion> = {}): Assertion => ({ id: "VAL-DAY-001", title: "The owner sees the password", behaviour: "GET / shows what was set.", surface: "http", requires: ["http"], ...(given ? { given } : {}), ...over })
/** Whoever looks for the way and whoever tries the promise are different sessions, and the script plays both. */
const playing = (finder: Script, tester: Script): Script => (use, brief) => (brief.startsWith("# What was done") ? finder(use, brief) : tester(use, brief))
const finds: Script = async use => { await use("run", { command: ["node", "bin/barber.js", "set-password", "Chair-482!"] }); await use("finish", { ways: [{ steps: [1], cannot: "" }] }) }
const sees: Script = async use => { await use("request", { method: "GET", path: "/" }); await use("request", { method: "GET", path: "/now" }); await use("record_verdict", { result: "pass", observed: "I read it." }) }
let runs = 0
const tried = (computer: Computer, assertions: Assertion[], script: Script, over: Partial<UserTestingOptions> = {}) =>
  run(assertions, computer, { tester: scriptedTester(script), revision: "r", evidenceRoot: join(root, `run${++runs}`), commands: {}, secrets: {}, limits: { minutes: 1, steps: 20, usd: 1 }, zone: "Europe/Amsterdam", ...over })
const indexOf = (id: string) => JSON.parse(readFileSync(join(root, `run${runs}`, id, "index.json"), "utf8")) as { worlds?: Record<string, World> }

describe("a trial in a prepared world", () => {
  test("the machine makes the day and what was done before, the tester is told, and the record lies beside the proof", async () => {
    const { computer, stop, log } = barber(), briefs: string[] = [], kept: Known[] = []
    const result = await tried(computer, [promise({ now: "Tuesday 08:30", before: [sentence] })], playing(async (use, brief) => { briefs.push(brief); await finds(use, brief) }, async (use, brief) => { briefs.push(brief); await sees(use, brief) }), { ways: { load: () => null, keep: (_key, known) => void kept.push(known) } })
    stop()
    const [verdict] = result.verdicts
    expect(verdict!.result).toBe("pass")
    expect(verdict!.observed).toMatch(/^Prepared by the machine: Tuesday \d+ \w+ 20\d\d, 08:3\d; On the server, the owner set the password Chair-482! \(node bin\/barber\.js set-password Chair-482!, which gave 0\)\. I read it\.$/)
    // Whoever finds the way is not told what is looked at afterwards.
    expect(briefs[0]).toContain(sentence)
    expect(briefs[0]).not.toContain("shows what was set")
    expect(briefs[1]).toMatch(/it is now Tuesday \d+ \w+ 20\d\d, 08:3\d/)
    expect(briefs[1]).toContain(`This was done before you came: ${sentence}`)
    const world = indexOf(result.id).worlds!["VAL-DAY-001"]!
    expect(world).toMatchObject({ now: { asked: "Tuesday 08:30", zone: "Europe/Amsterdam", programs: [{ name: "web", why: null }] }, before: [{ sentence, why: null }], foundBy: { model: "script" }, why: null })
    // Kept as a log, which proves nothing, and named by the verdict so that a person can open it.
    const record = result.evidence.find(({ note }) => note.startsWith("What the machine made ready"))!
    expect(record.kind).toBe("log")
    expect(verdict!.evidence).toContain(record.id)
    expect(await verifyEvidence(join(root, `run${runs}`, result.id), result.indexDigest)).toEqual([])
    expect(kept).toHaveLength(1)
    // Once to find the way, once for the trial, each on that day.
    expect(log.filter(line => line === "clock")).toHaveLength(2)
    expect(log.filter(line => line.includes("set-password"))).toHaveLength(2)
  }, 30_000)

  test("a promise without a world is tried as before, without a word about one", async () => {
    const { computer, stop, log } = barber(), briefs: string[] = []
    const result = await tried(computer, [promise(undefined)], async (use, brief) => { briefs.push(brief); await sees(use, brief) })
    stop()
    expect(result.verdicts[0]).toMatchObject({ result: "pass", observed: "I read it." })
    expect(indexOf(result.id).worlds).toBeUndefined()
    expect(briefs[0]).not.toContain("The world it is tried in")
    expect(log).toEqual([])
  }, 30_000)

  test("when a program does not take the day nobody tries it, and the reason names the program", async () => {
    const { computer, stop } = barber({ programs: () => [{ name: "web", why: null }, { name: "worker", why: "it was built without a system library" }] })
    let asked = 0
    const result = await tried(computer, [promise({ now: "Tuesday 08:30" })], async (use, brief) => { asked++; await sees(use, brief) })
    stop()
    expect(asked).toBe(0)
    expect(result.verdicts[0]).toMatchObject({ result: "unproven", cannot: expect.stringContaining("worker of the product does not take another day: it was built without a system library") })
    expect(result.verdicts[0]!.observed).toContain("Could not be tried, because")
  }, 30_000)

  test("a program that starts late and missed the day takes the pass away", async () => {
    let looks = 0
    const { computer, stop } = barber({ programs: () => (++looks > 1 ? [{ name: "worker", why: "it was built without a system library" }] : [{ name: "web", why: null }]) })
    const result = await tried(computer, [promise({ now: "Tuesday 08:30" })], sees)
    stop()
    expect(result.verdicts[0]!.result).toBe("unproven")
    expect(result.verdicts[0]!.cannot).toContain("worker of the product")
    expect(await verifyEvidence(join(root, `run${runs}`, result.id), result.indexDigest)).toEqual([])
  }, 30_000)

  test("a service that believes in another day is found, whatever its programs say", async () => {
    const { computer, stop } = barber(), { clock } = computer
    // It took the day by its own word only.
    const result = await tried({ ...computer, clock: { ...clock!, set: async () => {} } }, [promise({ now: "12-25 10:00" })], sees)
    stop()
    expect(result.verdicts[0]!.cannot).toContain("web of the product believes that it is")
  }, 30_000)

  test("the day begins when the computer is there, however long that took", async () => {
    const { computer, stop } = barber({ slow: () => Bun.sleep(3_000) })
    const { world } = await openWorld(computer, { now: "12-25 10:00" }, "Europe/Amsterdam", null, null)
    stop()
    expect(world).toMatchObject({ why: null })
    expect(world.now!.began).toMatch(/-12-25T09:00:0[01]\./)
  }, 30_000)

  test("where a computer knows only the present day, that is said", async () => {
    const { computer, stop } = barber(), { clock: _, ...without } = computer
    const result = await tried(without, [promise({ now: "Tuesday 08:30" })], sees)
    stop()
    expect(result.verdicts[0]!.cannot).toContain("the computers here know only the present day")
  }, 30_000)
})

describe("when the instructions give no way", () => {
  const nothing: Script = async use => { await use("finish", { ways: [{ steps: [], cannot: "The README names no command that sets a password." }] }) }
  const promises = [promise(undefined, { id: "VAL-DAY-001" }), promise({ before: [sentence] }, { id: "VAL-DAY-002", behaviour: "GET / shows the password." }), promise({ before: [sentence] }, { id: "VAL-DAY-003", behaviour: "GET /now shows the day." })]

  test("that is said before anything is tried, once for the same sentence, so that it can be repaired first", async () => {
    const { computer, stop } = barber({ readme: "# Barber" }), heard: Missing[][] = []
    let sought = 0, tries = 0
    const ended = tried(computer, promises, playing(async (use, brief) => { sought++; await nothing(use, brief) }, async () => void tries++), { noWay: missing => { heard.push(missing); return true } })
    await expect(ended).rejects.toBeInstanceOf(NoWay)
    stop()
    expect([sought, tries]).toEqual([1, 0])
    expect(heard).toEqual([["VAL-DAY-002", "VAL-DAY-003"].map(assertion => ({ assertion, sentence, why: "The README names no command that sets a password." }))])
  }, 30_000)

  test("and when it is not repaired, the rest is tried and these could not be, also not by the project's own tests", async () => {
    const { computer, stop } = barber({ readme: "# Barber" }), kept: unknown[] = []
    const result = await tried(computer, promises, playing(nothing, sees), { noWay: () => false, shownBy: { "VAL-DAY-002": [{ check: "test", files: ["test/a.test.js"] }] }, ways: { load: () => null, keep: (_key, known) => void kept.push(known) } })
    stop()
    expect(result.verdicts.map(verdict => verdict.result)).toEqual(["pass", "unproven", "unproven"])
    expect(result.verdicts[1]).toMatchObject({ cannot: `Could not be tried, because this could not be done before the trial: "${sentence}" The README names no command that sets a password.` })
    // What does not work today may work in the next version, so only a way that works is kept.
    expect(kept).toEqual([])
  }, 30_000)

  test("a way that was known and does not work any more is looked for once more", async () => {
    const { computer, stop } = barber()
    const old: Known = { ways: [{ sentence, steps: [{ kind: "run", command: ["node", "bin/barber.js", "password", "Chair-482!"], keep: [] }], results: [0], cannot: null }], foundBy: { model: "older", at: 1 } }
    let sought = 0
    const result = await tried(computer, [promise({ before: [sentence] })], playing(async (use, brief) => { sought++; await finds(use, brief) }, sees), { ways: { load: () => old, keep: () => {} } })
    stop()
    expect(sought).toBe(1)
    expect(result.verdicts[0]!.result).toBe("pass")
    expect(indexOf(result.id).worlds!["VAL-DAY-001"]!.foundBy!.model).toBe("script")
  }, 30_000)
})

test("a pass counts only in the world that was agreed", () => {
  const agreed = promise({ now: "Tuesday 08:30", before: [sentence] })
  const world: World = { now: { asked: "Tuesday 08:30", zone: "UTC", began: "2026-12-29T08:30:00.000Z", ended: null, programs: [] }, before: [{ sentence, steps: [], why: null }], foundBy: { model: "m", at: 1 }, visitors: [], why: null }
  expect(worldFault(agreed, world)).toBeNull()
  expect(worldFault(promise(undefined), null)).toBeNull()
  expect(worldFault(promise({ visitors: [{ name: "Anna", on: "phone" }] }), null)).toBeNull()
  expect(worldFault(agreed, null)).toContain("nothing shows")
  expect(worldFault(agreed, { ...world, why: "the server was down" })).toBe("the server was down")
  expect(worldFault(agreed, { ...world, now: null })).toContain("not the one that was agreed")
  expect(worldFault(agreed, { ...world, before: [] })).toContain("not the one that was agreed")
  expect(worldFault(agreed, { ...world, before: [{ sentence, steps: [], why: "It ended with 1." }] })).toContain("this was not done")
})

test("another day always begins in a computer where nothing ran, however long that takes, and one that was prepared is used once", async () => {
  const log: string[] = []
  let made = 0, now = 0
  const open = async () => {
    const id = `pc-${++made}`, { computer, stop } = barber()
    now += 6 * 60_000
    log.push(id)
    return { computer: { ...computer, id }, close: async () => stop() }
  }
  const fresh = await freshComputers(open, () => now)
  await fresh.computer.start()
  fresh.tried()
  await fresh.computer.start(); fresh.tried()
  // The ten minutes are used up, so what follows is shared ...
  await fresh.computer.start(); fresh.tried()
  expect(log).toEqual(["pc-1", "pc-2"])
  // ... but a day of its own is not, and neither is what comes after it.
  await fresh.computer.clock!.set(() => 1000); await fresh.computer.start(); fresh.tried()
  expect(fresh.computer.id).toBe("pc-3")
  await fresh.computer.start(); fresh.tried()
  expect(fresh.computer.id).toBe("pc-4")
  await fresh.computer.start(); fresh.tried()
  expect(log).toHaveLength(4)
  // A setting is for one promise as well.
  fresh.computer.configure!("BARBER_PASSWORD", "x"); fresh.tried()
  await fresh.computer.start()
  expect(log).toHaveLength(5)
  await fresh.close()
})

describe("the mail of the product", () => {
  const raw = (heads: string[], body: string): string => ["To: ana@example.com", ...heads, "", body].join("\r\n").replace("\r\n", "\n")
  test("is read the way a mail program shows it, with links that lead into the product", () => {
    const mail = readMail(raw(["From: Barber <shop@example.com>", "To: somebody else", "Subject: =?utf-8?B?SsOpciBhZnNwcmFhaw==?=", "Content-Type: multipart/alternative; boundary=x"], [
      "--x", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: quoted-printable", "", "Tot 10:00 =E2=82=AC25. http://localhost:3000/cancel?c=3D7.", "--x", "Content-Type: text/html", "", '<p>Tot <a href="http://localhost:3000/cancel?c=7&amp;d=1">straks</a></p>', "--x--"].join("\r\n")))
    // Whom it really went to is what the letter box wrote and not what the mail says.
    expect(mail).toMatchObject({ to: "ana@example.com", from: "Barber <shop@example.com>", subject: "Jér afspraak", text: "Tot 10:00 €25. http://localhost:3000/cancel?c=7." })
    expect(mailsAsText([mail], ["http://localhost:3000"])).toContain("Link: /cancel?c=7\nLink: /cancel?c=7&d=1")
    expect(mailsAsText([{ ...mail, links: ["https://elsewhere.example/x"] }], ["http://localhost:3000"])).toContain("Link: https://elsewhere.example/x (outside the product)")
    expect(readMail(raw(["Subject: Hi", "Content-Type: text/html"], "<style>p{}</style><p>One &amp; two</p><p>Three</p>")).text).toBe("One & two\nThree")
  })

  test("can be read by whoever tries the product, and can be the agreed proof", async () => {
    // As a real one: it comes a moment after the answer, and nobody hands out the box itself.
    const box: string[] = [], { computer, stop } = hostedProduct(async request => { if (request.method === "POST") setTimeout(() => box.push(raw(["Subject: Your time", "Content-Type: text/plain"], "Tuesday 10:00")), 400); return new Response("ok") }, { mail: async () => [...box] })
    const seen: string[] = []
    const script: Script = async use => {
      seen.push((await use("read_mail", {})).text)
      await use("request", { method: "POST", path: "/book" })
      seen.push((await use("read_mail", { to: "ana@example.com" })).text, (await use("read_mail", { to: "ben@example.com" })).text)
      await use("record_verdict", { result: "pass", observed: "The mail came." })
    }
    const result = await tried(computer, [promise(undefined, { behaviour: "Booking sends a mail with the time.", requires: ["mail"] })], script)
    stop()
    expect(seen[0]).toContain("no mail")
    expect(seen[1]).toContain("Tuesday 10:00")
    expect(seen[2]).not.toContain("Tuesday 10:00")
    expect(result.evidence.map(({ kind }) => kind)).toContain("mail")
    expect(result.verdicts[0]!.result).toBe("pass")
  }, 40_000)

  test("is offered nowhere without a letter box", async () => {
    const { computer, stop } = hostedProduct(() => new Response("ok"))
    let answer = ""
    await tried(computer, [promise(undefined)], async use => { answer = (await use("read_mail", {})).text })
    stop()
    expect(answer).toContain("There is no such tool")
  }, 30_000)
})

test("several requests go out at the same moment and are one proof", async () => {
  let inside = 0, most = 0, taken = false
  const { computer, stop } = hostedProduct(async request => {
    if (request.method !== "POST") return new Response("free")
    most = Math.max(most, ++inside)
    await Bun.sleep(80)
    inside--
    const first = !taken
    taken = true
    return new Response(first ? "yours" : "taken", { status: first ? 201 : 409 })
  })
  let answer = ""
  const result = await tried(computer, [promise(undefined, { behaviour: "Of two requests at the same moment one gets the time." })], async use => {
    expect((await use("send_together", { requests: [{ method: "POST", path: "/book" }] })).ok).toBe(false)
    answer = (await use("send_together", { requests: [{ method: "POST", path: "/book" }, { method: "POST", path: "/book" }, { method: "POST", path: "/book" }] })).text
    await use("request", { method: "GET", path: "/" })
    await use("record_verdict", { result: "pass", observed: "One of three got it." })
  })
  stop()
  expect(most).toBe(3)
  expect(answer).toContain("Status 201")
  expect(answer.match(/Status 409/g)).toHaveLength(2)
  const together = result.evidence.filter(({ kind }) => kind === "http").map(({ file }) => JSON.parse(readFileSync(join(root, `run${runs}`, result.id, file), "utf8"))).find(one => one.together)
  expect(together.together.map((one: { response: { status: number } }) => one.response.status).sort()).toEqual([201, 409, 409])
  expect(result.verdicts[0]!.result).toBe("pass")
}, 30_000)
