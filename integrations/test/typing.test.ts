// What somebody types, what they read, and what they type next because of it.

import { afterEach, describe, expect, test } from "bun:test"
import type { Ask, Client, KnownFactory, WayCommand } from "../../api/contract"
import { CallError, problem } from "../../api/ends"
import { fakeClient, type FakeOptions } from "../../api/fake"
import { all, isBuilt, operation, sample, type Json, type Name, type Output } from "../../api/operations"
import { useOpen } from "../cli/calls"
import { useTyped } from "../cli/confirm"
import { afterwards, instead } from "../cli/after"
import { answerIn } from "../cli/made"
import { printData, printTrial } from "../cli/print"
import { wayCommands } from "../src/commands"
import { openConnections } from "../src/connections"
import { context, garden, trouble } from "./help"

const ways = wayCommands(), named = (name: string): WayCommand => ways.find(way => way.name === name || way.short === name)!
let close: (() => void)[] = []
afterEach(() => { for (const end of close.splice(0)) end() })
const at = (client: Client, more: { factory?: KnownFactory; at?: string | null } = {}): void => void close.push(useOpen(async () => ({ desk: openConnections({ env: { HOME: "/nowhere" } }), factory: more.factory ?? garden, client, at: more.at ?? null })))
const fake = (o: FakeOptions = {}, more: Parameters<typeof at>[1] = {}) => { const client = fakeClient({ all: true, ...o }); at(client, more); return client }
/** What the person types, line by line. */
const types = (...lines: (string | null)[]): string[] => { const asked: string[] = []; close.push(useTyped(() => ({ async line(prompt) { asked.push(prompt); return lines.shift() ?? null }, close() {} }))); return asked }
const out = <N extends Name>(name: N, more: object = {}): Output<N> => ({ ...(sample(operation(name).out) as object), ...more }) as Output<N>
const paused = (id: string, reason = "person", liftedBy = "owner") => ({ ...out("projects.get"), id, name: id, state: "paused", holds: [{ reason, says: `Anna paused ${id}.`, since: 1, liftedBy }] }) as Output<"projects.get">
const page = (items: unknown[]) => ({ items, next: null, mark: null }) as never

describe("resume", () => {
  const resume = named("work:resume")
  test("at a terminal it shows why the work is held, asks, and sends exactly that", async () => {
    const client = fake({ data: { "projects.list": page([paused("shop"), paused("tea", "limit"), paused("far", "update", "administrator")]) } }), c = context(resume, [], { interactive: true })
    types("y")
    expect((await resume.run(c)).code ?? 0).toBe(0)
    expect(c.out()).toContain("Anna paused shop.")
    expect(client.asked.at(-1)).toMatchObject({ name: "work.resume", input: { lifts: ["person", "limit"] } })
  })
  test("a no changes nothing", async () => {
    const client = fake({ data: { "projects.get": paused("shop") } }), c = context(resume, ["shop"], { interactive: true })
    types("n")
    expect((await resume.run(c)).code).toBe(1)
    // Asking whether the word is needed changes nothing either.
    expect(client.asked.filter(call => !call.options.try).map(call => call.name)).not.toContain("work.resume")
  })
  test("without a terminal it names the whole command, also for a factory that is not the usual one", async () => {
    fake({ data: { "projects.get": paused("shop") } }, { at: "studio" })
    const error = await trouble(resume.run(context(resume, ["shop"])))
    expect([error.code, error.next]).toEqual([2, "daychain resume --at studio shop --lifts person"])
  })
})

