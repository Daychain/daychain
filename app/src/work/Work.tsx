// Every goal and every task of every factory on one page: to find one, to see what is stuck, and to do something with several.

import { IconPlus } from "@tabler/icons-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useEach } from "../calls"
import { usePlaces, type Place } from "../goals"
import { sayPlace, useSeen } from "../home/places"
import { useMay } from "../here"
import { useAction, usePlace } from "../place"
import { usePick, useTabScroll } from "../remember"
import { newGoal } from "../shell/ColumnGoals"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"
import { Page, PageHead } from "../ui/Page"
import { EmptyLine } from "../ui/Rows"
import { useHeld } from "../ui/useHeld"
import { Chosen } from "./Chosen"
import { ALL, filtered, grouped, isFiltered, isShown, sorted, type Grouped, type Shown, type View } from "./entries"
import { Board, FLAT, List, isShape, type Shape } from "./Lines"
import { NoGoals, Silent, Troubles } from "./Places"
import { useGoalLines, useTaskLines } from "./read"
import { Tools } from "./Tools"
import "../styles/work.css"

type Of = "goals" | "tasks"
const isOf = (value: unknown): value is Of => value === "goals" || value === "tasks"
const isView = (value: unknown): value is View => value === "list" || value === "board"
const NOBODY: ReadonlySet<string> = new Set()
const NOTHING = {} as const

/** What is typed, once somebody stops typing. The factory is not asked for every letter. */
function useSettled(text: string, wait = 250): string {
  const [settled, setSettled] = useState(text)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), text ? wait : 0)
    return () => clearTimeout(timer)
  }, [text, wait])
  return settled
}

export function Work({ tabId }: ScreenProps) {
  const [of, setOf] = usePick<Of>("work/of", "goals", isOf)
  const [shown, setShown] = usePick<Shown>(`work/${of}/shown`, ALL, isShown)
  const [shape, setShape] = usePick<Shape>(`work/${of}/shape`, FLAT, isShape)
  const [view, setView] = usePick<View>("work/view", "list", isView)
  const [over, setOver] = usePick<boolean>("work/over", false)
  const [menu, setMenu] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(NOBODY)
  const last = useRef<string | null>(null)
  const scroll = useTabScroll<HTMLDivElement>(`${tabId}/${of}/${view}`)
  const tools = useRef<HTMLDivElement>(null)
  const { pane } = usePlace()
  const may = useMay("member")

  const { seen, here } = useSeen()
  // Which buttons a choice has depends on who you are in each factory. Read here, so that they come when it is known.
  useEach(here, "me.get", NOTHING)
  const places = usePlaces()
  const find = useSettled(shown.words.trim())
  const goals = useGoalLines(of === "goals")
  const tasks = useTaskLines(of === "tasks", { find, state: shown.state, over })
  const { entries, failed, more, loading: reading } = of === "goals" ? goals : tasks
  const loading = reading || (!places.length && seen.some(({ status }) => status.is === "loading"))

  const sayAt = (place: Place): string => sayPlace(place, places)
  const matching = useMemo(() => sorted(filtered(entries, shown), shown.sort), [entries, shown])
  const by = shown.by === "place" && places.length < 2 ? "state" : shown.by
  const fresh = useMemo(() => grouped(matching, by, sayAt, of === "goals" ? "Goals" : "Tasks"), [matching, by, places, of])
  const byKey = useMemo(() => new Map(entries.map((entry) => [entry.key, entry])), [entries])
  // Nothing moves away under the pointer. What a line says is always the newest.
  const { layout, counts, bind } = useHeld(useMemo(() => fresh.map(({ id, entries: own }) => ({ group: id, ids: own.map(({ key }) => key) })), [fresh]))
  const groups = useMemo(
    () => layout.flatMap(({ group, ids }): Grouped[] => {
      const its = fresh.find(({ id }) => id === group)
      const own = ids.map((key) => byKey.get(key)).filter((entry) => entry !== undefined)
      return its && own.length ? [{ ...its, entries: own }] : []
    }),
    [layout, fresh, byKey],
  )
  const chosen = matching.filter(({ key }) => picked.has(key))
  const people = useMemo(() => [...new Set(entries.flatMap(({ who }) => who.map(({ name }) => name)))].sort((a, b) => a.localeCompare(b)), [entries])

  const show = (change: Partial<Shown>): void => setShown((now) => ({ ...now, ...change }))
  const choose = (key: string, through: boolean): void => {
    const order = groups.flatMap(({ entries: own }) => own.map((entry) => entry.key))
    const [from, to] = [last.current === null ? -1 : order.indexOf(last.current), order.indexOf(key)]
    setPicked((now) => {
      const next = new Set(now)
      if (through && from !== -1 && to !== -1) for (const each of order.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(each)
      else if (!next.delete(key)) next.add(key)
      return next
    })
    last.current = key
  }
  useAction("tasks.filter", () => setMenu(true), tools)
  useAction("tasks.clear", () => show({ ...ALL, sort: shown.sort, by: shown.by }), tools)

  const Form = view === "board" ? Board : List
  const none = !entries.length && !isFiltered(shown)
  return (
    <div className="work" ref={scroll} data-pane-of={pane ?? undefined}>
      <Page wide>
        <PageHead title="Work" says={`Every goal and every task of ${seen.length > 1 ? "every factory" : "this factory"}.`} act={may ? <Button icon={IconPlus} onPress={newGoal}>New goal</Button> : null} />
        <div className="work-of">
          <Segments
            label="What shows"
            of={[
              { id: "goals", name: "Goals" },
              { id: "tasks", name: "Tasks" },
            ]}
            value={of}
            onChoose={(next) => (setOf(next), setPicked(NOBODY))}
          />
        </div>
        <Tools of={of} places={places} people={people} shown={shown} onShow={show} view={view} onView={setView} menu={menu} onMenu={setMenu} inside={tools} />
        {chosen.length ? <Chosen of={of} entries={chosen} onAll={() => setPicked(new Set(matching.map(({ key }) => key)))} onNone={() => setPicked(NOBODY)} /> : null}
        <Silent seen={seen} />
        <Troubles failed={failed} alone={!entries.length && !loading} what={of} />
        {groups.length ? (
          <div {...bind}>
            <Form groups={groups} counts={counts} shape={shape} onShape={setShape} chosen={picked} onChoose={choose} sayAt={(entry) => (by === "place" || places.length < 2 ? "" : sayAt(entry))} more={more} />
          </div>
        ) : loading ? (
          <Loading shape="list" what={of === "goals" ? "The goals" : "The tasks"} />
        ) : failed.length ? null : !none ? (
          <Empty title={of === "goals" ? "No goal has this" : "No task has this"} act={<Button onPress={() => show({ ...ALL, sort: shown.sort, by: shown.by })}>Clear the filter</Button>}>
            Nothing in your list matches.
          </Empty>
        ) : of === "goals" ? (
          <NoGoals />
        ) : (
          <Empty title="Nothing to do at the moment">When you agree with a goal, Quin makes a plan of it. Each piece of the plan stands here.</Empty>
        )}
        {of === "tasks" && !find && !shown.state && !loading && places.length ? (
          <p className="work-end">
            <Button kind="link" onPress={() => setOver(!over)}>
              {over ? "Only what is not finished" : "Also show what is finished"}
            </Button>
          </p>
        ) : null}
        {more && !loading ? <EmptyLine>There is more than this page reads at once. A word or a state above brings what you look for.</EmptyLine> : null}
      </Page>
    </div>
  )
}
