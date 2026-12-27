// All projects in all factories: open one, see how it is, put it away and bring it back.

import { useMemo, useState } from "react"
import { callsOf, useCan, useEach, type Got, type Output } from "../calls"
import { nameIn } from "../ask/name"
import type { Factory } from "../factory"
import { FactoryContext } from "../here"
import { useFactories } from "../home/places"
import { useTabScroll } from "../remember"
import { goStart } from "../start/begun"
import type { ScreenProps } from "../tabs"
import { showFactory } from "../ui"
import { Button } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Fold } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { Page, PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateWord } from "../ui/StateMark"
import { SymbolTile } from "../ui/Tiles"
import { TroubleCard } from "../ui/Trouble"
import { OneProject } from "./OneProject"
import { howIs, isAway, type Project } from "./project"
import { troubleOf } from "../start/trouble"
import "../styles/start.css"
import "../styles/factories.css"

const ALL = { archived: true, limit: 200 } as const
type Of = { factory: Factory; got: Got<Output<"projects.list">> }

export function Projects({ tabId }: ScreenProps) {
  const { here: all, out } = useFactories()
  const got = useEach(all, "projects.list", ALL)
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const [open, setOpen] = useState<{ factory: Factory; id: string } | null>(null)
  const one = useMemo(() => {
    const of = got.find(({ factory }) => factory === open?.factory)
    const project = of?.got.data?.items.find(({ id }) => id === open?.id)
    return of && project ? { factory: of.factory, project } : null
  }, [got, open])
  return (
    <div className="factories" ref={scroll} tabIndex={-1}>
      <Page>
        <PageHead title="Projects" says="What your factories work on: a website, an app, a program." act={got.length === 1 && !out.length ? <AddTo factory={got[0]!.factory} /> : undefined} />
        {got.map((of) => (
          <FactoryContext key={of.factory.id} value={of.factory}>
            <OfOne {...of} alone={got.length + out.length === 1} onOpen={(id) => setOpen({ factory: of.factory, id })} />
          </FactoryContext>
        ))}
        {out.map((factory) => (
          <Section key={factory.id} title={nameIn(factory)}>
            <p className="factories-says">You are not signed in here, so its projects are not shown.</p>
            <Button onPress={() => showFactory(factory.id)}>Sign in</Button>
          </Section>
        ))}
      </Page>
      <OneProject of={one} onClose={() => setOpen(null)} />
    </div>
  )
}

/** For those who can make a project in this factory. With several of them it stands beside the name of each. */
const AddTo = ({ factory }: { factory: Factory }) => (
  <FactoryContext value={factory}>
    <AddButton factory={factory} />
  </FactoryContext>
)
function AddButton({ factory }: { factory: Factory }) {
  const can = useCan("projects.create")
  if (can !== "yes") return null
  return (
    <Button
      onPress={() => {
        showFactory(factory.id)
        goStart(factory)
      }}
    >
      Add a project
    </Button>
  )
}

function OfOne({ factory, got, alone, onOpen }: Of & { alone: boolean; onOpen: (id: string) => void }) {
  const name = nameIn(factory, callsOf(factory).reads.get("factory.status", {}).data?.name)
  const items = got.data?.items ?? []
  const now = items.filter((each) => !isAway(each))
  const away = items.filter(isAway)
  const failed = got.is === "failed"
  const inside = (
    <>
      {failed ? (
        <TroubleCard
          inside={!alone}
          title={alone ? "The projects could not be loaded" : `The projects of ${name} could not be loaded`}
          {...troubleOf(got.why, name, got.data ? "What you see is from before, and nothing of it is lost." : "The projects are there, and nothing of them is lost.")}
          onRetry={() => callsOf(factory).tryNow()}
        />
      ) : null}
      {!got.data ? (
        failed ? null : <Loading shape="list" what="The projects" />
      ) : now.length ? (
        <Lines label={alone ? "Projects" : `Projects of ${name}`} of={now} onOpen={onOpen} />
      ) : away.length ? (
        <p className="factories-says">All of them are put away.</p>
      ) : (
        <Nothing factory={factory} />
      )}
      {away.length ? (
        <Fold name="Put away">
          <Lines label="Put away" of={away} onOpen={onOpen} />
        </Fold>
      ) : null}
    </>
  )
  return alone ? <div className="factories-list">{inside}</div> : <Section title={name} act={now.length ? <AddButton factory={factory} /> : undefined}>{inside}</Section>
}

function Nothing({ factory }: { factory: Factory }) {
  const can = useCan("projects.create")
  return (
    <Empty title="No project yet" act={can === "yes" ? <Button onPress={() => goStart(factory)}>Add a project</Button> : undefined}>
      {can === "yes" ? "Choose a folder that you have, or begin with something new. The team looks at it and asks you a few things." : "An owner of the factory adds the first one. It shows up here by itself."}
    </Empty>
  )
}

function Lines({ label, of, onOpen }: { label: string; of: readonly Project[]; onOpen: (id: string) => void }) {
  return (
    <RowList label={label}>
      {of.map((project) => {
        const { state, word, says } = howIs(project)
        return <Row key={project.id} lead={<SymbolTile name={project.name} size={28} quiet={isAway(project)} />} title={project.name} says={says} end={<StateWord of={state} says={word} />} onOpen={() => onOpen(project.id)} />
      })}
    </RowList>
  )
}

