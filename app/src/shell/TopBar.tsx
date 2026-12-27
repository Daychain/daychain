import { IconArrowBackUp, IconArrowLeft, IconArrowRight, IconBookmark, IconLayoutDashboard, IconLayoutGrid, IconLayoutSidebar, IconSearch } from "@tabler/icons-react"
import { actionOf, can, contextOf, perform } from "../actions"
import { keptLayouts, READY } from "../bench/layouts"
import { panes } from "../bench/tree"
import { useFactory } from "../here"
import { hint } from "../keys"
import { useStore } from "../store"
import { say, setPalette, useUi, useViewport, way } from "../ui"
import { IconButton } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { KeyHint } from "../ui/KeyHint"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { StateMark } from "../ui/StateMark"
import { useAtWork } from "../waiting"

/** Ways to put the panes: four that are ready, those a person kept, and the way back. */
function Arrange() {
  const { bench } = useFactory()
  const kept = useStore(keptLayouts, (all) => all)
  const items = (): MenuItem[] => {
    const now = contextOf()
    const line = (id: string, more: Partial<MenuItem>): MenuItem[] => {
      const action = actionOf(id)
      return can(action, now) ? [{ id, label: action.name, hint: hint(id), onSelect: () => void perform(action), ...more }] : []
    }
    return [
      ...READY.flatMap((layout) => line(`layout.${layout.id}`, { label: layout.name, says: layout.does.replace(/\.$/, "") })),
      ...kept.map((layout, i): MenuItem => ({ id: layout.id, label: layout.name, lead: <Icon of={IconBookmark} />, divided: i === 0, onSelect: () => (bench.applyKept(layout), say(`Arranged as “${layout.name}”`, false)) })),
      ...line("layout.keep", { label: "Keep this one…", lead: <Icon of={IconBookmark} />, divided: true }),
      ...(panes(bench.space().root).length > 1 ? line("pane.even", { label: "The same room for every pane", lead: <Icon of={IconLayoutGrid} /> }) : []),
      ...line("layout.begin", { label: "As it was in the beginning", lead: <Icon of={IconArrowBackUp} /> }),
    ]
  }
  return (
    <MenuButton label="Arrange" title="Put the panes in another way" className="button button-ghost top-arrange" placement="bottom-end" items={items}>
      <Icon of={IconLayoutDashboard} size={15} />
      <span>Arrange</span>
    </MenuButton>
  )
}

/** How many work now, and the way to watch them. */
function AtWork() {
  const count = useAtWork()
  if (count === null) return null
  const go = () => perform(actionOf(count ? "layout.follow" : "go.colleagues"))
  return (
    <button type="button" className="button button-ghost top-work" onClick={go}>
      <StateMark of={count ? "working" : "idle"} quiet />
      <span>{count ? `${count} at work` : "Team"}</span>
    </button>
  )
}

/** The line at the top: the column, the way back and forward, the box in the middle, who works, and how the panes stand. */
export function TopBar() {
  const viewport = useViewport()
  const railOpen = useUi((state) => state.railOpen)
  const shell = useUi((state) => state.shell)
  const signedIn = useStore(useFactory().login, (login) => !!login.token)
  const { back, forward } = useStore(way, (state) => state)
  const wide = viewport === "wide"
  return (
    // In the desktop app the window is moved by it. Its own buttons stand at the left, over the column, or over this when there is none.
    <header className="top" data-part="top" data-tauri-drag-region="deep" data-controls={(shell && wide && !railOpen) || undefined}>
      {wide ? <IconButton icon={IconLayoutSidebar} label={railOpen ? "Hide the column" : "Show the column"} action="rail.toggle" onPress={() => perform(actionOf("rail.toggle"))} /> : null}
      <IconButton icon={IconArrowLeft} label="Back" action="go.back" off={back ? undefined : "There is nothing to go back to"} onPress={() => perform(actionOf("go.back"))} />
      <IconButton icon={IconArrowRight} label="Forward" action="go.forward" off={forward ? undefined : "There is nothing to go forward to"} onPress={() => perform(actionOf("go.forward"))} />
      <span className="top-side" />
      <button type="button" className="top-find" aria-haspopup="dialog" onClick={() => setPalette(true)}>
        <Icon of={IconSearch} />
        <span className="truncate">Find or do anything</span>
        <KeyHint action="box.open" />
      </button>
      <span className="top-side top-end">
        {signedIn ? <AtWork /> : null}
        {signedIn && wide ? <Arrange /> : null}
      </span>
    </header>
  )
}
