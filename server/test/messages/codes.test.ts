// No code of an agent reaches a person: it is the name of the thing, and it can be opened.

import { expect, test } from "bun:test"
import type { ProjectPort } from "../../../api/contract"
import { catalogue } from "../../../api/operations"
import { fit } from "../../../api/src/fit"
import { codesIn, type Look, spelled, type Thing } from "../../src/messages/codes"
import { namedPort } from "../../src/messages/named"
import { openThings } from "../../src/messages/things"

const POINTS = ["Show free half-hours on open days", "Require a name", "Reject a non-number", "Find the saved booking after restart"].map((name, i): Thing => ({ kind: "point", id: `VAL-SLOTS-00${i + 1}`, goal: "G2", name, place: i + 1 }))
const KNOWN: Record<string, Thing> = {
  ...Object.fromEntries(POINTS.map(point => [point.id, point])),
  G2: { kind: "goal", id: "G2", goal: null, name: "Customers can book a time" }, T9: { kind: "task", id: "T9", goal: "G2", name: "Let customers reserve a half-hour" },
  F6: { kind: "finding", id: "F6", goal: "G2", name: "Phone numbers lose their spaces" }, "coder-1": { kind: "agent", id: "coder-1", goal: null, name: "Mara" }, "tester-1": { kind: "agent", id: "tester-1", goal: null, name: "Iris" },
  "#44": { kind: "attempt", id: "44", goal: "G2", name: "" }, "#45": { kind: "attempt", id: "45", goal: "G2", name: "" }, "4db1ba6e": { kind: "proof", id: "4db1ba6e", goal: "G2", name: "", is: "picture" },
}
const look: Look = code => KNOWN[code] ?? null, say = (text: string): string => spelled(text, look, "G2").text

test("what agents wrote in the first real project reads without codes", () => {
  for (const [text, says] of [
    ["VAL-SLOTS-001 does not hold: Show free half-hours on open days", "“Show free half-hours on open days” does not hold"],
    ["Covers VAL-SLOTS-001..004.", "Covers points 1 to 4."],
    ["VAL-SLOTS-001 through VAL-SLOTS-004 are covered.", "Points 1 to 4 are covered."],
    ["Covers VAL-SLOTS-002, -003 and -004.", "Covers “Require a name”, “Reject a non-number” and “Find the saved booking after restart”."],
    ["tester-1, yes. For T9 I would start with the test.", "Iris, yes. For “Let customers reserve a half-hour” I would start with the test."],
    ["T9 (\"Let customers reserve a half-hour\") is merged into agents as d65b99fb.", "\"Let customers reserve a half-hour\" is merged into agents."],
    ["The list was empty (proof 4db1ba6e).", "The list was empty (picture)."],
    ["Seen in attempts 44, 45.", "Seen in earlier tries."],
    ["F6 is still there.", "The fault “Phone numbers lose their spaces” is still there."],
    ["I opened it via new_browser.", "I opened it via a fresh browser."],
    ["Restore attempt 44's build.", "Restore an earlier try's build."],
  ] as const) expect(say(text)).toBe(says)
})
test("what only looks like a code stays as it is", () => {
  for (const text of ["Print it on T4 paper.", "It uses PATH from ./help and ./start.", "Press F5 to load it again.", "Booked for 09:00, 10:30 and 2026-12-29.", "`git log T9..T10` shows it.", "The colour is #4db1ba6e.", "retry-3 is a class name.", "It took 3 attempts.", "", "src/T9.ts holds it."]) expect(say(text)).toBe(text)
  // A code that nobody knows can be nothing else than one, so it is not shown either.
  expect(say("VAL-GONE-009 holds.")).toBe("A point holds.")
})
test("every name can be opened, and stands where the link says", () => {
  const { text, links } = spelled("coder-1 did T9 for VAL-SLOTS-002, after attempt 44.", look, "G2")
  expect(links.map(link => [text.slice(link.start, link.start + link.length), link.kind, link.id])).toEqual([["Mara", "agent", "coder-1"], ["“Let customers reserve a half-hour”", "task", "T9"], ["“Require a name”", "point", "VAL-SLOTS-002"], ["an earlier try", "attempt", "44"]])
  expect(codesIn("Nothing here, only words.")).toEqual([])
})