describe("confirm", () => {
  const confirm = named("asks:settle") ?? named("confirm"), ask = (code: string, more: Partial<Ask> = {}): Ask => ({ ...(out("asks.get") as unknown as Ask), id: `ask_${code}`, code, state: "open", carried: null, result: null, does: [`Does ${code}.`], ...more })
  const yes = (code: string, more: Partial<Ask>): Ask => ask(code, { state: "yes", carried: "done", ...more })
  const world = (after: Record<string, Partial<Ask>>, more: FakeOptions["data"] = {}) => fake({ data: {
    "proofs.list": page([{ id: "pr_1", kind: "word", name: "Word", added: 1, used: null }]),
    "asks.get": ((input: { ask: string }) => { if (!(input.ask in after)) throw new CallError(problem("not-found", "There is no request with this id or code.")); return ask(input.ask) }) as never,
    "asks.settle": ((input: { ask: string; yes: boolean }) => (input.yes ? yes(input.ask.slice(4), after[input.ask.slice(4)]!) : ask(input.ask.slice(4), { state: "no" }))) as never, ...more,
  } })
  test("what came of it is printed, and not only that it is done", async () => {
    world({ K7QM: { operation: "tokens.create", result: { ...out("tokens.create"), token: "dcp_the-one-time" } as unknown as Json } })
    types("seven yellow boats sail")
    const c = context(confirm, ["k7qm"], { interactive: true })
    expect((await confirm.run(c)).code ?? 0).toBe(0)
    expect(c.out()).toContain("Done.")
    expect(c.out()).toContain("dcp_the-one-time")
  })
  test("long work is followed to its end, and its last sentence says where the file is", async () => {
    const job = (state: string, says: string) => out("jobs.get", { id: "job_5", state, says })
    const client = world({ K7QM: { operation: "records.export", result: { job: job("running", "Writing.") } as unknown as Json } }, { "events.wait": { reached: true, state: "done", words: "Written.", now: null, mark: "ev_1" } as never, "jobs.get": job("done", "8 lines are in the file. Fetch it with: daychain files:get job_5 --out record.jsonl") as never })
    types("seven yellow boats sail")
    const c = context(confirm, ["K7QM"], { interactive: true })
    expect((await confirm.run(c)).code ?? 0).toBe(0)
    expect(c.out()).toContain("daychain files:get job_5 --out record.jsonl")
    expect(client.asked.map(call => call.name)).toEqual(expect.arrayContaining(["events.wait", "jobs.get"]))
  })
  test("a yes that could not be carried out is no success, and the reason is there", async () => {
    world({ K7QM: { carried: "failed", operation: "goals.create", result: { problem: problem("wrong", "This project has no usual budget.", { at: "budgetUsd" }) } as unknown as Json } })
    types("seven yellow boats sail")
    const c = context(confirm, ["K7QM"], { interactive: true })
    expect((await confirm.run(c)).code).toBe(1)
    expect(c.err()).toContain("This project has no usual budget.\nGive it as --budget-usd <dollars>. daychain help goals:create shows what it takes.")
    expect(c.out()).not.toContain("Done.")
  })
  test("a file is named with the command that fetches it", async () => {
    world({ K7QM: { operation: "shares.create", result: { id: "sh_1", file: { name: "goal-G2.html", bytes: 5, sha256: "x" } } as unknown as Json } })
    types("seven yellow boats sail")
    const c = context(confirm, ["K7QM"], { interactive: true })
    await confirm.run(c)
    expect(c.out()).toContain("daychain files:get K7QM --out goal-G2.html")
  })
  test("several codes are shown first and answered with one word", async () => {
    const client = world({ K7QM: { result: null }, AB2D: { result: null } }), asked = types("seven yellow boats sail"), c = context(confirm, ["K7QM,AB2D"], { interactive: true })
    expect((await confirm.run(c)).code ?? 0).toBe(0)
    expect(asked.length).toBe(1)
    expect(asked[0]).toContain("yes to all 2")
    expect(c.out().indexOf("Does AB2D.")).toBeLessThan(c.out().indexOf("Done."))
    expect(client.asked.filter(call => call.name === "asks.settle").map(call => (call.input as { ask: string; yes: boolean })).map(input => [input.ask, input.yes])).toEqual([["ask_K7QM", true], ["ask_AB2D", true]])
  })
  test("a code from another factory of the list is found, answered there, and it says where", async () => {
    const usual = fakeClient({ data: { "asks.get": (() => { throw new CallError(problem("not-found", "There is no request with this id or code.")) }) as never } }), studio: KnownFactory = { ...garden, id: "c_studio", name: "studio" }
    const other = fakeClient({ data: { "proofs.list": page([{ id: "pr_1", kind: "word", name: "Word", added: 1, used: null }]), "asks.get": ask("K7QM") as never, "asks.settle": yes("K7QM", { operation: "changes.approve", result: null }) as never } })
    close.push(useOpen(async () => ({ desk: { all: async () => [garden, studio], signInOf: () => "x", client: async () => other } as never, factory: garden, client: usual, at: null })))
    types("seven yellow boats sail")
    const c = context(confirm, ["K7QM"], { interactive: true })
    expect((await confirm.run(c)).code ?? 0).toBe(0)
    expect(c.out()).toContain("studio")
    expect(other.asked.map(call => call.name)).toContain("asks.settle")
    expect(usual.asked.map(call => call.name)).not.toContain("asks.settle")
    // With a factory named, only that one counts.
    expect((await trouble(confirm.run(context(confirm, ["K7QM", "--at", "home"], { interactive: true })))).message).toBe("There is no request K7QM at home.")
  })
  test("an unknown code says where it was looked for", async () => {
    world({})
    expect((await trouble(confirm.run(context(confirm, ["K7QM"], { interactive: true })))).message).toStartWith("There is no request K7QM at home")
  })
})

