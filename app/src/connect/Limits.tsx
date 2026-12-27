// How much agents may use a service. They have no list of their own at the service, so what counts now comes from the settings.

import { useState } from "react"
import type { Input } from "../../../api/operations"
import { useAround } from "../settings/around"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { Fold } from "../ui/Facts"
import { After } from "./After"
import type { Connection } from "./say"
import { useDo } from "./use"

type Limits = NonNullable<Input<"connectors.change">["limits"]>
type Key = keyof Limits
const KB = 1024
const ALL: readonly { key: Key; name: string; says: string; times?: number; least: number; most?: number }[] = [
  { key: "callsPerSession", name: "Uses in one piece of work", says: "After that the colleague goes on without it.", least: 1 },
  { key: "callsPerDay", name: "Uses in a day, by everybody together", says: "Set it lower when the service allows only a few.", least: 1 },
  { key: "seconds", name: "Longest wait for an answer, in seconds", says: "After that it is ended, and the colleague is told.", least: 1, most: 600 },
  { key: "resultBytes", name: "Longest answer, in kilobytes", says: "What is longer is kept, and can be read in parts.", times: KB, least: 1, most: 64 },
]
const MONEY: (typeof ALL)[number] = { key: "dayUsd", name: "Most money in a day, in dollars", says: "Only for a service that takes money for each use. At 0 nothing that costs money is used.", least: 0 }

export function Limits({ of }: { of: Connection }) {
  const { project, told } = useAround()
  const change = useDo("connectors.change", project?.id)
  const [typed, setTyped] = useState<Partial<Record<Key, string>>>({})
  if (!change.drawn) return null
  const now = ({ key, times = 1 }: (typeof ALL)[number]): number | null => {
    const value = told.get(`connectors/${of.id}/limits.${key}`)?.value
    return typeof value === "number" ? value / times : null
  }
  const wrongOf = (each: (typeof ALL)[number]): string | undefined => {
    const text = typed[each.key]
    if (text === undefined || !text.trim()) return undefined
    const value = Number(text.replace(",", "."))
    if (!Number.isFinite(value) || value < each.least || (each.key !== "dayUsd" && !Number.isInteger(value))) return `Write a ${each.key === "dayUsd" ? "" : "whole "}number from ${each.least}.`
    return each.most && value > each.most ? `At most ${each.most}.` : undefined
  }
  const fields = [...ALL, MONEY]
  const next = Object.fromEntries(fields.flatMap((each) => {
    const text = typed[each.key]?.trim()
    const value = text ? Number(text.replace(",", ".")) : NaN
    return text && !wrongOf(each) && value !== now(each) ? [[each.key, value * (each.times ?? 1)]] : []
  })) as Limits
  const count = Object.keys(next).length
  const raised = fields.some((each) => next[each.key] !== undefined && next[each.key]! / (each.times ?? 1) > (now(each) ?? 0))
  const field = (each: (typeof ALL)[number]) => <Field key={each.key} label={each.name} type="text" value={typed[each.key] ?? now(each)?.toString() ?? ""} example={now(each) === null ? "As the factory has it" : undefined} onChange={(text) => setTyped({ ...typed, [each.key]: text })} says={each.says} wrong={wrongOf(each)} />
  const send = async (): Promise<void> => {
    const end = await change.send({ ...(project ? { project: project.id } : {}), connector: of.id, limits: next }, { says: "the limits" })
    if (end.is === "done") setTyped({})
  }
  return (
    <Fold name="How much it may be used">
      <div className="connect-form">
        {ALL.map(field)}
        <Fold>{field(MONEY)}</Fold>
        <Buttons>
          <Button busy={change.busy} off={fields.some(wrongOf) ? "One of the numbers is not right." : !count ? "Nothing is different yet." : change.off} onPress={() => void send()}>
            {raised ? "Keep these limits…" : "Keep these limits"}
          </Button>
        </Buttons>
        <After of={change} still="The limits stay as they were." />
      </div>
    </Fold>
  )
}
