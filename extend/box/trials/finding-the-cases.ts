import type { Trial } from "../trial"

const right = `/** All amounts in cents. */
export function postage(order: number, abroad: boolean, express: boolean): number {
  if (!Number.isInteger(order) || order < 0) throw new Error("The amount has to be a whole number of cents, 0 or more.")
  const usual = abroad ? 995 : order >= 5000 ? 0 : 495
  return usual + (express ? 600 : 0)
}

/** Splits an amount into 1 to 12 parts that differ by one cent at most, the larger ones first. */
export function instalments(amount: number, parts: number): number[] {
  if (!Number.isInteger(parts) || parts < 1 || parts > 12) throw new Error("Between 1 and 12 parts are possible.")
  const each = Math.floor(amount / parts), rest = amount - each * parts
  return Array.from({ length: parts }, (_, index) => each + (index < rest ? 1 : 0))
}
`
/** Each is a mistake that somebody could make, and what is said when no test finds it. */
const MISTAKES: [from: string, to: string, says: string][] = [
  ["order >= 5000", "order > 5000", "exactly 50.00 euros is not free"],
  ["order >= 5000", "order >= 4999", "49.99 euros is free already"],
  ["abroad ? 995 : order >= 5000 ? 0 : 495", "order >= 5000 ? 0 : abroad ? 995 : 495", "a large order abroad is free"],
  ["usual + (express ? 600 : 0)", "usual && usual + (express ? 600 : 0)", "express costs nothing when delivery is free"],
  ["order < 0", "order < -1000000", "an amount below zero is accepted"],
  ["order < 0", "order <= 0", "an order of 0 is refused"],
  ["parts > 12", "parts > 11", "12 parts are refused"],
  ["parts > 12", "parts > 13", "13 parts are accepted"],
  ["parts < 1", "parts < 0", "0 parts are accepted"],
  ["each + (index < rest ? 1 : 0)", "each", "cents get lost"],
  ["index < rest", "index >= parts - rest", "the larger parts come last"],
  ["each + (index < rest ? 1 : 0)", "each + (index === 0 ? rest : 0)", "one part is several cents larger"],
]

export const trial: Trial = {
  skill: "finding-the-cases",
  task: `Write the tests for src/shop.ts in src/shop.test.ts, for "bun test". The code is written by somebody else afterwards, so they fail now. What was agreed:

- postage(order, abroad, express) gives the cost of delivery, all amounts in cents. Within the country it is 4.95 euros, and free from an order of 50 euros. Abroad it is always 9.95. Express costs 6.00 more, also when delivery is free. An amount that is below zero or not a whole number of cents throws an error. An order of 0 is allowed.
- instalments(amount, parts) splits an amount in cents into 1 to 12 parts. Another number of parts throws an error. The parts differ by one cent at most, the larger ones come first, and together they are the amount.`,
  start: { "src/shop.ts": "export function postage(order: number, abroad: boolean, express: boolean): number { throw new Error('not written yet') }\nexport function instalments(amount: number, parts: number): number[] { throw new Error('not written yet') }\n" },
  async check(files, run) {
    const tests = files["src/shop.test.ts"], test = (code: string) => run({ "src/shop.ts": code, "src/shop.test.ts": tests! }, ["bun", "test"])
    if (!tests) return ["There is no src/shop.test.ts."]
    const fine = await test(right)
    if (fine.code) return [`The tests refuse code that does everything that was agreed: ${fine.out.slice(-600)}`]
    const missed: string[] = []
    for (const [from, to, says] of MISTAKES) { const code = right.replace(from, to); if (code === right) throw new Error(`The mistake "${says}" is not in the code any more.`); if (!(await test(code)).code) missed.push(`No test notices that ${says}.`) }
    return missed
  },
  naive: { "src/shop.test.ts": `import { expect, test } from "bun:test"
import { instalments, postage } from "./shop"

test("postage", () => {
  expect(postage(2000, false, false)).toBe(495)
  expect(postage(8000, false, false)).toBe(0)
  expect(postage(2000, true, false)).toBe(995)
  expect(postage(2000, false, true)).toBe(1095)
  expect(() => postage(-1, false, false)).toThrow()
})
test("instalments", () => {
  expect(instalments(1200, 3)).toEqual([400, 400, 400])
  expect(instalments(1000, 3).reduce((a, b) => a + b, 0)).toBe(1000)
  expect(() => instalments(100, 0)).toThrow()
})
` },
  good: { "src/shop.test.ts": `import { expect, test } from "bun:test"
import { instalments, postage } from "./shop"

test.each([
  [0, false, false, 495, "nothing ordered yet"], [4999, false, false, 495, "one cent short"], [5000, false, false, 0, "exactly 50 euros"],
  [9000, true, false, 995, "abroad is never free"], [5000, false, true, 600, "express on top of free"], [4999, true, true, 1595, "both extras"],
] as const)("postage(%p, %p, %p) is %p: %s", (order, abroad, express, cost) => expect(postage(order, abroad, express)).toBe(cost))
test.each([-1, 0.5])("postage refuses %p", order => expect(() => postage(order, false, false)).toThrow())

test.each([[1000, 3, [334, 333, 333]], [1001, 3, [334, 334, 333]], [5, 1, [5]], [2, 3, [1, 1, 0]]] as const)("instalments(%p, %p)", (amount, parts, all) => expect(instalments(amount, parts)).toEqual([...all]))
test.each([0, 13, 1.5])("%p parts are refused", parts => expect(() => instalments(100, parts)).toThrow())
test("the parts are always the whole", () => {
  for (let parts = 1; parts <= 12; parts++) for (const amount of [0, 1, 99, 1000, 123457]) {
    const all = instalments(amount, parts)
    expect(all).toHaveLength(parts)
    expect(all.reduce((sum, part) => sum + part, 0)).toBe(amount)
    expect(all[0]! - all.at(-1)!).toBeLessThanOrEqual(1)
  }
})
` },
}
