import { IconFlag, IconListCheck, IconMessageCircle, IconPlus, IconSettings, IconTarget } from "@tabler/icons-react"
import { useState } from "react"
import { ACTIONS, actionOf, contextOf, perform } from "../actions"
import { useApp, useFactory } from "../here"
import { goGoal, goPage } from "../rooms"
import { useStore } from "../store"
import { goalIn, homeRoom, pageTypes, typeOf, type TabType } from "../tabs"
import { useUi } from "../ui"
import { BrandMark } from "../ui/BrandMark"
import { IconButton } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { rowKeys } from "../ui/Rows"
import { Sheet } from "../ui/Sheet"
import { Count } from "../ui/Tag"
import { slotOf } from "../slots"
import { sayWaits, useWaiting } from "../waiting"
import { ColumnGoals, markFor, newGoal, useColumnGoals, useInGoal } from "./ColumnGoals"
import { ColumnMessages } from "./ColumnMessages"
import { FactoryMenu } from "./FactoryMenu"
import { Line } from "./Line"
import { PersonMenu } from "./PersonMenu"
import { useSeat } from "./seat"

const inColumn = (): TabType[] =>
  pageTypes()
    .filter(({ page }) => page!.column !== undefined)
    .sort((a, b) => a.page!.column! - b.page!.column!)

/** The pages of the factory: Home with the number of what waits for you, Work, and what else has a line here. */
function Pages({ small }: { small?: boolean }) {
  const factory = useFactory()
  const state = useApp((all) => all)
  const room = useStore(factory.bench.store, (all) => all.room)
  const waiting = useWaiting()
  return (
    <div role="list" className="rail-pages">
      {inColumn().map(({ kind, title, page }) => {
        const name = title({ workstream: "", arg: "", state })
        const End = page!.End
        // As long as there is no Home, the number stands at whatever is first.
        const says = kind === homeRoom() ? sayWaits(waiting ?? 0) : ""
        const end = kind === homeRoom() ? <Count of={waiting ?? 0} says={says} /> : End ? <End /> : null
        return (
          <div role="listitem" key={kind}>
            <Line small={small} name={name} icon={page!.Icon} end={end} says={says} current={room === kind} onGo={() => goPage(factory, kind)} />
          </div>
        )
      })}
    </div>
  )
}

/** Only where a screen says how a problem is reported. */
function Report() {
  const action = ACTIONS.find(({ id }) => id === "report")
  return action ? <IconButton icon={IconFlag} label="Report a problem" action="report" onPress={() => perform(action, contextOf())} /> : null
}
const Settings = () => <IconButton icon={IconSettings} label="Settings" action="app.settings" onPress={() => void perform(actionOf("app.settings"))} />

/** The left column: where you go from. It sits on the canvas, without a card. */
export function Column() {
  const shell = useUi((state) => state.shell)
  const signedIn = useStore(useFactory().login, (login) => !!login.token)
  return (
    <nav className="rail on-canvas" aria-label="Main" data-part="column" onKeyDown={rowKeys}>
      {shell ? (
        <div className="rail-window" data-tauri-drag-region="deep">
          <BrandMark size={16} />
          <span className="rail-brand">Daychain</span>
        </div>
      ) : null}
      <FactoryMenu />
      {signedIn ? (
        <div className="rail-scroll">
          <Pages />
          <ColumnGoals />
          <ColumnMessages />
        </div>
      ) : (
        <div className="rail-scroll" />
      )}
      <div className="rail-foot">
        <PersonMenu />
        <Report />
        <Settings />
      </div>
    </nav>
  )
}

/** The same as a row of signs, where the window has no room for names. */
export function SmallColumn() {
  const factory = useFactory()
  const shell = useUi((state) => state.shell)
  const signedIn = useStore(factory.login, (login) => !!login.token)
  const room = useStore(factory.bench.store, (state) => state.room)
  const { shown } = useColumnGoals()
  const isIn = useInGoal()
  const { name } = useSeat()
  const [talking, setTalking] = useState(false)
  const Lines = slotOf("messages")

  const goals = (): MenuItem[] => [
    ...shown.slice(0, 12).map((work, i): MenuItem => ({ id: `${work.project.id}/${work.goal.id}`, label: work.goal.title, lead: markFor(work), checked: isIn(work), ...(i ? {} : { heading: `Goals of ${name}` }), onSelect: () => goGoal(factory, work.project.id, work.goal.id) })),
    ...(typeOf("work") ? [{ id: "work", label: "All work", lead: <Icon of={IconListCheck} />, divided: shown.length > 0, onSelect: () => goPage(factory, "work") }] : []),
    ...(factory.may("member") ? [{ id: "new", label: "New goal", lead: <Icon of={IconPlus} />, onSelect: newGoal }] : []),
  ]
  return (
    <nav className="rail rail-small on-canvas" aria-label="Main" data-part="column" data-shell={shell || undefined} onKeyDown={rowKeys}>
      <FactoryMenu small />
      {signedIn ? (
        <>
          <Pages small />
          <hr />
          <span data-current={goalIn(room) !== null || undefined} className="rail-sign">
            <MenuButton label="Goals" className="rail-row" items={goals}>
              <Icon of={IconTarget} size={18} />
            </MenuButton>
          </span>
          <Line small name="Messages" icon={IconMessageCircle} onGo={() => setTalking(true)} />
        </>
      ) : null}
      <span className="rail-space" />
      <Report />
      <Settings />
      <Sheet open={talking} onClose={() => setTalking(false)} side="left" label="Messages">
        <div className="rail rail-over" onClick={() => setTalking(false)}>
          <h2 className="rail-title">Messages</h2>
          {Lines ? <Lines /> : null}
        </div>
      </Sheet>
    </nav>
  )
}
