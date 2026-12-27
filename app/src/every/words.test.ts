// What stands in the box is for people: every operation has a place, a form or a reason, a name for each field, and the same thing
// as a command and as the call of an agent, which do exactly what the form does.

import { describe, expect, it } from "vitest"
import { all, fault, hasWay, isBuilt, operation, sample, type JsonSchema, type Name } from "../../../api/operations"
import { toolsNow } from "../../../api/operations/tools"
import { areaOf, bySubject, entries, findEntries } from "./book"
import { EVENTS } from "./events"
import { fieldsOf, wrongIn, type Field } from "./fields"
import { isNamed, ownHelp } from "./names"
import { pageOf, wayOf } from "./places"
import { carried } from "./Result"
import { askedOf, backOf, helpOf, moreOf, pressOf, sayOf, waitingFor } from "./sentences"
import { fill } from "./stand-in"
import { itemsIn, thingsFor } from "./things"
import { partName, schemaOf } from "./said"
import { commandFor, optionName, quoted, toolFor } from "./ways"

const names = all.map(([name]) => name)
type Inside = { field: Field }
/** The fields of a form with those inside of others. */
const allFields = (name: Name): Inside[] => {
  const down = (fields: readonly Field[]): Inside[] => fields.flatMap((field) => [{ field }, ...("fields" in field.kind ? down(field.kind.fields) : [])])
  return down(fieldsOf(name))
}
/** Words that only somebody who programs would write to a person. */
const CODE = /(?<!\b(?:Git|Open))(?<=[a-z])[A-Z]|_|\bUsd\b|\bMb\b|\bnull\b|undefined/

describe("section 9 of the design", () => {
  it("gives every operation a page, and a form or a reason", () => {
    expect(names.filter((name) => pageOf(name) === null)).toEqual([])
    for (const name of names) {
      const way = wayOf(name)
      if (way.is === "form") expect([name, isBuilt(operation(name))]).toEqual([name, true])
      else if (way.is === "later") expect([name, way.waits.length > 0 && way.waits.every((why) => why.length > 10)]).toEqual([name, true])
      else expect([name, way.why.length > 20]).toEqual([name, true])
    }
  })

  it("shows every operation once, under a subject, and those that work first", () => {
    const listed = bySubject().flatMap((part) => part.entries.map((each) => each.name))
    expect([...listed].sort()).toEqual([...names].sort())
    for (const { title, entries: inside } of bySubject()) {
      expect(title).not.toBe("")
      const firstLater = inside.findIndex((each) => !each.built)
      expect([title, firstLater === -1 || inside.slice(firstLater).every((each) => !each.built)]).toEqual([title, true])
    }
  })
})

describe("the words", () => {
  it("name every field, every choice and every button for a person", () => {
    const loose = names.flatMap((name) => allFields(name).filter(({ field }) => field.kind.is !== "itself" && CODE.test(field.label)).map(({ field }) => `${name}: ${field.label}`))
    expect(loose).toEqual([])
    const unnamed = names.flatMap((name) => fieldsOf(name).filter((field) => field.kind.is !== "itself" && !isNamed(name, field.name)).map((field) => `${name} ${field.name}`))
    expect(unnamed).toEqual([])
    const choices = names.flatMap((name) => allFields(name).flatMap(({ field }) => ("of" in field.kind && Array.isArray(field.kind.of) ? field.kind.of.filter((each: { name: string }) => CODE.test(each.name)).map((each: { name: string }) => `${name} ${field.name}: ${each.name}`) : [])))
    expect(choices).toEqual([])
    for (const name of names) {
      expect([name, pressOf(name).length]).toEqual([name, expect.any(Number)])
      expect([name, pressOf(name).length <= 40 && !CODE.test(pressOf(name)) && !/^(?:yes|ok|submit)$/i.test(pressOf(name))]).toEqual([name, true])
    }
  })

  it("say nothing in plain sight that is only for a program", () => {
    const called = new RegExp(`\\b(?:${names.map((name) => name.replace(".", "\\.")).join("|")})\\b`)
    const seen = names.flatMap((name) => [sayOf(name), moreOf(name).plain, askedOf(name)?.why ?? "", askedOf(name)?.when ?? "", ...waitingFor(name), ...allFields(name).map(({ field }) => field.help)].filter((text) => called.test(text)).map((text) => `${name}: ${text}`))
    expect(seen).toEqual([])
    // What the label says already, and what only a program can say, says nothing to a person. The rest stays.
    expect(helpOf("The goal, by its id.", "Goal")).toBe("")
    expect(helpOf("Whether it is private. If it becomes public later, nothing more is sent.", "The repository is private")).toBe("If it becomes public later, nothing more is sent.")
    expect(helpOf("Left out: all of them. False takes it off.", "Projects")).toBe("Left empty: all of them.")
    expect(helpOf("Work stops there until the next day.", "The most in a day")).toBe("Work stops there until the next day.")
    // Without such a rule nobody saw for a while that every help was gone.
    expect(names.flatMap((name) => fieldsOf(name).filter((field) => field.help && ownHelp(name, field.name) === null)).length).toBeGreaterThan(40)
    expect(names.filter((name) => moreOf(name).plain).length).toBeGreaterThan(30)
  })

  it("are different for each part of one thing that comes back", () => {
    const twice = (name: Name, schema: JsonSchema, deep = 0): string[] => {
      const { properties = {}, items, anyOf = [] } = schemaOf(schema)
      const words = Object.keys(properties).map((field) => partName(field, name))
      const here = words.filter((word, i) => words.indexOf(word) !== i).map((word) => `${name}: ${word}`)
      return deep > 5 ? here : [...here, ...[...Object.values(properties), ...anyOf, ...(items ? [items] : [])].flatMap((inside) => twice(name, inside, deep + 1))]
    }
    expect([...new Set(names.flatMap((name) => twice(name, operation(name).out)))]).toEqual([])
  })

  it("find an operation by its words, by its name and by its command", () => {
    expect(findEntries("goals:create", new Set())[0]?.name).toBe("goals.create")
    expect(findEntries("goals.create", new Set())[0]?.name).toBe("goals.create")
    expect(findEntries("daily limit", new Set()).map((each) => each.name)).toContain("limits.set")
    expect(findEntries("zzqqx", new Set())).toEqual([])
    expect(entries.length).toBe(names.length)
  })
})