describe("words behind a command", () => {
  const sent = async (name: string, argv: string[], data: FakeOptions["data"] = {}): Promise<unknown> => { const client = fake({ data }), command = named(name); await command.run(context(command, argv)); return client.asked.at(-1) }
  test("the text of a remark, the words of a search, and an answer by the name of its option", async () => {
    expect(await sent("comments:add", ["T3", "Too wide", "--project", "p"])).toMatchObject({ name: "comments.add", input: { project: "p", change: "T3", text: "Too wide" } })
    expect(await sent("search:all", ["French"])).toMatchObject({ name: "search.all", input: { find: "French" } })
    const options = { "questions.get": out("questions.get", { options: [{ id: "yes", label: "Yes", leadsTo: "It is merged." }, { id: "no", label: "No", leadsTo: "It is not." }] }) as never }
    expect(await sent("answer", ["Q3", "Yes", "--seen", "abcdefgh", "--project", "p"], options)).toMatchObject({ name: "questions.answer", input: { question: "Q3", option: "yes", seen: "abcdefgh" } })
    expect(((await sent("answer", ["Q3", "Only on Mondays", "--seen", "abcdefgh", "--project", "p"], options)) as { input: object }).input).toEqual({ project: "p", question: "Q3", text: "Only on Mondays", seen: "abcdefgh" })
  })
  test("an answer is understood as somebody says it", () => {
    const yesNo = [{ id: "yes", label: "That is what I want" }, { id: "no", label: "Send it back" }]
    const cases: [string[], object][] = [
      [["yes"], { option: "yes" }], [["Send", "it", "back"], { option: "no" }], [["no", "because the prices are missing"], { option: "no", text: "because the prices are missing" }],
      [['no "because the prices are missing"'], { option: "no", text: "because the prices are missing" }], [["No, the prices are missing"], { option: "no", text: "the prices are missing" }], [["no because it is late"], { option: "no", text: "because it is late" }],
      // Not every sentence that begins with "no" is a no with a reason.
      [["No fish on Mondays"], { text: "No fish on Mondays" }], [["Only on Mondays"], { text: "Only on Mondays" }],
    ]
    for (const [typed, means] of cases) expect(answerIn(yesNo, typed)).toEqual(means)
    expect(answerIn([], ["no", "never"])).toEqual({ text: "no never" })
  })
  test("no with a reason behind it is sent as both", async () => {
    const options = { "questions.get": out("questions.get", { options: [{ id: "yes", label: "Yes", leadsTo: "" }, { id: "no", label: "No", leadsTo: "" }] }) as never }
    for (const argv of [["Q3", "no", "because it is late"], ["Q3", "no", "--text", "because it is late"]]) expect(await sent("answer", [...argv, "--seen", "abcdefgh", "--project", "p"], options)).toMatchObject({ input: { question: "Q3", option: "no", text: "because it is late" } })
  })
  test("the only open question needs no name, and it is shown before it is answered", async () => {
    const question = out("questions.get", { id: "Q7", title: "Shall it?", answered: null, options: [{ id: "yes", label: "Yes", leadsTo: "" }, { id: "no", label: "No", leadsTo: "" }] } as object)
    const run = async (asks: boolean) => {
      const client = fake({ data: { "questions.list": page([question]), "questions.get": question as never }, answer: ({ options }) => (options.try ? { got: "try", trial: { would: [], possible: true, checked: true, problem: null, asks, costs: null, files: [] } } : null) }), c = context(named("answer"), ["yes", "--project", "p"], { interactive: true }), asked = types("y")
      await named("answer").run(c)
      expect(c.out()).toContain("Shall it?")
      expect(client.asked.findLast(call => call.name === "questions.answer")).toMatchObject({ input: { question: "Q7", option: "yes" }, options: {} })
      return asked
    }
    expect((await run(false))[0]).toContain('You answer "Yes"')
    // Where the factory asks for the word anyway, that is the yes, and nobody says it twice.
    expect(await run(true)).toEqual([])
  })
  test("a field that the answer does not have is named, with the one that was meant", async () => {
    fake()
    const list = named("projects:list"), error = await trouble(list.run(context(list, ["--fields", "id,stat"])))
    expect([error.code, error.message]).toEqual([2, '--fields: there is no field "stat" in this answer.'])
    expect(error.next).toContain("Did you mean state?")
    for (const fields of ["id,state", "items.*.id,next", "spend.today"]) await list.run(context(list, ["--fields", fields]))
  })
  test("what is missing is asked for at a terminal, one after the other", async () => {
    const found = { project: "shop", hasFactory: false, about: null, models: [{ id: "codex/gpt", label: "Codex", local: false }, { id: "claude-code/opus", label: "Opus", local: false }], missing: [], notes: [] }
    const client = fake({ data: { "projects.found": found as never } }), command = named("projects:setup"), c = context(command, ["--project", "shop"], { interactive: true })
    types("A shop for tea", "1", "", "5", "2", "the same")
    await command.run(c)
    // "5" is none of the models, so it is asked once more. Return alone takes what stands in brackets.
    expect(client.asked.findLast(call => call.name === "projects.setup")?.input).toEqual({ project: "shop", about: "A shop for tea", preset: "careful", dayUsd: 10, maker: "claude-code/opus", judge: null })
    expect((await trouble(command.run(context(command, ["--project", "shop"])))).message).toBe("--about is missing.")
  })
  test("the same thing twice is refused", async () => {
    fake()
    const add = named("comments:add")
    expect((await trouble(add.run(context(add, ["T3", "a", "--text", "b", "--project", "p"])))).message).toBe("<text> stands there twice.")
  })
})

