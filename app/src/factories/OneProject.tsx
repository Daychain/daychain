// More about one project: how it is, how ready it is for the team, its name, and putting it away or bringing it back.

import { useEffect, useState } from "react"
import { useCan, useChange, useRead, useStatus, type Got, type Output } from "../calls"
import { whileAway } from "../ask/words"
import { useName } from "../ask/name"
import type { Factory } from "../factory"
import { FactoryContext, useFactory } from "../here"
import { goPage } from "../rooms"
import { goStart } from "../start/begun"
import { levelOf, tell, type Told } from "../start/ready"
import { useWhy, Wrong } from "../start/Shape"
import { say, setQuestion, showFactory } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { StateMark, StateWord } from "../ui/StateMark"
import { TroubleCard } from "../ui/Trouble"
import { SideSheet } from "../ui/Window"
import { howIs, isAway, isBegun, type Project } from "./project"
import { troubleOf } from "../start/trouble"

type Of = { factory: Factory; project: Project }

export function OneProject({ of, onClose }: { of: Of | null; onClose: () => void }) {
  const [last, setLast] = useState(of)
  if (of && of !== last) setLast(of)
  return (
    <SideSheet open={!!of} onClose={onClose} title={(of ?? last)?.project.name ?? "A project"}>
      {of ? (
        <FactoryContext key={`${of.factory.id} ${of.project.id}`} value={of.factory}>
          <Inside project={of.project} onClose={onClose} />
        </FactoryContext>
      ) : null}
    </SideSheet>
  )
}

function Inside({ project, onClose }: { project: Project; onClose: () => void }) {
  const factory = useFactory()
  const { state, word, says } = howIs(project)
  const away = isAway(project)
  const archive = useChange("projects.archive")
  const restore = useChange("projects.restore")
  const remove = useChange("projects.remove")
  const [mayPut, mayBring, mayDelete] = [useCan("projects.archive", project.id), useCan("projects.restore"), useCan("projects.remove")]
  const silent = useStatus().is === "away"
  const name = useName()
  const off = silent ? whileAway(name) : undefined
  const whyPut = useWhy(archive.now)
  const whyBring = useWhy(restore.now)
  const whyDelete = useWhy(remove.now)
  const why = whyPut ?? whyBring ?? whyDelete

  const open = (): void => {
    onClose()
    showFactory(factory.id)
    if (isBegun(project)) return goStart(factory, project.id)
    factory.bench.enter(project.id)
    goPage(factory, "home")
  }
  const put = (): void =>
    void archive.send({ project: project.id }, { says: "putting it away" }).then(({ is }) => {
      if (is === "done") say(`${project.name} is put away. You can bring it back at any time`)
    })
  const bring = (): void =>
    void restore.send({ project: project.id }, { says: "bringing it back" }).then(({ is }) => {
      if (is === "done") say(`${project.name} is back`)
    })
  const del = (): void =>
    setQuestion({
      title: `Delete ${project.name} for good?`,
      text: "The factory forgets what was asked, done and decided in it. Nobody can bring that back. Your own folder or repository is not touched.",
      yes: "Go on to your yes…",
      no: "Keep it",
      run: () =>
        void remove.send({ project: project.id, name: project.name }, { says: "deleting it" }).then(({ is }) => {
          if (is === "done") say(`${project.name} is deleted`)
        }),
    })

  const mayRead = useCan("projects.readiness", project.id)
  const ready = useRead("projects.readiness", !away && mayRead === "yes" ? { project: project.id } : null)
  const lines = (ready.data?.lines ?? []).map(tell)

  return (
    <div className="factories-one">
      <p className="factories-state">
        <StateWord of={state} says={word} />
      </p>
      <p className="factories-says">{says}</p>
      <Buttons>
        {away ? (
          mayBring === "yes" || mayBring === "away" ? (
            <Button kind="main" onPress={bring} busy={restore.busy} off={off}>
              Bring it back
            </Button>
          ) : null
        ) : (
          <Button kind="main" onPress={open}>
            {isBegun(project) ? "Finish setting it up" : "Open it"}
          </Button>
        )}
      </Buttons>
      {why ? <Wrong {...why} /> : null}
      {!away && mayRead === "yes" ? <Ready got={ready} lines={lines} /> : null}
      {away ? null : <Name project={project} off={off} />}
      <section className="factories-part">
        {away ? (
          mayDelete === "yes" || mayDelete === "away" ? (
            <Button onPress={del} busy={remove.busy} off={off}>
              Delete it for good…
            </Button>
          ) : null
        ) : mayPut === "yes" || mayPut === "away" ? (
          <>
            <Button onPress={put} busy={archive.busy} off={off}>
              Put it away
            </Button>
            <p className="factories-says">Nothing works on it any more. Everything is kept, and you can bring it back.</p>
          </>
        ) : null}
      </section>
      <Fold>
        <Facts of={[["Its name for programs", project.id], ...(project.branch ? ([["Finished work goes to", project.branch]] as Fact[]) : []), ["Spent so far", `$${project.spend.total.toFixed(2)}`], ["At most in a day", project.spend.limit === null ? "No limit" : `$${project.spend.limit}`]]} />
        {lines.map(({ more }) => (more ? <p key={more}>{more}</p> : null))}
      </Fold>
    </div>
  )
}

/** What the factory looked at to say whether the team can work here. */
function Ready({ got, lines }: { got: Got<Output<"projects.readiness">>; lines: readonly Told[] }) {
  const name = useName()
  if (got.is === "failed" && !got.data) return <TroubleCard inside title="How ready it is could not be read" {...troubleOf(got.why, name, "The project itself is there.")} />
  if (!got.data) return <Loading shape="list" what="How ready it is" />
  return (
    <section className="factories-part">
      <h3>How ready it is</h3>
      <p className="factories-says">{levelOf(got.data.level)}</p>
      <ul className="factories-ready">
        {lines.map(({ what, ok, next }) => (
          <li key={what}>
            <StateMark of={ok ? "done" : "todo"} quiet />
            <span>
              {what}
              {ok ? null : <span className="sr-only">, not yet</span>}
              {next ? <small>{next}</small> : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Name({ project, off }: { project: Project; off?: string }) {
  const can = useCan("projects.rename", project.id)
  const rename = useChange("projects.rename")
  const why = useWhy(rename.now)
  const [name, setName] = useState(project.name)
  useEffect(() => setName(project.name), [project.name])
  if (can !== "yes") return null
  const next = name.trim()
  const keep = (): void => {
    if (!next || next === project.name || off || rename.busy) return
    void rename.send({ project: project.id, name: next }, { says: "the new name" }).then(({ is }) => {
      if (is === "done") say(`It is called ${next}`)
    })
  }
  return (
    <section className="factories-part">
      <Field label="Its name" value={name} onChange={setName} says="Everybody sees it." onEnter={keep} />
      <Buttons>
        <Button onPress={keep} busy={rename.busy} off={off ?? (!next ? "Type a name first." : next === project.name ? "This is its name already." : undefined)}>
          Keep this name
        </Button>
      </Buttons>
      {why ? <Wrong {...why} /> : null}
    </section>
  )
}
