// The service as a child of the process that exchanges its program or its data: what systemd is on a server. It is started, asked how it is, stopped
// in good order, and started again when it falls.

import type { AdminState } from "../../../linux/src/contract"
import type { Service } from "../../../linux/src/update/service"
import { factoryHolds } from "../doors/holds"
import { askProof } from "../proof"
import { type Line, WATCHED } from "./line"
import { AGAIN_MS, STOP_MS } from "./pace"

export type Child = Service & {
  /** Its exit code, when it ends without having been asked to here and is not started again. */
  over(): Promise<number>
  /** From now on it is started again when it falls, or not. */
  catches(on: boolean): void
}
export type ChildOptions = {
  home: string
  /** What starts the service in the version that is in place now. */
  program(): string[]
  /** How the service was when it left its place to this process. */
  before: AdminState | null
}

export function childOf({ home, program, before }: ChildOptions): Child {
  type Running = { process: Bun.Subprocess<"pipe", "inherit", "inherit">; last: Line | null; proven: boolean; asked: boolean }
  let now: Running | null = null, falls = 0, catches = true, stopped = false, told = before, timer: ReturnType<typeof setTimeout> | null = null
  let over = Promise.withResolvers<number>()

  function begin(): void {
    const child = Bun.spawn(program(), { stdio: ["pipe", "inherit", "inherit", "pipe"], env: { ...process.env, DAYCHAIN_HOME: home, [WATCHED]: "1" }, detached: true }) as Running["process"]
    const mine: Running = now = { process: child, last: null, proven: false, asked: false }
    void listen(child.stdio[3] as unknown as number, line => { mine.last = line })
    void child.exited.then(code => {
      if (now === mine) now = null
      if (mine.asked) return
      if (!catches) return over.resolve(child.exitCode ?? code)
      falls++
      timer = setTimeout(() => { timer = null; if (!stopped && !now) try { begin() } catch { falls++ } }, AGAIN_MS)
    })
  }
  return {
    async start() {
      stopped = false
      told = null
      if (!now && !timer) begin()
    },
    async stop() {
      stopped = true
      if (timer) { clearTimeout(timer); timer = null }
      const mine = now
      if (!mine) return
      mine.asked = true
      // Two ways to say the same: one works while it still starts, the other also for a version that listens to signals only.
      try { mine.process.kill("SIGTERM"); await mine.process.stdin.end() } catch { /* It is gone already. */ }
      const late = setTimeout(() => mine.process.kill("SIGKILL"), STOP_MS)
      await mine.process.exited
      clearTimeout(late)
    },
    wanted: async () => true,
    restarts: async () => falls,
    async state() {
      // It has ended already, with nothing at work. What holds it back is in files, and those can be read without it.
      if (told) return { ...told, holds: [...new Set([...told.holds, ...factoryHolds(home)])] }
      const mine = now, line = mine?.last
      if (!mine || !line) return null
      // What it says of itself is not enough. It has to answer where people reach it.
      if (!(mine.proven ||= await answers(line, home))) return null
      const { url: _, door: __, ...state } = mine.last ?? line
      return { ...state, ready: state.ready || before?.ready === false, trouble: null, owners: [] }
    },
    // When this process ends too early, the next start of the service finishes or undoes what it wrote down: gate.ts.
    guard: async () => {},
    over: () => over.promise,
    catches(on) { catches = on; over = Promise.withResolvers<number>(); if (!on && !now && !timer) over.resolve(1) },
  }
}

async function listen(file: number, hear: (line: Line) => void): Promise<void> {
  let left = ""
  const decoder = new TextDecoder()
  try {
    for await (const part of Bun.file(file).stream()) {
      left += decoder.decode(part, { stream: true })
      for (let end = left.indexOf("\n"); end >= 0; end = left.indexOf("\n")) { try { hear(JSON.parse(left.slice(0, end)) as Line) } catch { /* Not one of ours. */ } left = left.slice(end + 1) }
    }
  } catch { /* It is gone, and that is seen elsewhere. */ }
}

async function answers({ url, door, version }: Line, home: string): Promise<boolean> {
  if (url) { const found = await askProof(url, home); return found.state === "up" && found.version === version }
  if (!door) return false
  try { return ((await (await fetch("http://localhost/api/health", { unix: door, signal: AbortSignal.timeout(5_000) } as RequestInit)).json()) as { ok?: unknown }).ok === true } catch { return false }
}
