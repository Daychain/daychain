// What is on its way to customers: what waits for a yes, what is still tried, and what did not pass. Putting finished work
// together changes nothing for anybody outside.

import { useOpen } from "../place"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { Became } from "./Became"
import { useAct } from "./read"
import { provenSays, RELEASE, waitsIn, type Release } from "./words"

const saysOf = (one: Release): string =>
  one.state === "ready" ? `${provenSays(one)}${one.unproven.length ? ` Not proven: ${one.unproven.join(", ")}.` : ""}` : one.state === "not_ready" ? `It cannot go live. ${one.why}` : `${RELEASE[one.state].word}. ${one.why}`

export function Waits({ project, releases, live }: { project: string; releases: readonly Release[]; live: Release | null }) {
  const open = useOpen()
  const prepare = useAct("releases.prepare", project)
  const waits = waitsIn(releases, live)
  const making = waits.some(({ state }) => state === "building" || state === "checking")
  return (
    <Section
      title="Waits to go live"
      act={
        prepare.drawn && !making ? (
          <Button kind="bare" busy={prepare.busy} off={prepare.off} tip="It is built and tried. Customers notice nothing." onPress={() => void prepare.send({ project }, { says: "putting it together" })}>
            Put the finished work together
          </Button>
        ) : null
      }
    >
      {waits.length ? (
        <RowList label="Waits to go live">
          {waits.map((one) => (
            <Row key={one.id} lead={<StateMark of={RELEASE[one.state].mark} />} title={<bdi>{one.name}</bdi>} says={saysOf(one)} end={<span className="when">Version {one.id}</span>} onOpen={() => open(`going-live:${one.id}`, { ws: project, beside: true })} />
          ))}
        </RowList>
      ) : (
        <p className="product-quiet">Nothing waits. When all promises of a goal are proven, the offer stands here.</p>
      )}
      <Became of={prepare.now} />
    </Section>
  )
}
