// Small values kept on this device. Storage can be missing or full, so every call is guarded.

const PREFIX = "daychain."

const guard = <T>(run: () => T, otherwise: T): T => {
  try {
    return run()
  } catch {
    // Nothing to do: the value simply does not survive a reload.
    return otherwise
  }
}

export const readPref = (name: string): string | null => guard(() => localStorage.getItem(PREFIX + name), null)

export const writePref = (name: string, value: string | null): void =>
  guard(() => (value === null ? localStorage.removeItem(PREFIX + name) : localStorage.setItem(PREFIX + name, value)), undefined)

function parse<T>(raw: string | null, fallback: T, valid: (value: unknown) => value is T): T {
  if (raw === null) return fallback
  return guard(() => {
    const value: unknown = JSON.parse(raw)
    return valid(value) ? value : fallback
  }, fallback)
}

export const readJson = <T>(name: string, fallback: T, valid: (value: unknown) => value is T): T => parse(readPref(name), fallback, valid)

export function readNumber(name: string, fallback: number, min: number, max: number): number {
  const raw = readPref(name)
  const value = Number(raw)
  return raw !== null && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

// ── What another window changed ──────────────────────────────────────────────

/** Told the name of a value that another window changed, or null when any of them can have. */
type Heard = (name: string | null) => void
const hearing = new Set<Heard>()
let bound = false

/**
 * Several windows show the same app and keep the same values. Each hears what another one wrote. A window that was not
 * told, because it slept, looks again when it is used.
 */
export function onElsewhere(heard: Heard): () => void {
  hearing.add(heard)
  if (!bound && typeof window !== "undefined") {
    bound = true
    const tell = (name: string | null) => {
      for (const each of [...hearing]) each(name)
    }
    window.addEventListener("storage", (event) => {
      if (event.storageArea && event.storageArea !== guard(() => localStorage, null)) return
      if (event.key === null) tell(null)
      else if (event.key.startsWith(PREFIX)) tell(event.key.slice(PREFIX.length))
    })
    window.addEventListener("focus", () => tell(null))
  }
  return () => hearing.delete(heard)
}

// ── What belongs to one factory ──────────────────────────────────────────────

/**
 * The place where the app keeps what a person made at one factory: panes, drafts, scroll positions. Never what the
 * factory sent. Every key names the factory, so two of them cannot meet, and `clear` takes all of it away.
 *
 * A value is kept twice: for this window, so a reload brings back this window and not the one beside it, and for the
 * device, so it is there after the app was closed or fell over. In the desktop app the windows come back after it was quit, so how
 * each of them is arranged is also kept under its name. What was typed is not: it is in every window anyway.
 *
 * What grows with use, such as drafts, is kept with one entry each: a window writes the one that it changed, and never
 * writes over what another window did meanwhile. A `shared` entry is the same in every window, so it is kept for the device only.
 */
export type Shelf = {
  /** What its values are called on this device, without the name of the value. For `onElsewhere`. */
  prefix: string
  read: <T>(name: string, fallback: T, valid: (value: unknown) => value is T) => T
  write: (name: string, value: unknown) => void
  /** Every entry of a kind by its key. */
  entries: (kind: string, shared?: boolean) => Map<string, unknown>
  entry: (kind: string, key: string, shared?: boolean) => unknown
  /** Writes one entry. Null takes it away. */
  put: (kind: string, key: string, value: unknown, shared?: boolean) => void
  /** Takes all of it away. With false only what this window kept for itself. */
  clear: (device?: boolean) => void
}

export function shelf(factory: string): Shelf {
  // An id cannot hold a stroke once it is written this way, so the keys of one factory never begin with those of another.
  const name = `f/${encodeURIComponent(factory)}/`
  const prefix = PREFIX + name
  const device = () => [guard(() => localStorage, null)].filter((place) => place !== null)
  const places = () => [guard(() => sessionStorage, null), ...device()].filter((place) => place !== null)
  const known = (_: unknown): _ is unknown => true
  /** The app puts it there before any of this runs: shell/ui/window.js. */
  const mine = (globalThis as { __DAYCHAIN_WINDOW__?: string }).__DAYCHAIN_WINDOW__
  const own = mine === undefined ? null : `w/${mine}/`
  const put = (at: Storage[], key: string, value: unknown) => {
    const raw = value === null || value === undefined ? null : JSON.stringify(value)
    for (const place of at) guard(() => (raw === null ? place.removeItem(prefix + key) : place.setItem(prefix + key, raw)), undefined)
  }
  return {
    prefix: name,
    read(key, fallback, valid) {
      const [window, ...last] = places().map((place) => () => place.getItem(prefix + key))
      const named = own === null ? [] : device().map((place) => () => place.getItem(prefix + own + key))
      for (const look of [window, ...named, ...last]) {
        const raw = look ? guard(look, null) : null
        if (raw !== null) return parse(raw, fallback, valid)
      }
      return fallback
    },
    write(key, value) {
      put(places(), key, value)
      if (own !== null) put(device(), own + key, value)
    },
    entries(kind, shared = false) {
      const all = new Map<string, unknown>()
      const start = `${prefix}${kind}:`
      // The device first, so what this window kept for itself stands over it.
      for (const place of shared ? device() : places().reverse())
        guard(() => {
          for (const key of Object.keys(place)) if (key.startsWith(start)) all.set(key.slice(start.length), parse<unknown>(place.getItem(key), null, known))
        }, undefined)
      return all
    },
    entry: (kind, key, shared = false) => {
      for (const place of shared ? device() : places()) {
        const raw = guard(() => place.getItem(`${prefix}${kind}:${key}`), null)
        if (raw !== null) return parse<unknown>(raw, null, known)
      }
      return null
    },
    put: (kind, key, value, shared = false) => put(shared ? device() : places(), `${kind}:${key}`, value),
    clear(ofDevice = true) {
      for (const place of ofDevice ? places() : [guard(() => sessionStorage, null)].filter((each) => each !== null)) {
        guard(() => {
          for (const key of Object.keys(place)) if (key.startsWith(prefix)) place.removeItem(key)
        }, undefined)
      }
    },
  }
}

/** Runs `save` shortly after the last call, and at once when the window goes away. */
export function saver(save: () => void, wait = 250): { soon: () => void; now: () => void; drop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  const now = () => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    save()
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", now)
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && now())
  }
  return {
    soon: () => {
      clearTimeout(timer)
      timer = setTimeout(now, wait)
    },
    now,
    /** What waits to be written is not wanted any more. */
    drop: () => {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
