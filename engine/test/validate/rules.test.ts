import { describe, expect, test } from "bun:test"
import type { Assertion, EvidenceKind } from "../../src/computer/contract.ts"
import { type Case, casesFault, type Claim, currentCodes, decide, type History, missingCaptures } from "../../src/validate/rules.ts"
import type { TesterEnd } from "../../src/validate/tester.ts"
import { web } from "./support.ts"

const kept = (kind: EvidenceKind, turn: number, sound = true) => ({ evidence: { id: `E${turn}`, kind, assertion: "VAL-TEST-001", file: "f", sha256: "", bytes: 1, at: 0, note: "" }, turn, sound, code: `c${turn}` })
const history = (items: History["kept"], lastAction = 3): History => ({ kept: items, lastAction, tried: lastAction > 0, acted: lastAction > 0, uses: [], refusals: [], stuck: null })
const pass: Claim = { result: "pass", observed: "It was there." }
const fail: Claim = { result: "fail", observed: "It was gone." }
const final: TesterEnd = { why: "final", detail: "" }
const both: Assertion = web({ requires: ["screenshot", "video"] })
const enough = history([kept("screenshot", 4), kept("video", 5)])

const result = (claim: Claim | null, seen = enough, end = final, broken: string | null = null) => decide(both, claim, seen, end, broken, null).result