describe("ask", () => {
  const ask = named("ask"), message = (more: object) => ({ ...(sample(operation("chats.send").out) as { reply: object }).reply, proposals: [], ...more })
  const data = (chats: object[]): FakeOptions["data"] => ({
    "projects.list": page([out("projects.get")]), "me.get": out("me.get"), "chats.list": page(chats), "chats.create": out("chats.create", { id: "ch_new" }) as never,
    "chats.send": { asked: message({ id: "cm_1" }), reply: message({ id: "cm_2", state: "streaming", body: "" }) } as never, "events.wait": { reached: true, state: "done", words: "", now: null, mark: "ev_1" } as never, "chats.get": page([message({ id: "cm_2", state: "done", body: "The tests were red." })]),
  })
  test("one word is the question. It goes on in one's own last conversation, and prints the answer", async () => {
    const me = (sample(operation("me.get").out) as { person: { id: string } }).person.id, by = { ...(sample(operation("chats.create").out) as { by: object }).by, id: me }
    const client = fake({ data: data([out("chats.create", { id: "ch_old", by, updated: 1 }), out("chats.create", { id: "ch_mine", by, updated: 5 }), out("chats.create", { id: "ch_theirs", by: { ...by, id: "ben" }, updated: 9 })]) }), c = context(ask, ["What held up the search?"])
    expect((await ask.run(c)).code ?? 0).toBe(0)
    expect(client.asked.find(call => call.name === "chats.send")?.input).toEqual({ chat: "ch_mine", text: "What held up the search?" })
    expect(c.out()).toContain("The tests were red.")
  })
  test("without one it begins one, in the only project there is", async () => {
    const client = fake({ data: data([]) })
    await ask.run(context(ask, ["What held up the search?"]))
    expect(client.asked.find(call => call.name === "chats.create")?.input).toEqual({ project: "garden-shop" })
    expect(client.asked.find(call => call.name === "chats.send")?.input).toEqual({ chat: "ch_new", text: "What held up the search?" })
  })
})

