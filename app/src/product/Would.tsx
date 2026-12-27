// What would happen, sentence for sentence, before anybody says yes. The factory works it out for exactly this moment, and the
// window of the yes shows the same sentences.

import type { Tried } from "../every/trial"
import { useWhy } from "../start/Shape"
import { Wrong } from "../start/Shape"
import { Loading } from "../ui/Loading"
import { withoutCommands } from "./said"

export function Would({ of }: { of: Tried }) {
  const why = useWhy(of.is === "failed" ? { is: "no", why: of.why } : { is: "" })
  if (of.is === "nothing") return null
  if (of.is === "looking") return <Loading shape="list" what="What would happen" />
  if (of.is === "failed") return <Wrong what="What would happen could not be found out." now={why ? withoutCommands(`${why.what} ${why.now}`) : ""} />
  const { would, possible, checked, problem } = of.trial
  if (!possible) return <Wrong what="This cannot be done now." now={withoutCommands(problem?.detail ?? "")} />
  return (
    <>
      <ul className="product-would">
        {would.map((says, i) => (
          <li key={i} dir="auto">
            {withoutCommands(says)}
          </li>
        ))}
      </ul>
      {checked ? null : <p className="product-quiet">Nobody could look whether it works at this moment.</p>}
    </>
  )
}

/** Why the button cannot be pressed: nothing is asked of a person before the page says what the answer does. */
export const offUntil = (of: Tried): string | undefined => (of.is === "looking" ? "We look what would happen." : of.is === "there" && !of.trial.possible ? "This cannot be done now." : undefined)
