// The finished parts of a goal are read together before anybody uses the product.

import { afterEach, expect, test } from "bun:test"
import { contentOf, finish, GOOD, type Seat, world, type World } from "./support"

let w: World
afterEach(() => w.close())

const apart = { severity: "major", where: "src/bye.txt:3", what: "The greeting is formal and the goodbye is casual.", example: "Say hello and then goodbye to Ana: the tone changes from formal to casual. Both should be formal.", assertion: null }
const refuse = (seat: Seat) => {
  const [known] = /F-?\d+/.exec(seat.spec.brief.split("# Open findings")[1] ?? "") ?? []
  return { verdict: "refuse", why: "Two parts follow different rules.", earlier: known ? [{ id: known, state: "open", why: "It is still like that." }] : [], findings: known ? [] : [apart] }
}
/** Every part passes its own review. Only side by side can anybody see that the tone differs. */
const cast = {
  async tester(seat: Seat) {
    if (seat.spec_!.kind !== "fix") return GOOD.tester(seat)
    await seat.call("write", { path: seat.spec_!.testPaths[0], content: "expect src/bye.txt tone = formal\n" })
    await finish(seat, "I wrote down the tone.")
  },
  async coder(seat: Seat) {
    const [path] = seat.spec_!.paths
    await seat.call("write", { path, content: `${contentOf(path!)}tone = ${path === "src/bye.txt" && seat.spec_!.kind !== "fix" ? "casual" : "formal"}\n` })
    await finish(seat, "I wrote it.")
  },
}

test("what is wrong between two parts is repaired before anybody uses the product", async () => {
  const used: string[] = [], prompts: string[] = []
  w = await world({ watchUser: order => { used.push(order.revision) }, cast: { ...cast, whole(seat) {
    prompts.push(seat.spec.brief)
    if (prompts.length === 1) return refuse(seat)
    return { verdict: "accept", why: "Both are formal now.", earlier: [{ id: /F-?\d+/.exec(seat.spec.brief.split("# Open findings")[1]!)![0], state: "fixed", why: "The goodbye is formal." }], findings: [] }
  } } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(w.engine.read.task("T3")).toMatchObject({ status: "done", spec: { kind: "fix", fixOf: "T2", paths: ["src/bye.txt"] } })
  expect(w.engine.read.task("T3")!.spec.goal).toContain(apart.what)
  expect(w.file("src/bye.txt")).toContain("tone = formal")
  // It sees every change and what the authors left, and the product is used once, with the repair in it.
  expect(prompts).toHaveLength(2)
  for (const part of ["src/greet.txt", "src/bye.txt", "I wrote it."]) expect(prompts[0]).toContain(part)
  expect(used).toEqual([w.engine.read.task("T3")!.commit!])
  expect(w.engine.read.findings("G1")).toMatchObject([{ task: null, state: "fixed", what: apart.what }])
}, 25_000)

test("after the last repair round the rest is named at the end and does not go round for ever", async () => {
  let read = 0
  w = await world({ profile: "limits: { slots: 1, fixRounds: 1 }", cast: { ...cast, whole(seat) { read++; return refuse(seat) } } })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done_with_exceptions")
  expect(read).toBe(2)
  expect(w.engine.read.goal(goal)!.reason).toContain(`Still wrong in src/bye.txt:3: ${apart.what}`)
  expect(w.engine.read.validations(goal)).toHaveLength(1)
}, 25_000)

test("a reviewer that gives no usable answer does not keep the product from being tried", async () => {
  w = await world({ cast: { whole: () => "I have no opinion." } })
  expect(await w.ended(await w.goal())).toBe("done")
  expect(w.engine.read.messages(0).filter(message => message.from === "system" && message.body.includes("was not read as a whole"))).toHaveLength(1)
}, 25_000)
