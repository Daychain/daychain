// One amount of memory for all engines on a machine. What a computer takes is
// written on its volume, so the container engine itself keeps the list: the one
// thing that engines of different users share, and one that a crash does not lose.
import { docker } from "./docker.ts"
import { WaitEnded } from "./limiter.ts"

export type SharedMemory = {
  /**
   * Makes a computer's volume with `create`, once there is room for it beside what everybody else has. The volume is the claim: it is
   * made first and counted then, so of two that come at once the later one always sees the other. Whoever has to wait writes that down
   * as well, on an empty volume, and nobody who comes later takes the room from them. Otherwise an engine with much to do could keep another waiting for hours.
   */
  claim(id: string, memoryMb: number, create: (labels: string[]) => Promise<unknown>, signal?: AbortSignal): Promise<void>
  /** MB that a computer of this pool can still take: what the pool has left, and what the computers of all pools leave on the machine. */
  free(): Promise<number>
}

const memoryLabel = "dev.daychain.memory"
const poolLabel = "dev.daychain.pool"
const waitLabel = "dev.daychain.waits"
const sinceLabel = "dev.daychain.since"
const needsLabel = "dev.daychain.needs"
/** How many MB all pools together may take, for whoever waits for that and not for room in their own pool. Only this concerns other pools. */
const machineLabel = "dev.daychain.machine"
/** So long somebody small may still pass a large one that does not fit yet. After that the room is kept free for the large one. */
const passMs = 2 * 60_000
/** Whoever waits says so again after a third of this. An engine that ended without a word stops counting after all of it. */
const patienceMs = 60_000
export const deadlineLabel = "dev.daychain.deadline"
/** How far past its deadline a computer counts as left behind. */
export const overdueMs = 5 * 60_000

/** Engines with the same `pool` share `total` MB. Give all of them the same number. The computers of all pools together keep to `machine`. */
export function sharedMemory({ total, pool, machine = async () => Infinity, pauseMs = () => 500 + Math.random() * 1500 }: { total: () => Promise<number>; pool: string; machine?: () => Promise<number>; pauseMs?: () => number }): SharedMemory {
  type Taken = { name: string; mb: number; pool: string; /** When whoever took it began to wait. */ since: number }
  async function taken(): Promise<Taken[]> {
    const labels = [memoryLabel, deadlineLabel, poolLabel, sinceLabel].map((name) => `{{.Label "${name}"}}`).join("\t")
    const listed = await docker(["volume", "ls", "--filter", `label=${memoryLabel}`, "--format", `{{.Name}}\t${labels}`]), now = Date.now()
    return listed.split("\n").map((line) => line.split("\t")).filter(([name, , deadline]) => name && now <= Number(deadline) + overdueMs).map(([name = "", mb, , of = "", since]) => ({ name, mb: Number(mb), pool: of, since: Number(since) }))
  }
  /** What these leave in this pool and on the machine. */
  async function left(all: Taken[]): Promise<{ pool: number; machine: number }> {
    const sum = (some: Taken[]) => some.reduce((mb, one) => mb + one.mb, 0)
    return { pool: (await total()) - sum(all.filter((one) => one.pool === pool)), machine: (await machine()) - sum(all) }
  }
  /** Whether nobody who waits longer, in this pool or for the machine, could use the room there is now. */
  async function myTurn(id: string, since: number, all: Taken[]): Promise<boolean> {
    const label = (name: string) => `{{.Label "${name}"}}`
    const listed = await docker(["volume", "ls", "--filter", `label=${waitLabel}`, "--format", ["{{.Name}}", ...[sinceLabel, needsLabel, deadlineLabel, waitLabel, machineLabel].map(label)].join("\t")])
    const others = listed.split("\n").map((line) => line.split("\t")).filter(([name]) => name && !name.startsWith(`${id}-waits-`)), now = Date.now()
    for (const [name] of others.filter(([, , , deadline]) => now > Number(deadline))) await docker(["volume", "rm", "--force", name!])
    // Who shares the machine with nobody waits for no other pool.
    const alone = (await machine()) === Infinity
    const longer = others.filter(([name, from, , deadline, of, most]) => now <= Number(deadline) && (of === pool || (most && !alone)) && (Number(from) < since || (Number(from) === since && name! < id)))
    for (const [, from, needs, , of, most] of longer) {
      if (now - Number(from) > passMs) return false
      // Whoever came later may only be looking whether they fit, so they do not make the room smaller.
      const before = all.filter((one) => !(one.since > Number(from))), room = await left(before)
      if (Number(needs) <= (of === pool ? Math.min(room.pool, room.machine) : Number(most) - before.reduce((mb, one) => mb + one.mb, 0))) return false
    }
    return true
  }
  return {
    async claim(id, memoryMb, create, signal) {
      const since = Date.now()
      let most: number | "" = ""
      let place: { name: string; at: number } | null = null
      const leave = async (from: typeof place): Promise<void> => { if (from) await docker(["volume", "rm", "--force", from.name]) }
      try {
        for (let round = 0; ; round++) {
          if (signal?.aborted) throw new WaitEnded()
          if (await myTurn(id, since, await taken())) {
            await create(["--label", `${memoryLabel}=${memoryMb}`, "--label", `${poolLabel}=${pool}`, "--label", `${sinceLabel}=${since}`])
            const others = (await taken()).filter(({ name }) => name !== id), room = await left(others)
            // Room that came free a moment ago may be what somebody else has waited for.
            if (memoryMb <= Math.min(room.pool, room.machine) && (await myTurn(id, since, others))) return
            most = memoryMb <= room.pool ? await machine() : ""
            await docker(["volume", "rm", "--force", id])
          }
          if (!place || Date.now() - place.at > patienceMs / 3) {
            const next = { name: `${id}-waits-${round}`, at: Date.now() }
            await docker(["volume", "create", "--label", `${waitLabel}=${pool}`, "--label", `${sinceLabel}=${since}`, "--label", `${needsLabel}=${memoryMb}`, "--label", `${machineLabel}=${most}`, "--label", `${deadlineLabel}=${next.at + patienceMs}`, next.name])
            await leave(place)
            place = next
          }
          await new Promise<void>((resolve) => {
            const go = () => (clearTimeout(timer), signal?.removeEventListener("abort", go), resolve())
            const timer = setTimeout(go, pauseMs())
            signal?.addEventListener("abort", go, { once: true })
          })
        }
      } finally { await leave(place).catch(() => {}) }
    },
    free: async () => { const room = await left(await taken()); return Math.max(0, Math.min(room.pool, room.machine)) },
  }
}
