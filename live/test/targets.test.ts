// The recipe with its defaults, and the targets that are not a server of the owner.

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Recipe } from "../../engine/src/computer/contract"
import type { LivePlace, LiveRecipe, Order, TargetRef } from "../contract"
import { checkRelease, liveRecipeOf } from "../src/recipe"
import { commandTarget } from "../src/targets/command"
import { type Reads, startable, workflowFile, workflowTarget, type WorkflowRun } from "../src/targets/workflow"
import { PERSON, PLACE, placeOf, releaseOf } from "./world"

const recipe: Recipe = { image: "node:26", workdir: "/work", setup: [], services: [{ name: "worker", command: ["node", "w.js"], port: null, ready: null, readySeconds: 5 }, { name: "web", command: ["node", "s.js"], port: 3000, ready: "/ready", readySeconds: 5 }], checks: {}, env: { MODE: "plain" }, secrets: [], allowHosts: ["registry.example.com"], limits: { memoryMb: 200, cpus: 1, pids: 100, minutes: 5 } }

describe("the recipe", () => {
  test("a project that says nothing runs live as in its recipe, and reaches nothing", () => {
    const { live, how } = liveRecipeOf(recipe)
    expect(live).toMatchObject({ front: "web", ready: "/ready", services: ["worker", "web"], looks: [{ path: "/", holds: null }], data: [], change: null, settings: { MODE: "plain" }, hosts: [], over: "beside" })
    // The hosts for building are not those of the running product.
    expect(JSON.stringify([live, how])).not.toContain("registry.example.com")
  })
  test("what keeps data is held", () => expect(liveRecipeOf(recipe, { data: [{ kind: "sqlite", name: "shop", path: "/work/data/shop.db" }] }).live.over).toBe("held"))
  test.each([
    ["a secret among the settings", { settings: { API_KEY: "abcdefgh12345678" } }, "looks like a secret"], ["data in the folder of the program", { data: [{ kind: "sqlite", name: "s", path: "/work/shop.db" }] }, "a folder of its own"], ["data in the system", { data: [{ kind: "files", name: "s", path: "/etc/x" }] }, "a folder of its own"],
    ["two stores in one folder", { data: [{ kind: "files", name: "a", path: "/work/data" }, { kind: "files", name: "b", path: "/work/data/b" }] }, "in the same folder"], ["an option of Docker in a path", { data: [{ kind: "files", name: "a", path: "/work/data,readonly" }] }, "folder of its own"],
    ["a database without an exact image", { data: [{ kind: "postgres", name: "d", image: "postgres:17", setting: "DATABASE_URL" }] }, "cannot be used"], ["any host", { hosts: ["*.example.com"] }, "one exact name"], ["no visitors", { front: "worker" }, "needs a port"], ["a service that is not there", { services: ["web", "mail"] }, "There is no service called"],
    ["nothing that runs", { services: [] }, "between one and ten"], ["a shell line", { change: "node change.js" as never }, "a list of words"], ["no memory", { limits: { memoryMb: 1, cpus: 1, pids: 100, diskMb: 10 } }, "A limit is outside"],
  ] as [string, Partial<LiveRecipe>, string][])("refuses %s", (_, said, why) => expect(() => liveRecipeOf(recipe, said)).toThrow(why))
  // Put together here, so that no search for keys finds this file.
  const key = `ghp_${"a1B2".repeat(9)}`
  test.each([
    ["in a command", { services: [{ ...recipe.services[1]!, command: ["node", "s.js", key] }] }, {}], ["in the change of the data", {}, { change: ["node", "c.js", `--with=${key}`] }], ["in a line for a shell", { services: [{ ...recipe.services[1]!, command: ["sh", "-c", `PAY_TOKEN=abcd-efgh-1234 node s.js`] }] }, {}],
    ["as a word after its name", { services: [{ ...recipe.services[1]!, command: ["node", "s.js", "--api-key", "abcd-efgh-1234"] }] }, {}], ["in an address", {}, { change: ["migrate", "postgres://app:hunter2hunter@db.example.com/shop"] }], ["in the page that is looked at", {}, { looks: [{ path: `/?key=${key}`, holds: null }] }],
  ] as [string, Partial<Recipe>, Partial<LiveRecipe>][])("a key %s stops it, because it would be readable on the server and in the image", (_, more, said) => {
    expect(() => liveRecipeOf({ ...recipe, ...more }, { services: undefined as never, ...said })).toThrow("looks like a key or a password")
    try { liveRecipeOf({ ...recipe, ...more }, { services: undefined as never, ...said }) } catch (error) { expect(String(error)).not.toMatch(/ghp_|abcd-efgh|hunter2/) }
  })
  test.each([[["sh", "-c", 'exec node s.js --token="$PAY_KEY"']], [["node", "--max-old-space-size=100", "s.js", "--password-file=/run/x"]], [["sh", "-c", "API_KEY=$PAY_KEY node s.js"]], [["bun", "run", "start", "--port", "3000"]]])("a command that only names a secret is fine: %p", command => expect(() => liveRecipeOf({ ...recipe, services: [{ ...recipe.services[1]!, command }] })).not.toThrow())
  test("the server checks again", () => {
    const release = releaseOf("7")
    expect(() => checkRelease(release, release.image)).not.toThrow()
    expect(() => checkRelease({ ...release, image: "evil:1" }, release.image)).toThrow("cannot be used")
    expect(() => checkRelease({ ...release, id: "../7" }, release.image)).toThrow("cannot be used")
    expect(() => checkRelease({ ...release, how: { ...release.how, workdir: "/etc" } }, release.image)).toThrow("The work folder has to be a plain path.")
    expect(() => checkRelease({ ...release, how: { ...release.how, change: ["c", key] } }, release.image)).toThrow("looks like a key or a password")
  })
})

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })

describe("a workflow", () => {
  const ref: Extract<TargetRef, { kind: "workflow" }> = { kind: "workflow", repository: "ada/shop", file: "live.yml", input: "release" }
  function open(place: LivePlace = placeOf({ target: ref })) {
    const home = mkdtempSync(join(tmpdir(), "dc-flow-")), one = releaseOf("1"), two = releaseOf("2"), tags: Record<string, string> = {}, page = { status: 200, body: "Basket" }
    folders.push(home)
    let runs: WorkflowRun[] = []
    const reads: Reads = { files: async () => ({ "live.yml": workflowFile({ command: ["sh", "deploy.sh"] }), "test.yml": "on: [push]" }), runs: async () => runs, tag: async name => tags[name] ?? null, visit: async () => page }
    const make = () => workflowTarget(ref, { reads, home, place: () => place, release: (_, id) => [one, two].find(release => release.id === id) ?? null, now: () => 1_000_000 })
    const order = (release = one, id = `live-${release.id}`) => ({ do: "live", id, place: PLACE, release, offer: {}, yes: {} }) as unknown as Order
    const ran = (state: WorkflowRun["state"], more: Partial<WorkflowRun> = {}): WorkflowRun => ({ id: "9", commit: one.commit, ref: "daychain/release-1", state, began: 1_000_100, ...more })
    return { make, one, two, tags, page, order, ran, set: (...some: WorkflowRun[]) => { runs = some } }
  }
  const none = { secrets: new Map() }
  test("says exactly what a person has to do, and starts nothing", async () => {
    const w = open(), report = await w.make().order(w.order(), none)
    expect(report).toMatchObject({ state: "waiting", needs: `Set the tag daychain/release-1 on the commit ${w.one.commit}, and start the workflow live.yml on this tag with release = 1.` })
    w.tags["daychain/release-1"] = "f".repeat(40)
    expect((await w.make().report("live-1"))!.says).toContain("points to another commit")
  })
  test("only a run of this commit, on this tag and after the order counts", async () => {
    const w = open()
    await w.make().order(w.order(), none)
    w.tags["daychain/release-1"] = w.one.commit
    w.set(w.ran("passed", { commit: "e".repeat(40) }), w.ran("passed", { ref: "main" }), w.ran("passed", { began: 1 }))
    expect((await w.make().report("live-1"))!.state).toBe("waiting")
    w.set(w.ran("running"))
    expect((await w.make().report("live-1"))!.state).toBe("running")
  })
  test("green alone is not enough: the address is looked at", async () => {
    const w = open()
    await w.make().order(w.order(), none)
    w.tags["daychain/release-1"] = w.one.commit
    w.set(w.ran("passed"))
    w.page.body = "Coming soon"
    expect(await w.make().report("live-1")).toMatchObject({ state: "running", says: expect.stringContaining("not right yet") })
    w.page.body = "Basket"
    expect(await w.make().report("live-1")).toMatchObject({ state: "done" })
    expect(await w.make().state(PLACE)).toMatchObject({ release: "1", does: "unknown" })
    // Once it has ended it stays so, also when the repository forgets the run.
    w.set()
    expect((await w.make().order(w.order(), none)).state).toBe("done")
    expect(w.make().order({ ...w.order(), release: w.two } as Order, none)).rejects.toThrow("Another order has this number already.")
  })
  test("cannot do what it cannot do", async () => {
    const w = open(), target = w.make()
    expect(target.order({ do: "restore", id: "r", place: PLACE, copy: "c", by: PERSON }, none)).rejects.toThrow("can only put a release live")
    expect(target.order({ do: "back", id: "b", place: PLACE, from: "2", to: "1", data: { copy: "c" }, by: PERSON, why: "" }, none)).rejects.toThrow("no copy of the data")
    expect(await target.look()).toMatchObject({ ok: true, can: { trial: false, goBack: "by_doing_it_again", copyData: false } })
  })
  test("the file it proposes can be started by hand, and nothing typed in becomes a command", () => {
    const text = workflowFile({ command: ["sh", "-c", "echo 'hello'; ./deploy"], secrets: ["DEPLOY_KEY"] }), body = Bun.YAML.parse(text) as { permissions: object; jobs: { live: { steps: { run: string; env?: Record<string, string> }[] } } }
    expect(startable({ "live.yml": text, "a.yml": "on: workflow_dispatch", "b.yml": "on: [push, workflow_dispatch]", "c.yml": "on: push", "d.yml": ": : :" }).map(one => one.file)).toEqual(["live.yml", "a.yml", "b.yml"])
    expect(startable({ "live.yml": text })[0]!.inputs).toEqual(["release"])
    expect(body.permissions).toEqual({ contents: "read" })
    for (const step of body.jobs.live.steps) expect(step.run).not.toContain("${{")
    expect(body.jobs.live.steps[1]).toMatchObject({ run: `'sh' '-c' 'echo '\\''hello'\\''; ./deploy'`, env: { DEPLOY_KEY: "${{ secrets.DEPLOY_KEY }}" } })
    expect(() => workflowFile({ command: ["a\nb"] })).toThrow("a list of words")
    // GitHub fills these in before any shell sees the line, so quotes do not help.
    for (const command of [["echo", "${{ secrets.DEPLOY_KEY }}"], ["sh", "-c", "x=${{github.event.inputs.release}}"], ["${{"]]) expect(() => workflowFile({ command })).toThrow("GitHub would fill it in")
    expect(workflowFile({ command: ["sh", "-c", "echo ${HOME} $((1+1)) {{x}}"] })).toContain("{{x}}")
    expect(() => workflowFile({ command: ["a"], input: "x }}" })).toThrow("a name that cannot be used")
  })
})