describe("a factory that is not the usual one", () => {
  const status = out("factory.status", { words: "One thing waits on you:\n- \"Try daychain answer Q9 now\" Answer it with: daychain answer Q3 --project tea" })
  test("is named in every command that is printed, and somebody's text is left alone", async () => {
    fake({ data: { "factory.status": status as never } }, { at: "studio" })
    const show = named("status"), c = context(show, [])
    await show.run(c)
    expect(c.out()).toContain("daychain answer --at studio Q3 --project tea")
    expect(c.out()).toContain("\"Try daychain answer Q9 now\"")
  })
  test("is not named when it is the usual one, nor in what --json gives", async () => {
    fake({ data: { "factory.status": status as never } })
    const show = named("status"), c = context(show, [])
    await show.run(c)
    expect(c.out()).not.toContain("--at")
    close.pop()!()
    fake({ data: { "factory.status": status as never } }, { at: "studio" })
    expect(JSON.stringify((await show.run(context(show, [], { json: true }))).data)).not.toContain("--at")
  })
  test("a request, long work and a refusal too", async () => {
    const goal = named("goal"), run = async (answer: unknown) => { fake({ answer: () => answer as never }, { at: "studio" }); const c = context(goal, ["x", "--project", "p"]); await goal.run(c); close.pop()!(); return c.out() + c.err() }
    expect(await run({ got: "ask", ask: { ...out("asks.get"), ways: ["daychain confirm K7QM"] } })).toContain("daychain confirm --at studio K7QM")
    expect(await run({ got: "job", job: out("jobs.get", { state: "running" }) })).toContain("daychain wait --at studio job_5")
    expect(await run({ got: "problem", problem: problem("not-found", "There is no such goal.") })).toContain("daychain goals:list --at studio shows what is there.")
  })
})

