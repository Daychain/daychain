// What a coding agent has to know. The page in the factory stays short; this
// command adds what depends on the installed version and on the factory itself.

import { existsSync } from "node:fs"
import type { Protections } from "../../factory/src/contract"
import { type Context, findTree, type Outcome, whereOf } from "./context"
import notes from "./factory-notes.md" with { type: "text" }
import { count } from "./show"
import { codes, ends } from "./trouble"

/** .daychain/AGENTS.md: how a coding agent changes this factory. */
export const factoryNotes: string = notes

export async function guide(context: Context): Promise<Outcome> {
  const { factory, terminal, flags, cwd } = context, where = flags.factory !== undefined || findTree(cwd) ? whereOf(context) : null
  const resolution = where && existsSync(where.tree) ? await factory.resolve(where) : null
  const text = [factoryNotes.trim(), examples, protectedPart(factory.protections), commandsPart, ...(resolution ? [`## This factory\n\n- Its files are in \`${where!.tree}\`.\n- State: ${resolution.state}. ${count(resolution.problems.length, "remark")} from \`daychain check\`, ${count(resolution.asks.length, "protected setting")} waiting for the owner.\n- Workers: ${resolution.asked?.workers.map(worker => `\`${worker.name}\``).join(", ") || "not known until the errors are gone"}.`] : [])].join("\n\n")
  terminal.say(text, 0)
  return { data: { guide: text, state: resolution?.state ?? null } }
}

const examples = `## Examples

Spend at most 10 dollars in a day, and never touch the invoices without the signer:

\`\`\`yaml
# factory.yaml
x-daychain:
  budgets: { dayUsd: 10 }
  paths: { sensitive: ["**/invoices/**"] }
\`\`\`

One worker with a model of its own, and one more rule:

\`\`\`markdown
# workers/@daychain/reviewer/worker.md
---
extends: daychain/reviewer
model: spare/careful-model
---
A changed answer format is a broken promise, unless the old one still works.
\`\`\`

\`spare\` is one of \`x-daychain.providers\`. For a program with a sign-in of its own, write \`harness: { type: claude-code, model: sonnet }\` instead of \`model\`.

A project that is tested and started in its own way:

\`\`\`yaml
# runners/project.yaml
platform: { os: linux, linux: { dockerImage: "node:26.15.0-bookworm-slim" } }
setupCommands: [npm ci]
x-daychain:
  checks: { test: [npm, test], lint: [npm, run, lint] }
  services:
    - { name: app, command: [npm, run, dev], port: 5173, ready: / }
\`\`\`

Point \`workerDefaults.runner\` at it: \`runner: project\`. Commands are lists of words. Each command under \`setupCommands\` has a shell of its own.`

const protectedPart = (protections: Protections): string => `## What needs the owner's yes when it becomes weaker

${Object.entries(protections).map(([key, { label, risk }]) => `- \`${key}\`: ${label}. ${risk}`).join("\n")}`

const commandsPart = `## Commands

\`daychain help <words>\` finds a command by what it does, \`daychain help <command>\` shows an example. Every command takes \`--json\`: it asks nothing and prints one object, \`{ ok, command, code, data, error }\`, with \`error.message\` and \`error.next\` when something is wrong. Files are only written with \`--yes\`. Exit codes: ${Object.entries(ends).map(([name, says]) => `${codes[name as keyof typeof codes]} ${says.charAt(0).toLowerCase()}${says.slice(1).replace(". The", ": the")}`).join("; ")}.`
