// A made-up workshop: what "models" answer is written in the test.

import type { Workshop } from "../../contract"

export const DAY = 24 * 60 * 60_000
export type Said = { made: { brief: string; may: string[]; usd: number }[]; read: { why: string; not: string; files: string[] }[]; again: string[] }
export type Run = { passed: boolean; usd: number; minutes?: number; used?: boolean }

export const SKILL = (text = "Look at the last release first. Then write one line for each change that a user can see.", roles = "coder"): string => `---\nname: release-notes\ndescription: How release notes are written here. Use it when a task asks for notes on a release.\nmetadata:\n  roles: ${roles}\n---\n${text}\n`

/** `make`: files of each round, the last one again when there are more. `after`: how each earlier task goes with the change. */
export function workshop({ make = [{ "skills/release-notes/SKILL.md": SKILL() }], review = [{ ok: true }], before = {}, after = {}, maker = "model-a", reader = "model-b", strange = false, broken = null }: {
  make?: Record<string, string>[]; review?: { ok: boolean; what?: string }[]; before?: Record<string, Run>; after?: Record<string, Run>; maker?: string; reader?: string; strange?: boolean; broken?: "make" | "again" | null
} = {}): { shop: Workshop; said: Said; mend: () => void } {
  const said: Said = { made: [], read: [], again: [] }
  let bad = broken
  const run = (from: "record" | "new", { passed, usd, minutes = 10, used = false }: Run) => ({ from, attempt: 7, passed, usd, minutes, turns: 12, findings: 0, used })
  return {
    said, mend: () => { bad = null },
    shop: {
      async make({ brief, may, usd }) { if (bad === "make") throw new Error("the machine went away"); said.made.push({ brief, may, usd }); return { attempt: 90 + said.made.length, model: maker, files: new Map(Object.entries(make[Math.min(said.made.length, make.length) - 1]!)), usd: 0.1, afterStrangers: strange } },
      async review({ change, why, not }) { said.read.push({ why, not, files: change.files.map(file => file.path) }); const { ok, what } = review[Math.min(said.read.length, review.length) - 1]!; return { attempt: 95, model: reader, ok, findings: what ? [{ severity: "major" as const, what }] : [], usd: 0.05 } },
      async again({ task }) { if (bad === "again") throw new Error("the machine went away"); said.again.push(task); return run("new", after[task] ?? { passed: true, usd: 0.1, used: true }) },
      earlier: task => (before[task] ? { ...run("record", before[task]!), pick: { harness: "daychain", model: "here/qwen3-coder", effort: "" } } : null),
    },
  }
}
