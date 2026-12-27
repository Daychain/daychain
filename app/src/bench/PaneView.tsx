import { IconArrowLeft, IconArrowsMinimize, IconDots, IconLayoutColumns } from "@tabler/icons-react"
import { memo, Suspense, useEffect, useId, useMemo, type CSSProperties } from "react"
import type { Workstream } from "@protocol"
import { actionOf, contextOf, menuOf, perform } from "../actions"
import { panesChanged } from "../focus"
import { useApp, useFactory, useLoad } from "../here"
import { useHidden } from "../hidden"
import { hint } from "../keys"
import { PlaceContext, type Place } from "../place"
import { useStore } from "../store"
import { goalIn, splitTab, typeOf } from "../tabs"
import { setRenaming, useUi, type Viewport } from "../ui"
import { ErrorBoundary } from "../ui/ErrorBoundary"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { Page } from "../ui/Page"
import { MenuButton } from "../ui/Menu"
import { EmptyLine, SkeletonRows } from "../ui/Rows"
import { NewTab } from "./NewTab"
import { NameField, Strip, TabChoice, useTitle } from "./Strip"
import { activeTab, allTabs, panes, type Node, type Pane, type Tab } from "./tree"

/** What the tab in front shows. A view that fails costs its tab and nothing else. */
const View = memo(function View({ tab, pane, active }: { tab: Tab; pane: string; active: boolean }) {
  const type = typeOf(tab.id)
  const workstream = useApp((state) => state.workstreams.find((each) => each.id === tab.ws) ?? null)
  const load = useLoad("workstreams")
  const place = useMemo<Place>(() => ({ pane, tab: tab.uid, ws: tab.ws, active }), [pane, tab.uid, tab.ws, active])
  if (tab.id === "new") return <NewTab pane={pane} />
  if (!type) return <EmptyLine>This version of the app does not know this kind of tab.</EmptyLine>
  if (!workstream && !type.whole && !type.calls) return load === "ready" ? <EmptyLine>This project is not here any more.</EmptyLine> : <SkeletonRows count={4} height={44} />
  return (
    <PlaceContext.Provider value={place}>
      <ErrorBoundary view={`${tab.uid}/${tab.id}`}>
        {/* A view can be loaded when it is opened for the first time. */}
        <Suspense fallback={<Page><Loading shape={type.shape ?? "page"} what="This page" /></Page>}>
          {/* A page of the whole factory asks for no project. */}
          <type.View key={`${tab.uid}/${tab.id}`} workstream={workstream as Workstream} project={tab.ws ?? ""} arg={splitTab(tab.id).arg} tabId={tab.id} />
          <Arrived key={tab.id} />
        </Suspense>
      </ErrorBoundary>
    </PlaceContext.Provider>
  )
})

/** React takes the old view away only when the new one was fetched, and the focus goes with it. */
function Arrived() {
  useEffect(panesChanged, [])
  return null
}

function PaneName({ pane }: { pane: Pane }) {
  return useTitle(activeTab(pane)) || "Empty"
}

/** The panes that there is no room for, and the way to them. */
function PanesMenu({ all, shown }: { all: Pane[]; shown: number }) {
  const { bench } = useFactory()
  const { active } = bench.space()
  return (
    <MenuButton
      label={`${shown} of ${all.length} panes. Choose one`}
      className="pane-count"
      placement="bottom-end"
      note="There is no room for all panes. They come back with a wider window."
      items={all.map((pane) => ({ id: pane.id, label: "", lead: <span className="menu-label">{pane.name ?? <PaneName pane={pane} />}</span>, checked: pane.id === active, onSelect: () => bench.focus(pane.id) }))}
    >
      <Icon of={IconLayoutColumns} size={14} />
      <span>
        {shown} of {all.length}
      </span>
    </MenuButton>
  )
}

/** The tabs of all panes once each, where only one of them shows at a time. */
const once = (root: Node): Tab[] => allTabs(root).filter((tab, i, all) => all.findIndex((each) => each.id === tab.id && each.ws === tab.ws) === i || tab.id === "new")

type Props = {
  pane: Pane
  viewport: Viewport
  /** The page or the goal that it stands in. "" for the room of a project. */
  room: string
  /** The pane you are in. */
  active: boolean
  /** Whether that has to be told: with one pane it is plain. */
  told: boolean
  /** At the top left, where the window has its own buttons. */
  corner: boolean
  /** At the top right: it holds what belongs to all panes. */
  last: boolean
  /** How many panes there is room for. */
  shown: number
  /** Its place, in shares of the whole. */
  left: number
  top: number
  width: number
  height: number
}