type Read = (name: string, input: Record<string, unknown>) => unknown
const portOf = (read: Read): ProjectPort => ({ id: "shop", kind: "engine", read: async (name: string, input: Record<string, unknown>) => { const found = read(name, input); if (found === undefined) throw new Error("no"); return found }, async *events() { yield { at: "1", type: "task.changed", id: "T9", says: "It waits for VAL-A-001.", data: { id: "T9", goal: "G2", reason: "coder-1 looks at VAL-A-001." } } } } as unknown as ProjectPort)
const page = (items: unknown[]) => ({ items, next: null, mark: null })
/** Two goals with a point of the same id. */
const record: Read = (name, { goal }) => ({
  "goals.list": page([{ id: "G2", title: "Book a time" }, { id: "G1", title: "Opening hours" }]), "tasks.list": page([{ id: "T9", title: "Reserve", goal: "G2" }, { id: "T1", title: "Hours", goal: "G1" }]),
  "contracts.get": { assertions: [{ id: "VAL-A-001", title: goal === "G1" ? "Hours are shown" : "A time is booked" }] },
  "tasks.get": { task: { id: "T1", goal: "G1", title: "Hours", reason: "VAL-A-001 does not hold yet." }, attempts: [], handoffs: [], messages: [] },
  "decisions.list": page([{ id: "4", task: "T9", summary: "Changed T9: accept", why: "VAL-A-001 asks for it.", by: { kind: "agent", id: "coder-1", name: "Coder 1", for: null, through: "factory" } }]),
  "attempts.compare": undefined,
})[name]

test("an answer has names in the texts of agents, and says where they stand", async () => {
  const port = namedPort(portOf(record), (_, seat) => (seat === "coder-1" ? "Mara" : seat)), signal = new AbortController().signal
  const { items: [one] } = await port.read("decisions.list", { project: "shop" }, signal) as { items: Record<string, any>[] }
  expect(one).toMatchObject({ id: "4", task: "T9", summary: "Changed “Reserve”: accept", why: "“A time is booked” asks for it.", by: { id: "coder-1", name: "Mara" } })
  expect(one!["names"]).toEqual([{ in: "summary", start: 8, length: 9, kind: "task", id: "T9", goal: "G2" }, { in: "why", start: 0, length: 18, kind: "point", id: "VAL-A-001", goal: "G2" }])
  // The answer still has the form that the catalogue promises.
  expect((fit(catalogue["decisions.list"].out, { items: [one], next: null, mark: null }) as { items: unknown[] }).items[0]).toHaveProperty("names")
  // The same id is another point in another goal.
  expect((await port.read("tasks.get", { project: "shop", task: "T1" }, signal) as Record<string, any>)["task"]["reason"]).toBe("“Hours are shown” does not hold yet.")
})
test("what happens is told with names as well", async () => {
  const port = namedPort(portOf(record), () => "Mara")
  for await (const event of port.events(null, new AbortController().signal)) expect(event).toMatchObject({ says: "It waits for “A time is booked”.", data: { reason: "Mara looks at “A time is booked”." } })
})
test("two answers at once ask the engine once", async () => {
  let asked = 0
  const port = portOf((name, input) => { if (name === "contracts.get") asked++; return record(name, input) }), things = openThings({ nameOf: (_, seat) => seat, now: Date.now })
  await Promise.all([1, 2, 3].map(() => things.learn(port, [{ text: "VAL-A-001", goal: "G2" }])))
  expect(asked).toBe(1)
  expect(things.look("shop")("VAL-A-001", "G2")).toMatchObject({ name: "A time is booked", place: 1 })
})
