import { IconFlag, IconListCheck, IconPlus } from "@tabler/icons-react"
import { useMemo } from "react"
import { ACTIONS, can, contextOf, perform, thingMark } from "../actions"
import { usePictures } from "../goals"
import { factories, useApp, useFactory, useMay } from "../here"
import type { Factory } from "../factory"
import { goFactory, goGoal, goPage } from "../rooms"
import { useStore } from "../store"
import { goalRoom, pageTypes, typeOf } from "../tabs"
import { Button } from "../ui/Button"
import { FactoryTile } from "../ui/Faces"
import { Icon, type TablerIcon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { Page, PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { sayProven, saysOfGoal } from "../work/entries"
import { NoGoals, Troubles } from "../work/Places"
import { markFor, newGoal, useColumnGoals } from "./ColumnGoals"
import { personItems } from "./PersonMenu"
import { seatOf, useStateIn } from "./seat"
import "../styles/work.css"

const MOST = 30

/** The goals of the factory you see, on a page of their own. */
export function PhoneGoals() {
  const factory = useFactory()
  const all = useStore(factories, (list) => list)
  const may = useMay("member")
  const { shown, settled, failed } = useColumnGoals()
  const first = useMemo(() => shown.slice(0, MOST), [shown])
  const works = usePictures(first)
  return (
    <Page>
      <PageHead title="Goals" act={may ? <Button icon={IconPlus} onPress={newGoal}>New</Button> : null} />
      <Troubles what="goals" failed={failed} alone={!works.length} />
      {works.length ? (
        <RowList label="Goals">
          {works.map((work) => (
            <Row
              key={`${work.project.id}/${work.goal.id}`}
              lead={markFor(work, false)}
              title={work.goal.title}
              says={saysOfGoal(work)}
              end={sayProven(work) || undefined}
              thing={thingMark(work.project.id, goalRoom(work.goal.id))}
              onOpen={() => goGoal(factory, work.project.id, work.goal.id)}
            />
          ))}
        </RowList>
      ) : failed.length ? null : settled ? (
        <NoGoals />
      ) : (
        <Loading shape="list" what="The goals" />
      )}
      {typeOf("work") ? (
        <RowList label="More goals">
          <Row lead={<Icon of={IconListCheck} />} title="All work" says="Every goal and every task, of every factory" onOpen={() => goPage(factory, "work")} />
        </RowList>
      ) : null}
      {all.length > 1 ? (
        <Section title="Other factories">
          <RowList label="Other factories">
            {all.filter((each) => each !== factory).map((each) => (
              <Other key={each.id} of={each} />
            ))}
          </RowList>
        </Section>
      ) : null}
    </Page>
  )
}

function Other({ of }: { of: Factory }) {
  const { name } = seatOf(of)
  return <Row lead={<FactoryTile name={name} />} title={name} says={useStateIn(of)} onOpen={() => goFactory(of)} />
}

type More = { id: string; icon: TablerIcon; name: string; run: () => void }

/** What people come for most stands first. A page that is not named here comes after these, and the list of all operations last. */
const ORDER = ["work", "colleagues", "foryou", "people", "projects", "factories", "trouble", "setting"]
/** Home, Messages and Live have their place at the bottom, and a new project begins on the page of the projects. */
const ELSEWHERE = ["home", "messages", "live", "start"]
const NAMES: Record<string, string> = { work: "All work", foryou: "What I said and answered" }
const placeIn = (kind: string): number => (kind === "every" ? ORDER.length + 1 : ORDER.includes(kind) ? ORDER.indexOf(kind) : ORDER.length)
/** What needs a keyboard, a second window or another phone. */
const NOT_HERE = ["go.foryou", "app.keys", "people.phone", "go.help", "report", "window.new"]

/** Everything that has no place of its own at the bottom of a phone. */
export function PhoneMore() {
  const factory = useFactory()
  const state = useApp((each) => each)
  const context = contextOf(factory)
  const report = ACTIONS.find(({ id }) => id === "report")
  const pages = pageTypes()
    .filter(({ kind, page }) => !page!.phone && !ELSEWHERE.includes(kind))
    .sort((a, b) => placeIn(a.kind) - placeIn(b.kind))
    .map(({ kind, title, page }): More => ({ id: kind, icon: page!.Icon, name: NAMES[kind] ?? title({ workstream: "", arg: "", state }), run: () => goPage(factory, kind) }))
  return (
    <Page>
      <PageHead title="More" />
      <RowList label="More">
        {pages.map(({ id, icon, name, run }) => (
          <Row key={id} lead={<Icon of={icon} />} title={name} onOpen={run} />
        ))}
        {report && can(report, context) ? <Row lead={<Icon of={IconFlag} />} title={report.name} onOpen={() => void perform(report)} /> : null}
        {personItems().filter(({ id }) => !NOT_HERE.includes(id)).map(({ id, label, lead, onSelect }) => (
          <Row key={id} lead={lead} title={label} onOpen={onSelect} />
        ))}
      </RowList>
    </Page>
  )
}
