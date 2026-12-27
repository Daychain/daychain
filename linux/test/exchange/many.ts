import { World } from "./world"

/** A few servers at a time: each one is mostly waiting for its processes. */
export async function each<T>(items: T[], check: (item: T, world: World, index: number) => Promise<void>, atOnce = 4): Promise<void> {
  const left = items.map((item, index) => ({ item, index }))
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let next = left.shift(); next; next = left.shift()) {
      const { item, index } = next, world = new World()
      try { await check(item, world, index) } catch (error) { throw new Error(`${JSON.stringify(item)}: ${(error as Error).message}`, { cause: error }) } finally { await world.over() }
    }
  }))
}
/** Every pair takes minutes. The usual run takes every first with one second, so that each of both has its turn. */
export const EVERY = process.env["DAYCHAIN_EVERY"] === "1"
export function pairs(firsts: string[], secondsOf: (first: string) => string[]): { first: string; second: string }[] {
  return firsts.flatMap((first, index) => { const seconds = secondsOf(first); return EVERY ? seconds.map(second => ({ first, second })) : [{ first, second: seconds[index % seconds.length]! }] })
}
