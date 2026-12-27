// Something secret that the factory made for another service, this one time. It is never drawn, because whoever looks over your
// shoulder could use it: it can only be copied, and it is gone with this window.

import { copy } from "../actions"
import { Button, Buttons } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Window } from "../ui/Window"

export type Shown = { title: string; /** What to do at the other side, step by step. */ how: readonly string[]; /** What can be copied: how the button is called, what the note says, and the text. */ copies: readonly { name: string; says: string; text: string }[]; /** The key was shown where somebody said yes, and only there. */ elsewhere: boolean }

/** A step that only somebody who programs can do. */
const TECHNICAL = /\bcurl |\bbearer\b|\bheaders?\b/i
const Steps = ({ of }: { of: readonly string[] }) => (
  <ol className="connect-list">
    {of.map((each) => (
      <li key={each}>{each}</li>
    ))}
  </ol>
)

export function Once({ of, onClose }: { of: Shown; onClose: () => void }) {
  const plain = of.how.filter((each) => !TECHNICAL.test(each))
  const technical = of.how.filter((each) => TECHNICAL.test(each))
  return (
    <Window
      open
      onClose={onClose}
      title={of.title}
      foot={
        <Buttons>
          <Button onPress={onClose}>Done</Button>
        </Buttons>
      }
    >
      <div className="connect-one">
        <p>{of.elsewhere ? "The key was shown where somebody said yes, and only there. If nobody copied it, make a new one." : "You can copy this now, and never again. Whoever has the key can use it, so put it straight into the other service."}</p>
        {of.copies.length ? (
          <Buttons>
            {of.copies.map(({ name, says, text }) => (
              <Button key={name} onPress={() => void copy(text, says)}>
                {name}
              </Button>
            ))}
          </Buttons>
        ) : null}
        {plain.length ? <Steps of={plain} /> : null}
        {technical.length ? (
          <Fold name="For whoever sets up the other service">
            <Steps of={technical} />
          </Fold>
        ) : null}
      </div>
    </Window>
  )
}
