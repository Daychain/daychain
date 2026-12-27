import type { Assertion, Attempt, ModelPick, Patch, Profile, TaskSpec } from "../../src/contract"
import type { NewDecision } from "../../src/core"
import { freeze, type ContractStore } from "../../src/plan/contract"
import type { AskReply, AskRequest, Models } from "../../src/plan/parse"
import type { PlanRules, PlanTask } from "../../src/plan/tasks"
import type { Contract } from "../../src/contract"

export const pick = (model: string): ModelPick => ({ harness: "fake", model, effort: "low" })

type Step = unknown | ((request: AskRequest) => unknown)
/** Answers in order. A string is sent as it is, an object as JSON, an Error means the call itself failed. */
export function scripted(...steps: Step[]): Models & { asked: AskRequest[] } {
  const asked: AskRequest[] = []
  return {
    asked,
    async ask(request): Promise<AskReply> {
      const step = steps[asked.length]
      asked.push(request)
      if (step === undefined) throw new Error("the test has no answer left")
      const value = typeof step === "function" ? step(request) : step
      if (value instanceof Error) return { ok: false, detail: value.message, cost: 0, ms: 1 }
      return { ok: true, text: typeof value === "string" ? value : JSON.stringify(value), attempt: asked.length, model: request.pick.model, cost: 0.01, ms: 10 }
    },
  }
}

export const assertion = (id: string, over: Partial<Assertion> = {}): Assertion => ({ id, who: "you", title: `Your list shows what ${id} says`, behaviour: `Typing "${id}" and pressing Add puts one row with the text of ${id} at the bottom of the list.`, surface: "web", requires: ["screenshot"], ...over })
export const four = ["VAL-LIST-001", "VAL-LIST-002", "VAL-LIST-003", "VAL-ADD-001"].map(id => assertion(id))
export const contractOf = (assertions: Assertion[] = four): Contract => freeze("G1", 1, assertions, 1000)

export function contractStore(...saved: Contract[]): ContractStore & { saved: Contract[]; decisions: NewDecision[] } {
  const decisions: NewDecision[] = []
  return { saved, decisions, contracts: goal => saved.filter(c => c.goal === goal), freeze: (contract, made) => { saved.push(contract); decisions.push(...made); return { ok: true, note: "" } } }
}

/** A point the way a model writes it: everything is there, also what is empty. */
export const written = ({ who = "you", given = {}, ...rest }: Assertion) => ({ ...rest, who, given: { now: "", before: [], visitors: [], ...given } })

export const spec = (over: Partial<TaskSpec> = {}): TaskSpec => ({
  title: "Show the list", goal: "Render every stored item as one row, oldest first, with its name and amount.", accept: ["Two stored items give two rows"],
  paths: ["src/list.ts"], testPaths: ["test/list.test.ts"], read: [], check: "test", fulfils: four.map(a => a.id), depends: [], kind: "feature", difficulty: 1, fixOf: null, ...over,
})
export const task = (id: string, over: Partial<TaskSpec> = {}, status: PlanTask["status"] = "todo"): PlanTask => ({ id, status, spec: spec({ title: `Work on ${id}`, ...over }) })

export const profile: Pick<Profile, "recipe" | "paths" | "limits"> = {
  recipe: { image: "x", workdir: "/w", setup: [], services: [], checks: { test: ["bun", "test"], types: ["tsc"] }, env: {}, secrets: [], allowHosts: [], limits: { memoryMb: 1, cpus: 1, pids: 1, minutes: 1 } },
  paths: { sensitive: ["src/auth/**"], locked: [".daychain/**", "LICENSE"], shared: ["src/index.ts"], promises: ["docs/PROMISES.md"] },
  limits: { slots: 1, attemptsPerModel: 3, fixRounds: 3, rescueRounds: 2, scopeGrowth: 0.5, diffLines: 300 },
}
export const rules = (over: Partial<PlanRules> = {}): PlanRules => ({ contract: contractOf(), profile, files: ["src/index.ts", "README.md"], ...over })

export const patch = (...paths: string[]): Patch => ({ text: paths.map(p => `+++ b/${p}\n+changed`).join("\n"), files: paths.map(path => ({ path, added: 1, removed: 0 })), digest: "d" })

export const attempt = (id: number, over: Partial<Attempt> = {}): Attempt => ({
  id, goal: "G1", task: "T1", role: "coder", seat: "coder-1", pick: pick("small"), route: { pick: pick("small"), p: 0.5, n: 0, source: "prior", why: "" },
  outcome: "refused", reason: "check", detail: "the check failed", started: 0, ended: 1000, billing: "metered", cost: 0.01, shadow: null, tokens: { fresh: 1, cached: 0, output: 1 }, ...over,
})
