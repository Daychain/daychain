// The text of a pull request, built only from what the engine recorded. Every
// statement carries the number of the attempt it comes from. Titles, reviews
// and names were written by models or by strangers, so they are shown as plain
// text: they cannot mention people, close issues, load pictures or add markup.

import type { Attempt, Goal, Handoff, Patch, Task, ValidationRun } from "../contract"
import { MARK } from "./forge"
import { redact } from "../secrets"

export type GateFact = { attempt: number; /** The exact commit it ran on. */ commit: string; check: string; passed: boolean }

export type ChangeFacts = {
  goal: Goal
  task: Task
  /** The commit to publish, and the commit its work started from. */
  head: string
  parent: string
  tests: Patch | null
  code: Patch
  attempts: Attempt[]
  handoff: Handoff | null
  gate: GateFact | null
  validation: { attempt: number; run: ValidationRun }[]
}

const LIMIT = 60_000
const FILES = 60
const GAP = "\u200b"

/** Untrusted text as one harmless paragraph. */
export function plain(text: string, limit = 600): string {
  const line = redact(text).replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim()
  const short = line.length > limit ? `${line.slice(0, limit).trimEnd()}...` : line
  return short
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\\`*_{}[\]()!|~]/g, "\\$&")
    .replace(/:\/\//g, `:${GAP}//`).replace(/www\./gi, (www) => `${www.slice(0, 3)}${GAP}.`)
    .replace(/@/g, `@${GAP}`).replace(/#/g, `#${GAP}`).replace(/\b(GH)-(?=\d)/gi, `$1${GAP}-`)
    // At the start of a line these would begin a list or a heading.
    .replace(/^([-+=#]|\d+[.)])/, `${GAP}$1`)
}

/** Untrusted text inside a code span, where markup, mentions and references do nothing. */
export const code = (text: string, limit = 200) => `\`${redact(text).replace(/[`\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, limit) || " "}\``

/** Order to read files in: the largest code changes first, then the rest, documents last. Tests are listed on their own. */
export function readingOrder(files: Patch["files"]): Patch["files"] {
  const rank = (path: string) => (/\.(md|mdx|rst|txt|adoc)$/i.test(path) ? 2 : /(^|\/)(package-lock\.json|[^/]+\.(lock|lockb|snap))$/i.test(path) ? 3 : /\.(json|ya?ml|toml|ini|cfg)$/i.test(path) ? 1 : 0)
  return [...files].sort((a, b) => rank(a.path) - rank(b.path) || b.added + b.removed - (a.added + a.removed) || (a.path < b.path ? -1 : 1))
}

const fileLines = (files: Patch["files"]) => [
  ...files.slice(0, FILES).map((file, i) => `${i + 1}. ${code(file.path)} +${file.added} -${file.removed}`),
  ...(files.length > FILES ? [`${FILES + 1}. and ${files.length - FILES} more files`] : []),
]

const model = (attempt: Attempt) => code(attempt.pick.model, 80)

export const pullTitle = (facts: ChangeFacts) => `${facts.task.id}: ${redact(facts.task.spec.title).replace(/[\s\u0000-\u001f]+/g, " ").replace(/@/g, `@${GAP}`).trim().slice(0, 150)}`

export function walkthrough(facts: ChangeFacts): string {
  const { goal, task, attempts, gate, handoff } = facts
  const accepted = (...roles: Attempt["role"][]) => attempts.filter((a) => roles.includes(a.role) && a.outcome === "accepted").sort((a, b) => b.id - a.id)[0]
  const tester = accepted("tester")
  const coder = accepted("coder", "senior")
  const reviewer = accepted("reviewer")
  const signer = accepted("signer")
  const cost = attempts.reduce((sum, a) => sum + a.cost, 0)
  const refused = attempts.filter((a) => a.outcome === "refused")

  const checked: string[] = []
  if (facts.tests && tester)
    checked.push(`- **Tests**: written by ${model(tester)} in attempt ${tester.id}${coder && tester.ended !== null && tester.ended <= coder.started ? `, finished before the code was started in attempt ${coder.id}` : ""}.`)
  else checked.push("- **Tests**: no separate tests are recorded for this change.")
  checked.push(reviewer ? `- **Review**: accepted by ${model(reviewer)} in attempt ${reviewer.id}.${reviewer.detail ? ` ${plain(reviewer.detail)}` : ""}` : "- **Review**: no accepted review is recorded.")
  if (signer) checked.push(`- **Sign-off**: ${model(signer)} in attempt ${signer.id}.${signer.detail ? ` ${plain(signer.detail)}` : ""}`)
  if (!gate) checked.push("- **Gate**: has not run.")
  else if (gate.commit !== facts.head) checked.push(`- **Gate**: ran on an earlier commit in attempt ${gate.attempt}, not on this one.`)
  else checked.push(`- **Gate**: ${code(gate.check)} ${gate.passed ? "passed" : "failed"} on ${code(facts.head.slice(0, 10))} in attempt ${gate.attempt}.`)

  const verdicts = facts.validation.flatMap(({ attempt, run }) =>
    run.verdicts.map((v) => {
      const files = run.evidence.filter((e) => v.evidence.includes(e.id)).map((e) => `${e.kind} ${code(e.sha256.slice(0, 12))}`)
      const result = { pass: "passed", fail: "failed", unproven: "not proven" }[v.result]
      return `- ${code(v.assertion)} **${result}** in attempt ${attempt}: ${plain(v.observed, 300)}${files.length ? ` Evidence: ${files.join(", ")}.` : " No evidence recorded."}`
    }),
  )

  const parts = [
    MARK,
    `## Goal\n\n${plain(goal.title, 200)}\n\n**This change**: ${plain(task.spec.goal, 1500)}`,
    task.spec.accept.length ? `Accepted when:\n\n${task.spec.accept.slice(0, 20).map((a) => `- ${plain(a, 300)}`).join("\n")}` : "",
    facts.tests?.files.length ? `## Tests, read these first\n\n${fileLines(facts.tests.files).join("\n")}` : "",
    `## What changed, in reading order\n\n${fileLines(readingOrder(facts.code.files)).join("\n") || "No files."}`,
    handoff && !handoff.derived ? `The author's own summary (attempt ${handoff.attempt}, not checked): ${plain(handoff.summary, 1500)}` : "",
    `## How it was checked\n\n${checked.join("\n")}`,
    verdicts.length ? `## What was tried in the running product\n\n${verdicts.slice(0, 50).join("\n")}` : "",
    `## Cost\n\n$${cost.toFixed(2)} over ${attempts.length} ${attempts.length === 1 ? "attempt" : "attempts"} (${attempts.map((a) => a.id).slice(0, 50).join(", ") || "none"}), ${refused.length} of them refused.`,
  ].filter(Boolean)
  // Whole sections are dropped from the end, never half a piece of markup.
  let body = parts.join("\n\n")
  while (body.length > LIMIT && parts.length > 3) {
    parts.splice(-2, 1)
    body = `${parts.join("\n\n")}\n\nSome sections were too long to show here.`
  }
  return body
}
