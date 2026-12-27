// Turns engine records into the text an agent reads.

import type { AgentMessage, Assertion, Attempt, Finding, Handoff, Patch, RefusalReason, Role, TaskSpec } from "../contract"
import { readable } from "../git/patch"
import { givenText } from "../plan/given"
import { fence, middleOut, oneLine } from "../text"

const list = (items: string[]) => items.map(item => `- ${item}`).join("\n")

export function taskText(id: string, spec: TaskSpec, role: Role, checks: Record<string, string[]>): string {
  const command = checks[spec.check]
  const check = `The check is \`${spec.check}\`${command ? `, which runs \`${command.join(" ")}\`` : ""}.`
  const limits =
    role === "tester"
      ? `You may change only:\n${list(spec.testPaths)}\n\n${check} It has to fail now, because the behaviour is missing, and pass once the task is done right. Someone else will write the code in ${spec.paths.join(", ")}.`
      : role === "coder" || role === "senior"
        ? `You may change only:\n${list(spec.paths)}\n\n${spec.testPaths.length ? `The tests in ${spec.testPaths.join(", ")} were written by someone else, and you may not change them. ` : ""}${check} It has to pass.`
        : `The author could change: ${[...spec.paths, ...spec.testPaths].join(", ") || "nothing"}. ${check}`
  return `# The task: ${oneLine(spec.title, 200)} (${id})\n\n${spec.goal.trim()}\n\nIt is accepted when:\n${list(spec.accept)}\n\n${limits}`
}

export function assertionsText(assertions: Assertion[], title: string, /** Only for whoever uses the finished product. Everybody else would try to bring the evidence or miss it, and nobody can make it before. */ proof = false): string {
  const rows = assertions.map(item => `${item.id}: ${item.title}\n  ${item.behaviour.trim().replace(/\n/g, "\n  ")}${item.given ? `\n  ${givenText(item.given)}` : ""}\n  Where: ${item.surface}.${proof ? ` Evidence it needs: ${item.requires.join(", ") || "none"}.` : ""}`)
  return `# ${title}\n\n${rows.join("\n\n")}`
}

const REFUSED: Record<RefusalReason, string> = {
  review: "The reviewer refused it",
  check: "The task's check failed",
  gate: "The check that every merge must pass failed",
  scope: "It changed something outside the paths of the task",
  blocked: "It stopped because something was in the way",
  no_handoff: "It ended without a handoff",
  too_large: "The change was too large",
  budget: "It ran out of budget",
  sign: "The last approval was refused",
  tests: "The tests turned out to be wrong",
  nothing_agreed: "Not one point could be agreed",
  user_test: "It did not work when someone tried the product",
}

export function refusalText(attempt: Attempt, maxBytes: number): string {
  return `${attempt.reason ? REFUSED[attempt.reason] : "It was refused"} (attempt ${attempt.id}). What was reported:\n\n${fence(middleOut(attempt.detail.trim() || "Nothing was written down.", maxBytes))}`
}

/** Says what is missing from a piece of text, so nobody takes a part for the whole. */
export const restText = ({ more, cut }: { more: string | null; cut: boolean }) => `${cut ? "\nThe last line is longer than I can show, so it stops halfway." : ""}${more ? `\nThe rest is in ${more}` : ""}`

/** `most` limits each list. The whole handoff can always be opened by its ref. */
export function handoffText(handoff: Handoff, most: number): string {
  const some = (items: string[], none: string) => (items.length ? list(items.slice(0, most).map(item => oneLine(item, 400))) + (items.length > most ? `\n- and ${items.length - most} more in handoff:${handoff.attempt}` : "") : none)
  const commands = handoff.commands.slice(-most).map(run => `\`${oneLine(run.command.join(" "), 200)}\` ${run.exitCode === null ? "did not finish" : `ended with ${run.exitCode}`}`)
  return [
    handoff.derived ? "They did not hand over themselves. The engine put this together from what it saw." : `In their words: ${oneLine(handoff.summary, 1500)}`,
    `They say this is done:\n${some(handoff.done, "- nothing")}`,
    `They say this is not done:\n${some(handoff.notDone, "- nothing was named")}`,
    `What the engine saw them run, latest last:\n${commands.length ? list(commands) : "- nothing"}`,
    ...(handoff.issues.length ? [`Problems they noticed:\n${some(handoff.issues.map(issue => `${issue.what} (${issue.severity}). ${issue.suggestion}`), "")}`] : []),
    ...(handoff.files.length ? [`Files they worked on:\n${some(handoff.files, "")}`] : []),
    ...(handoff.next.trim() ? [`What they would do next: ${oneLine(handoff.next, 600)}`] : []),
  ].join("\n\n")
}

export const findingsText = (findings: Finding[]) =>
  list(findings.map(item => `${item.id}, ${item.severity}, ${item.state}. ${oneLine(item.where, 200)}: ${oneLine(item.what, 600)}${item.example.trim() ? ` Example: ${oneLine(item.example, 600)}` : ""}`))

export const threadText = (thread: AgentMessage[], names: Record<string, string> = {}) => list(thread.map(item => `${names[item.from] ?? item.from}: ${oneLine(item.body, 800)}`))

export const patchText = (patch: Patch) => `${list(patch.files.map(file => `${file.path} (+${file.added} -${file.removed})`))}\n\n${fence(readable(patch), "diff")}`
