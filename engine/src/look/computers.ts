// Which closed computers run now, for which piece of work, and what they use.
// The container engine is asked at that moment. Only this engine's own are
// told: others may share the machine, and their work is not ours to show.

import type { Id, Millis } from "../contract"
import { oneLine } from "../text"
import { CannotLook, type Book } from "./record"

/** One that runs, by the lease it was made for. What it uses is null when it went away while it was measured. */
export type Machine = { id: string; lease: string; since: Millis; /** Percent of one processor. */ cpu: number | null; memoryMb: number | null }
export type Working = Omit<Machine, "lease"> & { goal: Id | null; task: Id | null; stage: string | null; attempt: number | null }

/** `owner` is the name that every lease of this engine begins with. */
export async function computers(book: Book, owner: string, running: () => Promise<Machine[]>): Promise<Working[]> {
  const all = await running().catch((error: Error) => {
    // Where no step is running there is nothing to list, whether anybody answers or not.
    if (book.one("SELECT 1 FROM lease WHERE ended IS NULL LIMIT 1") === null) return []
    throw new CannotLook(`The computers cannot be listed now: ${oneLine(error.message, 300)}`)
  })
  const mine = all.filter(machine => machine.lease.startsWith(`${owner}.lease-`) || machine.lease.startsWith(`${owner}.check-C`))
  return mine.map(({ lease, ...machine }): Working => {
    // One that somebody had run by itself belongs to no step. Then only the task is known, if it was about one.
    if (lease.startsWith(`${owner}.check-`)) { const task = book.one("SELECT t.n, t.goal FROM checked c JOIN task t ON t.n = c.task WHERE c.n = ?", Number(lease.slice(`${owner}.check-C`.length)) || 0); return { ...machine, goal: task && `G${task.goal}`, task: task && `T${task.n}`, stage: "check", attempt: null } }
    const n = Number(lease.slice(`${owner}.lease-`.length)), row = Number.isSafeInteger(n) ? book.one("SELECT goal, task, stage, attempt FROM lease WHERE id = ?", n) : null
    return { ...machine, goal: row && `G${row.goal}`, task: row?.task ? `T${row.task}` : null, stage: row?.stage ?? null, attempt: row?.attempt ?? null }
  }).sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1))
}

const LABEL = "dev.daychain.lease"
/** The computers that the container engine runs. A second container of one watches its disk and counts as part of it, a third copies files into it for a moment. */
export async function containers(docker: (args: string[], timeoutMs?: number) => Promise<string>): Promise<Machine[]> {
  const rows = (await docker(["ps", "--filter", `label=${LABEL}`, "--filter", "status=running", "--format", `{{.Names}}\t{{.Label "${LABEL}"}}\t{{.CreatedAt}}`], 5_000)).split("\n").filter(Boolean).map(line => line.split("\t") as [string, string, string])
  if (!rows.length) return []
  // One that ends in this moment makes the whole answer fail. The others are told all the same, only without numbers.
  const used = new Map((await docker(["stats", "--no-stream", "--format", "{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}", ...rows.map(([name]) => name)], 10_000).catch(() => "")).split("\n").filter(Boolean).map(line => { const [name = "", cpu = "", memory = ""] = line.split("\t"); return [name, { cpu: parseFloat(cpu), mb: megabytes(memory) }] as const }))
  return rows.filter(([name]) => !/-(disk|copy)$/.test(name)).map(([id, lease, made]) => {
    const own = [used.get(id), used.get(`${id}-disk`)].filter(item => item !== undefined), known = used.has(id)
    return { id, lease, since: Date.parse(made.replace(/ [A-Z]+$/, "")) || 0, cpu: known ? Math.round(own.reduce((sum, item) => sum + (item.cpu || 0), 0)) : null, memoryMb: known ? Math.round(own.reduce((sum, item) => sum + item.mb, 0)) : null }
  })
}

const UNITS: Record<string, number> = { B: 1, kB: 1e3, KiB: 1024, MB: 1e6, MiB: 1024 ** 2, GB: 1e9, GiB: 1024 ** 3, TB: 1e12, TiB: 1024 ** 4 }
/** From "12.5MiB / 512MiB". */
function megabytes(text: string): number {
  const [, amount, unit = ""] = /^([\d.]+)\s*([A-Za-z]+)/.exec(text.trim()) ?? []
  return (Number(amount ?? 0) * (UNITS[unit] ?? 0)) / 1024 ** 2
}
