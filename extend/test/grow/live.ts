// Does what a factory makes for itself help it? Three wishes in a factory that is
// thrown away afterwards, with real closed computers. It costs money, so it is
// not part of the test run:
//
//   DAYCHAIN_CODEX_HOME=<folder> bun test/grow/live.ts <maker> <judge>
//
// The plan and the tests are written down here. Who writes the code, who makes the
// new part and who reads it are the two models. Without a Codex folder a script
// plays them, which only shows that everything around the models works.

import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { docker } from "../../../engine/src/computer/docker"
import { localComputers } from "../../../engine/src/computer/registry"
import type { ModelPick, Role, TaskSpec } from "../../../engine/src/contract"
import type { EngineOptions } from "../../../engine/src/engine"
import { minimalEnv } from "../../../engine/src/harness/child"
import { codexProvider } from "../../../engine/src/harness/codex"
import { scriptedProvider } from "../../../engine/src/harness/scripted"
import { systemClock } from "../../../engine/src/tools/clock"
import { ANA, finish, play, type Seat, world } from "../../../engine/test/engine/support"
import { resolve } from "../../../factory/src/index"
import { openVault, privateFile } from "../../../vault/src/index"
import type { TrialRun } from "../../contract"
import { serveExtend } from "../../src/bridge"
import { extendOver } from "../../src/line"
import { clean, factory, folder } from "../plugins/help"
import { ASKS, KINDS, type Kind, PROJECT, RUNNER } from "./shelf"

