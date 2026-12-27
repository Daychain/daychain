// The box does everything that the factory can. The form of every operation is opened, each that works is filled in the way a
// person would and sent, and what arrives is judged by the catalogue itself, in api/fake.ts.

import { cleanup, render, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { all, fault, isBuilt, operation, sample, type Name } from "../../../api/operations"
import { isName } from "../calls/line"
import { FactoryContext } from "../here"
import { beforeOf } from "./before"
import { fieldsOf, wrongIn, type Field } from "./fields"
import { Form } from "./Form"
import { wayOf } from "./places"
import { factoryOf, fill, stopAll } from "./stand-in"
import { at, type Values } from "./things"

// An operation that is built before the table of the app is made again gets its row here, so that its form is tried as well.
// dev/names.test.ts holds the table itself.
vi.mock("../calls/table", async (real) => {
  const { TABLE, ...rest } = await real<typeof import("../calls/table")>()
  const { all, isBuilt } = await import("../../../api/operations")
  const late = all.flatMap(([name, it]) => {
    if (Object.hasOwn(TABLE, name) || !isBuilt(it) || !it.http || it.at !== "service") return []
    const way = it.gives === "stream" ? "live" : it.gives === "file" ? "file" : it.body ? "send" : it.effect === "reads" ? (it.http.method === "GET" ? "get" : "ask") : it.repeat === "safe" ? "safe" : "once"
    return [[name, `${way} ${it.http.path.replace("/projects/{project}", "~")}`]]
  })
  return { ...rest, TABLE: { ...TABLE, ...Object.fromEntries(late) } }
})

const names = all.map(([name]) => name)
const inside = (fields: readonly Field[]): Field[] => fields.flatMap((field) => [field, ...("fields" in field.kind ? inside(field.kind.fields) : [])])
const noop = () => {}
/** What somebody chooses who chooses from a list: one that is on it. The app looks there for what goes along with a yes. */
const chosen = (name: Name): Values => {
  const { pick, read, via } = beforeOf(name) ?? {}
  const by = via?.by ?? (typeof pick === "object" ? pick.by : null)
  return by ? { [by]: at(sample(operation(via?.read ?? read!).out), "items.0.id") } : {}
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  Element.prototype.scrollIntoView = noop
  URL.createObjectURL = () => "blob:made-up"
  URL.revokeObjectURL = noop
})
afterEach(() => {
  cleanup()
  stopAll()
  vi.restoreAllMocks()
})

describe("the form of every operation", () => {
  it("takes what its own fields give, all of them and only the needed ones", () => {
    const faults = names.filter((name) => ["form", "later"].includes(wayOf(name).is)).flatMap((name) =>
      ([undefined, "needed"] as const).flatMap((only) => {
        const itself = new Set(fieldsOf(name).filter(({ kind }) => kind.is === "itself" || kind.is === "secret").map((field) => field.name))
        return Object.entries(wrongIn(name, fill(name, undefined, {}, only))).filter(([at]) => !itself.has(at)).map(([at, says]) => `${name} ${only ?? "all"} ${at}: ${says}`)
      }),
    )
    expect(faults).toEqual([])
  })

  it("has something to fill in for every field that the app does not know by itself", () => {
    const left = names.flatMap((name) => (wayOf(name).is === "form" ? fieldsOf(name) : []).filter((field) => field.must && field.kind.is === "itself").flatMap((field) => (Object.hasOwn(beforeOf(name)?.gives ?? {}, field.name) ? [] : [`${name} ${field.name}`])))
    expect(left).toEqual([])
  })

  it("never asks for a secret in an ordinary field", () => {
    for (const name of names) for (const field of inside(fieldsOf(name))) if (field.schema["x-secret"]) expect([name, field.kind.is]).toEqual([name, "secret"])
  })

  it(`opens for all ${names.length}, and each that works is sent and not refused for its form`, { timeout: 120_000 }, async () => {
    const works = names.filter((name) => wayOf(name).is === "form" && isName(name))
    expect(names.filter((name) => wayOf(name).is === "form" && !isName(name))).toEqual([])
    expect(works.length).toBeGreaterThan(150)
    const sent: Name[] = []
    for (let from = 0; from < names.length; from += 40) {
      const some = names.slice(from, from + 40)
      const { factory, came, refused } = factoryOf()
      const view = render(
        <FactoryContext value={factory}>
          {some.map((name) => (
            <section key={name} data-testid={name}>
              <Form name={name} filled={{ ...fill(name), ...chosen(name) }} around={{}} onChange={noop} onOpen={noop} />
            </section>
          ))}
        </FactoryContext>,
      )
      const buttonOf = (name: Name) => within(view.getByTestId(name)).queryAllByRole("button").find((each) => (each as HTMLButtonElement).type === "submit")
      const mine = some.filter((name) => works.includes(name))
      for (const name of some.filter((each) => !mine.includes(each))) {
        expect([name, buttonOf(name)]).toEqual([name, undefined])
        expect(view.getByTestId(name).textContent?.length).toBeGreaterThan(10)
      }
      await waitFor(() => expect(mine.filter((name) => buttonOf(name)?.getAttribute("aria-disabled") !== null && buttonOf(name)?.getAttribute("aria-disabled") !== "false")).toEqual([]), { timeout: 8_000 })
      const before = came.length
      for (const name of mine) buttonOf(name)!.click()
      await waitFor(() => expect(mine.filter((name) => !came.slice(before).some((each) => each.name === name && !each.tried))).toEqual([]), { timeout: 8_000 })
      expect(refused).toEqual([])
      for (const name of mine) {
        const real = came.slice(before).find((each) => each.name === name && !each.tried)!
        expect([name, fault(operation(name).in, real.input)]).toEqual([name, null])
        if (operation(name).effect !== "changes") continue
        // Exactly this was tried before it was done.
        expect([name, came.filter((each) => each.name === name && each.tried).map((each) => each.input)]).toEqual([name, expect.arrayContaining([real.input])])
      }
      sent.push(...mine)
      cleanup()
      stopAll()
    }
    expect(sent).toEqual(works)
    expect(works.filter((name) => !isBuilt(operation(name)))).toEqual([])
  })
})
