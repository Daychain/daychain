import "@fontsource-variable/inter"
import "@fontsource/jetbrains-mono/400.css"
import "./styles/tokens.css"
import "./styles/base.css"
import "./styles/shell.css"
import "./styles/frame.css"
import "./styles/bench.css"
import "./styles/small.css"
import "./tab-types"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import { factories } from "./here"
import { applyLook } from "./look"
import { fetchEarly } from "./soon"
import { settleRoute } from "./ui"
import { ErrorBoundary } from "./ui/ErrorBoundary"

applyLook()

/** What was kept, or the address, can hold something this version cannot draw. Once, the app starts without them. */
let mended = false
function mend(): boolean {
  if (mended) return false
  mended = true
  history.replaceState(null, "", location.pathname + location.search)
  for (const factory of factories.get()) {
    factory.bench.clear()
    factory.land()
  }
  return true
}
try {
  // The first route was read before the tab types existed: check it against them now.
  settleRoute()
} catch (error) {
  console.error("What was kept could not be read.", error)
  mend()
}

// What only the desktop app needs is loaded only there, and what stands in its place in a browser only in a browser.
void import("./native/index").then(({ begin }) => begin()).catch((why) => console.error("What lies around the pages was not connected.", why))

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary whole mend={mend}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Safari has no moment in which nothing is to do, so there it is a little later.
const quiet = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 300))
quiet(() => void fetchEarly())
