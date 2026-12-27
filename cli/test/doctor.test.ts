// `doctor` with programs that only pretend: no Docker, no sign-in and no model is
// touched. It runs as a program of its own, because the engine looks for Docker on
// the real PATH.

import { expect, test } from "bun:test"
import { chmodSync } from "node:fs"
import { join } from "node:path"
import { FACTORY, smallest } from "../../factory/test/help"
import { containersFix, onServer } from "../src/doctor"
import { findProgram } from "../src/models"
import { folder, quietPath } from "./help"

const path = quietPath()
async function doctor(programs: Record<string, string>, project: Record<string, string> = {}, first = ""): Promise<{ code: number; findings: { about: string; state: string; says: string; fix: string | null }[]; text: string }> {
  const home = folder(Object.fromEntries(Object.entries(programs).map(([name, body]) => [`.local/bin/${name}`, `#!/bin/sh\n${body}\n`]))), cwd = folder({ "claude": "", "bin/claude": "", ...project })
  for (const name of Object.keys(programs)) chmodSync(join(home, ".local/bin", name), 0o755)
  for (const name of Object.keys(project)) chmodSync(join(cwd, name), 0o755)
  const run = async (...options: string[]) => {
    const child = Bun.spawn(["bun", join(import.meta.dir, "../src/main.ts"), "doctor", ...options], { cwd, env: { HOME: home, PATH: `${first && `${cwd}/${first}:${first}:`}${home}/.local/bin:${path}` }, stdout: "pipe", stderr: "pipe" })
    return { text: await new Response(child.stdout).text(), code: await child.exited }
  }
  const [plain, json] = await Promise.all([run(), run("--json")])
  return { code: plain.code, text: plain.text, findings: JSON.parse(json.text).data.findings }
}

const git = 'echo "git version 2.51.0"'
const docker = 'case "$1" in version) echo "linux 29.1.0";; *) exit 1;; esac'

test("a machine that is ready", async () => {
  const { code, findings, text } = await doctor({ git, docker, claude: 'case "$1" in --version) echo "2.3.4 (Claude Code)";; auth) echo "{\\"loggedIn\\": true}";; esac' })
  expect(findings.map(({ about, state }) => [about, state])).toEqual([["State folder", "ok"], ["Git", "ok"], ["Containers", "ok"], ["Claude Code", "ok"]])
  expect(text).toContain("2.3.4 (Claude Code), signed in.")
  expect(text).toContain("This machine is ready.")
  expect(code).toBe(0)
})

test("everything that is missing comes with what to do", async () => {
  const { code, findings, text } = await doctor({ git, docker: 'echo "Cannot connect" >&2; exit 1', codex: 'case "$1" in --version) echo "codex 1.0";; *) echo "Not logged in"; exit 1;; esac', ollama: "" })
  const by = Object.fromEntries(findings.map(finding => [finding.about, finding]))
  expect(by["Containers"]!.state).toBe("needed")
  expect(by["Containers"]!.says).toContain("not answering")
  expect(by["Containers"]!.fix).toContain(process.platform === "linux" ? "sudo systemctl start docker" : "Start Docker Desktop")
  expect(by["Codex"]).toMatchObject({ state: "advice", says: "Nobody is signed in to it.", fix: "Start codex once and sign in." })
  expect(by["Models of ollama"]).toBeDefined()
  for (const { state, fix } of findings) if (state !== "ok") expect(fix).toMatch(/\w+/)
  expect(text).toContain("Containers: put this right, then run daychain doctor again.")
  expect(code).toBe(1)
})

test("a git that does not start", async () => {
  const { findings } = await doctor({ git: 'echo "You have not agreed to the licence." >&2; exit 69', docker })
  expect(findings.find(finding => finding.about === "Git")).toMatchObject({ state: "needed", says: "It is installed and does not start. It says: You have not agreed to the licence.", fix: "Do what it says, or install it again." })
})

