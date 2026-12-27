import { IconBuildingFactory2, IconPlus, IconSelector } from "@tabler/icons-react"
import { actionOf, perform } from "../actions"
import { factories, useApp, useFactory } from "../here"
import { goFactory, goPage } from "../rooms"
import { STATES, stateOfWorkstream } from "../states"
import { useStore } from "../store"
import { goalIn, typeOf } from "../tabs"
import { FactoryTile } from "../ui/Faces"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { SymbolTile } from "../ui/Tiles"
import { seatOf, stateIn, useSeat } from "./seat"

/** The pages about the factory itself, as far as they are there. Everything else is found with the box. */
const OF_IT = ["factory", "projects", "colleagues", "people", "trouble"]

/** The factory you see, with the way to the others and to what it works on. */
export function FactoryMenu({ small = false }: { small?: boolean }) {
  const factory = useFactory()
  const all = useStore(factories, (list) => list)
  const { name, where } = useSeat()
  const projects = useApp((state) => state.workstreams)
  const { ws, room } = useStore(factory.bench.store, (state) => state)

  // Asked when the menu opens: how the others are changes while nobody looks.
  const items = (): MenuItem[] => [
    ...all.map((each, i): MenuItem => ({ id: `factory-${each.id}`, label: seatOf(each).name, says: stateIn(each), lead: <FactoryTile name={seatOf(each).name} />, checked: each === factory, ...(i ? {} : { heading: "Your factories" }), onSelect: () => each !== factory && goFactory(each) })),
    // A project opens in a room of its own: its talks, with its tasks and changes beside them where there is room.
    ...projects.map((each, i): MenuItem => ({
      id: `project-${each.id}`,
      label: each.name,
      says: STATES[stateOfWorkstream(each)].word,
      lead: <SymbolTile name={each.name} />,
      ...(i ? {} : { heading: `Projects of ${name}`, divided: true }),
      ...(room === "" && ws === each.id ? { checked: true } : {}),
      onSelect: () => factory.bench.enter(each.id),
    })),
    ...OF_IT.flatMap((kind) => typeOf(kind) ?? []).map(({ kind, title, page }, i): MenuItem => ({ id: `page-${kind}`, label: title({ workstream: "", arg: "", state: factory.app.get() }), lead: <Icon of={page!.Icon} />, divided: i === 0, onSelect: () => goPage(factory, kind) })),
    { id: "factories", label: "All factories", lead: <Icon of={IconBuildingFactory2} />, divided: true, onSelect: () => goPage(factory, "factories") },
    { id: "factory.add", label: "Add a factory", lead: <Icon of={IconPlus} />, onSelect: () => perform(actionOf("factory.add")) },
  ]
  /** In a goal or in a project it helps to know which one it belongs to. A page is about all of them. */
  const project = projects.length > 1 && (room === "" || goalIn(room) !== null) ? projects.find(({ id }) => id === ws)?.name : undefined
  return (
    <MenuButton label={`Factory: ${name}. Choose another`} title={small ? name : `${name}. Choose another factory`} className="rail-factory" placement="bottom-start" items={items}>
      <FactoryTile name={name} />
      {small ? null : (
        <>
          <span className="rail-factory-words">
            <b>{name}</b>
            <span>{project ?? where}</span>
          </span>
          <Icon of={IconSelector} size={14} />
        </>
      )}
    </MenuButton>
  )
}
