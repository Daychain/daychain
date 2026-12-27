import { expect, test } from "bun:test"
import type { Assertion } from "../../src/contract"
import { aidsIn, givenFaults, givenText, momentOf, titleFaults, wishedIn } from "../../src/plan/given"
import { assertion } from "./helpers"

const at = (text: string): number => Date.parse(text)
const zone = "Europe/Amsterdam"
const faults = (given: Assertion["given"], over: Partial<Assertion> = {}): string[] => givenFaults(assertion("VAL-X1-001", { given, ...over }))

test("a day of the week is the next one, and a moment that passed today is the one of next week", () => {
  // Wednesday 23 December 2026, 12:00 in Amsterdam.
  const now = at("2026-12-23T11:00:00Z")
  expect(momentOf("Thursday 08:30", zone, now)).toBe(at("2026-12-24T07:30:00Z"))
  expect(momentOf("Wednesday 17:30", zone, now)).toBe(at("2026-12-23T16:30:00Z"))
  expect(momentOf("Wednesday 08:30", zone, now)).toBe(at("2026-12-30T07:30:00Z"))
  expect(momentOf("12-25 10:00", zone, now)).toBe(at("2026-12-25T09:00:00Z"))
  // A day of the year that passed is the one of next year. Never one in the past.
  expect(momentOf("12-01 10:00", zone, now)).toBe(at("2027-12-01T09:00:00Z"))
})

test("the hour is that of the people, also on both ends of summer time and in a zone of a quarter", () => {
  expect(momentOf("Monday 09:00", zone, at("2027-03-27T12:00:00Z"))).toBe(at("2027-03-29T07:00:00Z"))
  expect(momentOf("Monday 09:00", zone, at("2027-10-30T12:00:00Z"))).toBe(at("2027-11-01T08:00:00Z"))
  // This hour is not there on the day the clock goes forward, so it is that of a week later.
  expect(momentOf("Sunday 02:30", zone, at("2027-03-27T12:00:00Z"))).toBe(at("2027-04-04T00:30:00Z"))
  expect(momentOf("Tuesday 08:20", "Asia/Kathmandu", at("2026-12-27T00:00:00Z"))).toBe(at("2026-12-29T02:35:00Z"))
})

test("what is not a moment is none", () => {
  for (const now of ["tuesday 08:30", "Tuesday 8:30", "Tuesday 24:00", "Tuesday", "2026-12-25 10:00", "13-01 10:00", "yesterday"]) {
    expect(momentOf(now, zone, at("2026-12-23T11:00:00Z"))).toBeNull()
    expect(faults({ now }).join()).toContain('"now" must look like')
  }
  for (const now of ["02-29 10:00", "02-30 10:00", "04-31 10:00"]) expect(faults({ now })).toHaveLength(1)
  expect(faults({ now: "Tuesday 08:30" })).toEqual([])
})

test("time only goes by where it begins somewhere", () => {
  const behaviour = "Anna starts to book 10:00. 31 minutes later the page says that the time is free again."
  expect(faults(undefined, { behaviour }).join()).toContain('"31 minutes later" lets time go by')
  expect(faults({ now: "Tuesday 08:30" }, { behaviour })).toEqual([])
  expect(faults(undefined, { behaviour: 'The page shows "Come back 5 minutes later" under the list.' })).toEqual([])
})

test("before says what was done and never what is seen, and every visitor does something", () => {
  expect(faults({ before: ["On the server, the owner set the password Chair-482!."] })).toEqual([])
  expect(faults({ before: ["The owner opens the page and the list shows no appointments."] }).join()).toContain('"shows" in "before" is about what is seen')
  const visitors = [{ name: "Anna", on: "phone" as const }, { name: "Ben", on: "computer" as const }]
  expect(faults({ visitors }, { behaviour: "Anna books 10:00. Ben then sees no 10:00 on his page." })).toEqual([])
  expect(faults({ visitors }, { behaviour: "Anna books 10:00 and sees her name under it." }).join()).toContain('the visitor "Ben" does nothing')
  expect(faults({ visitors: [visitors[0]!, { name: "anna", on: "phone" }] }, { behaviour: "Anna books 10:00 and sees her name." })).toEqual(["two visitors have the same name"])
  expect(faults({ visitors }, { surface: "http", behaviour: "Anna and Ben each ask for 10:00, and one of them gets it." })).toEqual(["only the web surface has visitors"])
})

test("an aid for the trial is found by its words, unless the goal asks for it, and a refusal asks for nothing", () => {
  expect(aidsIn("The page has a button for sample appointments and a test mode.", "")).toEqual(["sample appointments", "test mode"])
  expect(aidsIn("The page has a button for sample appointments.", wishedIn(["I do not want sample appointments in it."]))).toEqual(["sample appointments"])
  expect(aidsIn("New people find a sample appointment.", wishedIn(["Please put a sample appointment in for new people."]))).toEqual([])
  // Words that a shop, a form or a log has as well.
  for (const text of ["You can order a seed or a sample of a fabric.", "It prints DEBUG 0 and INFO 3.", 'The page shows "demo data" in the text that was typed.', "The placeholder in the field says Your name."]) expect(aidsIn(text, "")).toEqual([])
})

test("a title is a sentence in the words of its owner", () => {
  expect(titleFaults("A time that is taken cannot be booked again")).toEqual([])
  expect(titleFaults("Free times")).toHaveLength(1)
  expect(titleFaults("You can book a time on your phone", "your customers").join()).toContain("is the owner")
  for (const [title, who] of [["You can see who comes today", "You"], ["Your customers can book on a phone", "your customers"]] as const) expect(titleFaults(title, who)).toEqual([])
  for (const title of ["The page works at 390 pixels wide", "Your customers get status 409 for it", "POST /bookings makes a new booking", "You can open the page /admin there"]) expect(titleFaults(title).join()).toContain("means nothing to the person who reads it")
})

test("whoever makes the product reads the world in plain words", () => {
  expect(givenText({ now: "Tuesday 08:30", before: ["On the server, the owner set the password Chair-482!."], visitors: [{ name: "Anna", on: "phone" }, { name: "Ben", on: "computer" }] }))
    .toBe("When it is tried: it is Tuesday 08:30 for the product and everybody who uses it. This was done earlier, in the way that the README tells the owner: On the server, the owner set the password Chair-482!. Who uses it: Anna on a phone, Ben at a computer.")
})
