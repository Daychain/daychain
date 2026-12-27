// For tests: a small goal as the service gives it, with one point for each way in which a point can stand.

import type { Agent, Check, GoalPicture, Planned, Seen, Task } from "./words"

export const anna = { kind: "person", id: "anna", name: "Anna", for: null, through: "app" } as const
export const colleague = (id: string, name: string) => ({ kind: "agent", id, name, for: null, through: "factory" }) as const

export const task = (id: string, more: Partial<Task> = {}): Task => ({
  id, project: "shop", goal: "G2", title: `Piece ${id}`, status: "todo", stage: "ready", reason: "", waiting: false, blockedBy: [], agents: [], cost: 0, tokens: 0, tries: 0, version: "v1", updated: 1_000, ...more,
})

export const agent = (id: string, more: Partial<Agent> = {}): Agent =>
  ({ id, project: "shop", name: id, role: "coder", state: "idle", task: null, goal: null, attempt: null, step: null, activity: "", since: 1, model: "", program: "", ...more }) as unknown as Agent

export const seen = (id: string, more: Partial<Seen> = {}): Seen =>
  ({ id, run: "run-1", goal: "G2", kind: "screenshot", note: "", bytes: 20_000, sha256: `sha-${id}`, at: 2_000, ...more }) as unknown as Seen

export const POINTS = [
  { id: "VAL-1", title: "The basket is full the next day", behaviour: "Both plants are there.", surface: "web", requires: ["screenshot"] },
  { id: "VAL-2", title: "The number is right", behaviour: "It says two.", surface: "web", requires: ["screenshot"] },
  { id: "VAL-3", title: "The sum is right", behaviour: "It says 12.00.", surface: "web", requires: ["screenshot"] },
] as GoalPicture["contract"] extends infer C ? (C extends { assertions: infer A } ? A : never) : never

/** The first point holds and has a picture. The second holds only by the word of the colleague. The third does not hold. */
export const check: Check = {
  id: "run-1", project: "shop", goal: "G2", revision: "0123456789abcdef", started: 1_500, ended: 2_000, cost: 0,
  verdicts: [
    { assertion: "VAL-1", result: "pass", observed: "Both plants were there.", proof: ["e-1"] },
    { assertion: "VAL-2", result: "pass", observed: "I am sure that it is right.", proof: [] },
    { assertion: "VAL-3", result: "fail", observed: "The sum was 20.50.", proof: ["e-3"] },
  ],
} as unknown as Check

export const plan: Planned[] = [
  { task: "T4", spec: { title: "Piece T4", fulfils: ["VAL-1", "VAL-2"] } },
  { task: "T5", spec: { title: "Piece T5", fulfils: ["VAL-3"] } },
] as unknown as Planned[]

export const picture = (more: Partial<GoalPicture> = {}, goal: Partial<GoalPicture["goal"]> = {}): GoalPicture =>
  ({
    words: "", mark: "ev_1",
    goal: { id: "G2", project: "shop", title: "The basket remembers", text: "The basket should still be full.", state: "running", reason: "", budget: 20, spent: 1, tasks: { all: 2, done: 2 }, questions: 0, by: anna, version: "v1", created: 500, updated: 900, ...goal },
    contract: { goal: "G2", version: 1, digest: "d", frozen: 700, assertions: POINTS },
    tasks: [task("T4", { status: "done", stage: "merged", agents: ["coder-1"] }), task("T5", { status: "done", stage: "merged" })],
    questions: [], findings: [], validation: check, ...more,
  }) as unknown as GoalPicture
