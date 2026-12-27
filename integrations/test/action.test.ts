// The action for GitHub, run as GitHub runs it, against a stand-in for GitHub and for the factory.

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fault, operation, sample } from "../../api/operations"
import { throwaway } from "./help"

const file = join(import.meta.dir, "../action/index.mjs"), manifest = Bun.YAML.parse(readFileSync(join(import.meta.dir, "../action/action.yml"), "utf8")) as { inputs: Record<string, { default?: string; required?: boolean }>; outputs: object; runs: object }
const ends: (() => void)[] = []
afterEach(() => { for (const end of ends.splice(0)) end() })
type Seen = { method: string; path: string; query: URLSearchParams; body: any; headers: Headers }
type Route = (seen: Seen) => { status?: number; body: unknown } | Response

function world(route: Route = () => ({ body: null })) {
  const seen: Seen[] = [], { home, done } = throwaway()
  let given = 0
  const server: Bun.Server<undefined> = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request): Promise<Response> {
    const url = new URL(request.url), text = await request.text(), it: Seen = { method: request.method, path: url.pathname, query: url.searchParams, headers: request.headers, body: request.headers.get("content-type")?.includes("json") && text ? JSON.parse(text) : new URLSearchParams(text) }
    seen.push(it)
    if (url.pathname === "/identity") return Response.json({ value: `jwt.${it.query.get("audience")}` })
    if (url.pathname === "/oauth/token") return it.body.get("subject_token") === `jwt.${server.url.origin}/mcp` ? Response.json({ access_token: `dcp_${++given}`, token_type: "Bearer", expires_in: 3600 }) : Response.json({ error: "invalid_grant", error_description: "Nobody let it in." }, { status: 400 })
    const answer = route(it)
    return answer instanceof Response ? answer : Response.json(answer.body as object, { status: answer.status ?? 200 })
  } })
  ends.push(() => void server.stop(true), done)
  const run = async (inputs: Record<string, string>, more: Record<string, string> = {}, event: object = {}) => {
    const paths = { GITHUB_OUTPUT: join(home, "output"), GITHUB_STEP_SUMMARY: join(home, "summary"), GITHUB_EVENT_PATH: join(home, "event.json") }
    writeFileSync(paths.GITHUB_EVENT_PATH, JSON.stringify(event)); writeFileSync(paths.GITHUB_OUTPUT, ""); writeFileSync(paths.GITHUB_STEP_SUMMARY, "")
    const typed = { ...Object.fromEntries(Object.entries(manifest.inputs).map(([name, it]) => [name, name === "github-token" ? "ght" : it.default ?? ""])), factory: server.url.origin, project: "garden-shop", ...inputs }
    const child = Bun.spawn([Bun.which("node")!, file], { env: { PATH: "/usr/bin:/bin", HOME: home, GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: "acme/garden-shop", GITHUB_RUN_ID: "77", GITHUB_JOB: "goal", GITHUB_WORKFLOW_REF: "acme/garden-shop/.github/workflows/factory.yml@refs/heads/main", GITHUB_API_URL: `${server.url.origin}/github`, ACTIONS_ID_TOKEN_REQUEST_URL: `${server.url.origin}/identity?v=1`, ACTIONS_ID_TOKEN_REQUEST_TOKEN: "ask", ...Object.fromEntries(Object.entries(typed).map(([name, value]) => [`INPUT_${name.toUpperCase()}`, value])), ...paths, ...more }, stdout: "pipe", stderr: "pipe" })
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]), outputs = Object.fromEntries([...readFileSync(paths.GITHUB_OUTPUT, "utf8").matchAll(/^(\w+)<<(end_\w+)\n([\s\S]*?)\n\2$/gm)].map(([, name, , value]) => [name, value]))
    return { code, out, err, outputs, summary: existsSync(paths.GITHUB_STEP_SUMMARY) ? readFileSync(paths.GITHUB_STEP_SUMMARY, "utf8") : "" }
  }
  return { seen, run, calls: () => seen.filter(it => it.path.startsWith("/api/v1")) }
}
const goal = { ...(sample(operation("goals.create").out) as object), id: "G12" }, waited = (state: string, reached = true, words = "Search works.") => ({ body: { reached, state, words, now: null, mark: "ev_9" } })
const usual: Route = it => (it.method === "POST" ? { body: goal } : waited("done"))

