// `doctor`: what this machine has, what is missing, and how to get it. It starts
// the programs it finds, but never installs, downloads or signs in to anything.

import { accessSync, constants, existsSync, statSync } from "node:fs"
import { dirname } from "node:path"
import { containerDriver } from "../../engine/src/computer/container"
import { docker } from "../../engine/src/computer/docker"
import { memoryLimiter } from "../../engine/src/computer/limiter"
import type { ResolvedFactory, Where } from "../../factory/src/contract"
import { factoriesHere } from "../../linux/src/bridge/door"
import { around, type Context, findTree, type Outcome, stateFolder, whereOf } from "./context"
import { findModels, findProgram, programs, reach, searchPath, usualAddresses } from "./models"
import { parentOf } from "./show"
import { bold, dim, green, red, yellow } from "./terminal"
import { codes } from "./trouble"

/** `needed` stops the factory; `advice` does not. */
type Finding = { about: string; state: "ok" | "needed" | "advice"; says: string; fix: string | null }
type Ran = { ok: boolean; output: string }

export async function doctor(context: Context): Promise<Outcome> {
  const { terminal, factory, flags, cwd } = context, home = stateFolder(context.env)
  const where: Where | null = flags.factory !== undefined || findTree(cwd) ? whereOf(context) : null
  const resolution = where && await factory.resolve(where), here = resolution?.asked ?? resolution?.inForce ?? null
  const look = around(context, where ? parentOf(where) : null), path = searchPath(look)

  /** Runs a program of the machine, never one of the project, and outside the project's folder. */
  const start = async (command: string, args: string[]): Promise<Ran> => {
    const file = findProgram(command, look)!
    const child = Bun.spawn([file, ...args], { cwd: context.home, env: { ...context.env, PATH: path, NO_COLOR: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 15_000, killSignal: "SIGKILL" })
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    return { ok: code === 0, output: `${out}\n${err}`.trim() }
  }
  const has = (command: string): boolean => findProgram(command, look) !== null

  const findings = (await Promise.all([
    state(home), git(has, start), containers(here, path),
    ...programs.map(program => signedIn(program, has, start, here)),
    servers(context, here, resolution?.inForce ?? null), providers(has, here), asked(context, here),
  ])).flat()
  if (!findModels(look).length && !here?.workers.length) findings.push({ about: "Models", state: "needed", says: "No model program and no local model was found on this machine.", fix: "Install one, such as Claude Code, Codex or Ollama, or use a service at an address of your own: daychain help init shows how to name it." })

  findings.splice(0, findings.length, ...onServer(findings, { inProject: where !== null }))
  terminal.say(`${bold("Daychain")} ${factory.version}${here ? `, for the factory ${here.name}` : ""}`)
  terminal.say()
  const word = { ok: green("ok     "), needed: red("missing"), advice: yellow("note   ") }
  for (const finding of findings) {
    terminal.say(`${word[finding.state]}  ${bold(finding.about)}  ${finding.says}`)
    if (finding.fix) terminal.say(finding.fix, 11)
  }
  terminal.say()
  const missing = findings.filter(finding => finding.state === "needed")
  terminal.say(missing.length ? `${missing.map(finding => finding.about).join(", ")}: put this right, then run daychain doctor again.` : "This machine is ready.")
  terminal.say(dim("Whether a model can do the work is not tried here."))
  return { code: missing.length ? codes.failed : codes.done, data: { version: factory.version, findings } }
}

type Has = (command: string) => boolean
type Start = (command: string, args: string[]) => Promise<Ran>
const firstLine = (text: string): string => text.split("\n")[0]!.trim().slice(0, 300)

async function state(home: string): Promise<Finding[]> {
  const about = "State folder"
  let there = home
  while (!existsSync(there)) there = dirname(there)
  try { accessSync(there, constants.W_OK) } catch { return [{ about, state: "needed", says: `${home} cannot be written.`, fix: `Give yourself the right to write in ${there}, or set DAYCHAIN_HOME to another folder.` }] }
  const open = there === home && (statSync(home).mode & 0o077) !== 0
  return [open ? { about, state: "advice", says: `Other people on this machine can look in ${home}.`, fix: `Close it with: chmod 700 ${home}` } : { about, state: "ok", says: home, fix: null }]
}

async function git(has: Has, start: Start): Promise<Finding[]> {
  if (!has("git")) return [{ about: "Git", state: "needed", says: "It is not installed.", fix: process.platform === "darwin" ? "Install it with: xcode-select --install" : "Install the package git with the package manager of your system." }]
  const { ok, output } = await start("git", ["--version"])
  return [ok ? { about: "Git", state: "ok", says: firstLine(output), fix: null } : { about: "Git", state: "needed", says: `It is installed and does not start. It says: ${firstLine(output) || "nothing"}`, fix: "Do what it says, or install it again." }]
}

/** Asks the engine's own driver, because that is what has to work. */
async function containers(factory: ResolvedFactory | null, path: string): Promise<Finding[]> {
  // The driver looks on the PATH of this process, and the project may have put a folder of its own there.
  process.env["PATH"] = path
  const about = "Containers", { ok, reason } = await containerDriver(memoryLimiter(0)).probe()
  if (!ok) return [{ about, state: "needed", says: `Agents work in sealed containers. ${reason}`, fix: containersFix(reason) }]
  const images = [...new Set(factory?.projects.map(project => project.profile.recipe.image) ?? [])]
  const missing = (await Promise.all(images.map(image => docker(["image", "inspect", "--format", "{{.Id}}", image], 15_000).then(() => null, () => image)))).filter(image => image !== null)
  return [{ about, state: "ok", says: reason, fix: null }, ...missing.map((image): Finding => ({ about: "Image", state: "needed", says: `${image} is not on this machine, and Daychain downloads nothing by itself.`, fix: `Get it with: docker pull ${image}` }))]
}

/** What brings the containers back, in the words of this system. */
export function containersFix(reason: string, platform = process.platform): string {
  const linux = platform === "linux"
  if (reason.includes("not installed")) return linux ? "Install Docker with the package manager of your system, for example: sudo apt-get install docker.io" : "Install Docker Desktop, or Colima with the docker command, and start it."
  if (reason.includes("too old")) return "Update Docker, start it again and run daychain doctor once more."
  return linux ? "Start it with: sudo systemctl start docker. Who is not root also has to be in the docker group, which gives as much as root does: sudo usermod -aG docker <name>, then sign in again." : "Start Docker Desktop, or run colima start, and wait until it is ready."
}

/**
 * On a server the factories are services of the machine, each with a user of its own. All of the above is about the one who types, so it says
 * where to look at them, and that this login has no model is no fault there. `root` is only another one in tests.
 */
export function onServer(findings: Finding[], { root = "/", platform = process.platform, inProject }: { root?: string; platform?: NodeJS.Platform; inProject: boolean }): Finding[] {
  if (platform !== "linux" || !factoriesHere(root).length) return findings
  const note: Finding = { about: "Server", state: "advice", says: "A factory runs on this server as a service of its own. What is listed here is about you, who typed this, and not about it.", fix: "See how the factory is with: sudo daychain server:status" }
  return [note, ...findings.map((finding): Finding => (finding.about === "Models" && finding.state === "needed" && !inProject ? { ...finding, state: "advice" } : finding))]
}

const usedBy = (factory: ResolvedFactory | null, fits: (pick: ResolvedFactory["workers"][number]["picks"][number]) => boolean): string[] => factory?.workers.filter(worker => worker.picks.some(fits)).map(worker => worker.name.replace(/^@.*\//, "")) ?? []

async function signedIn(program: (typeof programs)[number], has: Has, start: Start, factory: ResolvedFactory | null): Promise<Finding[]> {
  const about = program.name, users = usedBy(factory, pick => pick.provider === null && (pick.harness === program.id || pick.harness === program.command))
  const wanted = users.length ? "needed" : "advice", who = users.length ? ` ${users.join(", ")} ${users.length === 1 ? "works" : "work"} with it.` : ""
  if (!has(program.command)) return users.length ? [{ about, state: "needed", says: `It is not installed.${who}`, fix: `Install ${program.name}, sign in to it once, and make sure that the command ${program.command} works. Or give those workers another model.` }] : []
  const version = await start(program.command, ["--version"])
  if (!version.ok) return [{ about, state: wanted, says: `It does not start: ${firstLine(version.output)}`, fix: `Install ${program.name} again.` }]
  const { ok, output } = await start(program.command, [...program.signIn])
  const out = /not (logged|signed) in|"loggedIn":\s*false/i.test(output)
  if (ok && !out) return [{ about, state: "ok", says: `${firstLine(version.output) || "Installed"}, signed in.`, fix: null }]
  if (out) return [{ about, state: wanted, says: `Nobody is signed in to it.${who}`, fix: `Start ${program.command} once and sign in.` }]
  return [{ about, state: "advice", says: `${firstLine(version.output)}. It did not say whether you are signed in.`, fix: `Start ${program.command} once and see whether it answers.` }]
}

/** Asks model servers on this machine what they have. Nothing outside the machine is asked, and an address that only the files name waits for the owner's yes. */
async function servers(context: Context, factory: ResolvedFactory | null, approved: ResolvedFactory | null): Promise<Finding[]> {
  const known = new Set([...usualAddresses, ...Object.values(approved?.providers ?? {}).map(provider => provider.url)])
  const found = new Map(findModels(around(context, null)).flatMap(offer => (offer.provider && offer.from ? [[offer.provider, offer.from.url] as const] : [])))
  for (const [name, provider] of Object.entries(factory?.providers ?? {})) if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(`${provider.url}/`)) found.set(name, provider.url)
  return Promise.all([...found].map(async ([name, url]): Promise<Finding> => {
    const about = `Models of ${name}`, picks = factory?.workers.flatMap(worker => worker.picks).filter(pick => pick.provider === name).map(pick => pick.model) ?? [], wanted = picks.length ? "needed" : "advice"
    if (!known.has(url)) return { about, state: "advice", says: `${url} was not asked, because you have not agreed to this factory yet.`, fix: "Run daychain trust, and then this again." }
    const answer = await fetch(`${url.replace(/\/$/, "")}/models`, { signal: AbortSignal.timeout(2_000), redirect: "error" }).then(async response => (response.ok ? await response.json() as { data?: { id?: unknown }[] } : null)).catch(() => null)
    if (!answer) return { about, state: wanted, says: `Nothing answers at ${url}.`, fix: name === "ollama" ? "Start it with: ollama serve, or open the Ollama app." : "Start that server." }
    const there = (answer.data ?? []).map(model => String(model.id)), missing = [...new Set(picks)].filter(model => !there.includes(model) && !there.includes(`${model}:latest`))
    if (missing.length) return { about, state: "needed", says: `It answers, but does not have ${missing.join(", ")}.`, fix: name === "ollama" ? `Get it with: ollama pull ${missing[0]}` : "Load that model there, or name one that it has." }
    return { about, state: "ok", says: `${there.length} at ${url}.`, fix: null }
  }))
}

async function providers(has: Has, factory: ResolvedFactory | null): Promise<Finding[]> {
  const users = usedBy(factory, pick => pick.provider !== null)
  if (!users.length) return []
  return [
    has(reach.command) ? { about: reach.name, state: "ok", says: "It is installed. It talks to the services that serve your models.", fix: null } : { about: reach.name, state: "needed", says: `It is not installed. It talks to the services that serve your models, and ${users.join(", ")} ${users.length === 1 ? "needs" : "need"} it.`, fix: `Install the coding agent Pi and make sure that the command ${reach.command} works.` },
  ]
}

/** Keys without a value and services that wait for somebody. Only a factory that runs here can look into its vault. */
async function asked(context: Context, factory: ResolvedFactory | null): Promise<Finding[]> {
  const { neededHere } = await import("../../integrations/cli/needed"), needed = await neededHere(context.env)
  if (needed) return needed.map(({ about, name, says, fix }) => ({ about: `${about} ${name}`, state: "advice", says, fix }))
  const keys = Object.entries(factory?.providers ?? {}).flatMap(([name, { key }]) => (key ? [{ key, name }] : []))
  return keys.length ? [{ about: "Keys", state: "advice", says: `This factory asks for ${keys.map(({ key, name }) => `${key} for ${name}`).join(", ")}. Whether the vault has it can be seen when Daychain runs.`, fix: `Start it with daychain up, and put it in with: daychain key:add ${keys[0]!.key}` }] : []
}