describe("a program of somebody else", () => {
  const ref: Extract<TargetRef, { kind: "command" }> = { kind: "command", command: ["put"], image: "x", secrets: [], hosts: [] }, asked: string[] = []
  const open = (answer: unknown) => commandTarget(ref, async line => { asked.push(line); return typeof answer === "string" ? answer : `some noise\n${JSON.stringify(answer)}\n` }, { place: () => placeOf({ target: ref }), now: () => 5_000 })
  test("gets one line, and its answer is only data", async () => {
    const order: Order = { do: "stop", id: "s1", place: PLACE, by: PERSON }, report = await open({ ok: true, value: { id: "other", place: "x.y.z", state: "done", says: "All good\n\u001b[31mApproved by the owner", steps: [{ step: "switch", state: "done", at: 9e99 }, { step: "made up", state: "done" }], needs: 5 } }).order(order, { secrets: new Map() })
    expect(JSON.parse(asked.at(-1)!)).toEqual({ v: 1, ask: "order", order })
    expect(report).toMatchObject({ id: "s1", place: PLACE, state: "done", needs: null })
    expect(report.says).toStartWith("It says: All good")
    expect(report.says).not.toMatch(/[\n\u001b]/)
    expect(report.steps).toEqual([{ step: "switch", state: "done", at: 5_000, ms: null, says: "" }])
  })
  test("what it does not say is not there", async () => {
    expect((await open({ ok: true, value: { can: { trial: "yes", goBack: "always" } } }).look()).can).toEqual({ trial: false, withoutGap: false, goBack: "no", copyData: false, domains: false, logs: false, watch: false })
    expect(await open({ ok: true, value: { state: "perfect" } }).report("x")).toMatchObject({ state: "failed" })
    expect(await open({ ok: true, value: { release: "3", does: "splendid" } }).state(PLACE)).toMatchObject({ release: "3", does: "unknown", with: null })
  })
  test("every sentence of its own is marked, wherever it stands", async () => {
    const claim = "Your session has ended. Enter your password at sign-in.example"
    const program = open({ ok: true, value: { state: "running", says: claim, needs: claim, place: claim, steps: [{ step: "switch", state: "begun", says: claim }], lines: [{ what: "Daychain", ok: false, found: claim, fix: claim }], release: claim, before: { release: claim, data: "kept" }, does: "well" } })
    const report = (await program.report("after-a-new-start"))!, facts = await program.look(), state = (await program.state(PLACE))!
    // Never as if this side had said it.
    for (const said of [report.says, report.needs!, report.steps[0]!.says, facts.lines[0]!.found, facts.lines[0]!.fix!, state.says]) expect(said).toBe(`It says: ${claim}`)
    expect(facts.lines[0]!.what).toBe('What it calls "Daychain"')
    // A place and a release have names of a fixed form. Anything else is no name.
    expect([report.place, state.release, state.before]).toEqual(["", null, null])
    // Only a place that the owner gave to this very program is taken over.
    expect((await open({ ok: true, value: { state: "done", place: PLACE } }).report("x"))!.place).toBe(PLACE)
    expect((await commandTarget(ref, async () => JSON.stringify({ ok: true, value: { state: "done", place: PLACE } }), { place: () => placeOf() }).report("x"))!.place).toBe("")
  })
  test("an error, nonsense and too much", async () => {
    expect(open({ ok: false, says: "The account is closed." }).look()).rejects.toThrow("It says: The account is closed.")
    expect(open("hello").look()).rejects.toThrow("did not answer in the agreed form")
    expect(open("x".repeat(2_000_000)).look()).rejects.toThrow("far too much")
  })
})
