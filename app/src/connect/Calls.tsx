// The log of connected services: what agents looked up or changed there, and what was refused. What was in it is never kept.

import { useState } from "react"
import { useCanSoon } from "../change/soon"
import { useList, type ListName } from "../calls"
import { useAround } from "../settings/around"
import { Read } from "../settings/Read"
import type { Got, Listed } from "../calls"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { plainName, sayCall, toolTitle, type Call, type Connection } from "./say"
import { isThere } from "./use"

const PART = 25
type Which = "all" | "changes" | "refused"

export function useCalls25(connector: string): { can: boolean; list: Got<Listed<Call>>; readMore: () => void } {
  const { project } = useAround()
  const can = isThere(useCanSoon("connectors.calls", project?.id))
  const [list, readMore] = useList("connectors.calls" as ListName, (can ? { ...(project ? { project: project.id } : {}), connector, limit: PART } : null) as never)
  return { can, list: list as unknown as Got<Listed<Call>>, readMore }
}

export function Calls({ of }: { of: Connection }) {
  const { can, list, readMore } = useCalls25(of.id)
  const [which, setWhich] = useState<Which>("all")
  if (!can) return null
  return (
    <Section title="What it did" says="What was in it is not kept">
      <Read of={list} what="What it did" holds="It is all written down, and what agents may do there stays the same.">
        {({ items, more }) => {
          const shown = items.filter((call) => which === "all" || (which === "refused" ? !call.ok : call.ok && call.effect === "changes"))
          if (!items.length) return <p className="connect-says">Nobody has used it yet.</p>
          return (
            <>
              {items.length > 5 ? <Segments label="Which to show" of={[{ id: "all", name: "Everything" }, { id: "changes", name: "Changes there" }, { id: "refused", name: "Not done" }]} value={which} onChoose={setWhich} /> : null}
              {shown.length ? (
                <RowList label="What it did">
                  {shown.map((call, i) => (
                    <Line key={`${call.at}/${i}`} call={call} of={of} />
                  ))}
                </RowList>
              ) : (
                <p className="connect-says">{which === "refused" ? "Everything worked, as far as it is shown here." : "Nothing was changed there, as far as it is shown here."}</p>
              )}
              {more ? (
                <div className="connect-more">
                  <Button onPress={readMore}>Show earlier ones too</Button>
                </div>
              ) : null}
            </>
          )
        }}
      </Read>
    </Section>
  )
}

function Line({ call, of }: { call: Call; of: Connection }) {
  const tool = of.tools.find(({ name }) => name === call.tool)
  const { mark, says } = sayCall(call)
  return <Row lead={<StateMark of={mark} />} title={tool ? toolTitle(tool) : plainName(call.tool)} says={[says, call.why.replace(/\.$/, "")].filter(Boolean).join(". ")} end={<When at={call.at} withTime />} />
}
