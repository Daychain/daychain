import { useEffect, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react"
import { actionOf, perform } from "../actions"
import { useApp, useFactory, useLoad, useMay } from "../here"
import { scaleOf, lookStore } from "../look"
import { useStore } from "../store"
import { goalIn } from "../tabs"
import { useLead } from "../waiting"
import { useUi, useWindowSize, viewport as viewportOf } from "../ui"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Page } from "../ui/Page"
import { ErrorLine, SkeletonRows } from "../ui/Rows"
import { DragLayer } from "./drag"
import { PaneView } from "./PaneView"
import { activeTab, findPane, fitting, panes, rects, type Node, type Rect } from "./tree"

/** The least a pane needs to be of use, in rem: less than this and its place goes to the others. */
export const LEAST = { w: 21, h: 12 }

type Line = { split: string; at: number; way: "row" | "column"; x: number; y: number; size: number; from: number; room: number; share: number }

/** The lines between panes, each with the room of its split, all in shares of the whole. */
export function linesOf(node: Node, at: Rect = { x: 0, y: 0, w: 1, h: 1 }): Line[] {
  if (node.type === "pane") return []
  const lines: Line[] = []
  let gone = 0
  node.parts.forEach((part, i) => {
    const size = node.sizes[i]!
    const row = node.way === "row"
    const rect = row ? { x: at.x + gone * at.w, y: at.y, w: size * at.w, h: at.h } : { x: at.x, y: at.y + gone * at.h, w: at.w, h: size * at.h }
    lines.push(...linesOf(part, rect))
    gone += size
    if (i < node.parts.length - 1)
      lines.push(
        row
          ? { split: node.id, at: i, way: "row", x: at.x + gone * at.w, y: at.y, size: at.h, from: at.x, room: at.w, share: gone }
          : { split: node.id, at: i, way: "column", x: at.x, y: at.y + gone * at.h, size: at.w, from: at.y, room: at.h, share: gone },
      )
  })
  return lines
}

const findSplit = (node: Node, id: string): Extract<Node, { type: "split" }> | null => {
  if (node.type === "pane") return null
  if (node.id === id) return node
  for (const part of node.parts) {
    const found = findSplit(part, id)
    if (found) return found
  }
  return null
}

/**
 * The line of the whole arrangement that a line on the screen stands for. A pane without room is not on the screen, and
 * the shares that are kept count it.
 */
function lineIn(root: Node, seen: Node, line: Line): { at: number; scale: number } | null {
  const whole = findSplit(root, line.split)
  const part = findSplit(seen, line.split)?.parts[line.at]
  if (!whole || !part) return null
  const [first] = panes(part)
  const at = whole.parts.findIndex((each) => panes(each).some((pane) => pane.id === first?.id))
  const shown = findSplit(seen, line.split)!.parts.length
  const from = Math.max(0, at - line.at)
  return at < 0 ? null : { at, scale: whole.sizes.slice(from, from + shown).reduce((a, b) => a + b, 0) }
}

