// A key in a file: found wherever a server of any program can hold one, named by its
// place, and never repeated in what is printed.

import { afterAll, expect, test } from "bun:test"
import { isKey, keysIn } from "../src/keys"
import * as factory from "../src/index"
import { clean, here, project } from "./disk"
import { draft, FACTORY, said, shared, machineOf, smallest, type Texts } from "./help"

afterAll(clean)

/** Made up for these tests, and long enough to look real. */
const KEY = `sk-${"madeUpForATest0123456789"}`, OTHER = "Zx8-made-up"
const servers = (text: string): string => `${FACTORY}mcpServers:\n  tracker:\n${text}\n`
const worker = (text: string): Texts => ({ "workers/@daychain/coder/worker.md": `---\nextends: daychain/coder\n${text}\n---\n` })

test("a key in the headers or settings of a server is refused and named, also without our own words", () => {
  const cases: [string, string][] = [
    [`    url: https://t.example/mcp\n    headers: { X-Trace: "1", Authorization: "Bearer ${OTHER}" }`, "mcpServers.tracker.headers.Authorization"],
    [`    url: https://t.example/mcp\n    headers: { x-api-key: ${OTHER} }`, "mcpServers.tracker.headers.x-api-key"],
    [`    command: npx\n    env: { DEBUG: "true", TRACKER_TOKEN: ${OTHER} }`, "mcpServers.tracker.env.TRACKER_TOKEN"],
    [`    command: npx\n    env: { WORKSPACE: ${KEY} }`, "mcpServers.tracker.env.WORKSPACE"],
    [`    command: npx\n    args: [serve, --api-key, ${OTHER}]`, "mcpServers.tracker.args.2"],
    [`    command: npx\n    args: ["--token=${OTHER}"]`, "mcpServers.tracker.args.0"],
    [`    url: https://t.example/mcp?api_key=${OTHER}`, "mcpServers.tracker.url"],
    [`    url: https://me:${OTHER}@t.example/mcp`, "mcpServers.tracker.url"],
  ]
  for (const [text, place] of cases) {
    const result = draft(smallest({ "factory.yaml": servers(text) })), wrong = result.problems.filter(item => item.level === "error")
    expect(wrong.map(item => item.what), text).toEqual([`${place} looks like a key`])
    expect([wrong[0]!.file, wrong[0]!.line === null]).toEqual(["factory.yaml", false])
    expect(wrong[0]!.fix).toMatch(/vault.*x-daychain: key.*replace it with a new one/)
    // Not in what is said, and not in anything else that is handed on.
    expect(JSON.stringify([result.problems, result.settings, result.factory])).not.toContain(OTHER)
    expect(JSON.stringify([result.problems, result.settings, result.factory])).not.toContain(KEY)
  }
})

test("it is found in every place that has servers", () => {
  const entry = `mcpServers: { tracker: { url: "https://t.example/mcp", headers: { authorization: ${OTHER} } } }`
  const all = (texts: Texts): string[] => said(draft(smallest(texts)), "error")
  expect(all({ "factory.yaml": FACTORY.replace("  runner: daychain/node", `  runner: daychain/node\n  ${entry}`) })).toEqual(["error factory.yaml:10 workerDefaults.mcpServers.tracker.headers.authorization looks like a key"])
  expect(all(worker(entry))).toEqual(["error workers/@daychain/coder/worker.md:3 mcpServers.tracker.headers.authorization looks like a key"])
  expect(all({ "automations/nightly/automation.md": `---\nworker: daychain/coder\ntriggers: [{ provider: schedule, event: cron_fired, schedule: { cron: "0 3 * * *" } }]\n${entry}\n---\nLook.\n` })).toEqual(["error automations/nightly/automation.md:4 mcpServers.tracker.headers.authorization looks like a key"])
  const acme = shared("acme", { "settings/house.yaml": `${entry}\n` }), text = FACTORY.replace("extends: daychain/standard", "extends: [daychain/standard, acme/house]")
  expect(said(draft(smallest({ "factory.yaml": text, "imports/acme.yaml": "source: acme/shared@v1\nsettings: { include: [house] }\n" }, [acme.entry]), machineOf({ sources: [acme] })), "error")).toEqual([expect.stringMatching(/^error settings\/house\.yaml:1 mcpServers\.tracker\.headers\.authorization looks like a key/)])
})

