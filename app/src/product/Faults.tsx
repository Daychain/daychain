// What went wrong at customers and what became of it. A fault that the factory sees in what is live is a report like any
// other: it stands in the improvements, and here are those of them that began there.

import { useMemo } from "react"
import { isThere } from "../connect/use"
import { useCan, type Item } from "../calls"
import { useWhole } from "../people/whole"
import { useNow } from "../format"
import { useImprovements } from "../improve/read"
import { MARK, onDay, stands, timesOf, type Improvement } from "../improve/words"
import { useOpen } from "../place"
import { Button } from "../ui/Button"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"

type Report = Item<"signals.list">
export type Fault = { one: Improvement; last: number; times: number }
/** `open`: so many are not repaired yet. */
export type Seen = { faults: readonly Fault[]; open: number }

/** Each fault once, the last one that was seen first. Two reports can be about the same. */
export function faultsOf(reports: readonly Report[], improvements: readonly Improvement[]): Fault[] {
  const by = new Map(improvements.map((one) => [one.id, one]))
  const all = new Map<string, Fault>()
  for (const { source, improvement, last, times } of reports) {
    const one = by.get(improvement)
    if (source !== "live" || !one) continue
    const before = all.get(one.id)
    all.set(one.id, { one, last: Math.max(last, before?.last ?? 0), times: times + (before?.times ?? 0) })
  }
  return [...all.values()].sort((a, b) => b.last - a.last)
}

const PART = 200
const isOpen = ({ one }: Fault): boolean => one.state === "new" || one.state === "ready" || one.state === "working"

export function useFaults(project: string): Seen {
  const can = useCan("signals.list", project)
  const reports = useWhole("signals.list", isThere(can) ? { project, limit: PART } : null)
  const list = useImprovements(isThere(can) ? project : null, {})
  return useMemo(() => {
    const faults = faultsOf(reports.data?.items ?? [], list.data?.items ?? [])
    return { faults, open: faults.filter(isOpen).length }
  }, [reports.data, list.data])
}

const MOST = 5

export function Faults({ of: { faults }, project }: { of: Seen; project: string }) {
  const now = useNow()
  const open = useOpen()
  if (!faults.length) return null
  return (
    <Section title="What went wrong for customers" says="Your team repairs it like everything else.">
      <RowList label="What went wrong for customers">
        {faults.slice(0, MOST).map(({ one, last, times }) => (
          <Row
            key={one.id}
            lead={<StateMark of={MARK[one.state]} quiet />}
            title={<bdi>{one.title}</bdi>}
            says={[`Seen ${onDay(last, now)}`, timesOf(times), stands(one, now)].filter(Boolean).join(" · ")}
            onOpen={() => open(`improvement:${one.id}`, { ws: project, beside: true })}
          />
        ))}
      </RowList>
      {faults.length > MOST ? (
        <Button kind="bare" onPress={() => open("improvements")}>
          All {faults.length} are in the improvements
        </Button>
      ) : null}
    </Section>
  )
}
