// Stands in for the process of an engine: the same arguments, the same first line with the keys, the same socket and the same holds as the real one,
// and no work. It writes down what it was given, so that a test can look where a key went. A file "do" in its state folder says how it behaves.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"

const args = process.argv.slice(2), at = (name: string): string => args[args.indexOf(name) + 1]!, state = at("--state"), socket = at("--socket"), holds = join(at("--home"), "holds")
mkdirSync(state, { recursive: true, mode: 0o700 })
const say = (line: object): void => appendFileSync(join(state, "said.jsonl"), `${JSON.stringify({ pid: process.pid, ...line })}\n`), does = (word: string): boolean => existsSync(join(state, "do")) && readFileSync(join(state, "do"), "utf8").includes(word)
say({ start: args, env: { ...process.env } })

const QUESTION = {
  id: "Q7", class: "irreversible", task: null, goal: null, question: "Delete the old orders of 2019?", advice: "Nobody has read them for a year.", state: "open", answer: null, at: 1_000,
  options: [{ key: "keep", label: "Keep them", leadsTo: "Nothing changes." }, { key: "drop", label: "Delete them", leadsTo: "They cannot be brought back." }],
}
const GOAL = { id: "G1", title: "Sell bulbs", body: "", state: "running", reason: "", budgetUsd: 10, by: "person:anna", origin: null, created: 1_000 }
const TASK = {
  id: "T1", goal: "G1", status: "in_progress", stage: "code", reason: "", held: null, position: 1, commit: null, updated: 1_000,
  spec: { title: "A page for bulbs", goal: "Bulbs can be bought.", accept: [], paths: [], depends: [] },
}
const end = (code: number): never => { say({ end: code }); rmSync(socket, { force: true }); process.exit(code) }
process.on("SIGTERM", () => setTimeout(() => end(0), does("slow") ? 150 : 0))

let keys: Record<string, string> = {}
/** One session of one coder: what it finds, and what it gets for a package. */
async function outside(way: { socket: string; token: string } | null): Promise<void> {
  if (!way) return say({ outside: null })
  const { extendOver } = await import("../../../extend/src/line"), no = () => Promise.reject(new Error("Not in this test.")), grant = { attempt: 1, actor: "agent:coder-1", role: "coder", task: "T1", tools: ["tool_call"], write: [], deny: [], source: true, run: "none", sayTo: "none", memory: "none" } as never
  const line = await extendOver(way.socket, way.token, { project: at("--project"), about: () => ({ goal: "G1", person: "person:anna", strangers: false }), ask: no, keep: no, workshop: { make: no, review: no, again: no, earlier: () => null } }), tools = await line.tools(grant)
  say({ outside: { names: tools.map(({ name }) => name), text: (await tools.find(({ name }) => name === "house.get_package")?.run({ grant, computer: null, signal: AbortSignal.timeout(5_000) }, { name: "plant-names" }))?.text ?? null } })
}
void (async () => {
  let left = ""
  for await (const part of Bun.stdin.stream()) {
    left += new TextDecoder().decode(part)
    for (let stop = left.indexOf("\n"); stop >= 0; stop = left.indexOf("\n")) { keys = JSON.parse(left.slice(0, stop)).keys; if (does("outside")) void outside(JSON.parse(left.slice(0, stop)).extend); left = left.slice(stop + 1); say({ keys: Object.fromEntries(Object.entries(keys).map(([name, value]) => [name, value.length])) }); if (does("tell")) console.log(`The key is ${Object.values(keys).join(" ")}`) }
  }
  // The service is gone.
  end(0)
})()

if (does("wrong")) { console.error("The factory files name a model that is not here."); end(78) }
if (does("crash")) { console.error("Something broke."); setTimeout(() => end(1), 20) }
rmSync(socket, { force: true })
Bun.serve({
  unix: socket,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (does("silent")) await Bun.sleep(60_000)
    if (request.method === "POST") {
      const asked = await request.json() as { actor: string; yes?: string; try?: boolean; action: { kind: string; dayUsd?: number; mode?: string; lifts?: string[] } }, { kind, dayUsd = 0, mode, lifts = [] } = asked.action
      // Some of the things that no program decides, as the real one says it.
      const persons = (kind === "cap.set" && dayUsd > 10) || (kind === "autonomy.set" && mode === "auto") || (kind === "resume" && lifts.includes("person")) || kind === "question.answer"
      if (asked.actor.startsWith("program:") && !asked.yes && persons) return Response.json({ ok: false, needsPerson: true, note: "Only a person decides that." })
      // To ask what would become of it does nothing, and so it is no action that was given.
      if (asked.try) return Response.json({ ok: true, note: "Possible." })
      say({ action: asked })
      return Response.json({ ok: true, note: "Noted.", id: "G1", settled: true })
    }
    if (pathname === "/attempts" && does("tries")) return Response.json([{ id: 1, task: "T1", goal: "G1", seat: "coder", role: "coder", pick: { harness: "codex", provider: null, model: "gpt", effort: "" }, started: 1_000, ended: null, outcome: "running", reason: null, detail: "", cost: 0.5, tokens: { fresh: 10, cached: 0, output: 5 } }])
    if (pathname === "/attempts" && does("tired")) return Response.json([1, 2].map(id => ({ id, task: null, goal: "G1", seat: "planner-1", role: "planner", pick: { harness: "codex", provider: null, model: "gpt-6", effort: "" }, started: Date.now() - 2_000, ended: Date.now() - 1_000, outcome: "infra", reason: null, detail: "gpt-6: 503 Service Unavailable.", cost: 0, tokens: { fresh: 0, cached: 0, output: 0 } })))
    if (pathname === "/attempts" || pathname === "/events") return Response.json([])
    if (pathname === "/breakers") return does("older") || does("tired") ? Response.json({ error: "Not here." }, { status: 404 }) : Response.json(does("away") ? [{ name: "codex/gpt-6", says: "503 Service Unavailable: the provider does not answer", until: Date.now() + 60_000, failures: 3, trial: false }] : [])
    if (pathname !== "/snapshot") return Response.json({ error: "Not here." }, { status: 404 })
    const held = existsSync(holds) ? readdirSync(holds) : []
    if (does("work") && held.length) say({ held })
    // The form of some other version: it has no holds, and does not say how many steps run.
    if (does("strange")) return Response.json({ name: at("--project"), state: "running", tasks: [], goals: [] })
    const reasons = [...held.map(name => ({ reason: "update", why: `Something outside this factory holds it back: ${name}`, since: null, lifts: "server:update" })), ...(does("held") ? [{ reason: "person", why: "Anna paused it. No new work starts.", since: 5, lifts: "owner" }] : []), ...(does("signed-out") ? [{ reason: "credentials", why: "Nobody is signed in to Codex.", since: 5, lifts: "itself" }] : []), ...(does("not-installed") ? [{ reason: "credentials", why: "codex is not installed. pi is not installed.", since: 5, lifts: "itself" }] : [])]
    return Response.json({ name: at("--project"), state: "running", reason: "", holds: reasons, working: does("work") || does("tries") ? 1 : 0, spend: { today: 1.5, cap: 10, total: 4, unpriced: { sessions: 0, minutes: 0, cap: null } }, goals: does("goal") || does("tries") ? [GOAL] : [], tasks: does("tries") ? [TASK] : [], questions: does("asks") ? [{ ...QUESTION, ...(does("direction") ? { class: "direction" } : does("promise") ? { class: "promise" } : {}) }] : [], cursor: 0, ...(does("older") ? {} : { can: ["programs"] }) })
  },
})
