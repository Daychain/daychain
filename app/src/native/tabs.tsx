// What this folder gives to the frame. It is found by itself, like the screens.

import { lazy, Suspense } from "react"
import { registerOver } from "../slots"

const Lost = lazy(() => import("./Lost").then((all) => ({ default: all.Lost })))
registerOver(() => (
  <Suspense>
    <Lost />
  </Suspense>
))
