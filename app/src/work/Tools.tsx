import { IconBookmark, IconFilter, IconLayoutKanban, IconList, IconX } from "@tabler/icons-react"
import { useState, type RefObject } from "react"
import type { Places } from "../goals"
import { say } from "../ui"
import { Button, IconButton } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Field } from "../ui/Field"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { StateMark } from "../ui/StateMark"
import { ALL, GROUPS, SORTS, isFiltered, placeKey, type By, type Shown, type Sort, type View } from "./entries"
import { forgetList, keepList, useKept, type Kept } from "./kept"

type Props = {
  of: Kept["of"]
  places: Places
  /** Names of those who are at something in the list. */
  people: readonly string[]
  shown: Shown
  onShow: (change: Partial<Shown>) => void
  view: View
  onView: (view: View) => void
  /** The menu of the states can be opened with a key. */
  menu: boolean
  onMenu: (open: boolean) => void
  inside?: RefObject<HTMLDivElement | null>
}

/** What a list is called when somebody keeps it: what makes it special. */
function nameFor(shown: Shown, place: string | undefined): string {
  const parts = [shown.words.trim(), GROUPS.find(({ id }) => id === shown.state)?.title, place, shown.who].filter(Boolean)
  return parts.join(", ") || `By ${SORTS[shown.sort]}`
}

/** Which of the lines show, in which order and in which form, and the lists that somebody keeps. */
export function Tools({ of, places, people, shown, onShow, view, onView, menu, onMenu, inside }: Props) {
  const kept = useKept().filter((each) => each.of === of)
  const [draft, setDraft] = useState<string | null>(null)
  const factories = [...new Map(places.map(({ factory, name }) => [factory, name]))]
  const several = factories.length > 1
  const everywhere = several ? "All factories" : "All projects"

  const at: MenuItem[] = [
    { id: "all", label: everywhere, checked: !shown.place, onSelect: () => onShow({ place: null }) },
    ...factories.flatMap(([factory, name]): MenuItem[] => {
      const own = places.filter((place) => place.factory === factory)
      const whole = { id: factory.id, label: name, checked: shown.place === placeKey(factory.id), onSelect: () => onShow({ place: placeKey(factory.id) }) }
      const each = own.map(({ project }): MenuItem => ({ id: placeKey(factory.id, project.id), label: project.name, ...(several ? { says: `In ${name}` } : {}), checked: shown.place === placeKey(factory.id, project.id), onSelect: () => onShow({ place: placeKey(factory.id, project.id) }) }))
      return several ? [whole, ...(own.length > 1 ? each : [])] : each
    }),
  ]
  const place = at.find(({ checked, id }) => checked && id !== "all")?.label
  const state = GROUPS.find(({ id }) => id === shown.state)
  const by: { id: By; name: string }[] = [{ id: "state", name: "By state" }, ...(places.length > 1 ? [{ id: "place" as const, name: several ? "By factory" : "By project" }] : []), { id: "one", name: "One list" }]
  const special = isFiltered(shown)

  const keep = (): void => {
    const name = (draft ?? "").trim()
    if (!name) return
    keepList({ name, of, shown })
    setDraft(null)
    say(`Kept as “${name}”.`)
  }

  return (
    <div className="work-tools" ref={inside}>
      <div className="work-filter">
        <Field label="Filter by any word" bare icon={IconFilter} type="search" example="Filter by any word" value={shown.words} onChange={(words) => onShow({ words })} />
        <MenuButton
          label="Which states show"
          className="button"
          open={menu}
          onOpenChange={onMenu}
          items={[
            { id: "any", label: "Any state", checked: !shown.state, onSelect: () => onShow({ state: null }) },
            ...GROUPS.map(({ id, title, of }): MenuItem => ({ id, label: title, lead: <StateMark of={of[0]!} quiet />, checked: shown.state === id, onSelect: () => onShow({ state: id }) })),
          ]}
        >
          {state?.title ?? "Any state"}
        </MenuButton>
        {places.length > 1 ? (
          <MenuButton label="Which places show" className="button" items={at}>
            {place ?? everywhere}
          </MenuButton>
        ) : null}
        {people.length ? (
          <MenuButton label="Whose work shows" className="button" items={[{ id: "any", label: "Anybody", checked: !shown.who, onSelect: () => onShow({ who: null }) }, ...people.map((name): MenuItem => ({ id: name, label: name, checked: shown.who === name, onSelect: () => onShow({ who: name }) }))]}>
            {shown.who ?? "Anybody"}
          </MenuButton>
        ) : null}
        <MenuButton label="The order of the lines" className="button button-ghost" items={(Object.keys(SORTS) as Sort[]).map((sort): MenuItem => ({ id: sort, label: `By ${{ state: "state", new: "date, the newest first", name: "name", people: "how many work at it" }[sort]}`, checked: shown.sort === sort, onSelect: () => onShow({ sort }) }))}>
          Sorted by {SORTS[shown.sort]}
        </MenuButton>
        <span className="work-form">
          <Segments label="Groups" of={by} value={by.some(({ id }) => id === shown.by) ? shown.by : "state"} onChoose={(next) => onShow({ by: next })} />
          <IconButton icon={view === "board" ? IconList : IconLayoutKanban} label={view === "board" ? "Show it as a list" : "Show it as a board"} onPress={() => onView(view === "board" ? "list" : "board")} />
        </span>
      </div>
      {kept.length || special ? (
        <div className="work-kept">
          {kept.map((list) => (
            <span key={list.name} className="work-list-kept">
              <Button kind="bare" icon={IconBookmark} pressed={JSON.stringify(list.shown) === JSON.stringify(shown)} onPress={() => onShow(list.shown)}>
                {list.name}
              </Button>
              <IconButton icon={IconX} label={`Forget the list “${list.name}”`} onPress={() => forgetList(list)} />
            </span>
          ))}
          {draft !== null ? (
            <form
              className="work-name"
              onSubmit={(event) => {
                event.preventDefault()
                keep()
              }}
            >
              <Field label="A name for this list" bare first value={draft} onChange={setDraft} />
              <Button submit off={draft.trim() ? undefined : "It needs a name."}>
                Keep it
              </Button>
              <Button kind="bare" onPress={() => setDraft(null)}>
                Never mind
              </Button>
            </form>
          ) : special ? (
            <>
              <Button kind="link" onPress={() => setDraft(nameFor(shown, place))}>
                Keep this list
              </Button>
              <Button kind="link" onPress={() => onShow({ ...ALL, sort: shown.sort, by: shown.by })}>
                Clear
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