describe("what is printed", () => {
  const print = (name: Name, data: unknown, where = {}): string => { const lines: string[] = []; printData({ say: (text = "") => void lines.push(text) }, operation(name), data, { name, ...where }); return lines.join("\n").replace(/\x1b\[[\d;]*m/g, "") }
  /** The answer when there is nothing: empty lists and texts. The words of the service are never empty. */
  const empty = (value: unknown): unknown => (Array.isArray(value) ? [] : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([field, inside]) => [field, field === "words" ? inside : empty(inside)])) : typeof value === "string" ? "" : value)
  test("every operation prints at least one line, also when there is nothing", () => {
    const silent = all.flatMap(([name, it]) => (isBuilt(it) && it.gives === "data" ? [sample(it.out), empty(sample(it.out))].flatMap((data, i) => (print(name, data).trim() ? [] : [`${name}${i ? ", empty" : ""}`])) : []))
    expect(silent).toEqual([])
  })
  test("and how something stands is always in it", () => {
    const missing = all.flatMap(([name, it]) => {
      // Where a sentence tells what became of a thing, it names the thing. That a factory runs is what the words of its status are about.
      const told = instead(name, sample(it.out))
      if (told.length) return told.join(" ").includes(String((sample(it.out) as { id?: string }).id ?? "")) ? [] : [`${name}.id`]
      // The groups of the list say it in words. better.test.ts reads them.
      if (name === "factory.status" || name === "improvements.list") return []
      const data = sample(it.out) as { items?: Record<string, unknown>[] } & Record<string, unknown>, one = Array.isArray(data?.items) ? data.items[0] : data, state = isBuilt(it) && it.gives === "data" && one && typeof one === "object" && !Array.isArray(one) ? ["state", "status", "outcome", "verdict"].find(field => typeof one[field] === "string") : undefined
      return state && !print(name, data).includes(String(one![state]).replace(/[-_]/g, " ")) && !print(name, data).includes(String(one![state])) ? [`${name}.${state}`] : []
    })
    expect(missing).toEqual([])
  })
  test("checks say how many passed, routes name their models, and long lists are counted", () => {
    const run = out("validations.list"), verdict = run.items[0]!.verdicts[0]!
    expect(print("validations.list", { ...run, items: [{ ...run.items[0]!, verdicts: [verdict, { ...verdict, result: "fail" }, verdict] }] })).toContain("2 pass, 1 fail")
    expect(print("routing.get", { roles: [{ role: "coder", picks: [{ pick: { program: "codex", provider: null, model: "gpt", effort: "high" }, tries: 1, landed: null, why: "" }] }] })).toContain("codex/gpt (high)")
    expect(print("me.get", out("me.get", { may: Array.from({ length: 180 }, (_, i) => `thing.${i}`) } as object))).toContain("180: thing.0, ")
  })
  test("what comes next is named where the answer does not say it", () => {
    expect(print("approvals.get", { digest: null, asks: [], problems: [] })).toBe("Nothing waits for a yes.")
    expect(print("changes.get", out("changes.get", { id: "T3", state: "waits-for-yes" } as object), { project: "tea" })).toContain("daychain changes:diff T3 --project tea")
    const file = out("changes.get").files[0]!
    expect(print("changes.diff", { change: "T3", part: "code", text: "+a", files: [file, { ...file, part: "tests" }], next: null })).toContain("One file with tests is not shown: daychain changes:diff T3 --part tests")
    expect(print("goals.get", out("goals.get"), { whole: true })).toContain("pass")
    expect(print("plans.get", { goal: "G1", state: "waiting", tasks: [{ task: "T1", spec: { ...(sample(operation("tasks.create").in) as { spec: object }).spec, title: "Search by name" } }] })).toContain("Search by name")
  })
  test("the words of a status are enough, and what they were made of is one word away", () => {
    const goal = out("goals.get")
    expect(print("goals.get", goal).split("\n").slice(0, 1)).toEqual(goal.words.split("\n").slice(0, 1))
    expect(print("goals.get", goal)).not.toContain("pass")
    expect(print("goals.get", goal)).toContain(`daychain goals:get ${goal.goal.id} --whole`)
    expect(print("factory.status", out("factory.status", { words: "Nothing waits for you." } as object))).toBe("Nothing waits for you.")
    // With only some fields there are no words, and what was asked for is printed.
    expect(print("goals.get", { goal: { id: "G7", title: "Tea" } })).toContain("Tea")
  })
  test("what an owner says yes to: the short sentences, or without them every line of it", () => {
    const ask = (key: string, ...says: string[]) => ({ key, project: null, why: "first" as const, says }), long = "x".repeat(900)
    const data = { digest: "sha256:abc", asks: [ask("budgets.dayUsd", "What it may spend in a day: At most $10."), ask("gates", "What you are asked, and when:", "  As it comes with Daychain 0.1.0, except for this:", `  adds ${long}`)], problems: [] }
    const whole = print("approvals.get", data)
    // The sign at the end of a line is the only one, and nothing is cut.
    expect(whole).not.toMatch(/:,|\.,/)
    expect(whole).toContain(long)
    const short = print("approvals.get", { ...data, inShort: ["It may spend at most $10 in a day."], folded: 1 }, { project: "shop" })
    expect(short).toContain("It may spend at most $10 in a day.")
    expect(short).not.toContain(long)
    expect(short).toContain("1 more setting is as Daychain brings it for every new project. Read all of it with: daychain approvals:get --whole --project shop")
    expect(print("approvals.get", { ...data, inShort: ["It may spend at most $10 in a day."], folded: 1 }, { whole: true })).toContain(long)
  })
  test("how long work ended is told, with what comes next, and what it gave is no record on the screen", () => {
    const job = (more: object) => print("jobs.get", out("jobs.get", { id: "job_5", operation: "projects.create", project: "shop", says: "\"Shop\" is there.", error: null, ...more } as object))
    const done = job({ state: "done", result: { project: "shop", hasFactory: false, notes: ["It begins with a small product."], models: [] } })
    expect(done).toBe('"Shop" is there.\nIt begins with a small product.\nAnswer them with: daychain projects:setup --project shop')
    expect(job({ state: "done", result: { project: "shop", hasFactory: true } })).toContain("daychain approvals:give --project shop")
    expect(job({ state: "running", result: null })).toContain("daychain wait job_5")
    expect(job({ state: "failed", says: "It is not there.", result: null, error: { detail: "It is not there.", next: "Look at the address." } })).toBe("It is not there.\nLook at the address.")
  })
  test("why a task waits is said in sentences, with the command that ends it, and what helps is no page of a list", () => {
    const why = (waitsFor: object[], next: string) => print("tasks.why", { says: "T2 waits for an answer.", waitsFor, next })
    expect(why([{ kind: "question", id: "Q3" }], "Answer the question.")).toBe("T2 waits for an answer.\nAnswer it with: daychain answer Q3\nAnswer the question.")
    expect(why([{ kind: "nothing", id: null }], "Nothing is left to do for it.")).not.toContain("--after")
    expect(print("trouble.list", { items: [], next: null, mark: null })).toBe("Nothing is wrong that the factory knows of.")
    expect(print("goals.list", { items: [sample(operation("goals.list").out as never)].flatMap((page: any) => page.items), next: "c2", mark: null })).toContain("add --after c2")
  })
  test("a list leaves out what is there in plain words already, and has it for whoever wants all", () => {
    const page = sample(operation("tasks.list").out) as { items: Record<string, unknown>[] }, items = [{ ...page.items[0], stage: "ready", reason: "It waits for T1." }]
    expect(print("tasks.list", { items, next: null, mark: null })).not.toContain("ready")
    expect(print("tasks.list", { items, next: null, mark: null }, { whole: true })).toContain("ready")
  })
  test("models that are not there are named with what helps", () => {
    const text = print("projects.found", { project: "shop", hasFactory: false, about: null, models: [{ id: "claude-code/opus", label: "Claude Code, Opus", local: false }], missing: [{ program: "codex", says: "Codex is here, and nobody is signed in to it.", fix: "daychain accounts:sign-in codex" }], notes: [] })
    expect(text).toContain("claude-code/opus")
    expect(text).toContain("Codex is here, and nobody is signed in to it. To use it: daychain accounts:sign-in codex")
  })
  test("every next step names a command that is there", () => {
    const typed = all.flatMap(([name, it]) => { const data = sample(it.out); return [...instead(name, data), ...afterwards(name, data)].flatMap(line => [...line.matchAll(/\bdaychain ([a-z][a-z:-]*)/g)].map(([, word]) => word!)) })
    expect(typed.length).toBeGreaterThan(5)
    expect(typed.filter(word => !named(word))).toEqual([])
  })
  test("a trial says when it did not look", () => {
    const lines: string[] = [], trial = { would: ["Something."], possible: true, problem: null, asks: false, costs: null, files: [] }, terminal = { say: (text = "") => void lines.push(text) }
    printTrial(terminal, { ...trial, checked: false })
    expect(lines.join("\n")).toContain("Not checked: this command cannot say beforehand")
    lines.length = 0
    printTrial(terminal, trial)
    expect(lines.join("\n")).not.toContain("Not checked")
  })
})
