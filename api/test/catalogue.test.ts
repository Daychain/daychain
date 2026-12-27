// The catalogue is only of use when everything in it is true to its own rules.

import { expect, test } from "bun:test"
import { all, beside, catalogue, commandName, errorsOf, fault, isBuilt, isName, nameOf, needs, operation, operationNames, params, sample, shapes, target, walk, waitsFor, type JsonSchema, type Name } from "../operations"
import { commands, shared } from "../../cli/src/commands"
import { BY_HAND, COMMAND_OPTIONS, optionName } from "../contract"
import { SERVER_COMMANDS } from "../../linux/src/contract"

const each = (says: (name: Name, operation: (typeof all)[number][1]) => string | false | null | undefined): string[] => all.flatMap(([name, it]) => { const found = says(name, it); return found ? [`${name}: ${found}`] : [] })

test("names are noun.verb, once", () => {
  expect(each(name => !/^[a-z]+\.[a-z]+(_[a-z]+)*$/.test(name) && "wrong form")).toEqual([])
  // Two files with the same name in them would silently lose one.
  expect(operationNames.length).toBe(Object.keys(catalogue).length)
})

test("each says in one plain sentence what it does", () => {
  expect(each((_, it) => (!/^[A-Z].*\.$/.test(it.does) || it.does.length > 220) && it.does)).toEqual([])
  expect(each((_, it) => /[—–;]|\b(utilize|leverage|payload|endpoint)\b/i.test(`${it.does} ${it.more ?? ""}`) && "not plain")).toEqual([])
})

test("no field clashes with an option of the command line", () => {
  const taken = new Set([...Object.keys(COMMAND_OPTIONS), ...Object.keys(shared)].filter(name => name !== "project")), byHand = new Set<Name>(BY_HAND)
  expect(each((name, it) => !byHand.has(name) && Object.keys(it.in.properties ?? {}).filter(field => taken.has(optionName(field)) && !it.command.args.includes(field)).join())).toEqual([])
})

test("examples fit, and every answer can be made up", () => {
  expect(each((_, it) => fault(it.in, it.example)?.says)).toEqual([])
  expect(each((_, it) => fault(it.out, sample(it.out))?.says)).toEqual([])
})

test("inputs are objects without choices at the root, and everything in them is described", () => {
  expect(each((_, it) => (it.in.type !== "object" || it.in.anyOf) && "wrong root")).toEqual([])
  const bare: string[] = []
  for (const [name, it] of all) for (const side of [it.in, it.out]) {
    const said = new Set<string>(), values = new Set<string>()
    walk(side, (schema, path) => { if (schema.description) said.add(path); if (path && !path.endsWith("[]") && !schema.$ref && !schema.properties && !schema.anyOf && schema.type !== "null") values.add(path) })
    for (const path of values) if (!said.has(path)) bare.push(`${name} ${path}`)
  }
  expect(bare).toEqual([])
})

test("a secret goes in and never comes out", () => {
  const out: string[] = []
  for (const [name, it] of all) walk(it.out, (schema, path) => { if (schema["x-secret"]) out.push(`${name} ${path}`) })
  expect(out).toEqual([])
  // And no program can send one, because it would have gone through a model.
  expect(each((name, it) => { let has = false; walk(it.in, schema => { has ||= schema["x-secret"] === true }); return has && it.person?.ask !== false && !it.except.agent && name !== "programs.fetch" && "takes a secret from programs" })).toEqual([])
})

test("addresses are clear", () => {
  const seen = new Map<string, Name>()
  expect(each((name, it) => {
    if (!it.http) return !it.except.call && "has no address and no reason"
    if (it.except.call) return "has an address and a reason against it"
    const key = `${it.http.method} ${it.http.path.replace(/\{\w+\}/g, "*")}`, other = seen.get(key)
    seen.set(key, name)
    if (other) return `same address as ${other}`
    const fields = it.in.properties ?? {}
    if (params(it.http.path).some(field => !fields[field] || !it.in.required?.includes(field))) return "a part of the address is no required field"
    if (it.effect === "reads" && it.http.method !== "GET" && !["calls.read", "invites.look"].includes(name)) return "reads with POST"
    if (it.effect === "changes" && it.http.method !== "POST") return "changes with GET"
    // A query has texts, numbers and lists of them.
    return it.http.method === "GET" && beside(it).some(field => { const s = target(fields[field]!); return s.type === "object" || (s.type === "array" && target(s.items!).type === "object") }) && "a query cannot carry an object"
  })).toEqual([])
})

test("commands do not get in each other's way", () => {
  // Values that somebody copies from an answer, and does not type.
  const byHandNames = new Set<Name>(BY_HAND), COPIED = ["digest", "offer", "nonce"]
  const taken = new Map<string, string>([...commands.map(it => [it.name, "cli/"] as const), ...SERVER_COMMANDS.map(name => [name, "linux/"] as const)])
  expect(each((name, it) => [commandName(name), it.command.short].flatMap(word => { if (!word) return []; const other = taken.get(word); taken.set(word, name); return other ? [`${word} is ${other}'s`] : [] }).join(", "))).toEqual(["server.status: server:status is linux/'s"])
  expect(each((_, it) => it.command.args.some(arg => !it.in.properties?.[arg]) && "takes something that is no field")).toEqual([])
  expect(each((_, it) => it.command.also !== undefined && (!it.in.properties?.[it.command.also] || it.command.args.includes(it.command.also)) && "a word behind the others that is no field, or a second time")).toEqual([])
  // Whoever types a command writes what it is about behind it. Only what needs more than one more thing is asked for by name.
  expect(each((name, it) => {
    const missing = (it.in.required ?? []).filter(field => !["project", "seen"].includes(field) && !it.command.args.includes(field)), [only] = missing, schema = only === undefined ? undefined : target(it.in.properties![only]!)
    return it.at === "service" && it.except.command === undefined && !byHandNames.has(name) && missing.length === 1 && schema!.type === "string" && !schema!.enum && !schema!["x-secret"] && !COPIED.includes(only!) && it.command.also === undefined && `wants --${only} and does not take it as a word`
  })).toEqual([])
})

