// A factory on another computer where this device is not signed in any more. The app keeps that sign-in, so there is nothing to
// paste here: its own steps ask for a new code.

import { useState } from "react"
import type { Connect } from "../factories/connect"
import { Steps } from "../factories/Steps"
import { factories } from "../here"
import { showFactory } from "../ui"
import "../styles/factories.css"

export default function CodeScreen({ connect, id }: { connect: Connect; id: `c_${string}` }) {
  const [round, setRound] = useState(0)
  return (
    <main className="gate">
      <div className="gate-card">
        <Steps key={round} connect={connect} again={id} onAnother={() => setRound((before) => before + 1)} onClose={() => showFactory(factories.get()[0]!.id)} onDone={() => {}} />
      </div>
    </main>
  )
}
