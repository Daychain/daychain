// Not proven is not wrong, and every point says when it was really seen.

import { expect, test } from "bun:test"
import type { ValidationRun } from "../../engine/src/contract"
import { alsoIn, countsOf, countsSay, goalSays, runSays, shownIn, untriedOf } from "../src/ports/proven"

const T0 = 1_798_000_000_000, FIRST = "run-20261227112100-aaaaaa", LAST = "run-20261227113300-bbbbbb"
type Verdict = ValidationRun["verdicts"][number]
const pass = (assertion: string, evidence: string[]): Verdict => ({ assertion, result: "pass", observed: `${assertion} was there.`, evidence })
const run = (id: string, at: number, verdicts: Verdict[], more: Partial<ValidationRun> = {}): ValidationRun => ({ id, startedAt: at, endedAt: at + 60_000, verdicts, discovered: [], evidence: verdicts.flatMap(({ assertion, evidence }) => evidence.map(file => ({ id: file, assertion, at: file.includes(".") ? T0 + 1_000 : at + 1_000 }))), ...more }) as unknown as ValidationRun
/** As a tester wrote it before the engine kept a reason apart. */
const PHONE: Verdict = { assertion: "VAL-MOBILE-001", result: "unproven", observed: "The confirmation was visible. The available browser viewport was 1000 × 700, with no control to set it to 390 CSS pixels in portrait.", evidence: ["cccccccc"] }
const first = run(FIRST, T0, [pass("VAL-A-001", ["aaaaaaaa"]), pass("VAL-A-002", ["bbbbbbbb"]), { ...PHONE, observed: "Nothing yet." }])
const last = run(LAST, T0 + 600_000, [pass("VAL-A-001", [`${FIRST}.aaaaaaaa`]), pass("VAL-A-002", [`${FIRST}.bbbbbbbb`]), PHONE])

test("a point that was taken over has the time and the run in which it was seen", () => {
  const shown = shownIn([first, last], 1)
  expect(shown.get("VAL-A-001")).toMatchObject({ stands: "proven", by: "product", at: T0 + 1_000, run: FIRST, fresh: false })
  expect(shown.get("VAL-MOBILE-001")).toMatchObject({ run: LAST, fresh: true, at: T0 + 601_000 })
  expect(runSays(shown)).toBe("One point was tried again, and the others were taken over from before. 2 of 3 points are proven and one could not be tried.")
  expect(runSays(shownIn([first, last], 0))).toBe("2 of 3 points are proven and one is not shown yet.")
})
test("a point without a file is known by its words", () => {
  const words: Verdict = { assertion: "VAL-B-001", result: "pass", observed: "The project's tests show it.", evidence: [], by: "tests" }
  expect(shownIn([run(FIRST, T0, [words]), run(LAST, T0 + 600_000, [words])], 1).get("VAL-B-001")).toMatchObject({ by: "tests", run: FIRST, at: T0 + 60_000, fresh: false })
})
test("what nobody could try is no fault: it has a reason and says what helps", () => {
  const shown = shownIn([first, last], 1)
  expect(shown.get("VAL-MOBILE-001")).toMatchObject({ stands: "not-tried", why: "It needs a screen of another size than the one it was tried on.", next: "Open the product on a phone, or in a narrow window, and look yourself." })
  expect(goalSays("done_with_exceptions", countsOf(shown))).toBe("Finished. 2 of 3 points are proven and one could not be tried.")
  // The engine says it itself by now, and its own reason counts.
  const told = shownIn([run(LAST, T0, [{ ...PHONE, observed: "", cannot: "It needs a measurement of speed, memory or load.", lack: "measure" }, { ...PHONE, assertion: "VAL-FAST-002", observed: "", cannot: "It needs a measurement of speed, memory or load.", lack: "measure" }])], 0)
  expect(untriedOf(told)).toEqual([{ why: "It needs a measurement of speed, memory or load.", next: "Look at it yourself, and say whether it is right.", points: ["VAL-MOBILE-001", "VAL-FAST-002"] }])
})
test("the counts read as a sentence", () => {
  const say = (proven: number, wrong: number, notTried: number, notSeen = 0): string => countsSay({ all: proven + wrong + notTried + notSeen, proven, wrong, notTried, notSeen })
  expect(say(15, 0, 0)).toBe("All 15 points are proven.")
  expect(say(12, 1, 2)).toBe("12 of 15 points are proven, one is not right and two could not be tried.")
  expect(say(0, 0, 16)).toBe("Of 16 points, 16 could not be tried.")
  expect(say(1, 0, 0)).toBe("Its one point is proven.")
})
test("an answer that a point asked for is nothing that was met on the way", () => {
  const points = [{ id: "VAL-A-001", title: "Require a name", behaviour: "Without a name the booking is refused." }] as never
  const met = alsoIn(run(LAST, T0, [], { discovered: ["Seen while VAL-A-001 was checked: The product answered 400 to POST /booking", "Seen while VAL-A-002 was checked: The product answered 405 to GET /booking", "Seen while VAL-A-003 was checked: The product answered 405 to GET /booking"] }), points)
  expect(met).toHaveLength(1)
  expect(met[0]).toMatchObject({ where: "/booking", points: ["VAL-A-002", "VAL-A-003"] })
})
