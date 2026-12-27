// Runs one command inside a container through inside/run.pl.
import { randomBytes } from "node:crypto"
import { spawnDocker } from "./docker.ts"
import script from "./inside/run.pl" with { type: "text" }

export type Finish = {
  /** "lost" means the process that watches the command was killed or never started. */
  kind: "exit" | "signal" | "stuck" | "lost"
  /** Exit code or signal number. */
  code: number
  /** Processes killed for memory, and processes refused at the process limit, while it ran. */
  memoryKills: number
  processRefusals: number
}

export type Running = {
  done: Promise<Finish>
  /** Asks the command to stop, then kills it and everything it started. */
  stop(): void
  /** Lets go of the command without waiting. Only for a container that is going away. */
  abandon(): void
}

export type RunOptions = {
  container: string
  user: string
  command: string[]
  cwd: string
  /** Sent over standard input, so nothing here shows in docker inspect or a process list. */
  env: Record<string, string>
  stdin?: Uint8Array | string
  onStdout(chunk: Buffer): void
  onStderr(chunk: Buffer): void
}

/** Longer than any report. */
const reportBytes = 160

export function run(options: RunOptions): Running {
  const nonce = randomBytes(12).toString("hex")
  const settings = Object.entries(options.env).map(([name, value]) => `${name}=${value}`)
  const fields = [nonce, options.cwd, String(options.command.length), ...options.command, ...settings]
  if (options.command.length === 0) throw new Error("The command is empty.")
  if (fields.some((field) => field.includes("\0"))) throw new Error("Commands and settings cannot contain a NUL byte.")

  const child = spawnDocker(["exec", "-i", "--user", options.user, options.container, "perl", "-e", script])
  child.stdin.write(prefixed(Buffer.from(fields.join("\0"))))
  child.stdin.write(prefixed(Buffer.from(options.stdin ?? "")))

  // The report is the last thing on standard error and starts with a NUL byte.
  // Anything that could still be the start of it is held back.
  let held: Buffer = Buffer.alloc(0)
  child.stdout.on("data", options.onStdout)
  child.stderr.on("data", (chunk: Buffer) => {
    held = Buffer.concat([held, chunk])
    const start = held.indexOf(0, Math.max(0, held.length - reportBytes))
    const ready = start < 0 ? held.length : start
    if (ready === 0) return
    options.onStderr(held.subarray(0, ready))
    held = held.subarray(ready)
  })

  const done = new Promise<Finish>((resolve) => {
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      const text = held.toString("latin1")
      const report = new RegExp(`\\0daychain ${nonce} (exit|signal|stuck) (\\d+) (\\d+) (\\d+)\\0`).exec(text)
      const rest = report ? held.subarray(0, report.index) : held
      if (rest.length > 0) options.onStderr(rest)
      resolve({
        kind: (report?.[1] as Finish["kind"] | undefined) ?? "lost",
        code: Number(report?.[2] ?? 0),
        memoryKills: Number(report?.[3] ?? 0),
        processRefusals: Number(report?.[4] ?? 0),
      })
    }
    child.on("close", finish)
    child.on("error", finish)
  })

  return {
    done,
    // Ends rather than destroys, so a command stopped at once is still told what it was.
    stop: () => child.stdin.end(),
    abandon: () => child.kill("SIGKILL"),
  }
}

function prefixed(bytes: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(bytes.length)
  return Buffer.concat([length, bytes])
}