test("rights, undoing and repeating are said", () => {
  expect(each((_, it) => it.effect === "reads" && (it.repeat !== "safe" || it.final || it.undo || it.person) && "reads and changes")).toEqual([])
  expect(each((_, it) => it.undo !== undefined && !isName(it.undo) && `undone by ${it.undo}, which is not there`)).toEqual([])
  expect(each((_, it) => it.undo !== undefined && it.final !== undefined && "can and cannot be undone")).toEqual([])
  // What reaches customers or money, or opens a door, is never done by a program alone.
  const grave: Name[] = ["releases.go_live", "releases.roll_back", "merges.approve", "approvals.give", "limits.set", "autonomy.set", "programs.change", "people.change_role", "connectors.add", "plugins.install", "providers.add", "webhooks.create", "backups.restore", "projects.remove", "updates.install", "publishing.connect", "places.create", "places.allow_alone", "places.remove", "domains.add", "copies.restore"]
  expect(grave.filter(name => !operation(name).person)).toEqual([])
  const never: Name[] = ["asks.settle", "proofs.add", "proofs.remove", "programs.create", "tokens.create", "invites.create", "invites.accept", "secrets.set"]
  expect(never.filter(name => operation(name).person?.ask !== false)).toEqual([])
})

test("lists come in parts, long work gives a job", () => {
  expect(each((name, it) => name.endsWith(".list") && name !== "proofs.list" && nameOf(it.out) === null && !(it.out.properties?.next && it.in.properties?.after) && it.http && "is a list without parts")).toEqual([])
  expect(each((_, it) => it.takes === "long" && nameOf(it.out) !== "Job" && "is long and gives no job")).toEqual([])
  expect(each((_, it) => it.takes === "moment" && nameOf(it.out) === "Job" && !it.http?.path.startsWith("/jobs/") && "gives a job and is not long")).toEqual([])
})

test("short answers name fields that exist", () => {
  const has = (schema: JsonSchema, path: string[]): boolean => {
    const s = target(schema)
    if (!path.length) return true
    if (s.properties?.items && !s.properties[path[0]!]) return has(target(s.properties.items).items!, path)
    const next = s.properties?.[path[0]!]
    return next !== undefined && has(next.anyOf ? next.anyOf[0]! : next, path.slice(1))
  }
  expect(each((_, it) => it.brief?.find(field => !has(it.out, field.split("."))))).toEqual([])
})

test("what is not built says what it waits for, and every need is somebody's", () => {
  const used = new Set(all.flatMap(([, it]) => it.needs))
  expect(Object.keys(needs).filter(id => !used.has(id as never))).toEqual([])
  expect(each((_, it) => !isBuilt(it) && !waitsFor(it).length && "?")).toEqual([])
  // Nothing in Daychain does these yet, so nobody but this folder can: they belong to the calls themselves. Those of messages are answered by the
  // part of the service that was made for them, server/src/messages, which brings its own handlers.
  const own = /^(calls|jobs|asks|proofs|programs|webhooks|operations|events|files|records|messages|channels)\./
  expect(each((name, it) => it.at === "service" && isBuilt(it) && !it.now.length && !own.test(name) && "is offered, but nothing does it")).toEqual([])
})

test("every error says what to do, and each operation knows its own", () => {
  expect(each(name => errorsOf(name).some(error => !error.next || !error.means) && "an error without words")).toEqual([])
  expect(errorsOf("questions.answer").find(error => error.code === "changed")!.means).toContain("not those you saw")
  expect(errorsOf("goals.create").map(error => error.code)).toContain("key-needed")
})

test("the checker finds what is wrong and says it without repeating a secret", () => {
  const goal = operation("goals.create").in
  expect(fault(goal, { project: "p", title: "" })).toEqual({ at: "title", says: "title is empty." })
  expect(fault(goal, { project: "p" })!.says).toBe('"title" is missing.')
  expect(fault(goal, { project: "p", title: "t", budget: 3 })!.says).toContain('There is no "budget" here. Known: ')
  expect(fault(goal, { project: "p", title: "t", budgetUsd: Number.NaN })!.says).toBe("budgetUsd has to be a number.")
  expect(fault(operation("tasks.create").in, { project: "p", goal: "G1", spec: { title: "t", goal: "g", accept: ["a", 3], paths: [] } })!.at).toBe("spec.accept[1]")
  expect(fault(operation("secrets.set").in, { name: "A", value: "x".repeat(20_001) })!.says).not.toContain("xxx")
  expect(fault(operation("tasks.assign").in, { project: "p", task: "T1", pick: null })).toBeNull()
  expect(fault(operation("tasks.assign").in, { project: "p", task: "T1", pick: { program: "codex" } })!.says).toContain("is missing")
  expect(fault(goal, JSON.parse('{"project":"p","title":"t","__proto__":1}'))!.says).toContain("__proto__")
})

test("no shape is unused", () => {
  const used = new Set<string>(["Problem"])
  for (const [, it] of all) for (const side of [it.in, it.out]) walk(side, schema => { if (schema.$ref) used.add(nameOf(schema)!) })
  expect(Object.keys(shapes).filter(name => !used.has(name))).toEqual([])
})
