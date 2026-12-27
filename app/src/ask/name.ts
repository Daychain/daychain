// What a factory is called in a sentence. "This factory" only says that nobody gave it a name on this device: then it is
// called what it calls itself.

import { useRead } from "../calls"
import type { Factory } from "../factory"
import { useFactory } from "../here"
import { useStore } from "../store"

const NO_NAME = "This factory"
const NOTHING = {} as const

export const nameIn = (factory: Factory, itself?: string): string => {
  const { name } = factory.seat.get()
  return name === NO_NAME ? itself || name : name
}

/** The name of the factory that this belongs to. */
export function useName(): string {
  const factory = useFactory()
  const name = useStore(factory.seat, (seat) => seat.name)
  const { data } = useRead("factory.status", name === NO_NAME ? NOTHING : null)
  return name === NO_NAME ? data?.name || name : name
}
