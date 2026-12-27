// The one package for Claude Code, Codex, Copilot, Antigravity and every other client that reads one of the common forms. They want the same thing
// under different names, so all of it comes from here. `bun src/package.ts` writes it to package/, and a test looks whether that was forgotten.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { SKILLS } from "../../api/contract"
import icon from "../package/icon.png" with { type: "file" }
import answer from "../package/skills/answer-what-waits/SKILL.md" with { type: "text" }
import main from "../package/skills/daychain/SKILL.md" with { type: "text" }
import why from "../package/skills/find-out-why/SKILL.md" with { type: "text" }
import work from "../package/skills/give-work/SKILL.md" with { type: "text" }
import over from "../package/skills/hand-over/SKILL.md" with { type: "text" }
import setUp from "../package/skills/set-up/SKILL.md" with { type: "text" }
import { version } from "../package.json"

export { version }
export const skills: Record<(typeof SKILLS)[number], string> = { "daychain": main, "give-work": work, "answer-what-waits": answer, "find-out-why": why, "hand-over": over, "set-up": setUp }
export const iconBytes = (): Uint8Array => new Uint8Array(readFileSync(icon))

export const NAME = "daychain"
export const about = "Work with your Daychain software factory: give it goals, see how it is doing, answer what it asks and look at what it made."
const author = { name: "The Daychain authors" }, license = "Apache-2.0", keywords = ["agents", "software factory", "mcp", "coding"]
const json = (value: object): string => `${JSON.stringify(value, null, 2)}\n`
/** One word of a shell line. */
export const quoted = (text: string): string => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`)

export type PackageOptions = {
  /** What starts Daychain: its name when it is on the search path, otherwise its full path. */
  command: string
  version: string
  /** The name under which this client is let in. Left out, it goes by what the client says it is. */
  as?: string
}
export type Files = Record<string, string | Uint8Array>

/** One line at the beginning of a session. When Daychain is not there, nothing at all: a missing command is no fault of the session. */
export const quiet = (command: string, words: string): string => `${command.startsWith("/") ? `[ -x ${quoted(command)} ]` : `command -v ${quoted(command)} >/dev/null 2>&1`} && ${quoted(command)} ${words} || true`

export function packageFiles({ command, version, as }: PackageOptions): Files {
  const who = as ? ` --as ${as}` : "", args = ["mcp", ...(as ? ["--as", as] : [])], server = { command, args }
  const hooks = { hooks: { SessionStart: [{ matcher: "startup|resume|clear", hooks: [{ type: "command", command: quiet(command, `hook session-start${who}`), timeout: 5 }] }] } }
  const look = {
    displayName: "Daychain", shortDescription: "Your software factory, from here", longDescription: about, developerName: author.name, category: "Developer Tools", capabilities: ["Read", "Write"],
    defaultPrompt: ["How is my factory doing?", "What waits for me in the factory?", "Give this to the factory as a goal."], brandColor: "#101010", composerIcon: "./icon.png", logo: "./icon.png",
  }
  const codex = { hooks: "./hooks/hooks.json", onboardingSkill: "./skills/set-up/SKILL.md", interface: look }
  return {
    ".claude-plugin/plugin.json": json({ name: NAME, displayName: "Daychain", version, description: about, author, license, keywords }),
    ".codex-plugin/plugin.json": json({ name: NAME, version, description: about, author, license, keywords, skills: "./skills/", mcpServers: "./.mcp.json", ...codex }),
    "plugin.json": json({ $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", name: NAME, version, description: about, author, license, keywords, extensions: { "com.openai": codex } }),
    ".mcp.json": json({ mcpServers: { [NAME]: { type: "stdio", ...server } } }),
    "mcp.json": json({ $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json", mcpServers: { [NAME]: { type: "stdio", ...server } } }),
    "mcp_config.json": json({ mcpServers: { [NAME]: server } }),
    "hooks/hooks.json": json(hooks),
    "monitors/monitors.json": json([{ name: "daychain", command: quiet(command, `watch --lines${who}`), description: "Tells when the factory needs the person or has finished a goal", when: "on-skill-invoke:daychain" }] as unknown as object),
    "README.md": readme,
    "icon.png": iconBytes(),
    ...Object.fromEntries(Object.entries(skills).map(([name, text]) => [`skills/${name}/SKILL.md`, text])),
  }
}

const readme = `# Daychain, for agent programs

Lets Claude Code, Codex, Copilot, Antigravity and others work with your Daychain factory: give it goals, see how it is doing, answer what it asks, look at what it made.

It needs the command \`daychain\` on this computer. The easiest way in is \`daychain connect\`: it shows what it will change, asks, does it, and can take it back.

## What is in it

- **Tools**, from \`daychain mcp\`. Eleven at most, and \`find\` leads to everything else.
- **Skills**
  - \`daychain\`: what a factory is and how to work with it
  - \`give-work\`: a goal in the person's words, followed to its end
  - \`answer-what-waits\`: what the factory needs from the person
  - \`find-out-why\`: why something is slow, stuck, dear or wrong
  - \`hand-over\`: this session's work to the factory, and its work back
  - \`set-up\`: the connection, and what to do when it does not work
- **One line when a session begins**, if something waits for you. Nothing otherwise, and never a stop.
- **A watcher**, where the program has them. It starts with the skill \`daychain\` and tells when the factory needs you.

## What it may do

It has a sign-in of its own, with a name, a few rights, a daily limit and an end date. You choose them when you let it in. What only a person may decide comes back to you with a code, and you confirm it with a word that the agent does not know.

No sign-in is in this package and none is written into the settings of your programs.
`

/** For the root of a repository, or of a folder with the package in it. `at` leads from there to the package. */
export const marketplace = (at: string): Files => ({
  ".claude-plugin/marketplace.json": json({ name: NAME, owner: author, description: "Daychain, a software factory that builds with its own agents", plugins: [{ name: NAME, source: at, description: about, category: "development", license, keywords }] }),
  ".agents/plugins/marketplace.json": json({ name: NAME, interface: { displayName: "Daychain" }, plugins: [{ name: NAME, source: { source: "local", path: at }, policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Developer Tools" }] }),
})

export function writeFiles(folder: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) { const file = join(folder, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, content) }
}

if (import.meta.main) {
  const root = join(import.meta.dir, ".."), made = packageFiles({ command: NAME, version })
  // The skills and the picture are written by hand and are already there.
  writeFiles(join(root, "package"), Object.fromEntries(Object.entries(made).filter(([path]) => !path.startsWith("skills/") && path !== "icon.png")))
  const here = marketplace("./integrations/package")
  writeFileSync(join(root, "marketplace.json"), here[".claude-plugin/marketplace.json"]!)
  writeFileSync(join(root, "marketplace.codex.json"), here[".agents/plugins/marketplace.json"]!)
  console.log(`${Object.keys(made).length} files`)
}