function Divider({ line, seen, box }: { line: Line; seen: Node; box: { width: number; height: number } }) {
  const { bench } = useFactory()
  const before = useRef<Node | null>(null)
  const giveUp = useRef<(() => void) | null>(null)
  const row = line.way === "row"
  const size = (row ? box.width : box.height) * line.room
  const least = Math.min(0.5, 80 / Math.max(1, size))

  const moveBy = (share: number) => {
    const real = lineIn(bench.space().root, seen, line)
    if (real) bench.drag(line.split, real.at, share * real.scale, least * real.scale)
  }
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    before.current = bench.space().root
    document.documentElement.dataset.resizing = row ? "row" : "column"
    const { currentTarget, pointerId } = event
    const key = (press: globalThis.KeyboardEvent) => {
      if (press.key !== "Escape" || !before.current) return
      press.preventDefault()
      press.stopPropagation()
      bench.undrag(before.current)
      before.current = null
      currentTarget.releasePointerCapture(pointerId)
      done()
    }
    window.addEventListener("keydown", key, true)
    giveUp.current = () => window.removeEventListener("keydown", key, true)
  }
  const done = () => {
    giveUp.current?.()
    giveUp.current = null
    delete document.documentElement.dataset.resizing
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!before.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const whole = event.currentTarget.parentElement!.getBoundingClientRect()
    const at = row ? (event.clientX - whole.left) / whole.width : (event.clientY - whole.top) / whole.height
    moveBy((at - line.from) / line.room - line.share)
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    done()
    if (before.current) bench.dragged(before.current)
    before.current = null
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = event.shiftKey ? 0.1 : 0.02
    if (event.key === (row ? "ArrowLeft" : "ArrowUp")) moveBy(-by)
    else if (event.key === (row ? "ArrowRight" : "ArrowDown")) moveBy(by)
    else if (event.key === "Enter") bench.even()
    else return
    event.preventDefault()
  }
  return (
    <div
      className="divider"
      data-way={line.way}
      role="separator"
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label={row ? "The line between two panes beside each other" : "The line between two panes above each other"}
      aria-valuenow={Math.round(line.share * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      style={row ? { left: `${line.x * 100}%`, top: `${line.y * 100}%`, height: `${line.size * 100}%` } : { left: `${line.x * 100}%`, top: `${line.y * 100}%`, width: `${line.size * 100}%` }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => bench.even()}
      onKeyDown={key}
    />
  )
}

/** A factory that has nothing to work on yet: what to do now, and not an empty list. */
function NoProject() {
  const owner = useMay("owner")
  return (
    <Page>
      <Empty title="This factory has no project yet" act={owner === false ? undefined : <Button kind="main" onPress={() => perform(actionOf("project.add"))}>Add a project</Button>}>
        {owner === false ? "An owner of the factory adds the first one. It shows up here by itself." : "A project is what the team works on: a website, an app, a program. Take a folder that you have, or begin with nothing."}
      </Empty>
    </Page>
  )
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

/**
 * The panes. They are drawn side by side in one flat list, each at its place, and not one inside another: a pane that
 * gets a neighbour or moves stays the same element, with its scroll position, its focus and its open menu.
 */
export function Workbench() {
  const { bench, loadWorkstream, tryAgain } = useFactory()
  const { width, height } = useWindowSize()
  const text = useStore(lookStore, (look) => look.text)
  const railWidth = useUi((state) => (state.railOpen ? state.railWidth : 0))
  const { ws, room } = useStore(bench.store, (state) => state)
  const space = useStore(bench.store, () => bench.space())
  const load = useLoad("workstreams")
  const any = useApp((state) => state.workstreams.length > 0)
  const viewport = viewportOf(width, scaleOf(text), height)
  const rem = 16 * scaleOf(text)
  // The room of the panes: beside the column, and below the top bar and the head of a goal.
  const box = { width: width - (railWidth * rem) / 16 - rem / 2, height: height - rem * (goalIn(room) === null ? 3.25 : 6) }
  const lead = useLead()
  // Before it is drawn, so that nobody sees panes that belong to another width.
  useLayoutEffect(() => bench.fit(width / rem, lead), [bench, width, rem, room, ws, lead])

  const seen = useMemo<Node>(() => {
    const one = findPane(space.root, space.active) ?? panes(space.root)[0]!
    if (viewport !== "wide" || space.full) return one
    return fitting(space.root, space.active, box.width, box.height, { w: LEAST.w * rem, h: LEAST.h * rem })
  }, [space.root, space.active, space.full, viewport, box.width, box.height, rem])
  const shown = panes(seen)
  const places = useMemo(() => rects(seen), [seen])
  const lines = useMemo(() => linesOf(seen), [seen])

  // What the panes show has to be loaded, also of another workstream than the one that is chosen.
  const wanted = [...new Set([ws, ...shown.map((pane) => activeTab(pane)?.ws ?? null)])].filter(Boolean).sort().join("\n")
  useEffect(() => {
    if (!wanted) return
    const stops = wanted.split("\n").map(loadWorkstream)
    return () => stops.forEach((stop) => stop())
  }, [wanted, loadWorkstream])

  // An element that changes its place among the others loses how far it was scrolled. Each view puts that back.
  const order = shown.map((pane) => pane.id).join(" ")
  useLayoutEffect(() => void window.dispatchEvent(new Event("daychain:moved")), [order])

  // A page of the whole factory asks for no project. The rest has nothing to show before there is one.
  if (room === "" ? !ws || !any : goalIn(room) !== null && !ws)
    return (
      <main className="bench" aria-label="Workbench">
        <section className="column pane pane-alone" data-corner="">
          <header className="column-header" data-tauri-drag-region="deep" />
          {load && typeof load === "object" ? (
            <ErrorLine message={load.error} onRetry={tryAgain} />
          ) : load === "ready" && !any ? (
            <NoProject />
          ) : (
            <SkeletonRows count={4} height={44} />
          )}
        </section>
      </main>
    )

  return (
    <main id="content" className="bench" aria-label="Workbench" data-panes={shown.length}>
      {shown.map((pane) => {
        const at = places.get(pane.id)!
        const top = near(at.y, 0)
        return (
          <PaneView
            key={pane.id}
            pane={pane}
            viewport={viewport}
            room={room}
            active={pane.id === space.active}
            told={shown.length > 1}
            corner={top && near(at.x, 0)}
            last={top && near(at.x + at.w, 1)}
            shown={shown.length}
            left={at.x}
            top={at.y}
            width={at.w}
            height={at.h}
          />
        )
      })}
      {lines.map((line) => (
        <Divider key={`${line.split}/${line.at}`} line={line} seen={seen} box={box} />
      ))}
      <DragLayer />
    </main>
  )
}
