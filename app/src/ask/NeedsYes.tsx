import type { Ask } from "../calls"
import { useWayToYes } from "../native/way"
import "../styles/ask.css"

/**
 * Beside something that was pressed and waits for a proof that it is you. The window of `SystemAsk` says all of it. This
 * says that nothing happened yet, and leads there again for who closed that window.
 */
export function NeedsYes({ ask }: { ask: Ask }) {
  const { button } = useWayToYes(ask)
  return (
    <div className="ask-needs" role="status">
      <p>
        <b>This waits for your yes, with a proof that it is you.</b> Nothing is done before that.
      </p>
      {button}
    </div>
  )
}
