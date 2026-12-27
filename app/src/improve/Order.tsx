// The improvements in their order, group after group. Each line says what gets better and, where nobody has written that yet,
// why it stands where it stands. The reasons of all of them are one press away.

import { IconCheck, IconChevronDown, IconDots } from "@tabler/icons-react"
import type { MouseEvent } from "react"
import { thingMark } from "../actions"
import { useNow } from "../format"
import { hint } from "../keys"
import { Button } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { Tag } from "../ui/Tag"
import { When } from "../ui/When"
import { menuOf, type Deeds } from "./deeds"
import { plain } from "./said"
import { GROUPS, MARK, onDay, timesOf, type Improvement, type Standing } from "./words"

/** So many of a group show at first, and so many more with each press. */
const FIRST = 8
const NEXT = 100

export type Group = { id: Standing; items: Improvement[] }
/** What is folded, how many more show, and whether each line says why it stands there. */
export type Shape = { shut: string[]; more: Record<string, number>; why: boolean }
export const FLAT: Shape = { shut: ["declined", "quiet"], more: {}, why: false }
export const isShape = (value: unknown): value is Shape => !!value && Array.isArray((value as Shape).shut) && typeof (value as Shape).more === "object" && typeof (value as Shape).why === "boolean"

type Props = {
  groups: readonly Group[]
  /** How many each group has right now. The lines can be an older picture while somebody points at them. */
  counts: ReadonlyMap<string, number>
  shape: Shape
  onShape: (shape: Shape) => void
  chosen: ReadonlySet<string>
  /** `through`: all from the last one that was chosen up to this one. */
  onChoose: (id: string, through: boolean) => void
  onLike: (one: Improvement) => void
  deeds: Deeds
  titleOf: (id: string) => string | undefined
  /** Not everything was read, so a number is not the whole. */
  more: boolean
}

/** The quiet line under the title. */
export function saysOf(one: Improvement, now: number, titleOf: Props["titleOf"]): string {
  const { state, proof, sentence, why, reason } = one
  if (state === "watching" && proof) {
    const until = `We look until ${onDay(proof.until, now).replace(/^on /, "")} whether it comes back.`
    if (proof.how !== "goal") return `Somebody says that it is repaired. ${until}`
    return proof.onMain ? `Proven ${onDay(proof.at, now)}. ${until}` : "Proven. We look whether it comes back as soon as it is in use."
  }
  if (state === "better" || state === "declined" || state === "quiet" || state === "watching") return plain(reason, titleOf)
  return sentence || plain(why, titleOf)
}

function Line({ one, chosen, onChoose, onLike, deeds, titleOf, why, now }: Pick<Props, "onChoose" | "onLike" | "deeds" | "titleOf"> & { one: Improvement; chosen: boolean; why: boolean; now: number }) {
  const { id, title, state, times, cameBack, issue, last } = one
  const says = saysOf(one, now, titleOf)
  const key = hint("improve.pick")
  const reason = why && (state === "ready" || state === "new") ? plain(one.why, titleOf) : ""
  return (
    <Row
      lead={<StateMark of={MARK[state]} quiet />}
      title={<bdi>{title}</bdi>}
      says={
        <>
          <bdi>{says}</bdi>
          {reason && reason !== says ? <span className="improve-why">{reason}</span> : null}
        </>
      }
      end={
        <>
          {cameBack && state !== "better" ? <Tag>Came back</Tag> : null}
          {timesOf(times) ? <span>{timesOf(times)}</span> : null}
          {issue ? <span title={`Issue ${issue.number} on GitHub`}>#{issue.number}</span> : null}
          <When at={last} />
        </>
      }
      act={
        <>
          <button type="button" role="checkbox" className="improve-check" aria-checked={chosen} aria-label={`Select ${title}`} title={["Select it", key && `(${key})`].filter(Boolean).join(" ")} onClick={(event: MouseEvent) => onChoose(id, event.shiftKey)}>
            <span>{chosen ? <Icon of={IconCheck} size={12} /> : null}</span>
          </button>
          <MenuButton label={`What to do with ${title}`} title="What to do with it" items={() => menuOf(one, deeds, { onPick: () => onChoose(id, false), onLike: () => onLike(one) })}>
            <Icon of={IconDots} />
          </MenuButton>
        </>
      }
      selected={chosen}
      thing={{ ...thingMark(one.project, `improvement:${id}`), "data-improvement": id }}
      onOpen={() => deeds.see(one)}
    />
  )
}

export function Order({ groups, counts, shape, onShape, chosen, onChoose, onLike, deeds, titleOf, more }: Props) {
  const now = useNow()
  return (
    <div className="improve-order" data-choosing={chosen.size > 0 || undefined}>
      {groups.map(({ id, items }) => {
        const { title, says, more: how } = GROUPS.find((group) => group.id === id)!
        const open = !shape.shut.includes(id)
        const shown = open ? items.slice(0, FIRST + (shape.more[id] ?? 0)) : []
        const hidden = items.length - shown.length
        const count = counts.get(id) ?? items.length
        const turn = (): void => onShape({ ...shape, shut: open ? [...shape.shut, id] : shape.shut.filter((each) => each !== id) })
        return (
          <Section
            key={id}
            title={title}
            says={
              <>
                {count > FIRST || !open ? (
                  <span className="improve-count">
                    {count}
                    {more ? " and more" : ""}
                  </span>
                ) : null}
                {says ? <span className="improve-about">{says}</span> : null}
                {how ? <span className="improve-about improve-how"> {how}</span> : null}
              </>
            }
            act={
              FLAT.shut.includes(id) ? (
                <Button kind="link" onPress={turn}>
                  {open ? "Hide" : "Show"}
                </Button>
              ) : id === "ready" ? (
                <Button kind="link" onPress={() => onShape({ ...shape, why: !shape.why })}>
                  {shape.why ? "Without the reasons" : "Why this order"}
                </Button>
              ) : null
            }
          >
            {open ? (
              <RowList label={title}>
                {shown.map((one) => (
                  <Line key={one.id} one={one} chosen={chosen.has(one.id)} onChoose={onChoose} onLike={onLike} deeds={deeds} titleOf={titleOf} why={shape.why} now={now} />
                ))}
              </RowList>
            ) : null}
            {open && hidden > 0 ? (
              <button type="button" className="row row-show-more improve-more" onClick={() => onShape({ ...shape, more: { ...shape.more, [id]: (shape.more[id] ?? 0) + NEXT } })}>
                <Icon of={IconChevronDown} size={14} className="group-chevron" />
                Show {Math.min(hidden, NEXT)} more
              </button>
            ) : null}
          </Section>
        )
      })}
    </div>
  )
}
