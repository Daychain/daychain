// Waiting, for what is asked for again and again: only while somebody can see it, and no longer than it is wanted.

/** Resolves after so long, or at once when nobody wants it any more. */
export const pause = (ms: number, stop: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (stop.aborted) return resolve()
    const end = () => {
      clearTimeout(timer)
      stop.removeEventListener("abort", end)
      resolve()
    }
    const timer = setTimeout(end, ms)
    stop.addEventListener("abort", end)
  })

/** Resolves when the window can be seen. */
export const inSight = (stop: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (stop.aborted || document.visibilityState !== "hidden") return resolve()
    const end = () => {
      if (!stop.aborted && document.visibilityState === "hidden") return
      document.removeEventListener("visibilitychange", end)
      stop.removeEventListener("abort", end)
      resolve()
    }
    document.addEventListener("visibilitychange", end)
    stop.addEventListener("abort", end)
  })

/** After something did not answer it is asked again this often. */
export const AGAIN_MS = 8_000
