// What a plain browser can do of what the desktop app does around the pages, said where a person looks for it: whether this browser
// calls them, and why not. A browser asks for leave only after a press.

import { useEffect, useState } from "react"
import { Line, Lines } from "../settings/Line"
import { Button } from "../ui/Button"
import { allow, allowed, type Allowed } from "./browser"

const SAYS: Record<Allowed, string> = {
  yes: "It calls you while a page of the factory is open in it, also behind other windows.",
  "not-asked": "It may not call you yet. It asks you once.",
  no: "It was told not to show messages of this address. You can change that in the settings of the browser, at the sign beside the address.",
  never: "It shows no messages for this address. A browser does that only for an address with https, or on the computer that the factory runs on.",
}

export default function BrowserCalls() {
  const [now, setNow] = useState(allowed)
  useEffect(() => {
    // The person may have changed it in the settings of the browser.
    const look = (): void => setNow(allowed())
    window.addEventListener("focus", look)
    return () => window.removeEventListener("focus", look)
  }, [])
  return (
    <Lines label="In this browser">
      <Line title="Messages of this browser" says={SAYS[now]}>
        {now === "not-asked" ? <Button onPress={() => void allow().then(setNow, () => setNow(allowed()))}>Let it call me</Button> : null}
      </Line>
      <Line title="How much waits for you" says="Stands as a number in the title of the page. The Daychain app for the Mac also shows it in the menu bar, and calls you when no page is open." />
    </Lines>
  )
}