const home = process.env["DAYCHAIN_CODEX_HOME"], [maker = "maker", judge = "judge"] = process.argv.slice(2), harness = home ? "codex" : "scripted", began = Date.now()
if (home && process.argv.length < 4) { console.error("Name two models: who makes, and who judges."); process.exit(2) }
const say = (text: string): void => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(5)} s  ${text}`)

// ── The factory and its engine ───────────────────────────────────────────────

const POOL = `grow-live-${process.pid}`, clock = systemClock(), scratch = mkdtempSync(join(tmpdir(), "daychain-live-")), at = folder()
const { where } = await factory({ "runners/shelf.yaml": RUNNER, "factory.yaml": `schemaVersion: "0.2.0"\nname: Shelf\nrepositories:\n  - { owner: acme, name: shelf }\nextends: daychain/standard\nblueprint: { extends: daychain/way }\nworkerDefaults:\n  model: here/some\n  runner: shelf\nx-daychain:\n  judges: same-model\n  providers:\n    here: { speaks: openai, url: "http://localhost:11434/v1", local: true }\n` })
const inForce = async () => (await resolve(where)).inForce!, first = await inForce()
const vault = await openVault({ folder: join(at, "vault"), key: privateFile(join(at, "vault")), given: null, inside: [] }), path = join(at, "line", "x.sock")
const served = await serveExtend({ where, vault, inside: [], container: async () => { throw new Error("there are no containers here") } }, path), { grow } = served.whole

const pick = (model: string) => ({ harness, model, effort: home ? "low" : "" }), scripted = (model: string) => [{ harness: "scripted", model, effort: "" }]
const options: Partial<EngineOptions> = {
  clock, crew: { seats: first.crew, manner: first.manner }, extend: side => extendOver(path, served.token, { ...side, project: "acme/shelf" }),
  // The machine is shared. This run takes away what it made itself and looks at nothing else.
  driver: { ...localComputers({ computersMb: 1024, pool: POOL }).drivers[0]!, sweep: async () => [] },
  // What the finished product does is not the question here.
  async userTest({ assertions, computer, tried, revision, evidence }) {
    const id = `run-${crypto.randomUUID().slice(0, 8)}`, { exitCode, stdout } = await computer.exec(["node", "tools/gate.mjs"], { timeoutMs: 60_000 })
    mkdirSync(join(evidence, id), { recursive: true }); writeFileSync(join(evidence, id, "out.txt"), stdout)
    const verdicts = assertions.map(item => ({ assertion: item.id, result: exitCode === 0 ? "pass" as const : "fail" as const, observed: `The checks said: ${stdout.trim().slice(0, 300) || "nothing"}`, evidence: [`e-${item.id}`] }))
    for (const verdict of verdicts) tried(verdict, false)
    return { id, revision, startedAt: 1, endedAt: 2, model: "script", cost: 0, discovered: [], verdicts, evidence: assertions.map(item => ({ id: `e-${item.id}`, kind: "command" as const, assertion: item.id, file: "out.txt", sha256: createHash("sha256").update(stdout).digest("hex"), bytes: Buffer.byteLength(stdout), at: 1, note: "What the checks printed" })) }
  },
}
const team = {
  contract: () => ({ assumptions: [], assertions: ASKS.map(({ id, title }) => ({ id, title, surface: "cli", requires: ["command"], behaviour: `A person runs the checks of the shelf after "${title}" and sees the line "Everything is fine." with exit code 0.` })) }),
  checker: () => ({ assertions: ASKS.map(({ id }) => ({ id, test: "Run the checks and look at the file.", needs: [], testable: true, problem: "" })), missing: [] }),
  plan: () => ({ tasks: ASKS.map(ask => ({ key: ask.key, title: ask.title, goal: ask.goal, accept: [ask.accept], paths: ask.paths, testPaths: [`test/${ask.key}.test.mjs`], read: [], check: "test", fulfils: [ask.id], /* Both of a kind write the same file. */ depends: ASKS.filter(other => other.kind === ask.kind && ASKS.indexOf(other) < ASKS.indexOf(ask)).map(other => other.key), kind: "feature", difficulty: 1, kickoff: "Look at what is there already, and keep to its form." })) }),
  async tester(seat: Seat) { const ask = askOf(seat.spec_!); await seat.call("write", { path: `test/${ask.key}.test.mjs`, content: ask.test }); await finish(seat, "The test is there.") },
  async coder(seat: Seat) {
    const ask = askOf(seat.spec_!), { knows } = KINDS[ask.kind], brief = seat.spec.brief
    const opened = brief.includes(`skill:${knows}`) ? (await seat.call("tool_call", { name: "ref_load", args: { ref: `skill:${knows}` } })).ok : false, checked = ask.kind === "check" && (await seat.call("run", { check: "docs" })).text.includes("docs: ")
    for (const [file, change] of Object.entries(opened || checked || seat.nth > 1 ? ask.right : ask.guess)) {
      const before = PROJECT[file] === undefined ? "" : (await seat.call("run", { command: ["cat", file] })).text.replace(/^Exit code 0.*\n--- stdout\n/, "")
      await seat.call("write", { path: file, content: change(before) })
    }
    await finish(seat, "I did it as well as I know.")
  },
  async toolmaker(seat: Seat) { const kind = (Object.keys(KINDS) as Kind[]).find(name => seat.spec.brief.includes(KINDS[name].what))!; for (const [file, content] of Object.entries(KINDS[kind].part)) await seat.call("write", { path: file, content }); await finish(seat, "I made it.") },
}
const askOf = (spec: TaskSpec) => ASKS.find(ask => ask.title === spec.title)!
const w = await world({
  cast: team, options,
  before: (_state, bench) => {
    bench.commit("The shelf", PROJECT); bench.git("branch", "-f", "agents")
    options.profile = { ...first.projects[0]!.profile, repo: bench.repo, branch: "agents", judges: "other-model", roles: { ...(Object.fromEntries(Object.keys(first.projects[0]!.profile.roles).map(role => [role, scripted("small")])) as Record<Role, ModelPick[]>), senior: scripted("big"), reviewer: scripted("reader"), signer: scripted("signer"), coder: [pick(maker)] }, limits: { ...first.projects[0]!.profile.limits, slots: 1 }, autonomy: { ...first.projects[0]!.profile.autonomy, plan: "auto", change: "auto", merge: "auto" } }
    options.harnesses = [scriptedProvider(play(team, () => w.engine, []), clock), ...(home ? [codexProvider({ command: [process.env["DAYCHAIN_CODEX"] ?? "codex"], home, env: minimalEnv(process.env), scratch, clock })] : [])]
  },
})

// ── The run ──────────────────────────────────────────────────────────────────

const shown = ({ passed, usd, minutes, turns }: TrialRun): string => `${passed ? "passed" : "refused"}, $${usd.toFixed(3)}, ${minutes.toFixed(1)} min, ${turns} calls`
const read = () => w.engine.read, tries = (task: string) => read().attemptsOf(task).filter(attempt => attempt.role === "coder")
try {
  const { id: goal, note } = await w.engine.run({ kind: "goal.create", title: "More on the shelf", body: "The shelf knows two more plants, says two more things, and counts in two more units.", budgetUsd: 20, origin: null }, ANA)
  if (!goal) throw new Error(note)
  await w.until("the goal ends", () => !["draft", "contract", "planned", "running", "validating"].includes(read().goal(goal)!.state), 60 * 60_000)
  say(`The goal ended as "${read().goal(goal)!.state}". ${read().goal(goal)!.reason}`)
  const tasks = read().tasks()
  for (const task of tasks) say(`  ${task.id} ${task.spec.title}: ${tries(task.id).map(attempt => `${attempt.outcome}${attempt.reason ? ` (${attempt.reason})` : ""}, $${attempt.cost.toFixed(3)}, ${read().toolCalls(attempt.id).length} calls`).join("; ")}`)
  const said = grow.wishes().map(wish => `${wish.title} (${wish.missing.length})`)
  say(`  What agents missed by themselves: ${said.join("; ") || "nothing"}`)

  // From here on the stronger model reads.
  if (home) { await w.engine.stop(); options.profile = { ...options.profile!, roles: { ...options.profile!.roles, reviewer: [pick(judge)] } }; Object.assign(w.options, { profile: options.profile }); await w.again() }
  for (const kind of Object.keys(KINDS) as Kind[]) {
    // Three notes in two tasks, as if the coders had said it. Whether real ones do stands above.
    const [one, two] = ASKS.filter(ask => ask.kind === kind).map(ask => tasks.find(task => task.spec.title === ask.title)!.id), { what, instead, minutes } = KINDS[kind]
    if (!tries(one!).length || !tries(two!).length) { say(`Nobody worked on both tasks of the kind "${kind}", so there is nothing to try it on.`); continue }
    for (const task of [one!, one!, two!]) grow.missing({ attempt: tries(task)[0]!.id, task: `acme/shelf:${task}`, role: "coder", kind, what, instead, minutes, afterStrangers: false })
    const wish = grow.wishes().find(item => item.title.slice(0, 40) === what.slice(0, 40))!
    say(`Wish ${wish.id}, ${kind}: ${wish.title}`)
    const proposal = await grow.work(wish.id).catch((error: Error) => { say(`  It broke off: ${error.message}`); return null }), now = grow.wishes().find(item => item.id === wish.id)!
    if (!proposal) { say(`  Nothing came of it. ${now.state}: ${now.note}`); continue }
    say(`  Made by ${proposal.madeBy.model}, read by ${proposal.review?.model}: ${proposal.review?.ok ? "fine" : "refused"}. ${proposal.review?.findings.map(item => `${item.severity}: ${item.what}`).join(" | ") ?? ""}`)
    for (const file of proposal.change.files) say(`  ${file.path}\n${String(file.content).split("\n").map(line => `          ${line}`).join("\n")}`)
    for (const run of proposal.trial?.runs ?? []) say(`  ${run.task}, ${proposal.madeBy.saw?.includes(run.task!) ? "which the maker heard of" : "which the maker did not hear of"}: before ${shown(run.before)}; after ${shown(run.after)}${run.after.used ? "" : ", and nobody used it"}`)
    say(`  ${proposal.trial?.verdict}: ${proposal.trial?.says} $${proposal.usd.toFixed(3)} in all. ${proposal.goesIn.kind === "by_itself" ? "It went in by itself." : `The owner is asked: ${proposal.goesIn.because.join(" ")}`}`)
  }
} catch (error) { console.log(error) } finally {
  await w.close(); await served.close(); await vault.close(); clean(); rmSync(scratch, { recursive: true, force: true })
  say(`Left on the server: ${await docker(["volume", "ls", "--filter", `label=dev.daychain.pool=${POOL}`, "--format", "{{.Name}}"]) || "nothing"}`)
}
