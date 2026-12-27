// Things one view reads on its own: a task's detail, a patch, spend, tokens. The last
// answer is kept by key with its factory, so coming back to a tab shows it at once while it is read again.

import { useEffect, useRef, useState } from "react"
import type { Result } from "./api"
import { useFactory } from "./here"

export type Fetched<T> = {
  data: T | null
  /** One sentence when the last read failed. Earlier data stays. */
  error: string
  loading: boolean
  reload: () => void
  /** Puts a value in place of the answer, after a change this device made itself. */
  set: (data: T) => void
}

/**
 * Reads something from the service when `key` or `stamp` changes. A null key reads
 * nothing. `stamp` is anything that changes when the answer may have: a task's last change.
 */
export function useFetched<T>(key: string | null, read: () => Promise<Result<T>>, stamp: unknown = 0): Fetched<T> {
  const { cache, login, signOut } = useFactory()
  const known = () => (key ? ((cache.get(key) as T | undefined) ?? null) : null)
  const [state, setState] = useState<{ key: string | null; data: T | null; error: string; loading: boolean }>(() => ({ key, data: known(), error: "", loading: !!key }))
  const [attempt, setAttempt] = useState(0)
  const latest = useRef(read)
  latest.current = read

  let shown = state
  if (state.key !== key) {
    shown = { key, data: known(), error: "", loading: !!key }
    setState(shown)
  }

  useEffect(() => {
    if (!key) return
    let current = true
    const { token } = login.get()
    setState((before) => (before.loading && !before.error ? before : { ...before, loading: true, error: "" }))
    void latest.current().then((result) => {
      // An answer to a question somebody else asked is not theirs to see.
      if (!current || login.get().token !== token) return
      if (result.ok) {
        cache.set(key, result.data)
        setState({ key, data: result.data, error: "", loading: false })
      } else if (result.status === 401) {
        signOut("This token is not valid any more. Paste a new one.")
      } else {
        setState((before) => ({ ...before, error: result.error, loading: false }))
      }
    })
    return () => {
      current = false
    }
  }, [key, stamp, attempt, cache, login, signOut])

  return {
    data: shown.data,
    error: shown.error,
    loading: shown.loading,
    reload: () => setAttempt((n) => n + 1),
    set: (data) => {
      if (key) cache.set(key, data)
      setState({ key, data, error: "", loading: false })
    },
  }
}
