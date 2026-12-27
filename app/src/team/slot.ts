// How many live lines may be open. A browser keeps six connections to one address for all its windows together, and every
// window has one open for the events already. So only two colleagues are heard live at a time, in all windows together. Of
// the others the story is asked for every few seconds, which looks almost the same.

const MOST = 2
/** Without a lock over all windows nobody knows what the others have open. */
const MOST_ALONE = 1
let alone = 0

const held = (name: string): Promise<(() => void) | null> =>
  new Promise((resolve) => {
    navigator.locks
      .request(name, { ifAvailable: true }, (lock) => (lock ? new Promise<void>((end) => resolve(end)) : resolve(null)))
      .catch(() => resolve(null))
  })

/** A live line, if one is free. What comes back gives it free again. */
export async function takeSlot(): Promise<(() => void) | null> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    for (let n = 1; n <= MOST; n++) {
      const end = await held(`daychain.live.${n}`)
      if (end) return end
    }
    return null
  }
  if (alone >= MOST_ALONE) return null
  alone += 1
  let given = false
  return () => {
    if (!given) alone -= 1
    given = true
  }
}
