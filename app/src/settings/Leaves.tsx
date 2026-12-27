// What goes from the computer of the factory to somewhere else, and to whom. Two sources say it: which models do the work,
// and the gate that every address goes through, which writes down each one that was reached or refused.

import { useCan, useList, useRead } from "../calls"
import { plural } from "../format"
import { sizeOf } from "../start/folder"
import { Button } from "../ui/Button"
import { PageHead, Section } from "../ui/Page"
import { useAround } from "./around"
import { Rows } from "./Entries"
import { useMakers } from "./lines"
import { settingOf } from "./map"
import { Read } from "./Read"

const PART = { limit: 50 } as const
/** Settings of other pages that decide about it. */
const DECIDE = ["networkPolicy", "<project>/hosts", "providers.<name>"].flatMap((key) => settingOf(key) ?? [])

export function Leaves() {
  const { project } = useAround()
  const { makers } = useMakers()
  const mayRouting = useCan("routing.get", project?.id)
  const routing = useRead("routing.get", project && mayRouting === "yes" ? { project: project.id } : null)
  const can = useCan("records.outside")
  const [list, more] = useList("records.outside", can === "yes" || can === "away" ? PART : null)
  const used = new Set(routing.data?.roles.flatMap(({ picks }) => picks.map(({ pick }) => pick.provider ?? pick.program)))
  const models = (makers ?? []).filter(({ id }) => used.has(id))
  const [far, near] = [models.filter(({ local }) => !local), models.filter(({ local }) => local)]
  return (
    <>
      <PageHead title="What leaves this computer" says="What goes from the computer of the factory to somewhere else, and to whom. What is not allowed stays closed." />
      {models.length ? (
        <Section title="To the models">
          <div className="set-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">What</th>
                  <th scope="col">To whom</th>
                  <th scope="col">How</th>
                </tr>
              </thead>
              <tbody>
                {far.map(({ id, name, program }) => (
                  <tr key={id}>
                    <th scope="row">What an agent reads of the project, and the goal</th>
                    <td>{name}</td>
                    <td>{program ? "With your own account there" : "At its address, with a key of yours"}</td>
                  </tr>
                ))}
                {near.map(({ id, name }) => (
                  <tr key={id}>
                    <th scope="row">Nothing</th>
                    <td>{name}</td>
                    <td>It runs on the computer of the factory</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}
      {can === "yes" || can === "away" ? (
        <Section title="To other addresses">
          <Read of={list} what="Which addresses were reached" holds="What is closed stays closed.">
            {({ items, more: rest }) =>
              items.length ? (
                <>
                  <div className="set-table">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Address</th>
                          <th scope="col">What for</th>
                          <th scope="col">Allowed by</th>
                          <th scope="col">How much</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((each) => (
                          <tr key={each.host}>
                            <th scope="row">{each.host}</th>
                            <td>{each.why}</td>
                            <td>{each.allowedBy}</td>
                            <td>{[each.calls ? `${plural(each.calls, "time", "times")}, ${sizeOf(each.bytes)}` : "", each.refused ? `refused ${plural(each.refused, "time", "times")}` : ""].filter(Boolean).join(", ") || "Not used yet"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rest ? (
                    <Button kind="bare" onPress={more}>
                      Show more
                    </Button>
                  ) : null}
                </>
              ) : (
                <p className="set-news">The factory has written down no other address so far.</p>
              )
            }
          </Read>
        </Section>
      ) : null}
      {can === "role" ? <p className="set-news">Which addresses were reached is for owners.</p> : null}
      <Section title="What decides about it">
        <Rows of={DECIDE} label="What decides about it" />
      </Section>
    </>
  )
}
