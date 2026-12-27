// The browser runs on this machine, outside the computer's limits. This keeps a
// page from using up the machine's memory, or its disk through the recordings,
// and makes sure that the browser is gone when this process is.

const everyMs = 500
/** A browser with an ordinary page takes about 300 MB on macOS and 500 MB on Linux, where shared memory counts more than once. */
const mostMemoryMb = 1280
const mostFolderMb = 300

export type BrowserWatch = { stop(): void }

/** Watches the browser that this process started with `mark` in its command line. `tooMuch` is called at most once, after it was killed. */
export async function watchBrowser(mark: string, folder: string, tooMuch: (reason: string) => void): Promise<BrowserWatch> {
  const root = (await processes()).find((row) => row.parent === process.pid && row.command.includes(mark))?.pid
  if (root === undefined) throw new Error("The browser ended right after it was started.")
  const release = guard(root)
  let stopped = false
  void (async () => {
    while (!stopped) {
      await Bun.sleep(everyMs)
      const [memoryMb, folderMb] = await Promise.all([memoryOf(await family(root)), output(["du", "-sk", folder]).then((text) => parseInt(text) / 1024)])
      const reason = memoryMb > mostMemoryMb ? `The page made the browser use ${Math.round(memoryMb)} MB of memory.` : folderMb > mostFolderMb ? `The recordings of the page grew beyond ${mostFolderMb} MB.` : null
      if (reason === null || stopped) continue
      stopped = true
      release()
      process.kill(root, "SIGKILL")
      tooMuch(reason)
    }
  })().catch(() => {})
  return {
    stop() {
      stopped = true
      release()
    },
  }
}

/**
 * Kills the browser when this process ends, however that happens. The browser
 * would go on without us. The guard notices because its input closes.
 */
function guard(pid: number): () => void {
  const child = Bun.spawn(["/bin/sh", "-c", `trap "" INT TERM HUP; read -r never; kill -9 "$1"`, "sh", String(pid)], { stdin: "pipe", stdout: "ignore", stderr: "ignore" })
  child.unref()
  return () => child.kill("SIGKILL")
}

type Row = { pid: number; parent: number; kilobytes: number; command: string }

async function processes(): Promise<Row[]> {
  return (await output(["ps", "-axww", "-o", "pid=,ppid=,rss=,command="])).split("\n").flatMap((line) => {
    const [, pid, parent, kilobytes, command] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? []
    return command === undefined ? [] : [{ pid: Number(pid), parent: Number(parent), kilobytes: Number(kilobytes), command }]
  })
}

/** A process and everything it started. */
async function family(root: number): Promise<Row[]> {
  const rows = await processes()
  const members = new Set([root])
  for (let size = 0; size !== members.size; ) {
    size = members.size
    for (const row of rows) if (members.has(row.parent)) members.add(row.pid)
  }
  return rows.filter((row) => members.has(row.pid))
}

async function memoryOf(rows: Row[]): Promise<number> {
  if (process.platform !== "darwin") return rows.reduce((sum, row) => sum + row.kilobytes, 0) / 1024
  // macOS packs memory together, which ps leaves out and top counts.
  const listed = await output(["top", "-l", "1", "-stats", "mem", ...rows.flatMap((row) => ["-pid", String(row.pid)])])
  const units: Record<string, number> = { B: 1 / 1024 ** 2, K: 1 / 1024, M: 1, G: 1024 }
  return [...listed.matchAll(/^(\d+)([BKMG])[+-]?\s*$/gm)].reduce((sum, [, amount, unit]) => sum + Number(amount) * units[unit!]!, 0)
}

async function output(command: string[]): Promise<string> {
  // du complains about files that disappear while it counts, which is normal here.
  const child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 10_000 })
  return new Response(child.stdout).text()
}
