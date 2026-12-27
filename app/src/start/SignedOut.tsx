// What stands where this device is not signed in: the welcome with a link, a code or a token. For a factory on another
// computer the desktop app keeps the sign-in, and its own steps ask for a code.

import { lazy, Suspense } from "react"
import { useConnect, views } from "../factories/connect"
import { factories, useFactory } from "../here"
import { useStore } from "../store"
import { useUi } from "../ui"
import { Welcome } from "./Welcome"
import "../styles/start.css"

const CodeScreen = lazy(() => import("../native/CodeScreen"))

const nothing = (): void => {}

export function SignedOut() {
  const { id } = useFactory()
  const connect = useConnect()
  const far = useStore(views, (all) => all.find((view) => view.id === id))
  const several = useStore(factories, (all) => all.length > 1)
  const shell = useUi((state) => state.shell)
  if (far && connect)
    return (
      <Suspense>
        <CodeScreen key={id} connect={connect} id={far.id} />
      </Suspense>
    )
  return (
    <main className="start">
      {shell && !several ? <div className="window-edge window-edge-tall" data-tauri-drag-region /> : null}
      <div className="start-inside">
        <Welcome onSetUp={nothing} onLook={nothing} />
      </div>
    </main>
  )
}
