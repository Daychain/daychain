import { afterAll, afterEach, describe, expect, test } from "bun:test"
import { BY_HAND, type WayCommand } from "../../api/contract"
import { fakeClient, type FakeOptions } from "../../api/fake"
import { all, commandName, isBuilt, operation, sample, today, type Name } from "../../api/operations"
import { commands as own, shared } from "../../cli/src/commands"
import { CallError, problem } from "../../api/ends"
import { duration } from "../cli/input"
import { exampleOf, madeCommands, optionsFor, shownBy } from "../cli/made"
import { wayCommands } from "../src/commands"
import { context, throwaway, trouble, withClient } from "./help"

let close = (): void => {}
afterEach(() => close())
const fake = (o: FakeOptions = {}) => { const client = fakeClient({ all: true, ...o }); close = withClient(client); return client }
/** The words of a line, as a shell reads them. */
const words = (line: string): string[] => [...line.matchAll(/(?:'[^']*'|\\'|[^\s'\\])+/g)].map(([word]) => word.replace(/'([^']*)'|\\(')/g, (_, quoted?: string, one?: string) => quoted ?? one ?? ""))
const named = (list: WayCommand[], name: string): WayCommand => list.find(command => command.name === name)!

describe("the catalogue as commands", () => {
  const ways = wayCommands()
  test("every built operation has a command, and none that is not built", () => {
    const expected = all.filter(([, it]) => isBuilt(it) && it.except.command === undefined).map(([name]) => commandName(name))
    expect(expected.length).toBeGreaterThan(100)
    expect(ways.map(way => way.name).filter(name => name.includes(":") || expected.includes(name)).sort()).toEqual([...expected].sort())
  })
  test("no two have the same name, and none has the name of a command that is there", () => {
    const names = [...ways.flatMap(way => [way.name, ...(way.short ? [way.short] : [])]), ...own.map(command => command.name), "help", "list"]
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([])
  })
  test("no option has the name of one that every command has", () => {
    const taken = [...Object.keys(shared)]
    // `connect` and the others write their options by hand and are looked at here as well.
    expect(ways.flatMap(way => Object.keys(way.options ?? {}).filter(option => taken.includes(option)).map(option => `${way.name} --${option}`))).toEqual([])
  })
  test("everything has a sentence, and no sentence has a full stop at the end", () => { for (const way of ways) expect([way.name, way.about.length > 10, way.about.endsWith(".")]).toEqual([way.name, true, false]) })
})

describe("the example of every operation, typed as a command, gives the same input as the schema's example", () => {
  // Also those that are not built yet: the day they are, their commands are right.
  const commands = new Map(madeCommands(() => true)), { home, done } = throwaway()
  afterAll(done)
  for (const [name, command] of commands) test(name, async () => {
    const it = operation(name), example = today(it.example) as Record<string, unknown>, fields = it.in.properties ?? {}, client = fake(), secret = Object.entries(fields).find(([, schema]) => schema["x-secret"])?.[0]
    const extra = [...("project" in fields && !it.command.args.includes("project") && example["project"] !== undefined ? ["--project", String(example["project"])] : []), ...("seen" in fields ? ["--seen", String(example["seen"] ?? "sha256:abc")] : []), ...(it.gives === "file" ? ["--out", `${name}.out`] : [])]
    // The stand-in has no bytes to give, so a file ends with a complaint about them. What was asked for counts here.
    await command.run(context(command, [...words(exampleOf(name)).slice(2), ...extra], { folder: home, ...(secret ? { input: String(example[secret]) } : {}) })).catch(error => { if (it.gives !== "file") throw error })
    expect(client.asked.findLast(call => call.name === name)?.input).toEqual({ ...example, ...("seen" in fields && example["seen"] === undefined ? { seen: "sha256:abc" } : {}) })
  })
})

describe("how a command ends", () => {
  const goal = named(wayCommands(), "goals:create")
  test("a request that needs a person: code 3, and the code is the last line", async () => {
    const ask = sample(operation("asks.get").out) as never
    fake({ answer: () => ({ got: "ask", ask }) })
    const c = context(goal, ["x", "--project", "p"]), { code } = await goal.run(c)
    expect(code).toBe(3)
    expect(c.out().trimEnd().split("\n").at(-1)).toBe("K7QM")
  })
  test("a refusal: code 1, the factory's words and what to do next, on standard error", async () => {
    fake({ answer: () => ({ got: "problem", problem: problem("limit", "The budget is over.") }) })
    const c = context(goal, ["x", "--project", "p"]), { code, data } = await goal.run(c)
    expect([code, c.out()]).toEqual([1, ""])
    expect(c.err()).toContain("The budget is over.")
    expect(data["problem"]).toMatchObject({ code: "limit" })
  })
  test("called wrongly: code 2 in the words of the command line, and nothing is sent", async () => {
    const client = fake()
    for (const [argv, says] of [[["x", "--project", "p", "--budget-usd", "five"], "--budget-usd has to be a number"], [["--project", "p"], "<title> is missing."], [["x", "--project", "p", "--key", "a b"], "A key has 8 to 200 characters"]] as const) {
      const error = await trouble(goal.run(context(goal, [...argv])))
      expect([error.message, error.code]).toEqual([expect.stringContaining(says), 2])
    }
    expect(client.asked).toEqual([])
  })
  test("--try changes nothing and says what would happen", async () => {
    const client = fake(), c = context(goal, ["x", "--project", "p", "--try"])
    expect((await goal.run(c)).code).toBe(0)
    expect(client.asked[0]!.options).toMatchObject({ try: true })
  })
  test("--input gives the whole input, and an option wins over it", async () => {
    const client = fake()
    await goal.run(context(goal, ["--input", "-", "--budget-usd", "3"], { input: '{"project":"p","title":"From a file","budgetUsd":9}' }))
    expect(client.asked[0]!.input).toEqual({ project: "p", title: "From a file", budgetUsd: 3 })
  })
  test("without --project it is the only one, and with several it is never a guess", async () => {
    const list = (...ids: string[]) => ({ items: ids.map(id => ({ ...(sample(operation("projects.list").out) as { items: object[] }).items[0], id, name: id })), next: null, mark: null }) as never
    let client = fake({ data: { "projects.list": list("garden-shop") } })
    await goal.run(context(goal, ["x"]))
    expect(client.asked.at(-1)!.input).toEqual({ project: "garden-shop", title: "x" })
    close()
    client = fake({ data: { "projects.list": list("a", "b") } })
    const error = await trouble(goal.run(context(goal, ["x"])))
    expect([error.code, error.next]).toEqual([2, expect.stringContaining("a, b")])
  })
  test("a secret on the command line is refused, and its value is not repeated", async () => {
    const command = new Map(madeCommands(() => true)).get("proofs.add") ?? named(wayCommands(), "proofs:add")
    for (const [name, it] of all) for (const [field, schema] of Object.entries(it.in.properties ?? {})) if (schema["x-secret"] && !it.command.args.includes(field) && !(BY_HAND as readonly string[]).includes(name)) {
      fake()
      const made = new Map(madeCommands(() => true)).get(name)
      if (!made) continue
      const error = await trouble(made.run(context(made, [`--${field.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`, "correct-horse-battery", "--project", "p"].filter((word, index) => index < 2 || "project" in (made.options ?? {}) || (word !== "--project" && word !== "p")))))
      expect(error.message).toContain("cannot stand on the command line")
      expect(`${error.message} ${error.next}`).not.toContain("correct-horse")
    }
    expect(command).toBeDefined()
  })
  test("the digest of what somebody saw is never filled in without showing it", async () => {
    fake()
    const answer = named(wayCommands(), "questions:answer"), error = await trouble(answer.run(context(answer, ["Q3", "--project", "p", "--text", "yes"])))
    expect([error.message, error.next]).toEqual(["--seen is missing.", expect.stringContaining("daychain questions:get Q3 --json")])
  })
  test("every operation that wants such a digest has one that shows it", () => {
    for (const [name, it] of all) if (isBuilt(it) && it.in.required?.includes("seen") && !(BY_HAND as readonly string[]).includes(name)) expect([name, shownBy(name) ?? (all.some(([other]) => other === name.replace(/\..*/, ".list")) ? "list" : null)]).not.toEqual([name, null])
  })
})

describe("waiting", () => {
  const wait = named(wayCommands(), "events:wait"), answers = (list: { reached: boolean; state: string }[]) => { let at = 0; return () => ({ words: `step ${at}`, now: null, mark: `ev_${at}`, ...list[Math.min(at++, list.length - 1)]! }) as never }
  test("asks again until it is so, and says how it ended", async () => {
    for (const [last, code] of [["done", 0], ["failed", 1], ["needs-you", 3]] as const) {
      const client = fake({ data: { "events.wait": answers([{ reached: false, state: "waiting" }, { reached: true, state: last }]) } }), c = context(wait, ["G12", "--project", "p"])
      expect((await wait.run(c)).code).toBe(code)
      expect(client.asked.filter(call => call.name === "events.wait").length).toBe(2)
      close()
    }
  })
  test("the time is over: code 4", async () => {
    fake({ data: { "events.wait": () => { Bun.sleepSync(30); return { reached: false, state: "waiting", words: "", now: null, mark: "ev_1" } as never } } })
    expect((await wait.run(context(wait, ["G12", "--project", "p", "--at-most", "0.05s"]))).code).toBe(4)
  })
  test("a goal with --wait gives the code of its end", async () => {
    const goal = named(wayCommands(), "goals:create")
    fake({ data: { "events.wait": answers([{ reached: true, state: "needs-you" }]) } })
    expect((await goal.run(context(goal, ["x", "--project", "p", "--wait"]))).code).toBe(3)
  })
  test("times as people write them", async () => {
    expect([duration("90s", "x"), duration("1.5h", "x"), duration("1d", "x")]).toEqual([90_000, 5_400_000, 86_400_000])
    for (const wrong of ["", "5", "-3m", "0s", "3 m", "m"]) expect(() => duration(wrong, "--at-most")).toThrow("--at-most is a time")
  })
})

test("optionsFor leaves out what cannot be used", () => {
  expect(Object.keys(optionsFor("factory.status"))).not.toContain("try")
  expect(Object.keys(optionsFor("tasks.retry" as Name))).toContain("try")
  expect(new CallError(problem("limit", "x")).problem.code).toBe("limit")
})
