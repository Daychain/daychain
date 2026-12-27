// Runs a named check, or any command where the grant allows it, inside the
// Computer. What ran and how it ended is noted by the engine, not by the agent.

import type { Computer, Grant, Handoff, ToolResult } from "../contract.ts"
import { middleOut } from "../text.ts"
import { bad, Denied } from "./result.ts"
import { s } from "./schema.ts"
import type { FactoryTool } from "./server.ts"

const mostOutputBytes = 16_000
const mostSeconds = 900

export type RunDeps = { ran(attempt: number, entry: Handoff["commands"][number]): void }

export function runTool(deps: RunDeps): FactoryTool {
  return {
    name: "run",
    hint: "Run something in the project's computer: \"check\" is the name of a project check; \"command\" is a program with its arguments as a list, not a shell line, and works only if this task allows it.",
    schema: s.object(
      {
        check: s.text("Name of a project check, for example \"test\".", 100),
        command: s.list(s.text(undefined, 20_000, 0), 200, "For example [\"npm\", \"test\"].", 1),
        seconds: s.whole(1, mostSeconds, "Stop it after this long. Default 300."),
      },
      [],
    ),
    effect: "write",
    shownTo: (grant) => grant.run !== "none",
    async run({ grant, computer }, args) {
      if (grant.run === "none") throw new Denied("This session may not run anything.")
      if (computer === null) throw new Denied("This session has no computer to run anything in.")
      const { check, command, seconds = 300 } = args as { check?: string; command?: string[]; seconds?: number }
      if ((check === undefined) === (command === undefined)) return bad("Give either \"check\" or \"command\".")
      const chosen = check === undefined ? allowed(grant, computer, command!) : named(computer, check)
      if (!Array.isArray(chosen)) return chosen
      const result = await computer.exec(chosen, { timeoutMs: seconds * 1000 })
      deps.ran(grant.attempt, { command: chosen, exitCode: result.exitCode, ms: result.ms })
      return report(result, seconds)
    },
  }
}

function named(computer: Computer, check: string): string[] | ToolResult {
  const { checks } = computer.recipe
  return Object.hasOwn(checks, check) ? checks[check]! : bad(`There is no check called ${JSON.stringify(check)}. Checks here: ${Object.keys(checks).join(", ") || "none"}.`)
}

function allowed(grant: Grant, computer: Computer, command: string[]): string[] {
  if (grant.run !== "any") throw new Denied(`Only named checks may be run in this task: ${Object.keys(computer.recipe.checks).join(", ") || "none"}.`)
  // Any command could print the source.
  if (!grant.source) throw new Denied("A session that may not see the source can only run named checks.")
  if (command[0]!.trim() === "" || command.some((part) => part.includes("\0"))) throw new Denied("A command needs a program name and may not contain NUL.")
  return command
}

function report(result: Awaited<ReturnType<Computer["exec"]>>, seconds: number): ToolResult {
  const took = `${(result.ms / 1000).toFixed(1)} s`
  const end = result.timedOut ? `Stopped: not finished after ${seconds} s.` : result.exitCode === null ? `Ended without an exit code after ${took}.` : `Exit code ${result.exitCode} after ${took}.`
  const parts = [end]
  let cut = result.truncated
  for (const name of ["stdout", "stderr"] as const) {
    if (result[name] === "") continue
    const shown = middleOut(result[name], mostOutputBytes)
    cut ||= shown !== result[name]
    parts.push(`--- ${name}\n${shown}`)
  }
  return { ok: result.exitCode === 0 && !result.timedOut, text: parts.join("\n"), more: cut ? "the middle of the output was left out; run something narrower to see it" : null }
}
