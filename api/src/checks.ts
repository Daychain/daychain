// What the factory needs on its own computer. It starts the programs that it finds with a question that changes nothing, and never installs or signs in.

import { statfsSync } from "node:fs"
import { containerDriver } from "../../engine/src/computer/container"
import { memoryLimiter } from "../../engine/src/computer/limiter"
import type { Output } from "../operations"
import type { Port } from "./kit"
import { isRefusal } from "./refuse"
import { cut, line, listed, quote } from "./words"

type Check = Output<"factory.doctor">["lines"][number]
const MODELS = [{ name: "Claude Code", command: "claude", signIn: ["auth", "status"] }, { name: "Codex", command: "codex", signIn: ["login", "status"] }] as const
const LOW = 5_000_000_000, SOON = 20_000_000_000, LOOK_MS = 15_000

async function ran(command: string[], signal: AbortSignal): Promise<{ ok: boolean; says: string }> {
  try {
    const child = Bun.spawn(command, { env: { ...process.env, NO_COLOR: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: LOOK_MS, killSignal: "SIGKILL", signal })
    const [out, wrong, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    return { ok: code === 0, says: `${out}\n${wrong}`.trim() }
  } catch (error) { return { ok: false, says: (error as Error).message } }
}
const firstLine = (text: string): string => cut(line(text.split("\n")[0] ?? ""), 200)

export async function checksHere(o: { home: string; ports: readonly Port[]; signal: AbortSignal }): Promise<Check[]> {
  const git = async (): Promise<Check> => {
    const found = Bun.which("git") ? await ran(["git", "--version"], o.signal) : null
    return { what: "Git", ok: !!found?.ok, must: true, found: found ? firstLine(found.says) || "It does not answer." : "It is not installed.", fix: found?.ok ? null : process.platform === "darwin" ? "Install it with: xcode-select --install" : "Install the package git." }
  }
  const containers = async (): Promise<Check> => {
    const { ok, reason } = await containerDriver(memoryLimiter(0)).probe().catch((error: Error) => ({ ok: false, reason: error.message }))
    return { what: "Containers", ok, must: true, found: ok ? reason : `Agents work in sealed containers. ${reason}`, fix: ok ? null : "Install Docker Desktop, or Colima with the docker command, and start it." }
  }
  // One of them has to be there, or a provider with a key. Which one is needed stands in the factory's own files, so none of them is a must here.
  const model = async ({ name, command, signIn }: (typeof MODELS)[number]): Promise<Check> => {
    if (!Bun.which(command)) return { what: name, ok: false, must: false, found: "It is not installed.", fix: `Only needed when workers use it. Install ${name} and sign in to it once.` }
    const [version, said] = await Promise.all([ran([command, "--version"], o.signal), ran([command, ...signIn], o.signal)]), out = /not (logged|signed) in|"loggedIn":\s*false/i.test(said.says)
    return { what: name, ok: said.ok && !out, must: false, found: `${firstLine(version.says) || "Installed"}, ${said.ok && !out ? "signed in" : out ? "and nobody is signed in to it" : "and it did not say whether you are signed in"}.`, fix: said.ok && !out ? null : `Start ${command} once and sign in.` }
  }
  const disk = (): Check => {
    try {
      const { bavail, bsize } = statfsSync(o.home), free = Number(bavail) * Number(bsize), gb = Math.floor(free / 1e9)
      return { what: "Room on the disk", ok: free > LOW, must: true, found: `${gb} GB free.${free > LOW && free < SOON ? " Copies of the project and images of computers need several." : ""}`, fix: free > LOW ? null : "Make room. Work stops when the disk is full." }
    } catch (error) { return { what: "Room on the disk", ok: false, must: false, found: `It could not be measured: ${line((error as Error).message)}`, fix: null } }
  }
  const engine = async (port: Port): Promise<Check> => {
    const what = `Engine of ${quote(port.id, 60)}`
    try {
      const { state, holds } = await port.read("projects.get", { project: port.id }, o.signal)
      return { what, ok: state !== "unreachable", must: true, found: state === "running" || state === "new" ? "It answers and works." : holds.length ? `It answers and is held back: ${listed(holds.map(hold => line(hold.says).replace(/\.$/, "")))}.` : `It answers: ${state}.`, fix: null }
    } catch (error) { if (!isRefusal(error)) throw error; return { what, ok: false, must: true, found: line(error.message), fix: "Look at trouble.list and at the log of the service." } }
  }
  return [await git(), await containers(), ...(await Promise.all(MODELS.map(model))), disk(), ...(await Promise.all(o.ports.map(engine)))]
}
