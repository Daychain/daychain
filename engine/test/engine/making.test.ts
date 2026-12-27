// What an agent hands in, before anybody judges it.

import { afterEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { redFault } from "../../src/run/make"
import { contentOf, finish, GOOD, rightCode, type Seat, taskDraft, world, type World } from "./support"

let w: World | null = null
afterEach(async () => { await w?.close(); w = null })
/** Built from parts, so that this file holds nothing a scanner would stop at. */
const KEY = `ghp_${"a1B2c3D4e5".repeat(4)}`
const attempts = (role: string) => w!.engine.read.attempts(0).filter(attempt => attempt.task === "T1" && attempt.role === role)

describe("new tests", () => {
  const files = ["test/new.test.ts"], green = { ok: true, output: "3 pass" }, red = (output: string) => ({ ok: false, output })
  test("have to fail, and because of what is missing", () => {
    expect(redFault("test", green, green, files)).toContain("already passes")
    expect(redFault("test", red("test/new.test.ts\n(fail) says hello"), green, files)).toBeNull()
    // Some runners name no file.
    expect(redFault("test", red("(fail) says hello"), green, files)).toBeNull()
  })

  test("prove nothing on a branch that fails anyway, unless the check says more about them", () => {
    const broken = "test/old.test.ts\n(fail) old [3 ms]\n1 fail"
    expect(redFault("test", red("cannot find module x (12:4)"), red("cannot find module x (3:1)"), files)).toContain("in the same way without the new tests")
    // The new tests ran and pass; only the old one fails.
    expect(redFault("test", red(`test/new.test.ts\n(pass) says hello\n${broken}`), red(broken), files)).toContain("they pass already")
    expect(redFault("test", red(`test/new.test.ts\n(fail) says hello\n${broken}`), red(broken), files)).toBeNull()
  })

  test("that the check cannot tell from the branch without them go back to the tester", async () => {
    // The check stumbles over a file of the branch, whatever the tests say.
    w = await world({ before: (_state, at) => { at.git("checkout", "-q", "agents"); at.commit("broken", { "test/base.test": "nonsense\n" }); at.git("checkout", "-q", "main") }, cast: { tester: async seat => {
      if (seat.nth === 1 && seat.task === "T1") { await seat.call("write", { path: "test/greet.test", content: "expect src/base.txt name = Greeter\n" }); return void await finish(seat, "Done.") }
      await GOOD.tester(seat)
    } } })
    await w.goal()
    await w.until("the tester has a second try", () => attempts("tester").length > 1)
    expect(attempts("tester")[0]).toMatchObject({ outcome: "refused", reason: "check" })
  }, 20_000)
})

describe("what the product does already", () => {
  /** The branch says hello by itself, so nothing is left to do for T1. */
  const greets = (_state: string, at: World["bench"]) => { at.git("checkout", "-q", "agents"); at.commit("greets", { "src/greet.txt": contentOf("src/greet.txt") }); at.git("checkout", "-q", "main") }
  const held = (id: string, find: string, put: string, path = "src/greet.txt") => ({ what: id, path, find, put })
  const [hello, nobody] = [held("VAL-GREET-001", "Hello, Ana", "Bye, Ana"), held("VAL-GREET-002", "Hello, stranger", "")]
  /** Each try of the tester of T1 hands over with the next of these. The last one goes on. */
  const saying = (...tries: (object[] | null)[]) => async (seat: Seat) => {
    if (seat.task !== "T1") return GOOD.tester(seat)
    const holds = tries[Math.min(seat.nth, tries.length) - 1]
    // From the fourth try on there is a line more: what a judge sent back cannot come back as it was.
    await seat.call("write", { path: "test/greet.test", content: `${"expect src/greet.txt hello = Hello, Ana\n".repeat(seat.nth > 3 ? 2 : 1)}expect src/greet.txt nobody = Hello, stranger\n` })
    await finish(seat, "It says so already.", holds ? { holds } : {})
  }

  test("is shown by tests that fail once it is taken away, and then nobody writes code", async () => {
    w = await world({ before: greets, cast: { tester: saying([hello, nobody]) } })
    expect(await w.ended(await w.goal())).toBe("done")
    const { read } = w.engine, task = read.task("T1")!
    expect(attempts("tester").map(attempt => attempt.outcome)).toEqual(["accepted"])
    expect([...attempts("coder"), ...attempts("rescuer")]).toEqual([])
    expect(task).toMatchObject({ status: "done", reason: expect.stringContaining("It does this already, so nothing was built.") })
    expect(read.decisions(0).map(item => item.summary)).toContain("Nothing was built for T1: it does this already")
    // Only the tests came in, and the product is as it was.
    expect(w.landed().filter(item => item.task === "T1")).toHaveLength(1)
    expect(w.file("test/greet.test")).toContain("Hello, Ana")
    expect(w.file("src/greet.txt")).toBe(contentOf("src/greet.txt").trimEnd())
    const judge = w.seats.find(seat => seat.task === "T1" && seat.role === "reviewer")!
    expect(judge.spec.brief).toContain("# Why this change has only tests")
    expect(judge.spec.brief).toContain('"put": "Bye, Ana"')
  }, 25_000)

  test("counts only when the machine saw the new tests notice each of it", async () => {
    w = await world({ before: greets, cast: { tester: saying([hello], [hello, held("VAL-GREET-002", "stranger", "nobody", "test/greet.test")], [hello, held("VAL-GREET-002", "Hello", "Bye")], [hello, nobody]),
      rescuer: seat => ({ ...(GOOD.rescuer(seat) as object), newTests: true }) } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("tester").map(attempt => [attempt.outcome, attempt.detail])).toEqual([
      ["refused", expect.stringContaining("nothing was handed over that takes VAL-GREET-002 away")],
      ["refused", expect.stringContaining("test/greet.test is no file of the product")],
      ["refused", expect.stringContaining("does not stand there exactly once: Hello")],
      ["accepted", ""].map((text, index) => (index ? expect.any(String) : text)),
    ])
    expect(attempts("coder")).toEqual([])
  }, 25_000)

  test("does not count when the tests would not notice that it is gone", async () => {
    w = await world({ before: greets, cast: { tester: saying([hello, held("VAL-GREET-002", "Hello, stranger", "Hello, stranger\nother = 1")], [hello, nobody]) } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("tester")[0]).toMatchObject({ outcome: "refused", detail: expect.stringContaining("still passes after src/greet.txt was changed so that this is gone: VAL-GREET-002") })
  }, 25_000)

  test("goes back to whoever writes the tests when the reviewer finds something, and the same refusal twice goes to a rescuer", async () => {
    let reviews = 0
    w = await world({ before: greets, cast: {
      tester: saying(null, null, [hello, nobody]), rescuer: seat => ({ ...(GOOD.rescuer(seat) as object), newTests: true }),
      reviewer: seat => (seat.task === "T1" && ++reviews === 1 ? { verdict: "refuse", why: "One point is not shown.", earlier: [], findings: [{ severity: "major", where: "test/greet.test:1", what: "Nothing shows the case of an empty name.", example: "Start it with an empty name: it says nothing and should greet a stranger.", assertion: null }] } : { ...(GOOD.reviewer(seat) as object), earlier: seat.task === "T1" ? w!.engine.read.findings("G1").filter(item => item.task === "T1" && item.state === "open").map(item => ({ id: item.id, state: "fixed", why: "It is shown now by the second line." })) : [] }),
    } })
    expect(await w.ended(await w.goal())).toBe("done")
    const row = w.engine.read.attempts(0).filter(attempt => attempt.task === "T1").sort((a, b) => a.id - b.id).map(attempt => `${attempt.role} ${attempt.outcome} ${attempt.reason ?? ""}`.trim())
    // Never a third time the same: the rescuer looks after the second.
    expect(row).toEqual(["tester refused check", "tester refused check", "rescuer accepted", "tester refused review", "reviewer accepted", "tester accepted", "reviewer accepted"])
    expect(attempts("tester")[0]!.detail).toContain('hand the tests over with "holds"')
  }, 25_000)
})

describe("a change that was sent back", () => {
  const line = "hello = Hello,\n"
  /** The first try writes a file that is fine and leaves out what the tests ask for. */
  const half = async (seat: Seat) => { await seat.call("write", { path: "src/greet.txt", content: line }); await finish(seat, "I began.") }

  test("is in the computer of whoever goes on, and one line repairs it", async () => {
    let found: unknown = null
    w = await world({ cast: { coder: async seat => {
      if (seat.task !== "T1") return GOOD.coder(seat)
      if (seat.nth === 1) return half(seat)
      found = await seat.call("read", { path: "src/greet.txt" })
      const [path, content] = rightCode(seat.spec_!)
      await seat.call("write", { path, content })
      await finish(seat, "I added what was missing.")
    } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(JSON.stringify(found)).toContain("Hello,")
    const second = w.seats.find(seat => seat.task === "T1" && seat.role === "coder" && seat.nth === 2)!
    expect(second.spec.brief).toContain("# The work so far, already in your computer")
    // It never reads what the file was before the change as if it were still so.
    expect(second.spec.brief).not.toContain("None of them exists yet")
  }, 20_000)

  test("is handed in whole, also the files that the second try left alone", async () => {
    w = await world({ cast: {
      plan: () => ({ tasks: [taskDraft("greet", { paths: ["src/greet.txt", "src/note.txt"] }), taskDraft("bye")] }),
      coder: async seat => {
        if (seat.task !== "T1") return GOOD.coder(seat)
        if (seat.nth === 1) { await seat.call("write", { path: "src/note.txt", content: "kept\n" }); return void await finish(seat, "Only a note.") }
        await GOOD.coder(seat)
      },
    } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(w.bench.git("show", "agents:src/note.txt")).toBe("kept")
  }, 20_000)

  // What a real run lost nine times: finished work, thrown away because its author was stuck on something else.
  for (const [how, end] of [
    ["its author was stuck", async (seat: Seat) => void await finish(seat, "Everything is there.", { status: "blocked", blockedBecause: "I have no phone to look at it with." })],
    ["the model went away", async () => { throw new Error("connection refused") }],
  ] as const) test(`is kept when ${how}, and may be right as it is`, async () => {
    w = await world({ cast: { coder: async seat => {
      if (seat.task !== "T1") return GOOD.coder(seat)
      if (seat.nth > 1) return void await finish(seat, "It was right already.")
      const [path, content] = rightCode(seat.spec_!)
      await seat.call("write", { path, content })
      await end(seat)
    } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("coder")).toHaveLength(2)
  }, 20_000)

  test("may be handed in as it is once a rescuer says that it is right", async () => {
    let looks = 0
    w = await world({ profile: "limits: { attemptsPerModel: 1 }", cast: {
      coder: async seat => { if (seat.task !== "T1" || seat.nth === 1) return GOOD.coder(seat); await finish(seat, "It is right as it is.") },
      reviewer: seat => {
        if (seat.task !== "T1") return GOOD.reviewer(seat)
        const known = w!.engine.read.findings("G1")[0]
        if (attempts("rescuer").length) return { verdict: "accept", why: "It does what the task asks.", earlier: known ? [{ id: known.id, state: "fixed", why: "This was never wrong." }] : [], findings: [] }
        looks++
        return { verdict: "refuse", why: "I miss a picture.", earlier: [], findings: [{ severity: "major", where: "not in the change", what: "There is no picture of the greeting.", example: "Open the change and look for a picture. There is none, and there should be one.", assertion: null }] }
      },
    } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(looks).toBe(1)
  }, 25_000)

  test("is not judged a second time when nobody changed it", async () => {
    w = await world({ cast: { coder: async seat => { if (seat.task !== "T1" || seat.nth > 2) return GOOD.coder(seat); if (seat.nth === 1) return half(seat); await finish(seat, "I would leave it so.") } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("coder")[1]).toMatchObject({ outcome: "refused", detail: expect.stringContaining("Nothing was changed since this was sent back") })
  }, 20_000)
})

describe("the change", () => {
  const first = (work: (seat: Seat) => Promise<void>) => async (seat: Seat) => { if (seat.task === "T1" && seat.nth === 1) { await work(seat); await finish(seat, "Done.") } else await GOOD.coder(seat) }

  test("with a key in it is refused without repeating the key anywhere", async () => {
    w = await world({ cast: { coder: first(async seat => {
      const [path, content] = rightCode(seat.spec_!)
      await seat.call("write", { path, content: `${content}token = ${KEY}\n` })
      await seat.call("say", { to: ["orchestrator-1"], about: "The greeting", text: `I use ${KEY} for now.`, answer: false })
      await seat.call("search", { text: KEY })
      await seat.call("read", { path: `src/${KEY}` })
    }) } })
    expect(await w.ended(await w.goal())).toBe("done")
    const [refused] = attempts("coder")
    expect(refused).toMatchObject({ outcome: "refused", reason: "scope", detail: expect.stringContaining('"src/greet.txt" gets what looks like a secret (github-token)') })
    const { read } = w.engine, kept = JSON.stringify([read.messagesOn("T1"), read.attempts(0), read.events(0, 5000), read.attempts(0).map(attempt => [read.handoff(attempt.id), read.toolCalls(attempt.id)])])
    expect(kept).not.toContain(KEY)
    expect(kept).toContain("[secret removed: github-token]")
    for (const seat of w.seats) expect(seat.spec.brief).not.toContain(KEY)
  }, 25_000)

  test("that nobody could read is refused, whether it was written with a tool or behind the tools' back", async () => {
    let root = "", answer = { ok: true, text: "" }
    w = await world({ onExec: (_command, _lease, at) => { root = at }, profile: "limits: { slots: 1 }", cast: { coder: first(async seat => {
      const [path, content] = rightCode(seat.spec_!)
      answer = await seat.call("write", { path, content: `${content}\0` })
      await seat.call("write", { path, content })
      writeFileSync(join(root, path), `${content}\0`)
    }) } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(answer).toMatchObject({ ok: false, text: expect.stringContaining("zero byte") })
    expect(attempts("coder")[0]).toMatchObject({ outcome: "refused", reason: "scope", detail: expect.stringContaining("nobody can review it") })
  }, 25_000)
})

describe("time", () => {
  test("is not spent on seeing again that the branch is fine", async () => {
    let runs = 0
    w = await world({ profile: "limits: { slots: 1 }", onExec: command => { if (command[0] === "check" && command[1] === "test") runs++ } })
    expect(await w.ended(await w.goal())).toBe("done")
    // T1: with its tests and without them, the coder's own run and the machine's. T2: the same, but the branch without its tests is what T1 passed on.
    expect(runs).toBe(7)
  }, 25_000)

  test("is not spent on a third try of the model that failed twice in the same way", async () => {
    w = await world({ cast: { coder: async seat => {
      if (seat.task !== "T1" || seat.model !== "small") return GOOD.coder(seat)
      await seat.call("write", { path: "src/greet.txt", content: "hello = Hi\n" })
      await finish(seat, "Done.")
    } } })
    expect(await w.ended(await w.goal())).toBe("done")
    expect(attempts("coder").map(attempt => [attempt.pick.model, attempt.outcome])).toEqual([["small", "refused"], ["small", "refused"], ["medium", "accepted"]])
  }, 25_000)
})
