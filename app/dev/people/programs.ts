// Makes src/people/programs.ts from integrations/src/connect/targets.ts: which programs can be connected, how they are called
// and what they get. The list itself knows how to change the settings of each program, and a page needs none of that.
//
//   bun dev/people/programs.ts      after a change in integrations/src/connect. A test says when it is needed.

import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { anyClient, targets } from "../../../integrations/src/connect/targets"
import { kindOf } from "../../../integrations/src/programs"

const PROGRAMS = fileURLToPath(new URL("../../src/people/programs.ts", import.meta.url))
/** Programs that run on computers of their makers. They come to the address of the factory, and no command connects them. */
const FROM_OUTSIDE = new Set(["claude-web", "chatgpt"])
/** Stands where the name goes, and is cut out again. */
const NAME = "its-own-name"

async function programsText(): Promise<string> {
  const rows = await Promise.all(
    targets.map(async (it) => {
      const [step] = FROM_OUTSIDE.has(it.id) ? await it.steps({ command: "daychain", as: it.id, scope: "me", folder: "/" }, { env: {}, run: async () => ({ code: 1, out: "" }) }, null) : []
      const says = step?.do === "person" ? step.says : null
      if (FROM_OUTSIDE.has(it.id) !== (says !== null)) throw new Error(`${it.id}: whether it comes from outside is not what this file says.`)
      return `  ${JSON.stringify({ id: it.id, name: it.name, kind: FROM_OUTSIDE.has(it.id) ? it.kind : kindOf(it.id), gives: it.gives, tried: it.tried, says })},`
    }),
  )
  const [before, after] = anyClient("daychain", NAME).split(NAME)
  return `// Made by dev/people/programs.ts from integrations/src/connect/targets.ts. Do not change it here: run "bun dev/people/programs.ts".

/** \`gives\`: "package" is the tools and the skills, "tools" only the tools. \`tried\`: done with the program itself. \`says\`: what a person does, where no command can. */
export type Connectable = { id: string; name: string; kind: "claude-code" | "codex" | "claude" | "agent"; gives: "package" | "tools"; tried: boolean; says: string | null }

export const PROGRAMS: readonly Connectable[] = [
${rows.join("\n")}
]

/** What any other program that speaks MCP takes in its settings, under a name of its own. */
export const settingsFor = (as: string): string => ${JSON.stringify(before)} + as + ${JSON.stringify(after)}
`
}

if (import.meta.main) {
  const text = await programsText()
  // The test compares it. It cannot import this file, because the skills in integrations/ are read as text, which only bun does.
  if (process.argv.includes("--print")) process.stdout.write(text)
  else {
    writeFileSync(PROGRAMS, text)
    console.log(`${targets.length} programs`)
  }
}
