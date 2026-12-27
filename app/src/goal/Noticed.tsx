import type { Id } from "@protocol"
import { useFactory } from "../here"
import { goGoal, standing } from "../rooms"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { Outcome } from "./Reading"
import { useDoing } from "./use"
import { tidy, type GoalPicture, type Names } from "./words"

/** The same thing, whether or not it says while which point it was seen. */
const same = (title: string): string => title.replace(/^Seen while [^:]*:/i, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

/** What somebody saw beside what was agreed. It does not belong to this goal, and it can become one of its own. */
export function Noticed({ project, read, names }: { project: Id; read: GoalPicture; names: Names }) {
  const known = new Set(read.contract?.assertions.map((point) => point.id))
  const faults = read.findings.filter((each) => each.state === "open" && !(each.assertion && known.has(each.assertion))).map((each) => ({ title: tidy(each.what, names), says: tidy(each.example, names) }))
  // The record holds each of them twice, as a finding and beside the check. Each is said once.
  const all = [...new Map([...faults, ...(read.validation?.also ?? []).map((also) => ({ title: tidy(also, names), says: "" }))].reverse().map((each) => [same(each.title), each])).values()].reverse()
  if (!all.length) return null
  return (
    <Section title="Also noticed" says="Not part of this goal. It is kept in Improvements too.">
      <RowList label="Also noticed">
        {all.map((each, i) => (
          <Fault key={i} project={project} {...each} />
        ))}
      </RowList>
    </Section>
  )
}

function Fault({ project, title, says }: { project: Id; title: string; says: string }) {
  const factory = useFactory()
  const make = useDoing("goals.create", project)
  const begin = async () => {
    const still = standing()
    const sent = await make.send({ project, title: title.slice(0, 200), text: says ? `${title}\n\n${says}` : title }, { says: "the new goal" })
    if (still() && sent.is === "done") goGoal(factory, project, sent.data.id)
  }
  return (
    <Row
      lead={<StateMark of="watching" quiet />}
      title={title}
      says={
        <>
          {says}
          <Outcome of={make.now} says="the new goal" />
        </>
      }
      act={
        make.drawn ? (
          <Button onPress={() => void begin()} busy={make.busy} off={make.off}>
            Make a goal of it
          </Button>
        ) : undefined
      }
    />
  )
}
