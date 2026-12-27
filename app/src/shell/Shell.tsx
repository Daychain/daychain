import { lazy, Suspense, useEffect, useState, type ComponentType, type CSSProperties } from "react"
import { Workbench } from "../bench/Workbench"
import { Palette } from "../find/Palette"
import { enterPane } from "../focus"
import { useFactory } from "../here"
import { allOver } from "../slots"
import { soon } from "../soon"
import { useStore } from "../store"
import { goalIn, homeRoom, typeOf } from "../tabs"
import { current, RAIL, setRailWidth, useUi, useViewport } from "../ui"
import { ErrorBoundary } from "../ui/ErrorBoundary"
import { useCounting } from "../waiting"
import { Column, SmallColumn } from "./Column"
import { FactoryMenu } from "./FactoryMenu"
import { GoalHead } from "./GoalHead"
import { PhoneBar, PhoneHead } from "./Phone"
import { Pointing } from "./Pointing"
import { Resizer } from "./Resizer"
import { listen } from "./shortcuts"
import { TopBar } from "./TopBar"
import { WindowTrouble } from "./WindowTrouble"

const Arrangements = lazy(() => import("../bench/Arrangements").then((all) => ({ default: all.Arrangements })))
const KeysSheet = lazy(() => import("./Keys").then((all) => ({ default: all.KeysSheet })))

/** Most starts are signed in already, and need nothing of it. */
export const SignIn = soon(() => import("../start/SignedOut").then((all) => all.SignedOut), null)

/** A sheet is fetched when it is opened for the first time, so that no start waits for it. */
function Late({ open, View }: { open: boolean; View: ComponentType }) {
  const [was, setWas] = useState(open)
  if (open && !was) setWas(true)
  return <Suspense>{was ? <View /> : null}</Suspense>
}

function Sheets() {
  const arranging = useUi((state) => state.arranging)
  const keys = useUi((state) => state.keys)
  return (
    <>
      <Late open={arranging} View={Arrangements} />
      <Late open={keys} View={KeysSheet} />
    </>
  )
}

/** The strip above the columns. Without it the outermost pixels of the window could not be grabbed. */
export function WindowEdge() {
  return <div className="window-edge" data-tauri-drag-region />
}

/** What an action did, when it left nothing to see: shown for a moment, and read out. */
function Said() {
  const said = useUi((state) => state.said)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!said.text) return
    setOn(true)
    const timer = setTimeout(() => setOn(false), 2200)
    return () => clearTimeout(timer)
  }, [said])
  return (
    <p className="said" role="status" data-on={(on && said.seen) || undefined}>
      {on ? said.text : ""}
    </p>
  )
}

/** Counts what waits, once for the whole app. It draws nothing. */
function Counting() {
  useCounting()
  return null
}

/** One record that cannot be drawn costs the column and not the window. The other factories stay in reach. */
const SafeColumn = ({ small }: { small: boolean }) => (
  <ErrorBoundary name="The column" instead={<FactoryMenu small={small} />}>
    {small ? <SmallColumn /> : <Column />}
  </ErrorBoundary>
)

/** The first stop of the Tab key: past the column and the top bar, into what you came for. */
const Skip = () => (
  <button type="button" className="skip" onClick={() => enterPane(current().bench.space().active)}>
    Go to the content
  </button>
)

/** The column, the top bar and the panes, and what of them there is on a narrow window and on a phone. */
export function Shell() {
  const viewport = useViewport()
  const railWidth = useUi((state) => state.railWidth)
  const railOpen = useUi((state) => state.railOpen)
  const shell = useUi((state) => state.shell)
  const { login, bench } = useFactory()
  const signedIn = useStore(login, (state) => !!state.token)
  const { ws, room } = useStore(bench.store, (state) => state)
  const goal = goalIn(room)
  const phone = viewport === "phone"

  useEffect(() => listen(), [])
  // The pages of a phone are the column of a window.
  useEffect(() => {
    if (!phone && typeOf(room)?.page?.phone) bench.quietly(() => bench.go(room === "goals" && typeOf("work") ? "work" : homeRoom()))
  }, [phone, room, bench])

  const over = (
    <>
      <ErrorBoundary name="The number of what waits">
        <Counting />
      </ErrorBoundary>
      <ErrorBoundary name="The search box">
        <Palette />
      </ErrorBoundary>
      <ErrorBoundary name="A window">
        <Sheets />
      </ErrorBoundary>
      <ErrorBoundary name="The menu of the pointer">
        <Pointing />
      </ErrorBoundary>
      {allOver().map((View, i) => (
        <ErrorBoundary key={i} name="A question of the factory">
          <View />
        </ErrorBoundary>
      ))}
      <Said />
    </>
  )
  const middle = signedIn ? <Workbench /> : <SignIn />
  const trouble = (
    <ErrorBoundary name="The line about trouble">
      <WindowTrouble />
    </ErrorBoundary>
  )

  if (phone) {
    return (
      <div className="shell shell-phone" data-shell={shell || undefined}>
        {shell ? <WindowEdge /> : null}
        {signedIn ? <PhoneHead /> : null}
        {trouble}
        {middle}
        {signedIn ? <PhoneBar /> : null}
        {over}
      </div>
    )
  }
  const small = viewport === "narrow"
  return (
    <div className="shell" style={{ "--rail-w": `${railWidth / 16}rem` } as CSSProperties} data-shell={shell || undefined}>
      {shell ? <WindowEdge /> : null}
      <Skip />
      {small || railOpen ? <SafeColumn small={small} /> : null}
      {!small && railOpen ? (
        <Resizer
          label="Width of the column"
          value={railWidth}
          min={RAIL.min}
          max={RAIL.max}
          onDrag={(x) => setRailWidth((x * 16) / parseFloat(getComputedStyle(document.documentElement).fontSize))}
          onNudge={(by) => setRailWidth(railWidth + by)}
          onReset={() => setRailWidth(RAIL.initial)}
        />
      ) : null}
      <div className="stage">
        <TopBar />
        {trouble}
        {signedIn && goal && ws ? (
          <ErrorBoundary name="The head of the goal">
            <GoalHead project={ws} goal={goal} />
          </ErrorBoundary>
        ) : null}
        {middle}
      </div>
      {over}
    </div>
  )
}
