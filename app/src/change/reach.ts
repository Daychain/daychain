// How somebody gets to a line that is not on the page yet: its piece is drawn at once, and then it can be scrolled to.

import { createContext } from "react"

export type Reach = {
  add: (file: string, piece: number, show: () => void) => () => void
  show: (file: string, piece: number) => void
}

export function createReach(): Reach {
  const all = new Map<string, () => void>()
  return {
    add(file, piece, show) {
      const key = `${piece} ${file}`
      all.set(key, show)
      return () => {
        if (all.get(key) === show) all.delete(key)
      }
    },
    show: (file, piece) => all.get(`${piece} ${file}`)?.(),
  }
}
export const ReachContext = createContext<Reach>(createReach())
