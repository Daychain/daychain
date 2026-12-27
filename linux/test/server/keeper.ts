// Plays the part of systemd for one factory: makes its folder in /run, keeps the service up, and stops trying after a mistake in the settings.
// A process of its own, so that killing a command does not touch it.
import { cpSync, chmodSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync, appendFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { places } from "../../src/contract"
import { known } from "./stand-in"

const [root = "", short = ""] = process.argv.slice(2), where = places(short, root), unit = join(root, `unit-${short}.json`), handed = join(root, `handed-${short}`)
let stopping = false, child: Bun.Subprocess<"ignore", "pipe", "pipe"> | null = null, restarts = 0
const note = (state: string, status = 0) => { writeFileSync(`${unit}.next`, JSON.stringify({ pid: process.pid, state, status, restarts })); renameSync(`${unit}.next`, unit) }
const log = async (from: ReadableStream<Uint8Array>, pid: number) => {
  for await (const part of from) for (const line of Buffer.from(part).toString().split("\n")) if (line) appendFileSync(join(root, "log.jsonl"), `${JSON.stringify({ MESSAGE: line, _PID: String(pid), __REALTIME_TIMESTAMP: String(Date.now() * 1000) })}\n`)
}
process.on("SIGTERM", () => { stopping = true; child?.kill("SIGTERM") })
for (; !stopping; restarts++) {
  rmSync(where.run, { recursive: true, force: true })
  mkdirSync(where.run, { recursive: true }); chmodSync(dirname(where.run), 0o755); chmodSync(where.run, 0o750)
  rmSync(handed, { recursive: true, force: true }); mkdirSync(handed)
  // Like LoadCredential: without the folder the service does not start.
  for (const name of readdirSync(join(where.settings, "secrets"))) if (!name.endsWith(".next")) cpSync(join(where.settings, "secrets", name), join(handed, `secrets_${name}`))
  child = Bun.spawn([process.execPath, known(root).service ?? join(import.meta.dir, "service.ts")], { env: { PATH: process.env["PATH"]!, DAYCHAIN_HOME: join(where.data, "live"), STAND_IN_ROOT: root, CREDENTIALS_DIRECTORY: handed }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  note("active")
  const read = [log(child.stdout, child.pid), log(child.stderr, child.pid)], code = await child.exited
  await Promise.all(read)
  if (code === 78) { rmSync(where.run, { recursive: true, force: true }); note("failed", 78); process.exit(0) }
  if (!stopping) { note("activating"); await Bun.sleep(30) }
}
rmSync(where.run, { recursive: true, force: true })
note("inactive")
