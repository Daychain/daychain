import { expect, test } from "bun:test"
import { requestOf } from "../src/client"
import { all, hasWay, isBuilt, operation, type Json, type Name } from "../operations"
import { openapi } from "../src/openapi"

type Thing = Record<string, any>
const names = all.filter(([, it]) => it.http).map(([name]) => name), made = openapi({ names, server: "https://factory.example.com/", version: "1.2.3" }) as Thing
const at = (path: string): unknown => path.slice(2).split("/").reduce<any>((part, name) => part?.[name.replaceAll("~1", "/")], made)

test("every operation with an address is there once, and no other", () => {
  const ids = Object.values(made.paths as Thing).flatMap(item => Object.values(item as Thing).map(it => it.operationId as string))
  expect(ids.sort()).toEqual([...names].sort())
  const few = openapi({ names: ["goals.get"], server: null, version: "1" }) as Thing
  expect(Object.keys(few.paths)).toEqual(["/api/v1/projects/{project}/goals/{goal}"])
  expect(few.servers).toBeUndefined()
  // Only what it needs comes along.
  expect(Object.keys(few.components.schemas).length).toBeLessThan(Object.keys(made.components.schemas).length / 2)
})

test("every reference leads somewhere, and none leads to our own names", () => {
  const text = JSON.stringify(made), refs = [...text.matchAll(/"\$ref":"([^"]+)"/g)].map(found => found[1]!)
  expect(refs.length).toBeGreaterThan(500)
  for (const ref of new Set(refs)) { expect(ref).toStartWith("#/components/"); expect(at(ref)).toBeDefined() }
  expect(text).not.toContain("#/models/")
})

test("a request that our client writes fits what is described", () => {
  for (const name of names) {
    const it = operation(name), input = it.example as Record<string, Json>, { path, init } = requestOf(name, input, { key: "12345678" }), [bare, query] = path.split("?") as [string, string?]
    const item = Object.entries(made.paths as Thing).find(([, one]) => (one as Thing)[init.method!.toLowerCase()]?.operationId === name)!, call = item[1][init.method!.toLowerCase()] as Thing
    expect(bare).toMatch(new RegExp(`^${item[0].replace(/\{\w+\}/g, "[^/]+")}$`))
    const known = (call.parameters ?? []).map((one: Thing) => (one.$ref ? at(one.$ref) as Thing : one)) as Thing[]
    for (const field of new URLSearchParams(query).keys()) expect(known.some(one => one.in === "query" && one.name === field)).toBe(true)
    for (const [, field] of item[0].matchAll(/\{(\w+)\}/g)) expect(known.find(one => one.in === "path" && one.name === field)?.required).toBe(true)
    if (typeof init.body === "string") for (const field of Object.keys(JSON.parse(init.body))) expect(Object.keys(call.requestBody.content["application/json"].schema.properties)).toContain(field)
    // Everything that goes in stands somewhere, once.
    const places = [...known.filter(one => one.in !== "header" && one.name !== "fields").map(one => one.name), ...Object.keys(call.requestBody?.content["application/json"]?.schema.properties ?? {})]
    expect(places.sort()).toEqual(Object.keys(it.in.properties ?? {}).sort())
  }
})

test("it says what a caller has to know: the key, the request to a person, the ways to fail", () => {
  const call = (name: Name): Thing => Object.values(made.paths as Thing).flatMap(item => Object.values(item as Thing)).find(it => it.operationId === name)
  expect(call("goals.create").parameters.find((it: Thing) => it.name === "Idempotency-Key").required).toBe(true)
  expect(Object.keys(call("releases.go_live").responses)).toContain("202")
  expect(call("releases.go_live").description).toContain("A person decides")
  expect(Object.keys(call("asks.settle").responses)).not.toContain("202")
  expect(call("programs.request").security).toEqual([]); expect(call("goals.get").security).toBeUndefined()
  for (const name of names) { const codes = Object.keys(call(name).responses); expect(codes.some(code => code < "300")).toBe(true); expect(codes).toContain("400") }
  expect(JSON.stringify(call("goals.create"))).toContain("x-foreign")
  expect(all.filter(([, it]) => isBuilt(it) && hasWay(it, "call") && it.at === "service").every(([, it]) => it.http)).toBe(true)
})
