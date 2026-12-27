// What a person reads and writes on this page, without a page: the steps, names, sentences of the factory, and files.

import { describe, expect, it } from "vitest"
import { operation, type Name } from "../../../api/operations"
import { headOf, type Version } from "./history"
import { exactTime } from "../format"
import { toldOf } from "./Differs"
import { writtenOf, wrongIn } from "./Names"
import { isWide, lengthOf, noteOf, ruleOf } from "./notes"
import { apart, bodyOf, voicesOf } from "./read"
import { asKept } from "./RequestForm"
import { asRead } from "./Requests"
import { SOON } from "./samples"
import { rewritten } from "./WriteSkill"
import { fileName, firstSentence, plain, sayNames, seatOf, sentences, STAGES, stageName, stagesOf, STEPS } from "./way"
import { inOrder, missedOf, saysOf, useOf, type Wish } from "./wishes"

describe("the steps", () => {
  it("name only stages that there are, and each of them once", () => {
    const all = STEPS.flatMap(({ stages }) => stages)
    expect(all.filter((stage) => !Object.hasOwn(STAGES, stage))).toEqual([])
    expect(new Set(all).size).toBe(all.length)
  })
  it("a stage that somebody added stands at the end, with the name it has in the file", () => {
    expect(stagesOf(["translate_texts", "review", "build", "build"])).toEqual(["build", "review", "translate_texts"])
    expect([stageName("translate_texts"), seatOf("translate_texts"), stageName("toString")]).toEqual(["Translate texts", null, "ToString"])
  })
})

it("the calls that no factory has yet are asked for as the catalogue says", () => {
  for (const [name, row] of Object.entries(SOON)) {
    const it = operation(name as Name)
    const reads = it.effect === "reads"
    const role = it.role === (reads ? "viewer" : "member") ? "" : ` ${it.role}`
    expect(row, name).toBe(`${reads ? "get" : it.repeat === "safe" ? "safe" : "once"} ${it.http!.path.replace("/projects/{project}", "~")}${role}`)
  }
})

describe("words", () => {
  it("names of files, both ways", () => {
    expect(plain("@daychain/failing-test-first")).toBe("Failing test first")
    expect(fileName("Mails für Kunden!")).toBe("mails-fur-kunden")
    expect(fileName("植物")).toBe("")
  })
  it("sentences behind each other, also when somebody forgot the full stop", () => {
    expect(sentences("Use it for mails", null, "", false, "Written here.", "Is it?")).toBe("Use it for mails. Written here. Is it?")
    expect(sentences("In use", "It helped.")).toBe("In use. It helped")
    expect(firstSentence("How we write 2.5 mails. Use it when you write.")).toBe("How we write 2.5 mails.")
    expect(sayNames(["Mara", "Timo", "Iris", "Noor", "Finn"])).toBe("Mara, Timo and 3 others")
  })
  it("of the factory: what is for programs goes into the fold", () => {
    const { open, names } = toldOf(['Makes the skill "short-mails".', "Names (coder):", '  adds "Tom"', 'Gives it to @daychain/coder, with the setting skills/a/roles.', 'Key: "a/b".', 'Text: "--- name: x"', 'Replaces: "decision-1".'])
    expect(open).toEqual([{ says: "Makes the skill “Short mails”.", more: [] }, { says: "Names (coder):", more: ['adds "Tom"'] }, { says: "Gives it to Coder.", more: [] }])
    expect(names).toHaveLength(3)
  })
  it("tells the time as the clock here does, and quotes a request as it is called", () => {
    const { open } = toldOf(["Goes back to the files of 2026-12-27 13:59 (UTC).", 'Saves the request "Weekly report".'])
    expect(open.map(({ says }) => says)).toEqual([`Goes back to how it was on ${exactTime(Date.UTC(2026, 11, 27, 13, 59))}.`, "Saves the request “Weekly report”."])
  })
  it("says who among the judges hears something new, and has the lines of it in the fold", () => {
    const { open, names } = toldOf(["What those who judge the work are told:", '  tester, user_tester: adds skills, plant-names, body: "# Plant names"', '  tester, user_tester: adds skills, plant-names, body: "- One size."', "  One sentence is enough to make a judge look away."])
    expect(open).toEqual([{ says: "What those who judge the work are told changes, for the tester and user tester.", more: ["One sentence is enough to make a judge look away."] }])
    expect(names).toHaveLength(2)
  })
  it("a version says what it did, and not that it counts", () => {
    const version = { says: ["Agents that start from then on go by it.", "Names (coder): A becomes B.", '  adds "B"', "Makes the skill X."] } as Version
    expect(headOf(version)).toEqual({ title: "Names (coder): A becomes B.", more: 1 })
    expect(headOf({ says: [] } as unknown as Version).title).toBe("Something was changed")
  })
})

