// Picks the driver that can run a recipe on this machine.
import { containerDriver } from "./container.ts"
import type { Capability, ComputerDriver, Recipe } from "./contract.ts"
import { docker } from "./docker.ts"
import { memoryLimiter } from "./limiter.ts"
import { sharedMemory } from "./shared.ts"

/** The part of the container engine's memory that the computers of all pools together may use when nobody chose an amount. Other containers need the rest. */
const share = 0.4
/** With amounts that somebody chose they stay below this part, or below the one amount that is larger. Two pools that each chose half and more would otherwise fill the machine. */
const most = 0.8

export type Room = {
  /** MB of memory for all computers of the pool together. Left out: a part of what the container engine has. */
  computersMb?: number | undefined
  /** Engines of one pool share that amount. Left out: all engines on this machine that have no pool of their own. */
  pool?: string | undefined
}

async function memoryOf(part: number): Promise<number> {
  const bytes = Number(await docker(["info", "--format", "{{.MemTotal}}"]))
  if (!(bytes > 0)) throw new Error("The container engine did not say how much memory it has.")
  return Math.floor((bytes / 1024 ** 2) * part)
}

/** Every driver known here, best first, and what all computers together may use and what is left of it. Create this once per engine. */
export function localComputers({ computersMb, pool = "machine" }: Room = {}): { drivers: ComputerDriver[]; totalMb(): Promise<number>; freeMb(): Promise<number> } {
  const once = (find: () => Promise<number>) => { let known: Promise<number> | null = null; return () => (known ??= find().catch((error: Error) => { known = null; throw error })) }
  const total = once(async () => computersMb ?? memoryOf(share)), machine = once(async () => (computersMb === undefined ? total() : Math.max(computersMb, await memoryOf(most))))
  const shared = sharedMemory({ total, pool, machine })
  return { drivers: [containerDriver(memoryLimiter(total), shared)], totalMb: total, freeMb: shared.free }
}

export const localDrivers = (room?: Room): ComputerDriver[] => localComputers(room).drivers

/** The first driver that works here and can do what the recipe needs. */
export async function pickDriver(drivers: ComputerDriver[], recipe: Recipe): Promise<ComputerDriver> {
  const needs: Capability[] = recipe.allowHosts.length > 0 ? ["allow-hosts"] : []
  const reasons: string[] = []
  for (const driver of drivers) {
    const missing = needs.find((need) => !driver.capabilities.has(need))
    const { ok, reason } = missing ? { ok: false, reason: `It does not support ${missing}.` } : await driver.probe()
    if (ok) return driver
    reasons.push(`${driver.name}: ${reason}`)
  }
  throw new Error(`No computer can be started here.\n${reasons.join("\n")}`)
}
