// What stays with people, what waits for a yes, and what no agent may touch.

import { IconLock } from "@tabler/icons-react"
import { useCan, useList, useRead } from "../calls"
import { openOperation } from "../every/open"
import { Button, Buttons } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { useDoing } from "../goal/use"
import { Ways } from "../native/Ways"
import { useAround } from "./around"
import { Entries } from "./Entries"
import { Line, Lines } from "./Line"
import { Read } from "./Read"

/** Settled in docs/product.md: no setting turns these off, so they are no switches. */
const ALWAYS = ["What goes live to your customers", "Money: spending more than a limit", "Law, privacy, and data of customers", "New keys, new places and new people", "Making any of this weaker"]
const PART = { limit: 100 } as const

export function Protection() {
  const { project } = useAround()
  return (
    <>
      <PageHead title="Protection" says="What stays yours, and what no agent may touch. Whatever would protect less asks you first, and says what it means." />
      {project ? <Waits project={project.id} /> : null}
      <Lines label="Always asked">
        {ALWAYS.map((title) => (
          <Line key={title} title={title} from={["Always asked. Cannot be turned off"]}>
            <span className="set-read">
              <Icon of={IconLock} size={14} />
            </span>
          </Line>
        ))}
      </Lines>
      <Entries page="protection" title="What can be changed" first={["autonomy.plan", "autonomy.change", "autonomy.merge", "autonomy.intake", "paths.locked"]} />
      {project ? <Rules project={project.id} /> : null}
      <Ways />
    </>
  )
}

/** What an owner has to say yes to before new work can begin. */
function Waits({ project }: { project: string }) {
  const can = useCan("approvals.get", project)
  const got = useRead("approvals.get", can === "yes" ? { project } : null)
  const give = useDoing("approvals.give", project)
  const { asks = [], digest, problems = [] } = got.data ?? {}
  if (!asks.length && !problems.length) return null
  return (
    <Section title="This waits for a yes" says="No new work begins before an owner has said it.">
      <RowList label="What waits for a yes">
        {asks.map((ask, i) => (
          <Row key={i} lead={<StateMark of="waiting" />} title={ask.says[0] ?? "A change of the protection"} says={ask.says.slice(1).join(" ") || (ask.why === "first" ? "It is new." : ask.why === "weaker" ? "It protects less than before." : "It is different from before.")} />
        ))}
        {problems.map((problem, i) => (
          <Row key={`p${i}`} lead={<StateMark of="stuck" />} title={problem.what} says={problem.fix} />
        ))}
      </RowList>
      {digest && asks.length && give.drawn ? (
        <Buttons>
          <Button off={give.off} onPress={() => openOperation("approvals.give", { project, seen: digest })}>
            Look at it and say yes…
          </Button>
        </Buttons>
      ) : null}
    </Section>
  )
}

/** Everything that is protected, as it counts now, in the words of the factory. */
function Rules({ project }: { project: string }) {
  const can = useCan("rules.list", project)
  const [list, more] = useList("rules.list", can === "yes" || can === "away" ? { project, ...PART } : null)
  const withdraw = useDoing("approvals.withdraw", project)
  if (can === "no" || can === "role") return null
  return (
    <Section title="How careful it is now">
      <Read of={list} what="How careful it is" holds="Every protection counts as before.">
        {({ items, more: rest }) => {
          const weaker = items.filter((rule) => rule.weaker)
          return (
            <>
              {weaker.length ? (
                <RowList label="Protects less than Daychain does by itself">
                  {weaker.map((rule) => (
                    <Row key={rule.key} lead={<StateMark of="watching" />} title={rule.says} says={rule.by ? `Protects less than Daychain does by itself. ${rule.by} said yes to it` : "Protects less than Daychain does by itself"} />
                  ))}
                </RowList>
              ) : (
                <p className="set-news">Nothing protects less than Daychain does by itself.</p>
              )}
              <Fold name={`All ${items.length} protections`}>
                <RowList label="All protections">
                  {items
                    .filter((rule) => !rule.weaker)
                    .map((rule) => (
                      <Row key={rule.key} lead={<StateMark of="done" quiet />} title={rule.says} />
                    ))}
                </RowList>
                {rest ? (
                  <Button kind="bare" onPress={more}>
                    Show more
                  </Button>
                ) : null}
              </Fold>
            </>
          )
        }}
      </Read>
      {withdraw.drawn ? (
        <Buttons>
          <Button off={withdraw.off} onPress={() => openOperation("approvals.withdraw", { project })}>
            Take my yes back…
          </Button>
        </Buttons>
      ) : null}
    </Section>
  )
}
