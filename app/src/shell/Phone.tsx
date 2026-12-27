import { IconArrowLeft, IconDots, IconMessageCircle, IconSearch, IconTarget } from "@tabler/icons-react"
import { useTitle } from "../bench/Strip"
import { activeTab } from "../bench/tree"
import { useApp, useFactory } from "../here"
import { goGoal, goPage } from "../rooms"
import { useStore } from "../store"
import { goalIn, homeRoom, splitTab, typeOf } from "../tabs"
import { goBack, setPalette, way } from "../ui"
import { IconButton } from "../ui/Button"
import { Icon, type TablerIcon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { Count } from "../ui/Tag"
import { sayWaits, useWaiting } from "../waiting"
import { FactoryMenu } from "./FactoryMenu"
import { goalMenu, useGoalTitle } from "./GoalHead"
import { useSeat } from "./seat"

/** Where you are: in which room, and whether something else than the room itself is in front of you. */
function useWhere() {
  const { bench } = useFactory()
  const { ws, room } = useStore(bench.store, (state) => state)
  const tab = useStore(bench.store, () => activeTab(bench.activePane()))
  const goal = goalIn(room)
  const type = tab ? typeOf(tab.id) : null
  // Of a goal its five parts are the room, and of a page the page itself. Before there were goals everything stood beside each other.
  const over = room !== "" && !(goal ? type?.goal && splitTab(tab!.id).arg === goal : tab?.id === room)
  return { ws, room, goal, tab, over }
}

const PLACES: { kind: string; name: string; icon?: TablerIcon }[] = [{ kind: "home", name: "Home" }, { kind: "goals", name: "Goals", icon: IconTarget }, { kind: "messages", name: "Messages", icon: IconMessageCircle }, { kind: "live", name: "Live" }, { kind: "more", name: "More", icon: IconDots }]
/** The place at the bottom that a room belongs to. */
const placeOf = (room: string): string => (goalIn(room) || room === "work" ? "goals" : room === "" ? "messages" : room === "foryou" ? "home" : PLACES.some(({ kind }) => kind === room) ? room : "more")

/** What you look at, and the way back from it. */
export function PhoneHead() {
  const factory = useFactory()
  const { name } = useSeat()
  const { back } = useStore(way, (state) => state)
  const projects = useApp((state) => state.workstreams)
  const { ws, room, goal, tab, over } = useWhere()
  const title = useGoalTitle(ws, goal)
  const shown = useTitle(tab)
  const root = !over && PLACES.some(({ kind }) => kind === room)
  const project = projects.find(({ id }) => id === ws)?.name ?? name
  const says = over ? shown : goal ? title : room === "" ? project : name

  const go = () => {
    if (back) return goBack()
    if (over) return goal && ws ? goGoal(factory, ws, goal) : goPage(factory, room)
    goPage(factory, goal ? "goals" : room === "" ? "messages" : homeRoom())
  }
  return (
    <header className="phone-head" data-part="top" data-tauri-drag-region="deep">
      {root ? <FactoryMenu small /> : <IconButton icon={IconArrowLeft} label="Back" onPress={go} />}
      <h1>{says}</h1>
      <IconButton icon={IconSearch} label="Find or do anything" onPress={() => setPalette(true)} />
      {goal && ws && !over ? (
        <MenuButton label="What you can do with this goal" placement="bottom-end" items={goalMenu(factory, ws, goal)}>
          <Icon of={IconDots} />
        </MenuButton>
      ) : null}
    </header>
  )
}

/** The five places within reach of a thumb. */
export function PhoneBar() {
  const factory = useFactory()
  const room = useStore(factory.bench.store, (state) => state.room)
  const waiting = useWaiting()
  const here = placeOf(room)
  return (
    <nav className="phone-bar" aria-label="Main" data-part="column">
      {PLACES.map(({ kind, name, icon }) => {
        const type = typeOf(kind)
        if (!type?.page) return null
        return (
          <button key={kind} type="button" className="phone-tab" aria-current={here === kind ? "page" : undefined} onClick={() => goPage(factory, kind)}>
            <Icon of={icon ?? type.page.Icon} size={20} />
            <span>{name}</span>
            {kind === homeRoom() ? <Count of={waiting ?? 0} says={sayWaits(waiting ?? 0)} /> : null}
          </button>
        )
      })}
    </nav>
  )
}
