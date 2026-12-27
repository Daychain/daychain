// The way out: what goes when Daychain is taken off this Mac, what the person is asked about, and what stays. The app asks it and does it
// (shell/src-tauri/src/take_off.rs). The same list for who reads files is in shell/README.md.

import { call } from "../../../shell/ui/calls"
import { useCalls } from "../calls"
import { useDoingSoon } from "../change/soon"
import { HERE } from "../factory"
import { useFactory } from "../here"
import { native } from "../native"
import { useStore } from "../store"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Line, Lines } from "./Line"
import { Way } from "./Way"

const FEW = { limit: 20 } as const

export function TakeOff() {
  const can = useStore(native, ({ info }) => !!info?.calls.includes("take_off"))
  const { reads } = useCalls()
  const copy = useDoingSoon("backups.create")
  // The app looks after the factory of its own Mac, and of no other.
  if (useFactory().id !== HERE || !can) return null
  return (
    <Section title="Take Daychain off this Mac">
      <Lines label="Take Daychain off this Mac">
        <Line title="What goes" says="The app closes and does not start by itself any more. With it go the command in the Terminal, your layouts, and what you wrote and did not send." />
        <Line title="What you are asked about" says="The factory on this Mac: what was done, the messages, its keys, and the products that were made in it. It stays, or it goes to the Trash." below={<Way of={copy.now} />}>
          {copy.drawn ? (
            <Button busy={copy.busy} off={copy.off} onPress={() => void copy.send({}, { says: "making a copy" }).then(({ is }) => is === "done" && (reads.look("backups.list" as never, FEW as never), say("A copy was made")))}>
              Make a copy first
            </Button>
          ) : null}
        </Line>
        <Line title="What stays" says="Products in folders of your own, the copies for safety, and factories on other computers. They go on without this Mac.">
          <Button onPress={() => void call("take_off", {}).catch((why: unknown) => say(why instanceof Error ? why.message : "The app did not do this."))}>Take it off…</Button>
        </Line>
      </Lines>
    </Section>
  )
}
