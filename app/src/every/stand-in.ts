// For tests: a factory made of the catalogue. It takes calls at their real addresses and hands them to api/fake.ts, which refuses
// what does not have the form of the operation. And a hand that fills in a form, by what each field is and not by its schema.

import { all, isBuilt, operation, sample, target, type JsonSchema, type Name } from "../../../api/operations"
import type { Fetcher } from "../api"
import { callsOf } from "../calls"
import type { Factory } from "../factory"
import { createStore } from "../store"
import { fieldsOf, type Field } from "./fields"
import { DAY } from "./moments"
import type { Values } from "./things"

/** What of the fake client is used here. Its file knows the terminal of Node, which the types of the app do not, so it is loaded without them. */
type Problem = { code: string; detail: string; status: number; at?: string }
type Asked = { name: string; input: unknown; options: { try?: boolean } }
type Answer = { got: string; [field: string]: unknown }
type FakeOptions = { data?: Partial<Record<Name, unknown>>; answer?: (asked: Asked) => Answer | null; all?: boolean }
type Fake = { fakeClient: (options: FakeOptions) => { any: (name: string, input: unknown, options?: { try?: boolean }) => Promise<Answer> } }
type Ends = { problem: (code: string, detail: string) => Problem; CallError: new (problem: Problem) => Error }
const only = <T>(files: Record<string, T>): T => Object.values(files)[0]!
const { fakeClient } = only(import.meta.glob<Fake>("../../../api/fake.ts", { eager: true }))
export const { problem, CallError } = only(import.meta.glob<Ends>("../../../api/ends.ts", { eager: true }))

const encoder = new TextEncoder()
const steps = (path: string): string[] => path.split("/").slice(1)
const routes = all.flatMap(([name, it]) => (it.http ? [{ name, method: it.http.method, steps: steps(it.http.path) }] : []))
/** Which operation belongs to an address. A name in the address comes before a place that takes anything. */
function routeOf(method: string, path: string): { name: Name; params: Values } | null {
  const given = steps(path)
  const fits = routes.filter((route) => route.method === method && route.steps.length === given.length && route.steps.every((step, i) => step.startsWith("{") || step === given[i]))
  const open = (route: (typeof routes)[number]) => route.steps.map((step) => (step.startsWith("{") ? "1" : "0")).join("")
  const [first] = fits.sort((a, b) => open(a).localeCompare(open(b)))
  return first ? { name: first.name, params: Object.fromEntries(first.steps.flatMap((step, i) => (step.startsWith("{") ? [[step.slice(1, -1), decodeURIComponent(given[i]!)]] : []))) } : null
}
/** Text from an address as the kind of value that the operation wants. */
function read(schema: JsonSchema, given: string[]): unknown {
  const { type, items } = target(schema)
  const kinds = [type].flat()
  if (kinds.includes("array")) return given.map((each) => read(items ?? {}, [each]))
  if (kinds.includes("integer") || kinds.includes("number")) return Number(given[0])
  return kinds.includes("boolean") ? given[0] === "true" : given[0]
}

export type Came = { name: Name; input: Values; tried: boolean; key: string | null; version: string | null }
const made: Factory[] = []

