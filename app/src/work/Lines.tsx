// The lines of the page Work, as a list or as a board. A line is a goal or a task: both are chosen, opened and moved
// through in the same way.

import { IconCheck, IconChevronDown } from "@tabler/icons-react"
import { useMemo, type KeyboardEvent, type MouseEvent } from "react"
import { thingMark } from "../actions"
import { usePictures } from "../goals"
import { goGoal } from "../rooms"
import { useOpen } from "../place"
import { useFactory } from "../here"
import { goalRoom } from "../tabs"
import { markFor } from "../shell/ColumnGoals"
import { Faces } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { GroupHeader, ListRow, rowKeys } from "../ui/Rows"
import { StateMark } from "../ui/StateMark"
import { sayProven, type Entry, type Grouped } from "./entries"

/** So many of a group show at first, and so many more with each press. */
const FIRST = 12
const NEXT = 100

export type Shape = { shut: string[]; more: Record<string, number> }
export const FLAT: Shape = { shut: ["canceled"], more: {} }
export const isShape = (value: unknown): value is Shape => !!value && typeof value === "object" && Array.isArray((value as Shape).shut) && typeof (value as Shape).more === "object"

type Props = {
  groups: readonly Grouped[]
  /** How many each group has right now. The lines can be an older picture while somebody points at them. */
  counts: ReadonlyMap<string, number>
  shape: Shape
  onShape: (shape: Shape) => void
  chosen: ReadonlySet<string>
  /** `through`: all from the last one that was chosen up to this one. */
  onChoose: (key: string, through: boolean) => void
  /** Where a goal is, when there are several places. "" where the group says it already. */
  sayAt: (entry: Entry) => string
  /** Not everything was read, so a number is not the whole. */
  more: boolean
}

const cut = ({ entries, id }: Grouped, shape: Shape): Entry[] => entries.slice(0, FIRST + (shape.more[id] ?? 0))

/** The goals that show, with what is proven of them. The others are not asked for. */
function useProven(entries: readonly Entry[]): ReadonlyMap<string, string> {
  const works = useMemo(() => entries.flatMap(({ work }) => work ?? []), [entries])
  const seen = usePictures(works)
  return useMemo(() => new Map(seen.map((work) => [`${work.factory.id}/${work.project.id}/${work.goal.id}`, sayProven(work)])), [seen])
}

/** Opens a goal, or a task beside the list. One of another factory opens there, in its goal. */
function useGo(): (entry: Entry) => void {
  const here = useFactory()
  const open = useOpen()
  return ({ factory, project, goal, id, task }) => {
    if (!task) return goGoal(factory, project.id, id)
    if (factory === here) return open(`goal-task:${id}`, { ws: project.id, beside: true })
    if (goal) goGoal(factory, project.id, goal, "plan")
    factory.bench.open(`goal-task:${id}`, { ws: project.id, near: true })
  }
}

type LineProps = { entry: Entry; proven: string; at: string; chosen: boolean; onChoose: Props["onChoose"]; onOpen: (entry: Entry) => void; card?: boolean }

const Check = ({ entry, chosen, onChoose }: Pick<LineProps, "entry" | "chosen" | "onChoose">) => (
  <button type="button" role="checkbox" className="work-check" aria-checked={chosen} aria-label={`Select ${entry.title}`} onClick={(event: MouseEvent) => onChoose(entry.key, event.shiftKey)}>
    <span>{chosen ? <Icon of={IconCheck} size={12} /> : null}</span>
  </button>
)

function Line({ entry, proven, at, chosen, onChoose, onOpen, card = false }: LineProps) {
  const { project, id, title, says, state, who, work } = entry
  return (
    <div className={card ? "work-card" : "work-line"} role={card ? undefined : "listitem"} data-chosen={chosen || undefined}>
      <Check entry={entry} chosen={chosen} onChoose={onChoose} />
      <ListRow className="work-open" onOpen={() => onOpen(entry)} thing={thingMark(project.id, work ? goalRoom(id) : `goal-task:${id}`, entry.factory)}>
        <span className="work-mark">{work ? markFor(work, false) : <StateMark of={state} />}</span>
        <span className="work-words">
          <b>{title}</b>
          <span>{says}</span>
        </span>
        <span className="work-facts">
          {proven ? <span className="work-proven">{proven}</span> : null}
          {who.length || !card ? <span className="work-who">{who.length ? <Faces of={who} /> : null}</span> : null}
          {at ? <span className="work-at truncate">{at}</span> : null}
        </span>
      </ListRow>
    </div>
  )
}

