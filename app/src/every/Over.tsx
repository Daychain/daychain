// The window over the app. It is always there and draws nothing until somebody opens it, and only then the catalogue is loaded.

import { lazy, Suspense, useEffect } from "react"
import { useStore } from "../store"
import { ErrorBoundary } from "../ui/ErrorBoundary"
import { Loading } from "../ui/Loading"
import { Sheet } from "../ui/Sheet"
import { setPalette } from "../ui"
import { box, closeEvery, hereIsTheWindow } from "./open"

const Every = lazy(() => import("./Every").then((all) => ({ default: all.Every })))

export function Over() {
  const asked = useStore(box, (it) => it)
  useEffect(hereIsTheWindow, [])
  const open = asked?.over === true
  return (
    <Sheet open={open} onClose={closeEvery} side="center" label="Every operation" className="every-sheet">
      {open ? (
        <ErrorBoundary name="Every operation" view={String(asked.time)}>
          <Suspense fallback={<Loading shape="list" what="Every operation" />}>
            <Every
              key={asked.time}
              asked={asked}
              onClose={closeEvery}
              onLeave={() => {
                closeEvery()
                setPalette("")
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </Sheet>
  )
}
