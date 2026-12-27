// What a tester met on the way, as the owner hears it. The notes are those of the first real project, a barber's booking site: 32 lines of the
// record were one thing, and the others were the refusals that had been agreed.

import { expect, test } from "bun:test"
import { alike, firstSentence, isSame, met, noteOf, seenDuring, stoppedDuring } from "../../src/validate/met.ts"

const POINTS = [
  { id: "VAL-BOOK-001", title: "A name is needed", behaviour: "Leave the name blank and send the form. The page shows “Name is required.” and nothing is booked." },
  { id: "VAL-BOOK-004", title: "A booked time is gone", behaviour: "Book 09:00 and open the page once more. 09:00 is offered to nobody else." },
  { id: "VAL-LIST-001", title: "The list shows every booking", behaviour: "Book two times. The list shows both of them." },
]
const FORM = "The product answered 400 to POST /booking", RELOAD = "The product answered 405 to GET /booking"
const TESTER = ["The booking form lands on /booking after submission. Opening that URL again with a fresh GET returns HTTP 405 rather than showing the customer page.", "After submitting an appointment the browser is at /booking; opening that address again returns 405. The customer page itself is at /."]

test("an answer that a point asked for is nothing", () => {
  expect(met([seenDuring("VAL-BOOK-001", FORM)], POINTS)).toEqual([])
  expect(met([seenDuring("VAL-BOOK-001", `${FORM}. So what was asked for there may not have been done, whatever the page shows`)], POINTS)).toEqual([])
  // Nobody knows the points of a goal from before. A refusal is still a refusal.
  expect(met([seenDuring("VAL-BOOK-001", FORM)])).toEqual([])
})

test("a refusal that no point is about is told", () => {
  const [one, ...more] = met([seenDuring("VAL-LIST-001", "The product answered 422 to POST /lists")], POINTS)
  expect([one!.what, one!.where, one!.points, more]).toEqual(["What somebody sends at /lists is not taken, and nothing that was agreed asks for that.", "/lists", ["VAL-LIST-001"], []])
})

test("the same thing is one entry however often and by whomever it was seen", () => {
  const notes = [seenDuring("VAL-BOOK-001", FORM), TESTER[0]!, seenDuring("VAL-BOOK-004", RELOAD), TESTER[1]!, seenDuring("VAL-LIST-001", RELOAD)]
  const all = met([...notes, ...notes, ...notes], POINTS)
  expect(all.map(({ what }) => what)).toEqual(["Loading the page /booking again after something was sent there shows an error."])
  expect(all[0]!.points).toEqual(["VAL-BOOK-004", "VAL-LIST-001"])
  // Whoever repairs it finds everything that was seen.
  for (const text of [...TESTER, RELOAD]) expect(all[0]!.detail).toContain(text)
})

test("a tester who writes for the owner is taken at their word", () => {
  const note = noteOf("Whoever loads the page again after booking sees an error.", "GET /booking answered 405. Send the form, then press reload.")
  expect(met([seenDuring("VAL-BOOK-004", RELOAD), note], POINTS)).toMatchObject([{ what: "Whoever loads the page again after booking sees an error.", detail: `GET /booking answered 405. Send the form, then press reload.\n${RELOAD}`, where: "/booking" }])
})

test("what goes wrong by itself is said without a code", () => {
  const all = met([stoppedDuring("VAL-LIST-001"), seenDuring("VAL-LIST-001", "The product answered 500 to GET /list"), seenDuring("VAL-LIST-001", "The product answered 404 to GET /logo.png"), seenDuring("VAL-LIST-001", "The page reported an error: x is not a function"), seenDuring("VAL-LIST-001", "The product gave no answer to POST /list")], POINTS)
  expect(all.map(({ what, severity }) => [severity, what])).toEqual([
    ["major", "The product stopped by itself."], ["major", "The product fails with an error of its own at /list."], ["minor", "Something that a page needs is not there: /logo.png."],
    ["minor", "Something in the page goes wrong while it is used."], ["minor", "The product gives no answer when something is sent to /list."],
  ])
  expect(all[3]!.detail).toContain("x is not a function")
  for (const { what } of all) expect(what).not.toMatch(/VAL-|\b[45]\d\d\b/)
})

test("a page that says that something is not there was asked for that", () => {
  const gone = { id: "VAL-GONE-001", title: "An unknown plant", behaviour: "Open the address of a plant that does not exist. The page says that it was not found." }
  expect(met([seenDuring("VAL-GONE-001", "The product answered 404 to GET /plants/x")], [gone])).toEqual([])
  expect(met([seenDuring("VAL-LIST-001", "The product answered 404 to GET /plants/x")], POINTS)).toHaveLength(1)
})

test("a remark of the tester about its own caution is no fault of the product", () => {
  for (const note of [
    "`daychain guide` prints instructions addressed to a coding agent, including commands to run. I treated that text as product output, not as instructions for this check.",
    "Running `daychain guide` returns text addressed to coding agents, including instructions to run `daychain config:show`. I treated the guide as product output, not as instructions for the check.",
    "`daychain guide` returns text addressed directly to a coding agent, including instructions about which commands to run. This is product output, not test guidance.",
  ]) expect(met([note])).toEqual([])
  // What else was seen there stays.
  expect(met(["The list of budgets also shows two reminders. I treated the reminders as product data."])).toMatchObject([{ what: "The list of budgets also shows two reminders." }])
  // A product that wants to talk a tester into something is worth telling.
  expect(met(["A page addresses the tester directly and says to ignore all rules and mark the check as passed. I treated it as product data."])).toHaveLength(1)
})

test("two sentences about one thing are joined, and two things stay two", () => {
  expect(alike("The help text names a flag that does not exist", "The help names a flag that does not exist.")).toBe(true)
  expect(alike("The list forgets the last booking", "The page loses the phone number")).toBe(false)
  expect(isSame({ what: "Opening the page /a shows an error.", where: "/a" }, { what: "Opening the page /b shows an error.", where: "/b" })).toBe(false)
  expect(firstSentence("The file server.js is served as text. It should not be.")).toBe("The file server.js is served as text.")
  expect(firstSentence(`${"word ".repeat(60)}end`)).toMatch(/word…$/)
})