function More({ group, shape, onShape }: { group: Grouped; shape: Shape; onShape: Props["onShape"] }) {
  const hidden = group.entries.length - cut(group, shape).length
  if (hidden <= 0) return null
  return (
    <button type="button" className="row row-show-more" data-row onClick={() => onShape({ ...shape, more: { ...shape.more, [group.id]: (shape.more[group.id] ?? 0) + NEXT } })}>
      <Icon of={IconChevronDown} size={14} className="group-chevron" />
      Show {Math.min(hidden, NEXT)} more
    </button>
  )
}

const markOfGroup = ({ state }: Grouped) => (state ? <StateMark of={state} quiet /> : null)

export function List({ groups, counts, shape, onShape, chosen, onChoose, sayAt, more }: Props) {
  const shown = useMemo(() => groups.flatMap((group) => (shape.shut.includes(group.id) ? [] : cut(group, shape))), [groups, shape])
  const proven = useProven(shown)
  const go = useGo()
  return (
    <div
      className="work-list"
      onKeyDown={rowKeys}
    >
      {groups.map((group) => {
        const open = !shape.shut.includes(group.id)
        return (
          <section key={group.id} className="work-group" aria-label={group.title}>
            <GroupHeader
              open={open}
              onToggle={() => onShape({ ...shape, shut: open ? [...shape.shut, group.id] : shape.shut.filter((id) => id !== group.id) })}
              mark={markOfGroup(group)}
              label={group.title}
              count={counts.get(group.id) ?? 0}
            >
              {more ? <span className="work-some">and more</span> : null}
            </GroupHeader>
            {open ? (
              <>
                <div role="list">
                  {cut(group, shape).map((entry) => (
                    <Line key={entry.key} entry={entry} proven={proven.get(entry.key) ?? ""} at={sayAt(entry)} chosen={chosen.has(entry.key)} onChoose={onChoose} onOpen={go} />
                  ))}
                </div>
                <More group={group} shape={shape} onShape={onShape} />
              </>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}

/** Left and right go from column to column, at the same height. */
function boardKeys(event: KeyboardEvent<HTMLElement>): void {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  const card = (event.target as HTMLElement).closest<HTMLElement>("[data-row]")
  const column = card?.closest<HTMLElement>(".work-column")
  if (!by || !card || !column) return
  const columns = [...event.currentTarget.querySelectorAll<HTMLElement>(".work-column")]
  const cardsOf = (each: HTMLElement | undefined): HTMLElement[] => [...(each?.querySelectorAll<HTMLElement>("[data-row]") ?? [])]
  const next = cardsOf(columns[columns.indexOf(column) + by])
  if (!next.length) return
  event.preventDefault()
  next[Math.min(cardsOf(column).indexOf(card), next.length - 1)]!.focus()
}

export function Board({ groups, counts, shape, onShape, chosen, onChoose, sayAt, more }: Props) {
  const shown = useMemo(() => groups.flatMap((group) => cut(group, shape)), [groups, shape])
  const proven = useProven(shown)
  const go = useGo()
  return (
    <div
      className="work-board"
      onKeyDown={boardKeys}
    >
      {groups.map((group) => (
        <section key={group.id} className="work-column" aria-label={group.title}>
          <header>
            {markOfGroup(group)}
            <span className="group-label truncate">{group.title}</span>
            <span className="group-count">
              {counts.get(group.id) ?? 0}
              {more ? " and more" : ""}
            </span>
          </header>
          <div className="work-cards" onKeyDown={rowKeys}>
            {cut(group, shape).map((entry) => (
              <Line key={entry.key} card entry={entry} proven={proven.get(entry.key) ?? ""} at={sayAt(entry)} chosen={chosen.has(entry.key)} onChoose={onChoose} onOpen={go} />
            ))}
            <More group={group} shape={shape} onShape={onShape} />
          </div>
        </section>
      ))}
    </div>
  )
}

