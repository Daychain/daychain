// The first page: the ten things that matter most, and nothing else. Everything behind them has a page, or is one word away.

import { Button } from "../ui/Button"
import { PageHead, Section } from "../ui/Page"
import { useKeysOf } from "./around"
import { ExtraRow } from "./Extra"
import { Line, Lines } from "./Line"
import { howModels, useMakers } from "./lines"
import { settingOf } from "./map"
import { Row } from "./Row"
import { Values } from "./Values"

/** Settings of the map among the ten. How the work goes on without you comes before how it is told to you. */
const WORK = ["autonomy.plan", "autonomy.merge", "limits.slots", "improvements.way", "manner"]
const APP = ["alerts.quiet", "look.theme", "look.text"]

export function Quick({ onGo }: { onGo: (page: string) => void }) {
  const keysOf = useKeysOf()
  const { makers, why } = useMakers()
  return (
    <>
      <PageHead title="Quick settings" says="The ten that matter first. Everything else has a page of its own, or type a word to find it." />
      <Section title="How the factory works">
        <Lines label="How the factory works">
          <Line title="Models" says={why ? "Who can work could not be read." : makers ? howModels(makers) : "Which models do the work, and which ones check it."} from={["Sign-ins, a test of each, and who uses what"]}>
            <Button onPress={() => onGo("models")}>Open Models</Button>
          </Line>
          {/* Amounts of money stand on that page and nowhere else. */}
          <Line title="Limits" says="How much it may use in a day, for a goal and for a task. Work stops when a limit is reached." from={["What it used, and where it went"]}>
            <Button onPress={() => onGo("money")}>Open Limits</Button>
          </Line>
        </Lines>
        <Values>
          <Lines label="How the work goes">
            {WORK.map((key) => (
              <Row key={key} entry={settingOf(key)!} keys={keysOf(key)} />
            ))}
          </Lines>
        </Values>
      </Section>
      <Section title="How it is for you">
        <Lines label="How it is for you">
          {APP.map((id) => (
            <ExtraRow key={id} id={id} />
          ))}
        </Lines>
      </Section>
    </>
  )
}