describe("the same from somewhere else", () => {
  it("is a command that has every field of the form in it, and nothing of a shell runs", () => {
    for (const name of names) {
      const values = fill(name)
      const text = commandFor(name, values)
      if (!hasWay(operation(name), "command")) {
        expect([name, text]).toEqual([name, null])
        continue
      }
      const { args } = operation(name).command
      const whole = text!.includes("--input -")
      for (const field of Object.keys(values)) if (!args.includes(field)) expect([name, field, whole || new RegExp(`--(?:no-)?${optionName(field)}(?: |$)`).test(text!)]).toEqual([name, field, true])
    }
    expect(quoted("it's $(rm) `x`; && \"")).toBe(`'it'\\''s $(rm) \`x\`; && "'`)
    expect(commandFor("goals.create", { project: "garden-shop", title: "Search; reboot" })).toBe("daychain goals:create 'Search; reboot' --project garden-shop")
    expect(commandFor("goals.create", { project: "garden-shop" })).toContain("<title>")
  })

  it("is a call that the tool of an agent takes", () => {
    const tools = new Map(toolsNow(() => true).map((tool) => [tool.name as string, tool]))
    for (const name of names) {
      const it = operation(name)
      const found = toolFor(name, fill(name))
      if (!hasWay(it, "agent") || it.person?.ask === false) {
        expect([name, found]).toEqual([name, null])
        continue
      }
      const tool = tools.get(found!.tool)
      expect([name, !!tool]).toEqual([name, true])
      expect([name, Object.keys(found!.input).filter((field) => !Object.hasOwn(tool!.in.properties ?? {}, field))]).toEqual([name, []])
    }
  })
})

describe("what stands here once more", () => {
  // As text: the contract names the terminal of Node, and nothing of that belongs into the app.
  const contract = Object.values(import.meta.glob<string>("../../../api/contract.ts", { query: "?raw", import: "default", eager: true }))[0]!

  it("is what the contract has: every event and the names of options", () => {
    const list = /export const EVENT_TYPES = \[([^\]]+)\]/.exec(contract)![1]!
    expect(Object.keys(EVENTS)).toEqual([...list.matchAll(/"([^"]+)"/g)].map((found) => found[1]))
    expect(contract).toContain("export const optionName = (field: string): string => field.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)")
    expect(optionName("budgetUsd")).toBe("budget-usd")
  })
})

describe("taking it back", () => {
  it("is about what was just made, and never about the id of something else", () => {
    expect(carried("goals.cancel", { project: "p", title: "Search" }, { id: "G7" }).goal).toBe("G7")
    expect(carried("tasks.cancel", { project: "p", goal: "G7" }, { id: "T1" })).toMatchObject({ goal: "G7", task: "T1" })
    expect(carried("webhooks.remove", {}, { webhook: { id: "w" } }).webhook).toBeUndefined()
    // An invitation is not a person, and what is joined is not joined with itself.
    expect(carried("people.remove", {}, { id: "in_3" })).toEqual({})
    expect(carried("improvements.join", { improvement: "I1" }, { id: "I1" })).toEqual({ improvement: "I1" })
    // What was chosen in the form stays, whatever the answer calls itself.
    expect(carried("goals.pause", { goal: "G7" }, { id: "other" }).goal).toBe("G7")
  })

  it("leads to an operation that is there, or says why it cannot be", () => {
    for (const name of names) {
      const back = backOf(name)
      if (back.is === "never") expect([name, back.why.length > 10]).toEqual([name, true])
      if (back.is === "by") {
        const input = carried(back.name, fill(name), sample(operation(name).out))
        const known = operation(back.name).in.properties ?? {}
        for (const [field, value] of Object.entries(input)) if (Object.hasOwn(known, field) && field === areaOf(back.name).replace(/s$/, "")) expect([name, fault(known[field]!, value)]).toEqual([name, null])
      }
    }
  })
})

describe("a model that is written by hand", () => {
  it("takes its program from what runs models, and only the own name of the model", () => {
    const [program] = thingsFor("tasks.assign", "program", "pick")!
    const [model] = thingsFor("tasks.assign", "model", "pick")!
    expect(itemsIn(program!, { items: [{ program: "codex", state: "ok", says: "Signed in." }] })).toEqual([{ id: "codex", title: "codex", says: "Signed in." }])
    const listed = [{ id: "codex/gpt", label: "Codex, gpt", provider: "codex" }, { id: "acme/north/large", label: "Large", provider: "acme" }, { id: "codex", label: "Codex", provider: "codex" }]
    expect(itemsIn(model!, { items: listed }).map(({ id }) => id)).toEqual(["gpt", "north/large"])
  })
})

describe("a new operation", () => {
  it("has the catalogue's own example as a form that is right", () => {
    const faults = names.flatMap((name) => Object.entries(wrongIn(name, (operation(name) as { example?: Record<string, unknown> }).example ?? fill(name))).filter(([, says]) => says).map(([at, says]) => `${name} ${at}: ${says}`))
    expect(faults).toEqual([])
  })
})