test("a name that another program looks up is no key", () => {
  for (const value of ["${TRACKER_TOKEN}", "Bearer ${TRACKER_TOKEN}", "$TRACKER_TOKEN", "${env:TRACKER_TOKEN}", "Bearer {{ secrets.tracker }}", "<your token>", "YOUR_TOKEN_HERE", "", "%TOKEN%"]) for (const name of ["Authorization", "TRACKER_TOKEN"]) expect(isKey(name, value), `${name}: ${value}`).toBe(false)
  expect(isKey("X-Workspace", "garden")).toBe(false)
  expect(isKey("TOKEN_LIMIT", "4000")).toBe(false)
  // Something real beside a name, or as what counts without it.
  expect(isKey("Authorization", `Bearer \${PREFIX}${OTHER}`)).toBe(true)
  expect(isKey("TRACKER_TOKEN", `\${TRACKER_TOKEN:-${OTHER}}`)).toBe(true)
  expect(keysIn({ command: "npx", args: ["--header", "Authorization: Bearer ${TOKEN}", "--port", "8080", "--token-file", "/run/token"] })).toEqual([])
  expect(keysIn({ url: "https://t.example/mcp?workspace=garden&token=${TOKEN}" })).toEqual([])
  const text = servers('    url: https://t.example/mcp\n    headers: { Authorization: "Bearer ${TRACKER_TOKEN}" }')
  expect(said(draft(smallest({ "factory.yaml": text })), "error", "refused", "warning")).toEqual([])
})

test("a key where its name belongs is refused, and one anywhere else is pointed out", () => {
  const provider = (key: string): string => FACTORY.replace("local: true }", `local: true, key: ${key} }`), looks = `AKIA${"MADEUP0123456789"}`
  expect(said(draft(smallest({ "factory.yaml": provider(looks) })), "error")).toEqual(["error factory.yaml:14 x-daychain.providers.here.key has to be the name of a key, and not the key itself"])
  expect(said(draft(smallest({ "factory.yaml": provider("ACME_KEY") })), "error")).toEqual([])
  // Said once, also when the form of a name does not fit either.
  expect(said(draft(smallest({ "factory.yaml": provider(KEY) })), "error").length).toBe(1)
  expect(said(draft(smallest({ "factory.yaml": `${FACTORY}secrets: [${KEY}]\n` })), "error").length).toBe(1)
  const result = draft(smallest({ "factory.yaml": `${FACTORY}  manner: Use ${KEY} for tests.\n` }))
  expect(said(result, "error", "warning")).toEqual(["warning factory.yaml:15 x-daychain.manner looks like a key"])
  expect(JSON.stringify(result.problems)).not.toContain(KEY)
})

test("servers of other programs are shown by their names and nothing else", async () => {
  const text = `${servers("    command: npx\n    env: { WORKSPACE: garden-7 }")}`.replace("  runner: daychain/node", '  runner: daychain/node\n  mcpServers: { common: { command: npx, args: [garden-8] } }')
  const root = project(Object.fromEntries(Object.entries(smallest({ "factory.yaml": text, ...worker("mcpServers: { own: { command: npx, args: [garden-9] } }") })).map(([path, item]) => [`.daychain/${path}`, item])), "https://github.com/acme/todo.git")
  const { settings } = await factory.resolve(here(root)), value = (key: string) => settings.find(item => item.key === key)?.value
  expect([value("mcpServers"), value("workerDefaults.mcpServers"), value("workers/@daychain/coder/mcpServers")]).toEqual([["tracker"], ["common"], ["own"]])
  expect(JSON.stringify(settings)).not.toMatch(/garden-\d/)
})
