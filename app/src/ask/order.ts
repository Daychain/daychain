// The order in which things stand while somebody reads them. What comes in goes to the end, and what was answered stays
// where it was until you go on, so nothing moves under the hand.

/** `held` is how they stood. `fresh` is what waits now, in its own order. `stay`: does not wait any more, and stays for now. */
export function standing(held: readonly string[], fresh: readonly string[], stay: (key: string) => boolean): string[] {
  const now = new Set(fresh)
  const kept = held.filter((key) => now.has(key) || stay(key))
  const known = new Set(kept)
  return [...kept, ...fresh.filter((key) => !known.has(key))]
}

/** Which one comes after this one, among those that still wait: the next below it, or else the first. */
export function after(order: readonly string[], key: string, waits: ReadonlySet<string>): string | null {
  const at = order.indexOf(key)
  return [...order.slice(at + 1), ...order.slice(0, Math.max(0, at))].find((each) => waits.has(each)) ?? null
}
