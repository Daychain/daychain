import type { Id } from "@protocol"
import { thingMark } from "../actions"
import { useOpen } from "../place"
import { Row } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { Face } from "./Who"
import { standsChange, type Change } from "./made"

/** One change in a list: what it is, what the maker said about it, who made it and when. */
export function ChangeRow({ project, change, words }: { project: Id; change: Change; words?: string }) {
  const open = useOpen()
  const { state, says } = standsChange(change)
  return (
    <Row
      lead={<StateMark of={state} />}
      title={change.title}
      says={words ? `${words} ${says}.` : `${says}.`}
      end={
        <>
          {change.by ? <Face who={change.by} /> : null}
          <When at={change.updated} />
        </>
      }
      thing={thingMark(project, `review:${change.id}`)}
      onOpen={() => open(`review:${change.id}`, { ws: project, beside: true })}
    />
  )
}
