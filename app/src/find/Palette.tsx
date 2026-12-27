import { setPalette, useUi } from "../ui"
import { Sheet } from "../ui/Sheet"
import { Finder } from "./box"
import { openFound } from "./open"

/** The box for everything, over the app. */
export function Palette() {
  const first = useUi((state) => state.palette)
  return (
    <Sheet open={first !== null} onClose={() => setPalette(false)} side="center" label="Find or do anything" className="palette">
      <Finder key={first} first={first ?? ""} onDone={() => setPalette(false)} onOpen={openFound} />
    </Sheet>
  )
}
