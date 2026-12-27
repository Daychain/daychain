// Remembers for every value who said it, and what earlier layers had said.

import type { Origin, Setting, Value } from "./contract"
import { plain } from "./files"

export type Entry = { value: Value; origin: Origin }

export class Ledger {
  readonly trails = new Map<string, Entry[]>()

  set(key: string, value: unknown, origin: Origin): void {
    const trail = this.trails.get(key) ?? []
    trail.push({ value: plain(value), origin })
    this.trails.set(key, trail)
  }
  last(key: string): Entry | null { return this.trails.get(key)?.at(-1) ?? null }
  /** The value that counts. The caller knows its type, because every value was checked when it was read. */
  value<T>(key: string): T | undefined { return this.last(key)?.value as T | undefined }
  /** The names that follow a prefix, for example each provider. */
  under(prefix: string): string[] { return [...this.trails.keys()].filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)) }

  settings(): Omit<Setting, "project" | "followed" | "waits">[] { return [...this.trails].map(([key, trail]) => ({ key, ...trail.at(-1)!, under: trail.slice(0, -1).reverse() })) }
}
