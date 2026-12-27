// What a person reads of the list of improvements, of the texts that go out, of addresses for reports and of the files of a project.

import { describe, expect, test } from "bun:test"
import { fault, operation, sample, type Name, type Output } from "../../api/operations"
import { printData } from "../cli/print"

const print = (name: Name, data: unknown, where = {}): string => { const lines: string[] = []; expect(fault(operation(name).out, data)).toBeNull(); printData({ say: (text = "", indent = 0) => void lines.push(`${" ".repeat(indent)}${text}`) }, operation(name), data, { name, ...where }); return lines.join("\n").replace(/\x1b\[[\d;]*m/g, "") }
const out = <N extends Name>(name: N, more: object = {}): Output<N> => ({ ...(sample(operation(name).out) as object), ...more }) as Output<N>
type Improvement = Output<"improvements.start">
const NOON = new Date(new Date().setHours(12, 0, 0, 0)).getTime()
const one = (id: string, more: Partial<Improvement> = {}): Improvement => ({ ...out("improvements.start"), id, title: `Title of ${id}`, sentence: "", about: "product", state: "ready", why: "Seen twice.", reason: "It can begin.", times: 1, outside: 0, cameBack: 0, goal: null, into: null, issue: null, proof: null, stays: null, first: NOON, last: NOON, ...more })
const page = (more: Partial<Output<"improvements.get">> = {}): Output<"improvements.get"> => ({ improvement: one("im_3"), reports: [], like: [], goals: [], events: [], texts: [], ...more })
const report = (more: object = {}) => ({ ...out("signals.list").items[0]!, title: "Title of im_3", text: "Two plants.\nThe page stays empty.", by: { kind: "person" as const, name: "Anna", through: null }, version: null, times: 1, first: NOON, last: NOON, ...more })

describe("the list of improvements", () => {
  test("begins with what holds for all of it, and stands in groups that are called as in the app", () => {
    const items = [one("im_1", { state: "working", goal: "G4", reason: "Goal G4 is on it." }), one("im_12", { times: 4, outside: 1, cameBack: 1 }), one("im_7", { state: "new", outside: 1, issue: { tracker: "github", number: 42, url: "https://github.com/garden/shop/issues/42" } }), one("im_8", { state: "declined", reason: "Anna put it aside: \"Later.\"" })]
    expect(print("improvements.list", { items, next: null, mark: null, notes: ["Two wait until somebody marks them as understood.", "Nine went away."] })).toBe(`- Two wait until somebody marks them as understood.
- Nine went away.

Being repaired
  im_1   Title of im_1
         Reported once · goal G4
         Goal G4 is on it.

Next
  im_12  Title of im_12
         Reported 4 times, once of it from outside, came back once after a repair
         Seen twice.

New, nobody has looked at it yet
  im_7   Title of im_7
         Reported once, from outside · issue 42

Put aside
  im_8   Title of im_8
         Reported once
         Anna put it aside: "Later."

Read one with: daychain improvement im_7
When it is right as it stands there, say so: daychain improvements:edit im_7 --understood`)
    expect(print("improvements.list", { items: [], next: null, mark: null, notes: [] })).toBe("Nothing is in this list.")
    expect(print("improvements.list", { items: [], next: null, mark: null, notes: ["Nine went away."] })).toBe("Nine went away.")
    expect(print("improvements.list", { items, next: "p_2", mark: null, notes: [] }, { project: "shop" })).toContain("add --after p_2")
    // The record is there for whoever asks for it.
    expect(print("improvements.list", { items, next: null, mark: null, notes: [] }, { whole: true })).toContain("working")
  })
  test("one of it: how it stands, every report and every text in full, and what can be done", () => {
    const text = `A long one. ${"x".repeat(900)}\n\nIts second part.`, shown = print("improvements.get", page({
      improvement: one("im_3", { sentence: "Whoever buys two plants can pay.", times: 3, severity: 2, kind: "fault", alone: { may: false, why: "A person begins it." } }), reports: [report(), report({ by: { kind: "outside", name: "shop-errors", through: null }, title: "Pay is empty", times: 2, version: "4f1c2ab" })],
      goals: [{ goal: "G4", alone: false, by: "Anna", at: NOON, ended: NOON, state: "failed", says: "The check failed." }], like: [{ id: "im_9", title: "Paying takes long" }], texts: [{ at: NOON, place: "garden/shop", issue: 42, title: "", text, url: "https://github.com/garden/shop/issues/42", says: "It stands there." }],
      events: Array.from({ length: 7 }, (_, i) => ({ at: NOON, what: "noted", by: { kind: "factory" as const, name: "Daychain", through: null }, says: `Step ${i}.` })),
    }), { project: "shop" })
    for (const line of ["im_3  Title of im_3", "    Whoever buys two plants can pay.", "Next, place 1. It can begin.", "Why it stands there: Seen twice.", "Something broken. It keeps somebody from doing something. Reported 3 times.", "    Anna  12:00", "      Two plants.\n      The page stays empty.", "    shop-errors, from outside  12:00 · twice, last 12:00 · in 4f1c2ab\n      Pay is empty", "    Goal G4 did not get it right. Anna started it, 12:00. The check failed.",
      `      ${text.split("\n")[0]}\n      \n      Its second part.`, "    im_9  Paying takes long", "What happened, the last 5 of 7", "Make a goal of it now: daychain improvements:start im_3 --project shop"]) expect(shown).toContain(line)
    expect(shown).not.toContain("Step 1.")
    expect(print("improvements.get", page({ events: [{ at: NOON, what: "noted", by: { kind: "person", name: "Anna", through: "Codex" }, says: "It is right." }] }))).toContain("12:00  Anna, with Codex: It is right.")
    expect(print("improvements.get", page({ improvement: one("im_3", { state: "joined", into: "im_1" }) }))).toContain("Part of im_1. ")
  })
  test("what would be written on the tracker, letter for letter", () => {
    const text = "We work on it.\n\n  - indented", first = [{ improvement: "im_3", issue: 42, title: "", text }, { improvement: "im_4", issue: null, title: "No fish", text: "There are none." }]
    expect(print("issues.preview", { name: "garden/shop", public: true, all: 7, first, example: null, left: [{ improvement: "im_9", why: "It names a customer." }], seen: "abcdefgh" })).toBe(`7 texts would be written at garden/shop, where everybody can read it. The first 2 are:

Under issue 42, for im_3
    We work on it.
    
      - indented

A new issue, for im_4
    No fish

    There are none.

What stays here
    im_9  It names a customer.`)
    expect(print("issues.preview", { name: "garden/shop", public: false, all: 0, first: [], example: { title: "An example", text: "Made up." }, left: [], seen: "abcdefgh" })).toStartWith("Nothing would be written at garden/shop now.\n\nA made-up one")
  })
  test("a report is answered with what the factory says of it, and a decision with how it stands now", () => {
    expect(print("signals.report", out("signals.report", { improvement: one("im_3"), says: "Noted as im_3, at place 1." }))).toBe("Noted as im_3, at place 1.\nRead it with: daychain improvement im_3")
    expect(print("signals.report", out("signals.report", { improvement: null, says: "Thank you." }))).toBe("Thank you.")
    expect(print("improvements.decline", one("im_3", { state: "declined", reason: "Anna put it aside: \"Later.\"" }))).toBe("im_3, \"Title of im_3\". Put aside. Anna put it aside: \"Later.\"")
  })
})

describe("addresses for reports", () => {
  const inlet: Output<"inlets.remove"> = { id: "in_1", project: "shop", name: "Monitor", form: "plain", url: "https://factory.example.com/in/in_1", state: "on", last: null, reach: null }
  test("the key once, with what to do with it", () => {
    const shown = print("inlets.create", { inlet, secret: "dci_abc", link: "https://factory.example.com/in/in_1/dci_abc", how: ["Send it there.", "Look."] }, { project: "shop" })
    expect(shown).toBe(`"Monitor" (in_1) takes reports at https://factory.example.com/in/in_1
The key, which is shown once. Keep it in a safe place now:
  dci_abc
The address with the key in it, for a service that can be given nothing else. Whoever has it can send reports:
  https://factory.example.com/in/in_1/dci_abc
What to do at the other service:
  1. Send it there.
  2. Look.
What came in and what became of it: daychain inlets:deliveries in_1 --project shop`)
    expect(print("inlets.renew", { inlet, secret: null, link: null, how: [] })).toContain("signs with the key that you gave")
  })
  test("the list says what came, and when nobody outside gets there", () => {
    expect(print("inlets.list", { items: [inlet, { ...inlet, id: "in_2", last: NOON, reach: "Only this computer can send something here." }], next: null, mark: null })).toBe(`in_1  Monitor
    For a monitor, a form or curl, at https://factory.example.com/in/in_1
    Nothing has come in yet.
in_2  Monitor
    For a monitor, a form or curl, at https://factory.example.com/in/in_1
    Something came in last at 12:00. Only this computer can send something here.
What came in and what became of it: daychain inlets:deliveries in_1`)
    expect(print("inlets.list", { items: [], next: null, mark: null })).toContain("daychain inlets:create")
  })
})

describe("the files of a project", () => {
  test("a folder, a file and the places of words", () => {
    const at = { commit: "4f1d2aa0000000000000000000000000000000aa", mark: null }, file = { bytes: 1_204, to: null, kept: null }
    expect(print("projects.files", { ...at, next: null, items: [{ ...file, path: "src/a", kind: "folder", bytes: null }, { ...file, path: "src/box.ts", kind: "file" }, { ...file, path: "src/.env", kind: "file", kept: "It usually holds sign-ins or keys." }, { ...file, path: "src/out", kind: "link", bytes: null }] })).toBe(`a/
box.ts  1.2 kB
.env    It usually holds sign-ins or keys.
out     leads to a place outside of the project

At commit 4f1d2aa000.`)
    expect(print("projects.read", { commit: at.commit, path: "a.ts", text: "one\n  two\n", from: 1, next: 3, lines: 9 })).toBe("one\n  two\n\na.ts at commit 4f1d2aa000, lines 1 to 2 of 9. The rest: add --from 3")
    expect(print("projects.search", { commit: at.commit, mark: null, next: null, note: null, items: [{ path: "a.ts", line: null, text: "a.ts" }, { path: "a.ts", line: 12, text: "find a plant" }] })).toBe("a.ts\n  in its name\n   12  find a plant\n\nAt commit 4f1d2aa000.")
  })
})
