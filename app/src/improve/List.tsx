// The list of improvements of one project: what gets better, in which order, and whether it helped.

import { IconChevronDown, IconFilter, IconX } from "@tabler/icons-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useCan, useCalls, useRead } from "../calls"
import { useNow } from "../format"
import { goPage } from "../rooms"
import { useFactory } from "../here"
import { useAction, usePlace } from "../place"
import { Unread } from "../people/Unread"
import { usePick, useTabScroll } from "../remember"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Empty } from "../ui/Empty"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Page, PageHead } from "../ui/Page"
import { EmptyLine } from "../ui/Rows"
import { LastHeard } from "../ui/Trouble"
import { useHeld } from "../ui/useHeld"
import { Begin } from "./Begin"
import { Chosen } from "./Chosen"
import { useDeeds } from "./deeds"
import { Itself } from "./Itself"
import { Nowhere } from "./Nowhere"
import { FLAT, isShape, Order, type Group, type Shape } from "./Order"
import { useFresh, useImprovements, useNotes, useWhere, type Which } from "./read"
import { Reason } from "./Reason"
import { Say } from "./Say"
import { Shall } from "./Shall"
import { GROUPS, sumOf, type Improvement } from "./words"
import "../styles/start.css"
import "../styles/improve.css"

const PARTS = ["all", "fault", "wish", "mine", "github", "team"] as const
type Part = (typeof PARTS)[number]
const isPart = (value: unknown): value is Part => PARTS.includes(value as Part)
const PART: Record<Part, { name: string; which: Which; none: { title: string; says: string } }> = {
  all: { name: "All", which: {}, none: { title: "Nothing to improve yet", says: "What does not work, and what people wish, stands here. Your team adds what it finds itself, and shows when something got better." } },
  fault: { name: "Not right", which: { kind: "fault" }, none: { title: "Nobody said that something is not right", says: "What does not work stands here, from people, from your team and from your customers." } },
  wish: { name: "Wishes", which: { kind: "wish" }, none: { title: "No wishes yet", says: "What somebody would like to have stands here until it is made or put aside." } },
  mine: { name: "Mine", which: { mine: true }, none: { title: "You have not said anything yet", says: "What you write below stands here, with what became of it." } },
  github: { name: "On GitHub", which: { outside: true }, none: { title: "Nothing here stands on GitHub", says: "Issues can come in as improvements, and yours can be shown there. It is off until an owner turns it on." } },
  team: { name: "How we work", which: { about: "team" }, none: { title: "Nothing about how we work yet", says: "What the team learns about its own work stands here, and whether it helped." } },
}
const AGES: readonly { days: number; name: string }[] = [{ days: 30, name: "a month" }, { days: 90, name: "three months" }, { days: 180, name: "half a year" }, { days: 365, name: "a year" }]
/** From here on somebody looks for one, and no longer sees them all at once. */
const MANY = 12
const NOBODY: ReadonlySet<string> = new Set()

/** What is typed, once somebody stops typing. The factory looks in the reports too, and is not asked for every letter. */
function useSettled(text: string, wait = 250): string {
  const [settled, setSettled] = useState(text)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), text ? wait : 0)
    return () => clearTimeout(timer)
  }, [text, wait])
  return settled
}

export function List({ tabId }: ScreenProps) {
  const { places, here, show } = useWhere()
  if (here) return <OfProject key={here.project.id} tabId={tabId} places={places} place={here} onPlace={show} />
  return (
    <div className="improve">
      <div className="improve-scroll">
        <Page>
          <Nowhere what="The improvements" then="What does not work in it, and what people wish, stands here then." />
        </Page>
      </div>
    </div>
  )
}

type Props = { tabId: string; places: ReturnType<typeof useWhere>["places"]; place: NonNullable<ReturnType<typeof useWhere>["here"]>; onPlace: (project: string) => void }

