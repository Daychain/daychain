// Live: what customers have now, whether it is well, what waits to go live, and the versions before. Beside it where it runs,
// what customers entered, and what the product wrote. A factory that cannot put anything live yet says so, and shows what is
// finished and how to take it along.

import { IconChevronDown } from "@tabler/icons-react"
import { useMemo, useState } from "react"
import { useCanSoon } from "../change/soon"
import { isThere, useAll } from "../connect/use"
import { useDoingSoon } from "../change/soon"
import { Pane } from "../goal/Pane"
import { Unread } from "../people/Unread"
import { usePick } from "../remember"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Empty } from "../ui/Empty"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { PageHead } from "../ui/Page"
import { LastHeard } from "../ui/Trouble"
import { Kept } from "./Kept"
import { NowLive } from "./NowLive"
import { PlaceSetup } from "./PlaceSetup"
import { useLiveFresh, useProduct } from "./read"
import { WhereItRuns } from "./WhereItRuns"
import { Without } from "./Without"
import { placeName, type LivePlace, type Release } from "./words"
import { Wrote } from "./Wrote"
import "../styles/settings.css"
import "../styles/start.css"
import "./styles/product.css"

const HOLDS = "Your product itself. This page only looks at it."

export function ProductTab({ project: given, tabId }: ScreenProps) {
  const { places, here, show } = useProduct(given)
  return (
    <Pane keep={tabId}>
      <PageHead
        title="Live"
        says="What your customers have now."
        act={
          places.length > 1 && here ? (
            <MenuButton label={`${here.project.name}. Choose another project`} title="Choose another project" className="button" placement="bottom-end" items={places.map(({ project }) => ({ id: project.id, label: project.name, checked: project.id === here.project.id, onSelect: () => show(project.id) }))}>
              <span className="truncate">{here.project.name}</span>
              <Icon of={IconChevronDown} size={12} />
            </MenuButton>
          ) : null
        }
      />
      {here ? <Product key={here.project.id} project={here.project.id} name={here.project.name} /> : <Empty title="There is no project yet">What your customers have stands here, as soon as your team works on something.</Empty>}
    </Pane>
  )
}

function Product({ project, name }: { project: string; name: string }) {
  const can = useCanSoon("releases.list", project)
  if (can === "unknown") return <Loading shape="result" what="What is live" />
  return isThere(can) ? <Known project={project} name={name} /> : <Without project={project} />
}

/** So that the parts of it need not look for themselves. */
export type Live = { project: string; name: string; places: readonly LivePlace[]; place: LivePlace | null; releases: readonly Release[]; live: Release | null }

function Known({ project, name }: { project: string; name: string }) {
  useLiveFresh(project)
  const places = useAll("places.list", { project }, project)
  const releases = useAll("releases.list", { project }, project)
  const [chosen, choose] = usePick(`live/place/${project}`, "")
  const all = places.list.data?.items ?? NO_PLACES
  // Customers come first, whatever it is called.
  const inOrder = useMemo(() => [...all].sort((a, b) => Number(a.kind === "trial") - Number(b.kind === "trial")), [all])
  const place = inOrder.find(({ id }) => id === chosen) ?? inOrder[0] ?? null
  const made = releases.list.data?.items ?? NO_RELEASES
  const why = releases.list.is === "failed" ? releases.list.why : places.list.is === "failed" ? places.list.why : null
  if (why) return <Unread title="What is live could not be asked" why={why} holds={HOLDS} />
  if (releases.list.is === "loading" || (isThere(places.can) && places.list.is === "loading")) return <Loading shape="result" what="What is live" />
  const live = made.find(({ id }) => id === place?.release) ?? (place ? null : (made.find(({ state }) => state === "live") ?? null))
  const old = releases.list.is === "old" ? releases.list.at : places.list.is === "old" ? places.list.at : null
  const now: Live = { project, name, places: inOrder, place, releases: made, live }
  return (
    <>
      {old === null ? null : <LastHeard at={old} />}
      {place || made.length ? <Parts of={now} onPlace={choose} /> : <Nothing project={project} />}
    </>
  )
}
const NO_PLACES: readonly LivePlace[] = []
const NO_RELEASES: readonly Release[] = []

const PARTS = ["now", "place", "data", "log"] as const
type Part = (typeof PARTS)[number]
const isPart = (value: unknown): value is Part => PARTS.includes(value as Part)

function Parts({ of, onPlace }: { of: Live; onPlace: (place: string) => void }) {
  const { project, place, places } = of
  const [chosen, choose] = usePick<Part>("live/part", "now", isPart)
  const copies = isThere(useCanSoon("copies.list", project))
  const logs = isThere(useCanSoon("places.logs", project))
  const has: Record<Part, boolean> = { now: true, place: !!place, data: !!place && copies, log: !!place && logs }
  const part = has[chosen] ? chosen : "now"
  return (
    <>
      {place ? (
        <div className="product-tools">
          <div className="product-parts">
            <Segments label="What to look at" of={[{ id: "now", name: "Now" }, { id: "place", name: "Where it runs" }, ...(has.data ? [{ id: "data" as const, name: "Its data" }] : []), ...(has.log ? [{ id: "log" as const, name: "What it wrote" }] : [])]} value={part} onChoose={choose} />
          </div>
          {places.length > 1 ? (
            <MenuButton label={`${placeName(place)}. Choose another place`} title="Choose another place" className="button" placement="bottom-end" items={places.map((each) => ({ id: each.id, label: placeName(each), checked: each === place, onSelect: () => onPlace(each.id) }))}>
              <span className="truncate">{placeName(place)}</span>
              <Icon of={IconChevronDown} size={12} />
            </MenuButton>
          ) : null}
        </div>
      ) : null}
      {part === "place" ? <WhereItRuns key={place!.id} of={of} place={place!} /> : part === "data" ? <Kept key={place!.id} project={project} place={place!} /> : part === "log" ? <Wrote key={place!.id} project={project} place={place!} /> : <NowLive of={of} onWhere={() => choose("place")} />}
    </>
  )
}

/** Nothing went to customers yet, and there is no place for it. */
function Nothing({ project }: { project: string }) {
  const create = useDoingSoon("places.create", project)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Empty
        title="Nothing is live yet"
        act={
          create.drawn ? (
            <Button kind="main" off={create.off} onPress={() => setOpen(true)}>
              Choose where it runs…
            </Button>
          ) : null
        }
      >
        The first time a goal is proven, you decide here when your customers get it.{create.drawn ? " You can already choose where your product will run." : ""}
      </Empty>
      <PlaceSetup project={project} taken={[]} open={open} onClose={() => setOpen(false)} />
    </>
  )
}
