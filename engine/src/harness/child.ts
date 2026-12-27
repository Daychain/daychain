// A model program running as its own process group, so that stopping it also
// stops everything it started.

import type { Clock } from "../tools/clock.ts"

const mostLine = 8_000_000
const gentleMs = 2_000

export type Child = {
  pid: number
  /** Standard output, line by line. Ends when the program ends. */
  lines: AsyncIterable<string>
  write(text: string): void
  endInput(): void
  /** The last part of standard error. */
  complaint(): string
  exited: Promise<number | null>
  /** Asks the whole group to stop, then makes it stop. Resolves when it is gone. */
  kill(): Promise<void>
}

export function startChild(o: { command: string[]; cwd: string; env: Record<string, string>; clock: Clock }): Child {
  // Its own process group, and only the environment that is given here.
  const child = Bun.spawn(o.command, { cwd: o.cwd, env: o.env, stdin: "pipe", stdout: "pipe", stderr: "pipe", detached: true })
  let complaint = ""
  void (async () => {
    const decoder = new TextDecoder()
    for await (const part of child.stderr) complaint = (complaint + decoder.decode(part, { stream: true })).slice(-4000)
  })().catch(() => {})
  const signal = (name: "SIGTERM" | "SIGKILL") => {
    try {
      process.kill(-child.pid, name)
    } catch {
      // The group is already gone.
    }
  }
  // Anything the program left running would keep its output open and work on unseen.
  const exited = child.exited.then(() => {
    signal("SIGKILL")
    return child.exitCode
  })
  const feed = (act: () => void) => {
    try {
      act()
    } catch {
      // The program closed its input. That it ended is noticed elsewhere.
    }
  }
  return {
    pid: child.pid,
    lines: linesOf(child.stdout),
    write: (text) => feed(() => void (child.stdin.write(text), child.stdin.flush())),
    endInput: () => feed(() => void child.stdin.end()),
    complaint: () => complaint.trim(),
    exited,
    async kill() {
      signal("SIGTERM")
      const cancel = o.clock.after(gentleMs, () => signal("SIGKILL"))
      await exited
      cancel()
    },
  }
}

async function* linesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let rest = ""
  for await (const part of stream) {
    rest += decoder.decode(part, { stream: true })
    const lines = rest.split("\n")
    rest = lines.pop()!
    if (rest.length > mostLine) rest = ""
    yield* lines
  }
  if (rest !== "") yield rest
}

/** What a short command prints, or null when it fails or hangs. */
export async function outputOf(command: string[], cwd: string, env: Record<string, string>): Promise<string | null> {
  const child = Bun.spawn(command, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 20_000, killSignal: "SIGKILL" })
  const text = await new Response(child.stdout).text()
  return (await child.exited) === 0 ? text : null
}

/** The few settings a model program needs to start and find its own sign-in. Nothing else of the engine's environment is passed on. */
export function minimalEnv(from: Record<string, string | undefined>): Record<string, string> {
  const kept = ["HOME", "USER", "LOGNAME", "PATH", "LANG", "TMPDIR"].flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]] as const]))
  return Object.fromEntries(kept)
}
