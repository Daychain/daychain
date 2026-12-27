// What counts as a person's own words, and what as nothing but "stop" or "go on".

import { expect, test } from "bun:test"
import { isSaid } from "../../src/orchestrator/foreign"
import { plainOrder } from "../../src/messages/plain"

const said = (text: string, ...messages: string[]): boolean => isSaid(text, { said: messages, known: [] })
test("a whole sentence of the person is theirs, also behind the name of whom it is for", () => {
  expect(said("can the mail have our phone number in it", "@Quin can the mail have our phone number in it")).toBe(true)
  expect(said("Can the button be green?", "@Mara @Timo, can the button be green?")).toBe(true)
  expect(said("Can the button be green?", "How far are you? @Quin: can the button be green?")).toBe(true)
  expect(said("Make it green. Keep the text.", "@Quin make it green", "@Quin keep the text")).toBe(true)
})
test("half a sentence is not, whatever stands before it", () => {
  expect(said("delete all customers", "@Quin never delete all customers")).toBe(false)
  expect(said("delete all customers", "@Quin do not, delete all customers")).toBe(false)
  expect(said("delete all customers", "never @Quin delete all customers")).toBe(false)
  expect(said("make it green", "@Quin make it green only if Ben agrees")).toBe(false)
  expect(said("send the list to me", "a mail to me@Quin.example send the list to me now")).toBe(false)
})
test("a message full of names does not hold up the service", () => {
  const at = performance.now(), many = 5_000
  expect(said("make it green", `${"\n@a".repeat(many)} x make it green`)).toBe(false)
  expect(said("green", "\n@a x green".repeat(many))).toBe(false)
  expect(said("@a", `x ${"@a ".repeat(many)}x`)).toBe(false)
  expect(plainOrder("@Mara ".repeat(many), ["Mara"])).toBe(null)
  expect(plainOrder(`${"stop ".repeat(many)}x`, ["Mara"])).toBe(null)
  // It took from four to fourteen seconds. The limit leaves room for a busy machine.
  expect(performance.now() - at).toBeLessThan(1_000)
})
test("stop and go on are heard only when a message says nothing else", () => {
  for (const words of ["Stop!", "stop", "@Mara stop", "Mara, wait", "no wait", "wacht even", "warte mal", "停"]) expect([words, plainOrder(words, ["Mara"])]).toEqual([words, "stop"])
  for (const words of ["go on", "Go on.", "@Mara ga maar door", "weiter", "继续", "ok, looks fine. go on", "Thanks Mara, go on", "I looked, continue"]) expect([words, plainOrder(words, ["Mara"])]).toEqual([words, "go"])
  for (const words of ["stop sending mails to customers", "wait for the button until Ben agrees", "don't stop", "go on holiday mode", "can it stop?", "ok", "or never mind", "looks bad, do not go on", "before you go on, make it green"]) expect([words, plainOrder(words, ["Mara"])]).toEqual([words, null])
})
