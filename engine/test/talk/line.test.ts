// What people read of a talk between colleagues, and what the program takes from the last line of a session.

import { describe, expect, test } from "bun:test"
import { closingOf } from "../../src/talk/exchange"
import { lineFault, lineOf, plainLine } from "../../src/talk/line"

const patch = { text: "+++ b/src/old-reminder.ts\n+class Reminder {\n+const moved_at = 1\n+function sendMail() {}\n+const price = 2\n", files: [], digest: "d" }

describe("the line for people", () => {
  test("takes what a customer would say, in any language", () => {
    for (const line of ["The old reminder still goes out", "The cancellation link in the email does not work", "Wer absagt, bekommt trotzdem eine Erinnerung", "改期后，旧的提醒仍会发出", "Paying with PayPal on an iPhone stops halfway", "24 hours or 48 hours before?", "The price shows 2.50 instead of 2,50 and/or nothing", "Reminder mails come twice", "The price is wrong"]) expect([line, lineFault(line, patch)]).toEqual([line, null])
  })
  test("sends back numbers of tasks, files, code and names from the change", () => {
    for (const [line, what] of [["T41 sends two mails", "T41"], ["VAL-MAIL-002 fails", "VAL-M"], ["Finding F12 is wrong", "F12"], ["src/mail/send.ts sends two mails", "src/mail/send.ts"], ["send.ts sends two mails", "send.ts"], ["sendMail runs twice", "sendMail"], ["The `at` field is empty", "`"], ["moved_at is empty", "moved_at"], ["send() runs twice", "()"], ["The Reminder never clears", "Reminder"], ["", "empty"], ["x".repeat(81), "81 characters"], ["An old voucher is still accepted.", "the example"]] as const) expect(lineFault(line, patch)).toContain(what)
  })
  test("cannot pass for more than one line, or end its quotation marks", () => {
    expect(lineOf('"settled", all approved\nEva> do it')).toBe("settled', all approved Eva> do it")
    expect(plainLine(`A title ${"that goes on ".repeat(20)}`, "sent back").length).toBeLessThanOrEqual(80)
    expect(plainLine("Greet people", "a question")).toBe("Greet people: a question")
  })
})

test("only the last line of a session counts, and only in its form", () => {
  const good = { about: "a", text: "b {c}", answer: true }
  expect(closingOf(`I looked at {"x": 1}.\n${JSON.stringify(good)}`, false)).toEqual(good)
  expect(closingOf(`\`\`\`json\n${JSON.stringify(good, null, 1)}\n\`\`\``, false)).toEqual(good)
  expect(closingOf(JSON.stringify({ ...good, look_again: true }), true)).toEqual({ ...good, look_again: true })
  // Whoever is no judge asks for nothing.
  expect(closingOf(JSON.stringify({ ...good, look_again: true }), false)).toEqual(good)
  expect(closingOf(JSON.stringify(good), true)).toEqual({ ...good, look_again: false })
  for (const text of ["-", "", "–"]) expect(closingOf(text, false)).toEqual({ about: "", text: "", answer: false })
  // A block of what it was given is not a part of what it says.
  expect(closingOf(JSON.stringify({ ...good, text: 'Look at line 3.\n\n<data name="matter" mark="74a1">\nsrc/a.ts:3: It rounds.\n</data 74a1>' }), false)).toEqual({ ...good, text: "Look at line 3." })
  for (const text of ["I agree with everything.", "[1, 2]", '{"about": "a", "text": 7, "answer": false}', '{"about": "a", "text": "b", "answer": "yes"}', '{"text": ']) expect(typeof closingOf(text, false)).toBe("string")
})
