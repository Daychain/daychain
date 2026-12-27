// Whether somebody looks at this window: it is in view and in front. The desktop app and a browser keep their line to the factory open
// when nobody does, to call their person. So the factory hears it from here, and says "Mara answered you" only to somebody who left.

/** Somebody who looks something up elsewhere and comes back has not left. */
const AWAY_MS = 5_000

export type Looks = { now(): boolean; stop(): void }

/** Calls `changed` when somebody leaves or comes back. */
export function watchLooks(changed: () => void, awayMs = AWAY_MS): Looks {
  if (typeof document === "undefined") return { now: () => true, stop: () => {} }
  const seen = (): boolean => document.visibilityState !== "hidden"
  let looks = seen()
  let leaves: ReturnType<typeof setTimeout> | undefined
  const turn = (to: boolean): void => {
    if (to === looks) return
    looks = to
    changed()
  }
  const look = (): void => {
    clearTimeout(leaves)
    if (seen() && document.hasFocus()) turn(true)
    else leaves = setTimeout(turn, awayMs, false)
  }
  const stopper = new AbortController()
  const { signal } = stopper
  window.addEventListener("focus", look, { signal })
  window.addEventListener("blur", look, { signal })
  document.addEventListener("visibilitychange", look, { signal })
  // A window can open behind others, and then it never hears that it was left.
  look()
  return {
    now: () => looks,
    stop: () => {
      clearTimeout(leaves)
      stopper.abort()
    },
  }
}
