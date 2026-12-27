// Shared by the tests that need a container engine.
import { randomBytes } from "node:crypto"
import { containerDriver } from "../../src/computer/container.ts"
import type { Recipe } from "../../src/computer/contract.ts"
import { docker } from "../../src/computer/docker.ts"
import { memoryLimiter } from "../../src/computer/limiter.ts"
import { validateRecipe } from "../../src/computer/recipe.ts"
import { deadlineLabel, overdueMs } from "../../src/computer/shared.ts"

export const image = "node:26.15.0-bookworm-slim"
export const leaseLabel = "dev.daychain.lease"
/** Marks everything one test run creates, so nobody else's computers are touched. */
export const lease = `test-${randomBytes(4).toString("hex")}`
/** Room for two small computers at a time. */
export const driver = containerDriver(memoryLimiter(768))

async function whyNot(): Promise<string | null> {
  const { ok, reason } = await driver.probe()
  if (!ok) return reason
  return docker(["image", "inspect", image]).then(() => null, () => `The image ${image} is not on this machine.`)
}

const missing = await whyNot()
if (missing) console.warn(`SKIPPED: the container tests did not run. ${missing}`)
export const ready = missing === null

export function recipe(changes: Partial<Recipe> = {}): Recipe {
  return validateRecipe({ image, limits: { memoryMb: 256, cpus: 1, pids: 128, minutes: 5 }, ...changes })
}

/** Names of everything that still exists with this lease. */
export async function leftovers(owner: string): Promise<string[]> {
  const filter = ["--filter", `label=${leaseLabel}=${owner}`, "--format"]
  const found = await Promise.all([
    docker(["ps", "-a", ...filter, "{{.Names}}"]),
    docker(["volume", "ls", ...filter, "{{.Name}}"]),
    docker(["network", "ls", ...filter, "{{.Name}}"]),
  ])
  return found.join("\n").split("\n").filter(Boolean)
}

/**
 * Every lease on this machine except `owner`, so that a sweep in a test spares other people's computers. One of theirs that is long past
 * its deadline would go all the same, as it does with every engine that starts. Then the test stops here, before it takes anything away.
 */
export async function otherLeases(owner: string): Promise<Set<string>> {
  const format = (name: string, state: string) => ["--filter", `label=${leaseLabel}`, "--format", `{{.${name}}}\t{{.Label "${leaseLabel}"}}\t{{.Label "${deadlineLabel}"}}\t${state}`]
  const all = await Promise.all([docker(["ps", "-a", ...format("Names", "{{.State}}")]), docker(["volume", "ls", ...format("Name", "")])])
  const found = all.join("\n").split("\n").filter(Boolean).map((line) => line.split("\t") as [string, string, string, string]).filter(([, of]) => of !== owner)
  const idOf = (name: string) => /^(daychain-[0-9a-f]{12})(-disk|-copy)?$/.exec(name)?.[1], busy = new Set(found.filter(([, , , state]) => state === "running").map(([name]) => idOf(name)))
  const old = found.filter(([name, of, deadline]) => idOf(name) && !busy.has(idOf(name)) && !of.startsWith(lease) && Date.now() > Number(deadline) + overdueMs)
  if (old.length) throw new Error(`Left behind here by others, and a sweep would remove it: ${old.map(([name, of]) => `${name} of ${of}`).join(", ")}. Whoever made it removes it first.`)
  return new Set(found.map(([, of]) => of))
}
