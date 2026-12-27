import { Database } from "bun:sqlite"
import { openLoop, type Improvement, type Loop, reports, type Report, type Taken } from "../../src/loop"
import { ANNA, type Script, START, standIn } from "./stand-in"

export function setup(o: { script?: Partial<Script>; file?: string; at?: number } = {}) {
  const clock = { now: o.at ?? START }, engine = standIn({ script: o.script }), trouble: string[] = []
  const open = () => { const db = new Database(o.file ?? ":memory:", { create: true }); return { db, loop: openLoop({ db, factory: engine.factory, now: () => clock.now, everyMs: null, trouble: (_project, line) => void trouble.push(line) }) } }
  return { clock, engine, trouble, open, ...open() }
}
/** A fault that a check of the project found. */
export const check = (test: string, over: Partial<Report> = {}): Report => ({ ...reports.failed({ project: "shop", check: "unit", test, log: `expected paid, got open\n  at ${test}`, version: "a1" }), ...over })
export const wrote = (title: string, over: Partial<Report> = {}): Report => ({ ...reports.said({ project: "shop", by: ANNA, kind: "fault", title }), ...over })
export const issue = (number: number, title: string, over: Partial<Report> = {}): Report => ({
  project: "shop", source: "github", key: `99#${number}`, facts: [{ kind: "issue", tracker: "github", place: "99", number }], kind: "fault", severity: 3, title, text: title, version: null, by: { kind: "outside", id: "u77", name: "mallory" }, ...over,
})
export const numberOf = (taken: Taken): number => { if (taken.number === null) throw new Error(JSON.stringify(taken)); return taken.number }
export const rows = (loop: Loop, project = "shop"): Improvement[] => loop.list({ project, limit: 500 }).items

/** The same row of numbers at every run, so that a test that fails can be looked at. */
export function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296 }
}
export function shuffled<T>(all: readonly T[], next: () => number): T[] {
  const out = [...all]
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!] }
  return out
}
