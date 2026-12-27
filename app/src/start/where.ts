// Where a factory is, for a person: the computer they sit at, or another one by its address.

import { inApp } from "../../../shell/ui/calls"
import type { Factory } from "../factory"
import { here } from "../here"

const NEAR = /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?$/

/** Whether it runs on the computer that this window is on. */
export const isNear = (factory: Factory): boolean => (factory === here && inApp()) || NEAR.test(factory.seat.get().where.split("/")[0]!)
export const THIS = typeof navigator !== "undefined" && /Mac/.test(navigator.platform) ? "this Mac" : "this computer"
/** "this Mac", or "studio.example.com". */
export const whereIs = (factory: Factory): string => (isNear(factory) ? THIS : factory.seat.get().where)