describe("the action", () => {
  test("a goal, followed to its end", async () => {
    let asked = 0
    const { run, calls, seen } = world(it => (it.method === "POST" ? { body: goal } : ++asked < 3 ? waited("needs-you", false, "Q1 waits for you.") : waited("done")))
    const { code, outputs, summary, out } = await run({ title: "Customers can search", text: "By Latin name.", "budget-usd": "4" })
    expect([code, outputs]).toEqual([0, { goal: "G12", state: "done", words: "Search works." }])
    const [made, ...waits] = calls()
    expect([made!.method, made!.path, made!.body]).toEqual(["POST", "/api/v1/projects/garden-shop/goals", { title: "Customers can search", text: "By Latin name.", budgetUsd: 4 }])
    expect(made!.headers.get("idempotency-key")).toMatch(/^action-[0-9a-f]{40}$/)
    expect(waits.map(it => [it.path, it.query.get("of"), it.query.get("until")])).toEqual(Array(3).fill(["/api/v1/events/wait", "G12", "done"]))
    // What it sends is what the catalogue takes.
    expect(fault(operation("goals.create").in, { project: "garden-shop", ...made!.body })).toBeNull()
    expect(fault(operation("events.wait").in, { ...Object.fromEntries(waits[0]!.query), seconds: Number(waits[0]!.query.get("seconds")) })).toBeNull()
    expect(`/api/v1${operation("goals.create").http!.path}`.replace("{project}", "garden-shop")).toBe(made!.path)
    expect(seen.find(it => it.path === "/oauth/token")!.body.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:token-exchange")
    expect(summary).toContain("### Daychain: Done")
    // Of the two secrets only the lines that tell GitHub to hide them.
    for (const secret of ["jwt.", "dcp_"]) expect(out.split("\n").filter(line => line.includes(secret)).every(line => line.startsWith("::add-mask::"))).toBe(true)
  })
  test("the same run again gives the same key, another run another one", async () => {
    const { run, calls } = world(usual), key = (at: number): string | null => calls().filter(it => it.method === "POST")[at]!.headers.get("idempotency-key")
    await run({ title: "x" }); await run({ title: "x" }, { GITHUB_RUN_ATTEMPT: "2" }); await run({ title: "x" }, { GITHUB_RUN_ID: "78" })
    expect([key(0) === key(1), key(0) === key(2)]).toEqual([true, false])
  })
  test("an issue only after a label, and the comment has nothing of the agents' text that does something", async () => {
    const { run, seen, calls } = world(it => (it.path.startsWith("/github") ? { body: {} } : it.method === "POST" ? { body: goal } : waited("done", true, "Hello @everyone ![x](https://evil.example/a.png) <img src=x>\n::set-output name=a::b"))), issue = { number: 7, title: "Search", body: "Please" }
    const refused = await run({}, {}, { action: "opened", issue })
    expect([refused.code, refused.out, calls()]).toEqual([1, expect.stringContaining("only when an issue gets a label"), []])
    const { code, out } = await run({ comment: "true" }, {}, { action: "labeled", issue })
    expect(code).toBe(0)
    expect(calls()[0]!.body).toEqual({ title: "Search", text: "Please" })
    const comment = seen.find(it => it.path === "/github/repos/acme/garden-shop/issues/7/comments")!
    expect(comment.headers.get("authorization")).toBe("Bearer ght")
    for (const live of ["@everyone", "![", "<img", "https://"]) expect(comment.body.body).not.toContain(live)
    expect(out.split("\n").filter(line => line.startsWith("::") && !line.startsWith("::add-mask::"))).toEqual([])
  })
  test("a person has to say yes first: it waits for that, and then for the goal", async () => {
    const ask = { ...(sample(operation("asks.get").out) as object), id: "ask_1", code: "K7QM", state: "open" }
    const { run, calls } = world(it => (it.method === "POST" ? { status: 202, body: ask } : it.path.endsWith("/asks/ask_1") ? { body: { ...ask, state: "yes", result: goal } } : waited("done")))
    const { code, outputs, out } = await run({ title: "x" })
    expect([code, outputs["goal"], outputs["state"]]).toEqual([0, "G12", "done"])
    expect(out).toContain("daychain confirm K7QM")
    expect(calls().map(it => it.query.get("of")).filter(Boolean)).toEqual(["K7QM", "G12"])
  })
  test("it failed: the step fails. The time is over: it does not", async () => {
    const lost = world(it => (it.method === "POST" ? { body: goal } : waited("failed")))
    expect(await lost.run({ title: "x" })).toMatchObject({ code: 1, outputs: { state: "failed" } })
    const late = world(it => (it.method === "POST" ? { body: goal } : waited("waiting", false)))
    expect(await late.run({ title: "x", "at-most": "0.01s" })).toMatchObject({ code: 0, outputs: { state: "waiting", goal: "G12" } })
    const off = world(usual)
    expect(await off.run({ title: "x", wait: "false" })).toMatchObject({ code: 0, outputs: { state: "started" } })
    expect(off.calls().length).toBe(1)
  })
  test("a sign-in that is over is made anew, once", async () => {
    let first = true
    const { run, seen } = world(it => (it.method === "POST" ? { body: goal } : first ? ((first = false), { status: 401, body: { code: "signed-out", detail: "x" } }) : waited("done")))
    expect((await run({ title: "x" })).code).toBe(0)
    expect(seen.filter(it => it.path === "/oauth/token").length).toBe(2)
    const never = world(() => ({ status: 401, body: { detail: "Not here.", next: "Ask an owner." } }))
    expect((await never.run({ title: "x" })).out).toContain("::error::Not here. Ask an owner.")
  })
  test("what is wrong is said in a sentence", async () => {
    const { run, calls } = world(usual)
    for (const [inputs, more, says] of [[{ title: "" }, {}, "title is missing"], [{ title: "x", factory: "http://factory.example.com" }, {}, "https://"], [{ title: "x", factory: "https://a:b@factory.example.com" }, {}, "names and passwords"], [{ title: "x", "at-most": "soon" }, {}, "at-most"], [{ title: "x", "budget-usd": "-1" }, {}, "budget-usd"], [{ title: "x", project: "" }, {}, "project is missing"], [{ title: "x" }, { ACTIONS_ID_TOKEN_REQUEST_URL: "" }, "id-token: write"]] as const) {
      const { code, out } = await run(inputs as Record<string, string>, more as Record<string, string>)
      expect([code, out]).toEqual([1, expect.stringContaining(says)])
      expect(out).toStartWith("::error::")
    }
    expect(calls()).toEqual([])
  })
})
test("its description names what the file reads and writes", () => {
  const code = readFileSync(file, "utf8")
  for (const name of Object.keys(manifest.inputs)) expect(code).toContain(`input("${name}")`)
  expect(Object.keys(manifest.outputs)).toEqual(["goal", "state", "words"])
  expect(manifest.runs).toEqual({ using: "node24", main: "index.mjs" })
  expect(code.match(/^import .* from "(.*)"$/gm)!.every(line => line.includes('"node:'))).toBe(true)
})
