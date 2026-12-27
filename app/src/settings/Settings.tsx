// All settings: the pages at the left with one field to find anything, and one page at the right. In a narrow pane and on a
// phone the list is a page of its own, and every other page has a way back to it.

import { IconArrowLeft, IconChevronDown, IconSearch } from "@tabler/icons-react"
import { lazy, Suspense, useRef, type ComponentType, type KeyboardEvent } from "react"
import { useName } from "../ask/name"
import { useOpen } from "../place"
import { useTabDraft, useTabScroll } from "../remember"
import { tabId, typeOf, type ScreenProps, type TabProps } from "../tabs"
import { Button } from "../ui/Button"
import { ErrorBoundary } from "../ui/ErrorBoundary"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { Page, PageHead } from "../ui/Page"
import { Around, useAround } from "./around"
import { Found } from "./Find"
import { PLACES, placeOf, type Place, type PlaceId } from "./places"
import { Quick } from "./Quick"
import "../styles/settings.css"

/** What a page of the whole factory gets here, and never reads. See PaneView. */
const NO_WORKSTREAM = undefined as unknown as TabProps["workstream"]
/** Pages with a tab of their own, which stand here just as they are there. */
type Whole = "people" | "guests"
const isWhole = (id: PlaceId): id is Whole => id === "people" || id === "guests"

const pages: Record<Exclude<PlaceId, "quick" | Whole>, ComponentType> = {
  money: lazy(() => import("./Limits").then((all) => ({ default: all.Limits }))),
  models: lazy(() => import("./Models").then((all) => ({ default: all.Models }))),
  team: lazy(() => import("./Team").then((all) => ({ default: all.Team }))),
  protection: lazy(() => import("./Protection").then((all) => ({ default: all.Protection }))),
  project: lazy(() => import("./Project").then((all) => ({ default: all.Project }))),
  connections: lazy(() => import("./Others").then((all) => ({ default: all.Connections }))),
  vault: lazy(() => import("./Others").then((all) => ({ default: all.Vault }))),
  automations: lazy(() => import("./Others").then((all) => ({ default: all.Automations }))),
  github: lazy(() => import("./Others").then((all) => ({ default: all.GitHub }))),
  look: lazy(() => import("./Look").then((all) => ({ default: all.Look }))),
  alerts: lazy(() => import("./Alerts").then((all) => ({ default: all.Alerts }))),
  keyboard: lazy(() => import("./Keyboard").then((all) => ({ default: all.Keyboard }))),
  machine: lazy(() => import("./Computer").then((all) => ({ default: all.Computer }))),
  leaves: lazy(() => import("./Leaves").then((all) => ({ default: all.Leaves }))),
  record: lazy(() => import("./Record").then((all) => ({ default: all.Record }))),
  organization: lazy(() => import("./Organization").then((all) => ({ default: all.Organization }))),
}

export function Settings({ arg }: ScreenProps) {
  return (
    <Around>
      <Inside arg={arg} />
    </Around>
  )
}

export const KIND = "setting"

function Inside({ arg }: { arg: string }) {
  const open = useOpen()
  const [words, setWords] = useTabDraft("settings/find")
  const place = placeOf(arg) ?? PLACES[0]!
  const finds = words.trim() !== ""
  const go = (page: string): void => {
    setWords("")
    open(tabId(KIND, page))
  }
  const main = useTabScroll<HTMLDivElement>(finds ? "settings/found" : `settings/page/${place.id}`)
  const Whole = !finds && isWhole(place.id) ? typeOf(place.id)?.View : undefined
  const View = place.id === "quick" || isWhole(place.id) ? null : pages[place.id]
  const back = (
    <span className="set-back">
      <Button kind="bare" icon={IconArrowLeft} onPress={() => go("")}>
        All settings
      </Button>
    </span>
  )
  return (
    <div className="set" data-shows={finds ? "found" : placeOf(arg) ? "page" : "list"}>
      <Nav now={finds ? null : place.id} words={words} onWords={setWords} onGo={go} />
      {Whole ? (
        <div className="set-main set-whole-page" key={place.id}>
          {back}
          <ErrorBoundary>
            <Suspense fallback={<Page><Waiting of={place} /></Page>}>
              <Whole workstream={NO_WORKSTREAM} project="" arg="" tabId={place.id} />
            </Suspense>
          </ErrorBoundary>
        </div>
      ) : (
        <div className="set-main" ref={main} key={finds ? "found" : place.id} tabIndex={-1}>
          <Page>
            {back}
            {finds ? (
              <Found words={words.trim()} onGo={go} />
            ) : (
              <ErrorBoundary>
                <Suspense fallback={<Waiting of={place} />}>{View ? <View /> : <Quick onGo={go} />}</Suspense>
              </ErrorBoundary>
            )}
          </Page>
        </div>
      )}
    </div>
  )
}

const Waiting = ({ of }: { of: Place }) => (
  <>
    <PageHead title={of.title} />
    <Loading shape="list" what={of.title} />
  </>
)

type NavProps = { now: PlaceId | null; words: string; onWords: (words: string) => void; onGo: (page: string) => void }

function Nav({ now, words, onWords, onGo }: NavProps) {
  const name = useName()
  const list = useRef<HTMLElement | null>(null)
  const groups = [["", ""], ["factory", name === "This factory" ? "The factory" : name], ["people", "People"], ["app", "This app"], ["computer", "This computer"]] as const
  const arrows = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && words) return (event.stopPropagation(), onWords(""))
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!by || event.nativeEvent.isComposing) return
    // From the field and from page to page. In the field a line has no up and down of its own.
    const all = [...(list.current?.querySelectorAll<HTMLElement>("input, .set-place") ?? [])].filter((each) => each.offsetParent !== null || each.tagName === "INPUT")
    const next = all[all.indexOf(document.activeElement as HTMLElement) + by]
    if (!next) return
    event.preventDefault()
    next.focus()
  }
  return (
    <nav className="set-nav" aria-label="Settings" ref={list} onKeyDown={arrows}>
      <h1 className="set-name">Settings</h1>
      <Field label="Find a setting" bare example="Find a setting" type="search" icon={IconSearch} value={words} onChange={onWords} />
      <div className="set-places">
        {groups.map(([group, title]) => (
          <div key={group} role="group" aria-label={title || "First"}>
            {title ? (
              <p className="set-group">
                <span>{title}</span>
              </p>
            ) : null}
            {group === "factory" ? <Which /> : null}
            {PLACES.filter((place) => place.group === group).map(({ id, title, Icon: Sign }) => (
              // The frame puts the focus on the first row of a page that was just opened: here that is where you are.
              <button key={id} type="button" className="set-place" data-row={id === now ? "" : undefined} aria-current={id === now ? "page" : undefined} onClick={() => onGo(id)}>
                <Icon of={Sign} />
                <span>{title}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </nav>
  )
}

/** The project that the settings of the factory are about. With one project there is nothing to say. */
function Which() {
  const { project, projects, choose } = useAround()
  if (!project || projects.length < 2) return null
  return (
    <MenuButton label={`Settings for ${project.name}`} title="Choose another project" className="set-project" placement="bottom-start" items={projects.map(({ id, name }) => ({ id, label: name, checked: id === project.id, onSelect: () => choose(id) }))}>
      <span className="truncate">For {project.name}</span>
      <Icon of={IconChevronDown} size={12} />
    </MenuButton>
  )
}