/** One pane: its tabs, and what the one in front shows. */
export const PaneView = memo(function PaneView({ pane, viewport, room, active, told, corner, last, shown, left, top, width, height }: Props) {
  const factory = useFactory()
  const { bench } = factory
  const tab = activeTab(pane)
  const label = useId()
  const title = useTitle(tab)
  const renaming = useUi((state) => state.renaming === pane.id)
  const { root, full } = useStore(bench.store, () => bench.space())
  const ws = useStore(bench.store, (state) => state.ws)
  const single = viewport !== "wide"
  const phone = viewport === "phone"
  const all = panes(root)
  const share = (part: number) => `${part * 100}%`
  const style: CSSProperties = { left: share(left), top: share(top), width: share(width), height: share(height) }
  // Where there is one pane, what was in front before is a step away and not at the side. A page, a goal and a phone have
  // the way back at the top of the window for that, and a tab that stands in this row needs none.
  const step = single && !phone && room === "" ? bench.before() : null
  const before = step && !pane.tabs.some(({ uid }) => uid === step.uid) ? step : null
  const backTo = useTitle(before)
  const noMenu = useHidden("panes") && !phone

  // In a page and a goal one pane shows the tabs of all of them. The phone has only the parts of a goal here: from anything
  // else the way goes back. A page alone in its room is no tab at all.
  const flat = single && room !== ""
  const goal = goalIn(room)
  const strip = useMemo(() => (flat ? { ...pane, tabs: once(root).filter((each) => !phone || (goal !== null && typeOf(each.id)?.goal)) } : pane), [flat, pane, root, phone, goal])
  const bare = room !== "" && (phone ? !goal || !tab || !strip.tabs.some(({ uid }) => uid === tab.uid) : (flat || all.length === 1) && strip.tabs.length === 1 && splitTab(strip.tabs[0]!.id).kind === splitTab(room).kind)

  const items = () => {
    const context = contextOf(factory, { pane })
    // One pane has none beside it to arrange. What there is to do is about the tab.
    if (phone) return [...menuOf(["pane"], context, ["Tabs"]), ...menuOf(["tab"], context, ["Tabs"])]
    return [...menuOf(["pane"], context, ["Panes"]), ...menuOf(["pane"], context, ["Tabs"]).map((item, i) => (i ? item : { ...item, divided: true }))]
  }

  return (
    <div className="slot" style={style}>
    <section
      className="column pane"
      aria-labelledby={label}
      data-pane={pane.id}
      data-active={(active && told) || undefined}
      data-corner={corner || undefined}
      // Being somewhere is not going somewhere: it adds nothing to the way back.
      onPointerDownCapture={() => bench.quietly(() => bench.focus(pane.id))}
      onFocusCapture={() => bench.quietly(() => bench.focus(pane.id))}
    >
      {bare ? <h2 id={label} className="sr-only">{title}</h2> : <header className="column-header" data-tauri-drag-region="deep">
        {before ? (
          <button type="button" className="back-button" data-short={phone || undefined} aria-label={`Back to ${backTo}`} title={`Back to ${backTo}`} onClick={() => bench.quietly(() => bench.back())}>
            <Icon of={IconArrowLeft} />
            <span className="truncate">{backTo}</span>
          </button>
        ) : null}
        <h2 id={label} className={pane.name || renaming ? "pane-name" : "sr-only"}>
          {renaming ? (
            <NameField
              value={pane.name ?? ""}
              label="Name of the pane"
              onDone={(name) => {
                setRenaming(null)
                if (name !== null) bench.namePane(pane.id, name)
              }}
            />
          ) : (
            (pane.name ?? title)
          )}
        </h2>
        {phone && !flat ? <TabChoice pane={pane} all={all} /> : <Strip pane={strip} label={flat ? (goal ? "Parts of this goal" : "Parts of this page") : `Tabs of ${pane.name ?? title}`} ws={ws} still={flat} />}
        <div className="header-end">
          {last && shown < all.length && !full && !phone ? <PanesMenu all={all} shown={shown} /> : null}
          {full ? (
            <button type="button" className="icon-button" aria-label="Show all panes" title={["Show all panes", hint("pane.full")].filter(Boolean).join("  ")} onClick={() => perform(actionOf("pane.full"), contextOf(factory, { pane }))}>
              <Icon of={IconArrowsMinimize} />
            </button>
          ) : null}
          {noMenu || flat ? null : (
            <MenuButton label={phone ? "What to do with this tab" : "This pane"} placement="bottom-end" items={items}>
              <Icon of={IconDots} />
            </MenuButton>
          )}
        </div>
      </header>}
      <div className="column-body" id={`panel-${pane.id}`} tabIndex={-1} role={bare || (phone && !flat) ? undefined : "tabpanel"} aria-labelledby={bare || !tab || (phone && !flat) ? label : `tab-${tab.uid}`}>
        {tab ? <View tab={tab} pane={pane.id} active={active} /> : <NewTab pane={pane.id} note={pane.role === "result" ? "What you open from a list comes here." : undefined} />}
      </div>
    </section>
    </div>
  )
})
