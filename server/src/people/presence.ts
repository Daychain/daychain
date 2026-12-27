// Who has the factory open now, and what ends the open screens of a sign-in in the same moment in which it is ended.

import type { Id } from "../protocol"

export type EndedBecause = "signed-out" | "stopping" | "updating"
export interface Presence {
  /** An open screen of this sign-in. Gives back what to call when it goes. */
  came(o: { device: Id; person: Id; looks?: boolean; end(why: EndedBecause): void }): () => void
  /** Has a screen open, in view or not. */
  isHere(person: Id): boolean
  /** Has a screen in front. An app that waits behind others to call its person keeps its line open, and nobody looks at it. */
  looks(person: Id): boolean
  /** Ends the open screens of these sign-ins, and says how many there were. */
  end(devices: readonly Id[], why: EndedBecause): number
  endAll(why: EndedBecause): void
  /** Called with a person whose last screen has gone. */
  onGone(hear: (person: Id) => void): void
}

type Open = { device: Id; person: Id; looks?: boolean; end(why: EndedBecause): void }
export function createPresence(): Presence {
  const open = new Set<Open>()
  let gone: (person: Id) => void = () => {}
  const isHere = (person: Id) => [...open].some(one => one.person === person)
  const end = (which: Open[], why: EndedBecause) => {
    for (const one of which) one.end(why)
    return which.length
  }
  return {
    came(one) {
      const mine = { ...one }
      open.add(mine)
      return () => void (open.delete(mine) && !isHere(mine.person) && gone(mine.person))
    },
    isHere,
    looks: person => [...open].some(one => one.person === person && one.looks !== false),
    end: (devices, why) => end([...open].filter(one => devices.includes(one.device)), why),
    endAll: why => void end([...open], why),
    onGone: hear => void (gone = hear),
  }
}
