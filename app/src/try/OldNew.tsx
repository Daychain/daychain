import type { Id } from "@protocol"
import { Shot } from "../goal/Pictures"
import { usePick } from "../remember"
import { Segments } from "../ui/Choices"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { Button } from "../ui/Button"
import { differs, type Pair } from "./pairs"

type Props = { project: Id; keep: string; pairs: readonly Pair[]; /** Points at the new picture. Undefined: this person cannot say anything here. */ onPoint?: (pair: Pair) => void }

/** The same place before and now, one point at a time. */
export function OldNew({ project, keep, pairs, onPoint }: Props) {
  const [chosen, choose] = usePick<string>(`try-pair/${keep}`, "")
  const pair = pairs.find(({ point }) => point.id === chosen) ?? pairs.find(differs) ?? pairs[0]!
  const { point, before, after, then } = pair
  return (
    <div className="try-beside">
      {pairs.length > 1 ? <Segments label="Which point" of={pairs.map(({ point: { id, n } }) => ({ id, name: `Point ${n}` }))} value={point.id} onChoose={choose} /> : null}
      <header className="try-words">
        <h2>{point.title}</h2>
        <p className="try-stand">
          <StateMark of={point.state} quiet /> {point.how}
        </p>
      </header>
      {differs(pair) ? null : <p className="try-quiet">The two pictures are the same.</p>}
      <div className="try-two">
        <section>
          <h3>
            Before, <When at={before.at} withTime />
          </h3>
          {then ? <p>{then}</p> : null}
          <Shot project={project} seen={before} alt={`${point.title}, before`} />
        </section>
        <section>
          <h3>
            Now, <When at={after.at} withTime />
          </h3>
          {point.verdict?.observed ? <p>{point.verdict.observed}</p> : null}
          <Shot project={project} seen={after} alt={`${point.title}, now`} />
        </section>
      </div>
      {onPoint ? (
        <div className="buttons">
          <Button onPress={() => onPoint(pair)}>Something is not right</Button>
        </div>
      ) : null}
    </div>
  )
}