describe("what counts as proof", () => {
  test("a pass with everything that was agreed is a pass", () => {
    expect(result(pass)).toBe("pass")
  })
  test("a picture from before the last action is not proof", () => {
    expect(result(pass, history([kept("screenshot", 2), kept("video", 5)]))).toBe("unproven")
    expect(missingCaptures(both, "pass", history([kept("screenshot", 2)]))).toEqual(["screenshot"])
  })
  test("each agreed kind is needed", () => {
    expect(result(pass, history([kept("screenshot", 4)]))).toBe("unproven")
    expect(result(pass, history([kept("video", 5)]))).toBe("unproven")
  })
  test("no verdict and no action are unproven", () => {
    expect(result(null)).toBe("unproven")
    expect(result(pass, history([kept("screenshot", 1), kept("video", 2)], 0))).toBe("unproven")
  })
  test.each(["limit", "crash", "unavailable"] as const)("a tester that ends with %s never gives a pass", (why) => {
    expect(result(pass, enough, { ...final, why, detail: "x" })).toBe("unproven")
  })
  test("a product that broke down never gives a pass, but can fail", () => {
    expect(result(pass, enough, final, "It stopped.")).toBe("unproven")
    expect(result(fail, enough, final, "It stopped.")).toBe("fail")
  })
  test("a request that got no answer can prove a fail, never a pass", () => {
    const http = web({ surface: "http", requires: ["http"] })
    const silent = history([kept("http", 3, false)])
    expect(decide(http, pass, silent, final, null, null).result).toBe("unproven")
    expect(decide(http, fail, silent, final, null, null).result).toBe("fail")
  })
  test("recordings alone prove nothing: somebody has to have looked", () => {
    const recorded = web({ requires: ["network", "log"] })
    const seen = history([kept("network", 5), kept("log", 5)])
    expect(missingCaptures(recorded, "pass", seen)).toEqual(["screenshot"])
    expect(decide(recorded, pass, seen, final, null, null).result).toBe("unproven")
  })
  test("only codes of proof from after the last action count", () => {
    const seen = history([kept("screenshot", 2), kept("screenshot", 4), kept("http", 5, false)])
    expect(currentCodes("pass", seen)).toEqual(["c4"])
    expect(currentCodes("fail", seen)).toEqual(["c4", "c5"])
  })
  test("a product that stopped responding can fail without a picture, until it is used again", () => {
    const hung: History = { ...history([]), acted: false, stuck: { turn: 3, code: "s" } }
    expect(decide(both, fail, hung, final, "It hangs.", null).result).toBe("fail")
    expect(currentCodes("fail", hung)).toEqual(["s"])
    expect(decide(both, pass, hung, final, null, null).result).toBe("unproven")
    expect(decide(both, fail, { ...hung, lastAction: 4 }, final, null, null).result).toBe("unproven")
  })
  test("a verdict that is turned down still says what the tester saw", () => {
    expect(decide(both, pass, history([]), final, null, null).observed).toContain("It was there.")
  })

  const uses = (...turns: number[]) => turns.map((turn) => ({ turn, opens: false }))
  const cases = (...proofs: string[]): Case[] => proofs.map((proof) => ({ did: "I tried it.", saw: "It was right.", proof }))
  test("one case is not enough for a pass, whatever it is called", () => {
    const seen = { ...history([kept("screenshot", 2), kept("screenshot", 4)], 3), uses: uses(1, 3) }
    expect(casesFault("web", cases("c2", "c4"), seen)).toBeNull()
    for (const few of [[], cases("c4")]) expect(casesFault("web", few, seen)).toContain("at least 2 cases")
    expect(casesFault("web", cases("c4", "c4"), seen)).toContain("one and the same moment")
  })
  test("each case has proof of its own kind, that was sound", () => {
    const seen = { ...history([kept("screenshot", 2), kept("trace", 4), kept("screenshot", 5, false), kept("screenshot", 7)], 6), uses: uses(1, 6) }
    for (const code of ["c4", "c5", "other"]) expect(casesFault("web", cases("c2", code), seen)).toBe("Case 2 has no proof: its code belongs to no screenshot of this check.")
    expect(casesFault("web", cases("c2", " c7 "), seen)).toBeNull()
  })
  test("two pictures of one case are one case, and so is the same page opened again", () => {
    const pictures = [kept("screenshot", 2), kept("screenshot", 3), kept("screenshot", 5)]
    const opened = { turn: 4, opens: true }
    expect(casesFault("web", cases("c2", "c3"), { ...history(pictures, 1), uses: uses(1) })).toContain("one and the same moment")
    expect(casesFault("web", cases("c3", "c5"), { ...history(pictures, 4), uses: [...uses(1), opened] })).toContain("one and the same moment")
    // When there is nothing to do but look, looking again is all there is.
    expect(casesFault("web", cases("c3", "c5"), { ...history(pictures, 4), uses: [{ turn: 1, opens: true }, opened] })).toBeNull()
  })
  test("nobody saw words that the picture lacks, whatever they say", () => {
    const seen = { ...history([kept("screenshot", 2), { ...kept("screenshot", 4), lacks: ["Milk (done)", "Press Tab to get to the list"] }], 3), uses: uses(1, 3) }
    const saying = (saw: string) => casesFault("web", [...cases("c2"), { did: "I chose Done.", saw, proof: "c4" }], seen)
    for (const saw of ["Only Milk and Eggs were left.", "\"milk\" was there, crossed out", "MILK"]) expect(saying(saw)).toMatch(/^Case 2 says that you saw words/)
    for (const saw of ["Two rows without a name.", "The list was as it should be.", "Milkshake"]) expect(saying(saw)).toBeNull()
    // The other picture does show it.
    expect(casesFault("web", [{ did: "x", saw: "Milk was there.", proof: "c2" }, { did: "x", saw: "Eggs", proof: "c4" }], seen)).toBeNull()
  })
  test("every request and every command is an action with proof of its own", () => {
    for (const [surface, kind] of [["http", "http"], ["cli", "command"]] as const) expect(casesFault(surface, cases("c1", "c2"), { ...history([kept(kind, 1), kept(kind, 2)], 2), uses: uses(1, 2) })).toBeNull()
    const files = history([kept("command", 1), { ...kept("command", 2), aside: true }, kept("command", 3), { ...kept("command", 4), aside: true }], 3)
    expect(casesFault("cli", cases("c2", "c4"), { ...files, uses: uses(1, 3) })).toBeNull()
    expect(casesFault("cli", cases("c1", "c2"), { ...files, uses: uses(1, 3) })).toContain("one and the same moment")
  })

  const blind = "It answered NONE."
  test("a tester that cannot see pictures never passes what was to be proven with one", () => {
    for (const requires of [["screenshot"], ["video"], ["network", "screenshot"]] as EvidenceKind[][]) {
      const seen = history(requires.map((kind) => kept(kind, 5)).concat(kept("screenshot", 4)))
      for (const claim of [pass, { ...pass, result: "unproven" } as Claim]) {
        const { result, observed } = decide(web({ requires }), claim, seen, final, null, blind)
        expect(result).toBe("unproven")
        expect(observed).toContain("cannot see pictures. It answered NONE.")
        expect(observed).toContain("It was there.")
      }
    }
  })
  test("but its fail counts, and so does what text, requests and commands prove", () => {
    expect(decide(both, fail, enough, final, null, blind).result).toBe("fail")
    expect(decide(web({ requires: ["network"] }), pass, history([kept("screenshot", 4), kept("network", 5)]), final, null, blind).result).toBe("pass")
    expect(decide(web({ surface: "http", requires: ["http"] }), pass, history([kept("http", 3)]), final, null, blind).result).toBe("pass")
    expect(decide(web({ surface: "cli", requires: ["command"] }), pass, history([kept("command", 3)]), final, null, blind).result).toBe("pass")
  })
})
