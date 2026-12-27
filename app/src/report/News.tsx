// "What is new": what the last version brought, in at most four lines. It opens when somebody asks for it, never by itself.

import { ACTIONS, can, contextOf, perform } from "../actions"
import { useCan, useRead } from "../calls"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { typeOf } from "../tabs"
import { Button, Buttons } from "../ui/Button"
import { Fold } from "../ui/Facts"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { NEWS, type News as Version } from "./versions"
import { hide } from "./state"
import "../styles/report.css"

const NOTHING = {} as const

function Lines({ of }: { of: Version }) {
  const context = contextOf()
  return (
    <ul className="news-lines">
      {of.lines.map(({ lead, says, go, name }) => {
        const action = ACTIONS.find(({ id }) => id === go)
        return (
          <li key={lead}>
            <b>{lead}</b> {says}{" "}
            {action && can(action, context) ? (
              <Button kind="link" onPress={() => (hide(), perform(action, contextOf()))}>
                {name}
              </Button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/** The version after this one, when the factory knows of it. Only who may change it is asked and told. */
function useNext(): string | null {
  const may = useCan("updates.check") === "yes"
  const { data } = useRead("updates.check", may ? NOTHING : null)
  return data && data.newest !== data.have && typeOf("version") ? data.newest : null
}

export function News() {
  const factory = useFactory()
  const next = useNext()
  const [now, ...before] = NEWS
  return (
    <Window
      open
      onClose={hide}
      title={`New in Daychain ${now!.version}`}
      foot={
        <Buttons>
          {next ? (
            <Button kind="main" onPress={() => (hide(), goPage(factory, "version"))}>
              Look at version {next}
            </Button>
          ) : null}
          <Button onPress={hide} first>{SAY.close}</Button>
        </Buttons>
      }
    >
      <Lines of={now!} />
      {next ? <p className="report-quiet">Version {next} is there. Nothing changes until you say so.</p> : null}
      {before.length ? (
        <Fold name="What came before">
          {before.map((each) => (
            <section key={each.version} aria-label={`Daychain ${each.version}`}>
              <h3>Daychain {each.version}</h3>
              <Lines of={each} />
            </section>
          ))}
        </Fold>
      ) : null}
    </Window>
  )
}
