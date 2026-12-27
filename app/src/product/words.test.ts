import { describe, expect, it } from "vitest"
import { hostIn } from "./Addresses"
import { firstOf } from "./Alone"
import { faultsOf } from "./Faults"
import { releaseFor } from "./Going"
import { nameFor } from "./PlaceSetup"
import { isBroken } from "./bad"
import { withoutCommands } from "./said"
import { offerOf, releasesOf } from "./samples"
import { beforeIn, cardOf, copyState, losesData, memoryIn, memoryOf, moment, provenSays, settingsIn, settingsText, waitsIn } from "./words"
import { notesIn } from "./update"

const NOW = new Date(2026, 11, 27, 11, 0).getTime()
const all = releasesOf(NOW, ["G1", "G2", "G3"])
const [ready, live, before] = all as [(typeof all)[0], (typeof all)[0], (typeof all)[0]]

describe("a version", () => {
  it("says how much of it was seen, and never more", () => {
    expect(provenSays({ passed: 6, unproven: [] })).toBe("All six promises were seen working in exactly this version.")
    expect(provenSays({ passed: 1, unproven: [] })).toBe("The one promise was seen working in exactly this version.")
    expect(provenSays({ passed: 5, unproven: ["a"] })).toBe("Five of six promises were seen working in exactly this version.")
    expect(provenSays({ passed: 1, unproven: ["a", "b"] })).toBe("One of three promises was seen working in exactly this version.")
    expect(provenSays({ passed: 0, unproven: ["a"] })).toBe("Nobody could see any of the promises working.")
    expect(provenSays({ passed: 0, unproven: [] })).toBe("Nobody has tried this version yet.")
  })
  it("counts a change of data that nobody understands as one that loses", () => {
    expect([losesData({ data: "none" }), losesData({ data: "adds" }), losesData({ data: "breaks" }), losesData({ data: "unknown" })]).toEqual([false, false, true, true])
  })
  it("waits, or was there before, and never both", () => {
    expect(waitsIn(all, live).map(({ id }) => id)).toEqual(["15"])
    expect(beforeIn(all).map(({ id }) => id)).toEqual(["13", "12", "11"])
    // One that did not pass and is older than what is live helps nobody.
    expect(waitsIn([{ ...ready, id: "9", state: "not_ready" }], live)).toEqual([])
    expect(waitsIn([{ ...ready, id: "9", state: "not_ready" }], null)).toHaveLength(1)
  })
  it("is found by its number and by a goal in it, the one that waits first", () => {
    expect(releaseFor("14", all)).toBe(live)
    expect(releaseFor("G3", all)).toBe(before)
    expect(releaseFor("G1", [{ ...live, goals: ["G1"] }, ready])).toBe(ready)
    expect(releaseFor("G9", all)).toBeNull()
  })
})

describe("the card of the offer", () => {
  it("shows what the factory keeps in one list as one list, and guesses no risk out of it", () => {
    const card = cardOf(ready, offerOf(NOW))
    expect(card.wrong).toEqual([])
    expect(card.rest).toEqual(offerOf(NOW).lines)
    expect(card.goes).toEqual(["https://shop.garden.example"])
    expect(card.unproven).toEqual(["Search on a slow phone line"])
  })
  it("shows them apart as soon as the factory says them apart", () => {
    const card = cardOf(ready, { ...offerOf(NOW), risks: ["Old phones may show it wrong."], proven: ["Six promises."], data: "Something new is kept.", back: "One press." } as never)
    expect(card).toMatchObject({ wrong: ["Old phones may show it wrong."], proven: ["Six promises."], data: "Something new is kept.", back: "One press.", rest: [] })
  })
  it("takes no nonsense for words", () => expect(cardOf(ready, { ...offerOf(NOW), risks: [7, "", null, "Real"], data: 9 } as never)).toMatchObject({ wrong: ["Real"], data: "Something new is kept from now on. What is there stays as it is." }))
})

