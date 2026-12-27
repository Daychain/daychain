// How this factory works: the way of a wish through it, who does each step, what the team knows, what it made for itself,
// and what somebody once said that holds from then on. Everything on it can be opened, asked why it is so, changed and
// taken back.

import { IconChevronDown, IconHistory, IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react"
import { useEffect, useRef, type ReactNode } from "react"
import { pauseAll } from "../actions"
import { useName } from "../ask/name"
import { useCan } from "../calls"
import { useCanSoon } from "../change/soon"
import { isThere } from "../connect/use"
import { useApp, useFactory } from "../here"
import { usePick, useTabScroll } from "../remember"
import { Around, useAround } from "../settings/around"
import { Values } from "../settings/Values"
import type { ScreenProps } from "../tabs"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { Page, PageHead } from "../ui/Page"
import { closeSheet, form, isPart, openSheet, PART, type Part } from "./asked"
import { Different } from "./Different"
import { Forms } from "./Forms"
import { Made } from "./Made"
import { Rules } from "./Rules"
import { useFollow } from "./shape"
import { Sheets } from "./Sheets"
import { Skills } from "./Skills"
import { Steps } from "./Steps"
import { Team } from "./Team"
import "../styles/start.css"
import "../styles/settings.css"
import "../styles/factory-page.css"

export function FactoryPage({ tabId }: ScreenProps) {
  return (
    <Around>
      <Inside tabId={tabId} />
    </Around>
  )
}

const NAMES: Record<Part, string> = { steps: "Steps", team: "Colleagues", skills: "Skills", made: "Made by itself", rules: "Your rules" }
const VIEWS: Record<Part, () => ReactNode> = { steps: () => <Steps />, team: () => <Team />, skills: () => <Skills />, made: () => <Made />, rules: () => <Rules /> }

function Inside({ tabId }: { tabId: string }) {
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  const { project, is, told, projects } = useAround()
  const name = useName()
  const [picked, pick] = usePick<Part>(PART, "steps", isPart)
  const grows = isThere(useCanSoon("wishes.list", project?.id))
  // What a factory cannot do is not drawn, and what it can do comes by itself after its next update.
  const parts = (["steps", "team", "skills", ...(grows ? (["made"] as const) : []), "rules"] as Part[]).map((id) => ({ id, name: NAMES[id] }))
  const part = parts.some(({ id }) => id === picked) ? picked : "steps"
  useFollow()
  useClosed()
  const about = told.get("description")?.value
  return (
    <div className="how" ref={scroll} tabIndex={-1}>
      <Page>
        <PageHead title={projects.length > 1 && project ? project.name : name} says={typeof about === "string" && about ? about : "The way of a wish through your factory, who does what, and by which rules."} act={<Acts />} />
        {project ? (
          <>
            <div className="how-parts">
              <Segments label="What to see of the factory" of={parts} value={part} onChoose={pick} />
            </div>
            <Values>
              {is === "none" ? <NotTold /> : VIEWS[part]()}
            </Values>
            <Different />
          </>
        ) : is === "reading" ? (
          <Loading shape="page" what="How this factory works" />
        ) : (
          <Values>
            <NotTold />
          </Values>
        )}
      </Page>
      <Sheets />
      <Forms />
    </div>
  )
}

/** What was open goes with the page. Otherwise it would lie over it when somebody comes back for something else. */
function useClosed(): void {
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      // While somebody develops the app, React takes each view away once and brings it back at once.
      setTimeout(() => {
        if (here.current) return
        closeSheet()
        form.set(null)
      })
    }
  }, [])
}

/** Each project has files of its own, so what holds in one does not hold in another. */
function Acts() {
  const factory = useFactory()
  const { project, projects, choose } = useAround()
  const versions = useCan("history.list", project?.id)
  const all = useApp((state) => state.workstreams)
  const mayPause = useCan("work.pause", project?.id)
  const runs = all.some(({ state }) => state === "running")
  const still = !runs && all.some(({ state }) => state === "paused")
  return (
    <>
      {project && projects.length > 1 ? (
        <MenuButton label={`${project.name}. Choose another project`} title="Choose another project" className="button how-which" placement="bottom-end" items={projects.map(({ id, name }) => ({ id, label: name, checked: id === project.id, onSelect: () => choose(id) }))}>
          <span className="truncate">{project.name}</span>
          <Icon of={IconChevronDown} size={12} />
        </MenuButton>
      ) : null}
      {isThere(versions) ? (
        <Button icon={IconHistory} onPress={() => openSheet({ is: "versions" })} tip="Every change of this factory, and the way back">
          Earlier versions
        </Button>
      ) : null}
      {isThere(mayPause) && (runs || (still && factory.may("owner"))) ? (
        <Button icon={runs ? IconPlayerPause : IconPlayerPlay} tip={runs ? "Whoever is at work finishes the step. Nothing new starts" : undefined} onPress={() => void pauseAll(factory, runs)}>
          {runs ? "Pause everything" : "Let everything go on"}
        </Button>
      ) : null}
    </>
  )
}

/** Only an older factory, or somebody who may not see it. */
function NotTold() {
  return <p className="set-news">This factory does not tell you how it is set up. An owner can see it, or change what you may see.</p>
}
