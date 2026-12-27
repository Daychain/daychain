// The places of the frame that a screen fills. The frame draws what is registered here and knows nothing else about it.
// Until a screen comes, the frame shows what it has itself, or nothing.

import type { ComponentType } from "react"
import type { Id } from "@protocol"

export type Slots = {
  /** The one line under the top bar, for something that touches the whole window. It draws nothing when all is well. */
  line: ComponentType
  /** Above the panes of a goal: its mark, its title, and what can be done with all of it. */
  goalHead: ComponentType<{ project: Id; goal: string }>
  /** The lines under "Messages" in the column. */
  messages: ComponentType
  /** What `+` beside "Messages" does. */
  newMessage: ComponentType
}

const slots: Partial<Slots> = {}

export function fillSlot<N extends keyof Slots>(name: N, view: Slots[N]): void {
  slots[name] = view
}
export const slotOf = <N extends keyof Slots>(name: N): Slots[N] | undefined => slots[name] as Slots[N] | undefined

/** What lies over the whole window, such as the question for a yes. Each is always there, and draws itself when it is needed. */
const over: ComponentType[] = []
export const registerOver = (view: ComponentType): void => void (over.includes(view) || over.push(view))
export const allOver = (): readonly ComponentType[] => over
