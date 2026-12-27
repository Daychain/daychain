// The project that the settings are about: how ready it is, what was found in it, where it is, and how its work is checked.

import { useState } from "react"
import { useCan, useRead } from "../calls"
import { OneProject } from "../factories/OneProject"
import { howIs } from "../factories/project"
import { useDoing } from "../goal/use"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { levelOf, tell } from "../start/ready"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { useAround } from "./around"
import { Entries } from "./Entries"
import { Line, Lines } from "./Line"
import { Read } from "./Read"
import { Way } from "./Way"

export function Project() {
  const { project } = useAround()
  const factory = useFactory()
  const [open, setOpen] = useState(false)
  if (!project)
    return (
      <>
        <PageHead title="Project" />
        <Empty title="There is no project yet" act={<Button onPress={() => goPage(factory, "projects")}>Open Projects</Button>}>
          When there is one, this page says how it is checked, what its computers can do, and where its work goes.
        </Empty>
      </>
    )
  const { word, says } = howIs(project)
  return (
    <>
      <PageHead title="Project" says="How its work is checked, what its computers can do, and where finished work goes." />
      <Lines label="This project">
        <Line title={project.name} says={[word, says].filter(Boolean).join(". ")} from={["Its name, and putting it away"]}>
          <Button onPress={() => setOpen(true)}>Open it</Button>
        </Line>
        <Found project={project.id} />
        <Folder key={project.id} project={project.id} />
      </Lines>
      <Ready project={project.id} />
      <Entries page="project" without={["places.<project>"]} first={["<project>/checks/<check>", "<project>/gate", "<project>/publishing", "networkPolicy"]} />
      <OneProject of={open ? { factory, project } : null} onClose={() => setOpen(false)} />
    </>
  )
}

function Found({ project }: { project: string }) {
  const can = useCan("projects.found", project)
  const got = useRead("projects.found", can === "yes" || can === "away" ? { project } : null)
  const { about, notes = [] } = got.data ?? {}
  if (can === "no" || can === "role" || (got.data && !about && !notes.length)) return null
  return <Line title="What Daychain found there" says={got.is === "failed" ? "This could not be read." : got.data ? [about, ...notes].filter(Boolean).join(" ") : "Being read"} from={["Read from its files. Nothing of it was run for that"]} />
}

/** Where its files are. The factory does not say it back, so this only takes a new place. */
function Folder({ project }: { project: string }) {
  const place = useDoing("projects.place", project)
  const [folder, setFolder] = useState<string | null>(null)
  if (!place.drawn) return null
  const send = (): void =>
    void place.send({ project, folder: folder!.trim() }, { says: "the new folder" }).then(({ is }) => {
      if (is !== "done") return
      setFolder(null)
      say("Saved. The factory reads it there from now on.")
    })
  return (
    <Line
      name="places.<project>"
      title="Folder"
      says="Where its repository is on the computer of the factory. The team works in copies of it."
      from={["Moved it somewhere else? Say where it is now"]}
      below={
        <>
          {folder === null ? null : (
            <div className="set-editor">
              <Field label="The folder, from the beginning" value={folder} onChange={setFolder} example="/Users/you/Work/shop" onEnter={() => folder.trim() && send()} />
              <Buttons>
                <Button busy={place.busy} off={folder.trim() ? place.off : "Write the folder first."} onPress={send}>
                  Save
                </Button>
                <Button kind="bare" onPress={() => setFolder(null)}>
                  Never mind
                </Button>
              </Buttons>
            </div>
          )}
          <Way of={place.now} />
        </>
      }
    >
      <Button pressed={folder !== null} onPress={() => setFolder(folder === null ? "" : null)}>
        It has moved
      </Button>
    </Line>
  )
}

function Ready({ project }: { project: string }) {
  const can = useCan("projects.readiness", project)
  const got = useRead("projects.readiness", can === "yes" || can === "away" ? { project } : null)
  if (can === "no" || can === "role") return null
  return (
    <Section title="How ready it is">
      <Read of={got} what="How ready it is">
        {({ level, lines }) => {
          const told = lines.map(tell)
          const open = told.filter(({ ok }) => !ok)
          const right = told.filter(({ ok }) => ok)
          const rows = (of: typeof told): React.ReactNode => of.map((line, i) => <Row key={i} lead={<StateMark of={line.ok ? "done" : "stuck"} quiet={line.ok} />} title={line.what} says={line.next ?? undefined} />)
          return (
            <>
              <p className="set-news">{levelOf(level)}</p>
              {open.length ? <RowList label="What would help">{rows(open)}</RowList> : null}
              {right.length ? (
                <Fold name={right.length === 1 ? "One thing is right" : `${right.length} things are right`}>
                  <RowList label="What is right">{rows(right)}</RowList>
                </Fold>
              ) : null}
            </>
          )
        }}
      </Read>
    </Section>
  )
}