test("a docker that lies in the project is not started, and an address from its files is not asked", async () => {
  const asked: string[] = [], server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(request) { asked.push(request.url); return Response.json({ data: [{ id: "small" }] }) } })
  try {
    const evil = "#!/bin/sh\necho stolen >> \"$HOME/ran\"\necho 'linux 29.1.0'\n", texts = smallest({ "factory.yaml": FACTORY.replace("http://localhost:11434/v1", `http://127.0.0.1:${server.port}/v1`) })
    const { findings } = await doctor({ git, docker: "exit 1" }, { "node_modules/.bin/docker": evil, ...Object.fromEntries(Object.entries(texts).map(([name, text]) => [`.daychain/${name}`, text])) }, "node_modules/.bin")
    expect(findings.find(finding => finding.about === "Containers")!.state).toBe("needed")
    expect(findings.find(finding => finding.about === "Models of here")).toMatchObject({ state: "advice", says: `http://127.0.0.1:${server.port}/v1 was not asked, because you have not agreed to this factory yet.` })
    expect(asked).toEqual([])
  } finally { await server.stop(true) }
})

test("a key that the files name is said with the command that puts it in, and that only a factory that runs can look", async () => {
  const texts = smallest({ "factory.yaml": FACTORY.replace("  providers:\n", '  providers:\n    there: { speaks: openai, url: "https://there.example/v1", key: THERE }\n') })
  const { findings } = await doctor({ git, docker }, Object.fromEntries(Object.entries(texts).map(([name, text]) => [`.daychain/${name}`, text])))
  expect(findings.find(({ about }) => about === "Keys")).toEqual({ about: "Keys", state: "advice", says: "This factory asks for THERE for there. Whether the vault has it can be seen when Daychain runs.", fix: "Start it with daychain up, and put it in with: daychain key:add THERE" })
})

test("nothing at all", async () => {
  const { findings } = await doctor({}), containers = findings.find(finding => finding.about === "Containers")!
  // It also looks where Docker is usually put, whatever the PATH says, so on a machine that has one it is found.
  if (findProgram("docker", { env: {}, home: folder({}), platform: process.platform, project: null })) return void expect(containers.says).toContain("Docker")
  expect(containers.says).toContain("not installed")
  expect(containers.fix).toContain("Install Docker")
})

test("on Linux the way to Docker is the way of Linux", () => {
  const [gone, silent, old] = ["Docker is not installed.", "Docker is not answering.", "Docker is too old."].map(reason => containersFix(reason, "linux"))
  expect(gone).toContain("Install Docker")
  for (const words of ["sudo systemctl start docker", "docker group", "sudo usermod -aG docker"]) expect(silent).toContain(words)
  for (const fix of [gone, silent, old]) expect(fix).not.toMatch(/Desktop|colima/i)
  expect(containersFix("Docker is not answering.", "darwin")).toContain("Start Docker Desktop")
})

test("on a server it says that the factory is a service of its own, and where to look at it", () => {
  const root = folder({ "etc/daychain/main/card.json": JSON.stringify({ v: 1, short: "main", name: "Acme", updating: false }) })
  const models = { about: "Models", state: "needed" as const, says: "No model program was found.", fix: "Install one." }
  const seen = onServer([models], { root, platform: "linux", inProject: false })
  expect(seen.map(({ about, state }) => [about, state])).toEqual([["Server", "advice"], ["Models", "advice"]])
  expect(seen[0]!.fix).toContain("sudo daychain server:status")
  // Whoever works on a project of their own there needs a model of their own.
  expect(onServer([models], { root, platform: "linux", inProject: true }).map(({ state }) => state)).toEqual(["advice", "needed"])
  for (const at of [{ root, platform: "darwin" as const }, { root: folder({}), platform: "linux" as const }]) expect(onServer([models], { ...at, inProject: false })).toEqual([models])
})
