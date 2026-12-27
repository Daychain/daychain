// How long the service of a computer gets to stop, to come up and to stay up when its program or its data is exchanged. The same as on a server.

import { LIMITS } from "../../../linux/src/update/exchange"

export const limits = LIMITS
/** For its running steps to be put away. After that it is ended. */
export const STOP_MS = 5 * 60_000
/** Before it is started again by itself. */
export const AGAIN_MS = 1_000
/** Told after every step that is done. Tests end the process there. */
export const step = (_name: string): void => {}
/** So long steps and other long work may take to end before a change is given up. */
export const DRAIN_MS = LIMITS.drainMs
/** The first copy of a new factory. Not in its first minutes, when everything starts. */
export const FIRST_MS = 10 * 60_000
/** How often it is looked whether a copy is due. */
export const ROUND_MS = 5 * 60_000