function OfProject({ tabId, places, place, onPlace }: Props) {
  const factory = useFactory()
  const { reads } = useCalls()
  const { pane } = usePlace()
  const now = useNow()
  const project = place.project.id
  const called = place.project.name
  const [part, setPart] = usePick<Part>("improve/part", "all", isPart)
  const [shape, setShape] = usePick<Shape>("improve/shape", FLAT, isShape)
  const [words, setWords] = useState("")
  const [days, setDays] = useState(0)
  const [like, setLike] = useState<Pick<Improvement, "id" | "title"> | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(NOBODY)
  /** Where somebody came from, who looks at Daychain itself for a moment. */
  const [from, setFrom] = usePick("improve/from", "")
  const last = useRef<string | null>(null)
  const scroll = useTabScroll<HTMLDivElement>(`${tabId}/${project}/${part}`)
  useFresh(project)

  const find = useSettled(words.trim())
  const narrowed = !!find || days > 0 || like !== null
  const which = useMemo<Which>(() => ({ ...PART[part].which, ...(find ? { words: find } : {}), ...(days ? { days } : {}), ...(like ? { like: like.id } : {}) }), [part, find, days, like])
  const whole = useImprovements(project, {})
  const list = useImprovements(project, which)
  const settings = useRead("improvements.settings", { project })
  const notes = useNotes(project)
  const tracker = useCan("issues.tracker", project)
  const items = list.data?.items ?? []

  const titles = useMemo(() => new Map([...(whole.data?.items ?? []), ...items].map(({ id, title }) => [id, title])), [whole.data, items])
  const titleOf = useCallback((id: string) => titles.get(id), [titles])
  const deeds = useDeeds(project, titleOf)

  const fresh = useMemo(() => GROUPS.flatMap(({ id }) => {
    const own = items.filter(({ state }) => state === id)
    return own.length ? [{ group: id, ids: own.map((one) => one.id) }] : []
  }), [items])
  // Nothing moves away under the pointer. What a line says is always the newest.
  const { layout, counts, bind } = useHeld(fresh)
  // Only who puts one first wants to see it go there.
  const placing = useRef(false)
  const { onPointerLeave: letGo } = bind
  useEffect(() => {
    if (placing.current && deeds.busy === null) letGo()
    placing.current = deeds.busy === "improvements.place"
  })
  const byId = useMemo(() => new Map(items.map((one) => [one.id, one])), [items])
  const groups = layout.map(({ group, ids }): Group => ({ id: group, items: ids.flatMap((id) => byId.get(id) ?? []) })).filter((group) => group.items.length)
  const chosen = items.filter(({ id }) => picked.has(id))
  const choose = (id: string, through: boolean): void => {
    const order = groups.flatMap((group) => group.items.map((one) => one.id))
    const [a, b] = [last.current === null ? -1 : order.indexOf(last.current), order.indexOf(id)]
    setPicked((before) => {
      const next = new Set(before)
      if (through && a !== -1 && b !== -1) for (const each of order.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(each)
      else if (!next.delete(id)) next.add(id)
      return next
    })
    last.current = id
  }
  const chooseHere = (through: boolean): void => {
    const id = document.activeElement?.closest(".row-line")?.querySelector<HTMLElement>("[data-improvement]")?.dataset.improvement
    if (id) choose(id, through)
  }
  useAction("improve.pick", () => chooseHere(false), scroll)
  useAction("improve.pick-through", () => chooseHere(true), scroll)

  const all = whole.data?.items ?? []
  const asks = settings.data?.asks ?? null
  const waits = settings.data ? asks !== null : null
  const none = PART[part].none
  const clear = (): void => (setWords(""), setDays(0), setLike(null))
  const go = (to: string): void => (setPicked(NOBODY), clear(), onPlace(to))
  const back = places.find((each) => each.project.id === from && from !== project)
  // What the whole list says of itself is about the whole list. Where somebody looks at a part, the numbers would not fit.
  const tells = part === "all" && !narrowed ? notes : []

  return (
    <div className="improve" data-pane-of={pane ?? undefined}>
      <div className="improve-scroll" ref={scroll} tabIndex={-1}>
        <Page>
          <PageHead
            title={`Improvements of ${called}`}
            says={whole.data && !whole.data.more && all.length ? sumOf(all, waits, now) : undefined}
            act={
              back && settings.data?.daychain ? (
                <Button onPress={() => (setFrom(""), go(back.project.id))}>Back to {back.project.name}</Button>
              ) : places.length > 1 ? (
                <MenuButton label="Which project" className="button" items={places.map((each): MenuItem => ({ id: each.project.id, label: each.project.name, checked: each.project.id === project, onSelect: () => go(each.project.id) }))}>
                  Another project
                  <Icon of={IconChevronDown} size={14} />
                </MenuButton>
              ) : null
            }
          />
          {list.is === "old" ? <LastHeard at={list.at} /> : null}
          {asks ? <Shall of={asks} deeds={deeds} /> : null}
          <div className="improve-lines">
            <Itself places={places} here={project} onLook={(to) => (setFrom(project), go(to))} />
            {all.length ? <Begin project={project} of={settings} titleOf={titleOf} /> : null}
          </div>
          {all.length || part !== "all" || narrowed ? (
            <div className="improve-tools">
              <div className="improve-parts">
                <Segments label="Which ones show" of={PARTS.filter((id) => id !== "github" || tracker === "yes" || tracker === "away").map((id) => ({ id, name: PART[id].name }))} value={part} onChoose={(next) => (setPart(next), setPicked(NOBODY))} />
              </div>
              {all.length > MANY || narrowed ? (
                <div className="improve-find">
                  <Field label="Find by any word, also in what people wrote" bare icon={IconFilter} type="search" example="Find by any word" value={words} onChange={setWords} />
                  <MenuButton
                    label="How long nobody reported them"
                    className="button"
                    items={[
                      { id: "any", label: "Any time", checked: !days, onSelect: () => setDays(0) },
                      ...AGES.map((age): MenuItem => ({ id: String(age.days), label: `Not reported for ${age.name}`, checked: days === age.days, onSelect: () => setDays(age.days) })),
                    ]}
                  >
                    {days ? `Not for ${AGES.find((age) => age.days === days)!.name}` : "Any time"}
                    <Icon of={IconChevronDown} size={14} />
                  </MenuButton>
                  {like ? (
                    <span className="improve-like">
                      <span className="truncate">
                        Like <bdi>“{like.title}”</bdi>
                      </span>
                      <button type="button" className="icon-button" aria-label="Show all again" onClick={() => setLike(null)}>
                        <Icon of={IconX} size={14} />
                      </button>
                    </span>
                  ) : null}
                  {narrowed && items.length && !chosen.length && deeds.can.sort ? (
                    <Button kind="link" onPress={() => setPicked(new Set(items.map(({ id }) => id)))}>
                      Select all {items.length}
                      {list.data?.more ? " that were read" : ""}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {chosen.length ? <Chosen chosen={chosen} all={items.length} onAll={() => setPicked(new Set(items.map(({ id }) => id)))} onNone={() => setPicked(NOBODY)} deeds={deeds} project={project} titleOf={titleOf} /> : null}
          {tells.map((note) => (
            <p key={note} className="improve-note">
              {note}
            </p>
          ))}

          {groups.length ? (
            <div {...bind}>
              <Order groups={groups} counts={counts} shape={shape} onShape={setShape} chosen={picked} onChoose={choose} onLike={(one) => (setLike(one), setPicked(NOBODY), scroll.current?.scrollTo({ top: 0 }))} deeds={deeds} titleOf={titleOf} more={!!list.data?.more} />
            </div>
          ) : list.is === "loading" ? (
            <Loading shape="list" what="The improvements" />
          ) : list.is === "failed" ? (
            <Unread title="The improvements could not be loaded" why={list.why} holds="Everything else. Reports that come in are kept." />
          ) : narrowed ? (
            <Empty title="None of them has this" act={<Button onPress={clear}>Show all again</Button>}>
              Nothing in this list matches.
            </Empty>
          ) : (
            <Empty title={none.title} act={part === "github" ? <Button onPress={() => goPage(factory, "github")}>Open GitHub</Button> : undefined}>
              {none.says}
            </Empty>
          )}
          {list.data?.more ? <EmptyLine>There are more than this page reads at once. A word above brings what you look for.</EmptyLine> : null}
          {list.is === "old" && !items.length ? <Button onPress={() => reads.again()}>Try again now</Button> : null}
        </Page>
      </div>
      <Say project={project} name={called} />
      <Reason deeds={deeds} project={project} />
    </div>
  )
}
