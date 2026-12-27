// What the service says to the process that has exchanged its program or its data, and watches over it since. The two can be of different versions, so
// this has to stay as it is: one line of JSON on file 3 with how the service is, and the end of standard input, which asks it to stop. That comes also
// when the other one is killed, so that no service is left behind that nobody looks after.

import { writeSync } from "node:fs"
import type { AdminState } from "../../../linux/src/contract"

/** In the environment of a service that is started this way. */
export const WATCHED = "DAYCHAIN_WATCHED"
/** Its exit code when it wants to be exchanged. */
export const LEAVES = 86
/** `url` and `door`: where it answers. */
export type Line = Pick<AdminState, "key" | "name" | "version" | "run" | "ready" | "working" | "waiting" | "holds"> & { url: string | null; door: string | null }

const EVERY_MS = 250

/** Null when nobody watches. To be called once, at the start. */
export function watched(): { tell(state: () => Line): void; ended: Promise<void> } | null {
  if (process.env[WATCHED] === undefined) return null
  // The engines and everything else that this one starts are not watched that way.
  delete process.env[WATCHED]
  const ended = (async () => { try { for await (const _ of Bun.stdin.stream()) { /* Nothing is said here. */ } } catch { /* It is over all the same. */ } })()
  return {
    ended,
    tell(state) {
      const timer = setInterval(() => { try { writeSync(3, `${JSON.stringify(state())}\n`) } catch { clearInterval(timer) } }, EVERY_MS)
      timer.unref()
    },
  }
}
