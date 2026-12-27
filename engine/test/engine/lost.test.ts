// A test that was there before this work and is in its way.

import { afterEach, expect, test } from "bun:test"
import { finish, FACTS, GOOD, taskDraft, world, type World } from "./support"

let w: World
afterEach(() => w?.close())

test("a test that is taken away without a reason comes back, and nobody who writes code is asked for that", async () => {
  const asked: string[] = []
  w = await world({
    before: (_, at) => { at.git("checkout", "-q", "agents"); at.commit("An old test", { "test/old.test": "expect src/base.txt name = Greeter\n" }); at.git("checkout", "-q", "main") },
    cast: {
      plan: () => ({ tasks: [taskDraft("greet", { testPaths: ["test/greet.test", "test/old.test"] }), taskDraft("bye")] }),
      async tester(seat) {
        if (!seat.spec_!.testPaths.includes("test/old.test")) return GOOD.tester(seat)
        asked.push(seat.spec.brief)
        await seat.call("write", { path: "test/greet.test", content: seat.spec_!.fulfils.map(id => { const [file, key, value] = FACTS[id]!; return `expect ${file} ${key} = ${value}\n` }).join("") })
        await seat.call("write", { path: "test/old.test", content: seat.nth === 1 ? "" : "expect src/base.txt name = Greeter\n" })
        await finish(seat, "The tests are written.")
      },
      signer: seat => (seat.spec.brief.includes("- test/old.test is empty now")
        ? { verdict: "refuse", why: "An old test went without a reason.", earlier: [], findings: [{ severity: "major", where: "test/old.test", what: "The test of the program's own name is gone.", example: "Change the name in src/base.txt: nothing notices it any more.", assertion: null }] }
        : { verdict: "accept", why: "Nothing is lost.", earlier: [], findings: [] }),
    },
  })
  const goal = await w.goal()
  expect(await w.ended(goal)).toBe("done")
  expect(asked).toHaveLength(2)
  expect(asked[1]).toContain("The test of the program's own name is gone.")
  expect(w.file("test/old.test")).toBe("expect src/base.txt name = Greeter")
  expect(w.engine.read.goal(goal)!.reason).not.toContain("Tests that were there")
})