describe("a rule", () => {
  it("is its own text, so that two short ones are never taken for the same", () => expect(noteOf(" Write shorter mails ")).toEqual({ title: "Write shorter mails", body: "Write shorter mails" }))
  it("keeps all its words when it is long, and says that only a part goes along", () => {
    const long = `Always show prices with tax ${"and say so ".repeat(16)}`.trim()
    const { title, body } = noteOf(long)
    expect(title.length).toBeLessThanOrEqual(100)
    expect(ruleOf({ title, body })).toBe(long)
    expect(lengthOf(long)).toMatch(/Only the first 160 letters/)
    expect(lengthOf("Short")).toBeUndefined()
  })
  it("holds everywhere or for a place", () => expect([["**"], ["**/*"], ["src/mail/**"]].map((scope) => isWide({ scope }))).toEqual([true, true, false]))
})

describe("what somebody is told", () => {
  const FILE = "---\nextends: daychain/coder\n---\nWrite short comments.\n"
  it("is Daychain's text and what was added here", () => {
    expect(apart("You write code.\n\nWrite short comments.", FILE)).toEqual({ theirs: "You write code.", yours: "Write short comments." })
    expect(apart("You write code.", null)).toEqual({ theirs: "You write code.", yours: "" })
    expect(apart("Write short comments.", FILE)).toEqual({ theirs: "", yours: "Write short comments." })
  })
  it("a changed skill keeps what stood at its top", () => {
    const file = "---\nname: short-mails\ndescription: >\n  Old words\n  over two lines\nallowed: [Read]\n---\n# Old\n"
    const text = rewritten(file, 'New: "words"', "# New\n")
    expect(text).toBe('---\nname: short-mails\nallowed: [Read]\ndescription: "New: \\"words\\""\n---\n# New\n')
    expect(bodyOf(text)).toBe("# New")
  })
})

describe("names and voices", () => {
  const voices = { Mara: { is: "Quick.", sounds: ["Yep."] }, others: { is: "Clean.", sounds: ["Done."] } }
  it("a voice goes along with a name that was changed, with what it sounds like", () =>
    expect(writtenOf([{ was: "Mara", name: " Tom ", is: "Quick." }, { was: null, name: "", is: "Nobody" }], voices, "Clean.")).toEqual({ names: ["Tom"], voices: { Tom: { is: "Quick.", sounds: ["Yep."] }, others: voices.others } }))
  it("other words for a voice have none of its old lines", () => expect(writtenOf([{ was: "Mara", name: "Mara", is: "Slow." }], voices).voices).toEqual({ Mara: { is: "Slow.", sounds: [] } }))
  it.each([[["Mara", "mara"], /twice/], [["Hal"], /Somebody else/], [["Others"], /no name/], [["", " "], /At least one/], [["Zoe"], null]])("%j", (names, wrong) => {
    const said = wrongIn(names.map((name) => ({ was: null, name, is: "" })), ["Hal"])
    if (wrong) expect(said).toMatch(wrong)
    else expect(said).toBeNull()
  })
  it("a file that somebody wrote by hand can hold anything", () => expect(voicesOf({ A: { is: "x" }, B: "loud", C: { is: 3 } })).toEqual({ A: { is: "x", sounds: [] } }))
})

it("blanks of a request are written as people write them", () => {
  expect(asKept("What was done for [The project] since [day] [!]")).toBe("What was done for {{the_project}} since {{day}} [!]")
  expect(asRead("Since {{ day }}")).toBe("Since [day]")
  expect(asKept(asRead("For {{name_of_guest}}"))).toBe("For {{name_of_guest}}")
  expect(asRead("For {{name_of_guest}}")).toBe("For [name of guest]")
})

describe("what the factory made for itself", () => {
  const wish = (state: Wish["state"], more: Partial<Wish> = {}): Wish => ({ id: state, title: state, times: 3, tasks: 2, state, made: null, ...more })
  it("what waits for somebody stands first, and what is over stands last", () => expect(inOrder(["put_aside", "in", "collecting", "waiting"].map((state) => wish(state as Wish["state"]))).map(({ id }) => id)).toEqual(["waiting", "collecting", "in", "put_aside"]))
  it("says where it is and why", () => {
    expect(saysOf(wish("collecting"))).toBe("Nothing is made yet. Missed 3 times, in 2 tasks")
    expect(saysOf(wish("put_aside", { made: { kind: "skill", says: [], trial: "same", needsYes: false, seen: "x" } }))).toBe("Put aside. It made no difference on finished tasks")
    expect(missedOf({ times: 0, tasks: 0 })).toBe("You asked for it")
  })
  it("says how much it is used, and never more than that", () => expect([useOf({ offered: 0, opened: 0, helped: 0 }), useOf({ offered: 2, opened: 0, helped: 0 }), useOf({ offered: 9, opened: 1, helped: 0 })]).toEqual(["Nobody was offered it yet", "Offered 2 times, opened never", "Offered 9 times, opened once, and never in work that went in"]))
})