describe("a place", () => {
  it("is broken only when customers notice it", () => {
    expect(isBroken({ kind: "live", state: "down" })).toBe(true)
    expect(isBroken({ kind: "live", state: "slow" })).toBe(true)
    expect(isBroken({ kind: "trial", state: "down" })).toBe(false)
    expect(isBroken({ kind: "live", state: "stopped" })).toBe(false)
  })
  it("has sizes that a person writes", () => {
    expect([memoryIn("512 MB"), memoryIn("2 GB"), memoryIn("1,5 gb"), memoryIn("300"), memoryIn("much"), memoryIn("")]).toEqual([512, 2_048, 1_536, 300, null, null])
    expect([memoryOf(512), memoryOf(2_048), memoryOf(1_536)]).toEqual(["512 MB", "2 GB", "1.5 GB"])
  })
  it("has settings that come back as they were written", () => {
    const settings = { SHOP_NAME: "Garden = shop", EMPTY: "" }
    expect(settingsIn(settingsText(settings))).toEqual({ settings })
    expect(settingsIn("SHOP_NAME Garden")).toMatchObject({ wrong: expect.stringContaining("no name in front") })
    expect(settingsIn("\n")).toEqual({ settings: {} })
  })
  it("gets a name that is free", () => {
    expect([nameFor("live", []), nameFor("trial", ["trial"]), nameFor("trial", ["trial", "trial-2"])]).toEqual(["live", "trial-2", "trial-3"])
  })
  it("takes an address as somebody copies it, and nothing else", () => {
    expect([hostIn("https://Shop.Example.com/basket?x=1"), hostIn("shop.example.com"), hostIn("shop"), hostIn("javascript:alert(1)"), hostIn("127.0.0.1"), hostIn("a b.example.com")]).toEqual(["shop.example.com", "shop.example.com", null, null, null, null])
  })
  it("says for how long it may go back", () => expect([firstOf(30), firstOf(120), firstOf(90), firstOf(1_440)]).toEqual(["30 minutes", "2 hours", "90 minutes", "day"]))
})

describe("words of the service", () => {
  it("lose their commands and the names of operations", () => {
    expect(withoutCommands("Nobody gave this factory an address for newer versions, so it looks for none. An owner gives it one with: daychain factory:change-settings --updates-from <address>")).toBe("Nobody gave this factory an address for newer versions, so it looks for none.")
    expect(withoutCommands("An older version is not put over a newer one. To go back after an update, use updates.go_back.")).toBe("An older version is not put over a newer one.")
    expect(withoutCommands("There is no program in place for this factory, and no note says why. Nothing was cleaned up. Copy /var/x/h.keep to another place first, and then type: sudo daychain server:install")).toBe("There is no program in place for this factory, and no note says why. Nothing was cleaned up.")
    expect(withoutCommands("Fetches Daychain 0.5.0 from downloads.example.com (41 MB), and uses it only when it was signed by Daychain.")).toBe("Fetches Daychain 0.5.0 from downloads.example.com (41 MB), and uses it only when it was signed by Daychain.")
  })
  it("say the day with the time", () => {
    expect(moment(NOW - 3_600_000, NOW)).toMatch(/^today, 10:00/)
    expect(moment(NOW - 86_400_000, NOW)).toMatch(/^yesterday, 11:00/)
  })
  it("take the notes of a version apart, as text", () => expect(notesIn("## New\n- An answer says Saved\n* <b>Home</b> tells\n\n1. Third")).toEqual(["New", "An answer says Saved", "<b>Home</b> tells", "Third"]))
  it("call a copy that nobody opened no safe one", () => {
    expect(copyState({ checked: null }).mark).toBe("todo")
    expect(copyState({ checked: 5 }).mark).toBe("done")
    expect(copyState({ checked: 5, wrong: "The archive ends in the middle." }).mark).toBe("wrong")
  })
})

describe("faults of what is live", () => {
  it("are those that began there, each once", () => {
    const signal = (id: string, improvement: string, source: string, last: number) => ({ id, improvement, source, last, times: 2 })
    const faults = faultsOf([signal("s1", "im_1", "live", 5), signal("s2", "im_1", "live", 9), signal("s3", "im_2", "person", 9), signal("s4", "im_9", "live", 9)] as never, [{ id: "im_1" }, { id: "im_2" }] as never)
    expect(faults).toEqual([{ one: { id: "im_1" }, last: 9, times: 4 }])
  })
})