/** A factory whose service is the fake one. What came in stands in `came`, and what it said to it in `said`. */
export function factoryOf(options: FakeOptions = {}, who: { role?: string; may?: readonly string[] } = {}) {
  const client = fakeClient(options)
  const built = all.flatMap(([name, it]) => (isBuilt(it) ? [name] : []))
  const may = who.may ?? built
  const came: Came[] = []
  const refused: { name: Name; at?: string; says: string }[] = []
  const state = { down: false }
  const door: Fetcher = async (path, init) => {
    if (state.down) throw new TypeError("refused")
    if (path === "/api/v1/events") return new Response(new ReadableStream({ start: (to) => to.enqueue(encoder.encode(": here\n\n")) }))
    const url = new URL(path, "http://factory.test")
    const route = routeOf(init?.method ?? "GET", url.pathname.replace("/api/v1", ""))
    if (!route) return Response.json({ code: "not-found", title: "", detail: `Nothing at ${path}`, next: "", retry: null, request: "rq" }, { status: 404 })
    const { properties = {} } = operation(route.name).in
    const asked = Object.fromEntries([...new Set(url.searchParams.keys())].map((field) => [field, read(properties[field] ?? {}, url.searchParams.getAll(field))]))
    const params = Object.fromEntries(Object.entries(route.params).map(([field, value]) => [field, read(properties[field] ?? {}, [String(value)])]))
    const input = { ...asked, ...(init?.body ? (JSON.parse(String(init.body)) as Values) : {}), ...params }
    const headers = new Headers(init?.headers)
    const tried = headers.get("Daychain-Try") === "1"
    came.push({ name: route.name, input, tried, key: headers.get("Idempotency-Key"), version: headers.get("If-Match") })
    if (route.name === "me.get" && !options.data?.["me.get"]) return Response.json({ kind: "person", person: { id: "anna", name: "Anna", role: who.role ?? "owner" }, may, asks: [] })
    if (route.name === "projects.get" && !options.data?.["projects.get"]) return Response.json({ ...(sample(operation("projects.get").out) as object), can: may })
    const answer = await client.any(route.name, input, tried ? { try: true } : {})
    if (answer.got === "problem") {
      const why = answer.problem as Problem
      refused.push({ name: route.name, at: why.at, says: why.detail })
      return Response.json(why, { status: why.status })
    }
    if (answer.got === "try") return Response.json(answer.trial)
    if (answer.got === "ask") return Response.json(answer.ask, { status: 202 })
    if (answer.got === "job") return Response.json(answer.job, { status: 202 })
    if (answer.got === "file") return new Response("made up", { headers: { "Content-Type": String(answer.type) } })
    return Response.json(answer.got === "data" ? answer.data : null, { headers: { ETag: '"v1"' } })
  }
  const login = createStore<{ token: string | null }>({ token: "t" })
  const factory = { id: `made-up-${made.length}`, door, login, seat: createStore({ name: "Garden", where: "localhost" }), app: createStore({ ws: "garden-shop", me: { user: { id: "anna", name: "Anna", role: who.role ?? "owner" } } }), ended: () => login.set({ token: null }) } as unknown as Factory
  made.push(factory)
  return { factory, came, refused, state, client }
}
export const stopAll = (): void => made.splice(0).forEach((factory) => callsOf(factory).stop())

/** What each kind of field gives when somebody uses it. None of it looks at what the operation would like to have. */
function given(name: Name, field: Field, around: Values): unknown {
  const { kind } = field
  const id = (many: boolean, number: boolean) => (many ? [number ? 1 : "a1b2c3"] : number ? 1 : "a1b2c3")
  switch (kind.is) {
    case "line": return kind.example ?? "Words"
    case "text": return "A few words."
    case "thing": {
      // What the app lists itself is really on its list.
      const own = kind.from.find((source) => source.own)?.own?.()[0]?.id
      return own === undefined ? id(kind.many, kind.number) : kind.many ? [own] : own
    }
    case "one": return kind.number ? Number(kind.of[0]!.id) : kind.of[0]!.id
    case "some": return [kind.of[0]!.id]
    case "yes": return true
    case "moment": return Date.now() + (kind.ahead ? DAY : -DAY)
    case "money": return 5
    case "number": return Math.max(kind.least, kind.presets[0] ?? 1)
    case "clock": return "08:00"
    case "days": return [1, 2]
    case "schedule": return "0 9 * * 1"
    // Only these lines have a form of their own: the numbers of commits.
    case "lines": return [field.name === "have" ? "4f1d2aa" : "one"]
    case "pairs": return { one: kind.of?.[0]?.id ?? "words" }
    case "group": return fill(name, kind.fields, around)
    case "groups": return Array.from({ length: Math.max(1, field.schema.minItems ?? 1) }, () => fill(name, kind.fields, around))
    case "model": return kind.many ? [fill(name, kind.fields, around)] : fill(name, kind.fields, around)
    case "file": return id(kind.many, false)
    case "setting": return "words"
    case "call": return typeof around.call === "string" ? fill(around.call as Name, fieldsOf(around.call as Name), around) : {}
    case "secret":
    case "itself": return undefined
  }
}
/** A form as somebody leaves it who fills in everything, or only what is needed. */
export function fill(name: Name, fields: readonly Field[] = fieldsOf(name), around: Values = {}, only?: "needed"): Values {
  const values: Values = {}
  for (const field of fields) {
    if (only && !field.must) continue
    const value = given(name, field, { ...around, ...values })
    if (value !== undefined) values[field.name] = value
  }
  return values
}
