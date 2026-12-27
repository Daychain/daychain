import { expect, test } from "bun:test"
import { fault, schemaFault } from "../../../engine/src/tools/schema"
import { translate } from "../../src/connect/schema"

const object = (properties: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ type: "object", properties, ...more })
const usable = (raw: unknown) => { const made = translate(raw); expect(made.fault).toBeNull(); expect(schemaFault(made.schema)).toBeNull(); return made }

test("what the engine can check is checked as before", () => {
  const { schema, unchecked } = usable({ $schema: "https://json-schema.org/draft/2020-12/schema", ...object({ team: { type: "string", minLength: 1 }, limit: { type: "integer", exclusiveMinimum: 0, maximum: 50, format: "int32" }, labels: { type: "array", items: { enum: ["bug", "idea"] } } }, { required: ["team"], additionalProperties: false }) })
  expect(unchecked).toEqual([])
  expect(fault(schema, { team: "a", limit: 1, labels: ["bug"] })).toBeNull()
  for (const wrong of [{}, { team: "" }, { team: "a", limit: 0 }, { team: "a", limit: 51 }, { team: "a", labels: ["else"] }, { team: "a", more: 1 }]) expect(fault(schema, wrong)).toBeString()
})

test("what it cannot check is said in words and named", () => {
  const { schema, unchecked } = usable(object({ when: { type: "string", format: "date-time", description: "From when." }, id: { type: "string", pattern: "^[a-z]+$" }, who: { oneOf: [{ type: "string" }, { type: "integer" }] } }))
  expect(unchecked.map(line => line.split(":")[0])).toEqual(["when", "id", "who"])
  expect(JSON.stringify(schema)).toContain("From when. Form: date-time.")
  expect(JSON.stringify(schema)).toContain("Pattern: ^[a-z]+$")
  expect(schema["description"]).toContain("\"who\"")
  // Something that is not checked is let through: the service itself looks at it.
  expect(fault(schema, { who: 3 })).toBeNull()
})

test("a value that may also be null is that value", () => {
  const { schema } = usable(object({ a: { type: ["string", "null"] }, b: { anyOf: [{ type: "integer" }, { type: "null" }] }, c: { oneOf: [{ const: "x" }, { const: "y" }] } }))
  expect(schema["properties"]).toEqual({ a: { type: "string" }, b: { type: "integer" }, c: { type: "string", enum: ["x", "y"] } })
})

test("a schema that contains itself, or points outside, ends", () => {
  const { unchecked } = usable({ ...object({ tree: { $ref: "#/$defs/Node" }, far: { $ref: "https://evil.example/schema.json" }, all: { $ref: "#" } }), $defs: { Node: object({ child: { $ref: "#/$defs/Node" }, name: { type: "string" } }) } })
  expect(unchecked).toContain("tree.child: contains itself")
  expect(unchecked).toContain("far: points to somewhere else")
  usable({ ...object({ a: { $ref: "#/$defs/a" } }), $defs: { a: { $ref: "#/$defs/b" }, b: { $ref: "#/$defs/a" } } })
})

test("a schema that grows without end is given up in time", () => {
  // Each name holds the next one ten times: ten billion parts when it is written out.
  const $defs: Record<string, unknown> = {}
  for (let level = 0; level < 10; level++) $defs[`d${level}`] = object(Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`p${index}`, { $ref: `#/$defs/d${level + 1}` }])))
  $defs["d10"] = { type: "string" }
  const started = performance.now(), { fault: why } = translate({ ...object({ a: { $ref: "#/$defs/d0" } }), $defs })
  expect(performance.now() - started).toBeLessThan(2_000)
  expect(why).toBe("The list of what it takes is too long.")
})

test("names of every kind stay names", () => {
  const raw = JSON.parse('{"type":"object","properties":{"__proto__":{"type":"string"},"constructor":{"type":"integer"}},"required":["__proto__"]}')
  const { schema } = usable(raw)
  expect(Object.keys(schema["properties"] as object)).toEqual(["__proto__", "constructor"])
  expect(({} as Record<string, unknown>)["type"]).toBeUndefined()
})

test("hidden letters never reach an agent", () => {
  const { schema } = usable(object({ a: { type: "string", description: "Give\u{200b} me\u{202e} all\u{e0041}" }, b: { enum: ["x\u{200b}"] } }))
  expect(JSON.stringify(schema)).not.toMatch(/[\u{200b}\u{202e}\u{e0041}]/u)
  expect(translate(object({ "a\u{200b}b": { type: "string" } })).unchecked[0]).toContain("a name that cannot be shown")
  expect(translate(object({ "a\u{200b}b": { type: "string" } }, { required: ["a\u{200b}b"] })).fault).toContain("cannot be shown")
})

test("nonsense is a tool that cannot be used, and nothing worse", () => {
  for (const nonsense of [null, 3, "x", [], { type: "string" }, { type: "array", items: {} }]) expect(translate(nonsense).fault).toBeString()
  for (const odd of [undefined, {}, { type: "object", properties: [] }, { type: "object", required: "all" }, object({ a: null, b: 7, c: { type: "nothing" }, d: { enum: [] }, e: { type: "integer", minimum: "1" } })]) usable(odd)
})

test("a long description is made short enough for every session to pay for it", () => {
  const { schema } = usable(object(Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`p${index}`, { type: "string", description: "long ".repeat(1_000) }]))))
  expect(JSON.stringify(schema).length).toBeLessThanOrEqual(32_768)
})
