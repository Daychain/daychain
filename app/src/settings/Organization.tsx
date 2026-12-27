// What the factory shares with others: the parts it builds on, and the rules that an organization has fixed for it.

import { IconFlag } from "@tabler/icons-react"
import { useCan, useRead } from "../calls"
import { openOperation } from "../every/open"
import { useDoing } from "../goal/use"
import { Button, Buttons } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { useAround } from "./around"
import { Entries } from "./Entries"
import { Read } from "./Read"

const PART = { limit: 100 } as const

export function Organization() {
  const { told, is } = useAround()
  const fixed = [...told.values()].some(({ from }) => from === "organization")
  return (
    <>
      <PageHead title="Organization" says={is !== "there" && is !== "old" ? "Rules of a company stand here. They win from everything else." : fixed ? "Your organization has fixed some things. They win from everything else, and nobody can change them in this factory." : "Nobody outside has fixed anything for this factory. In a company its rules stand here, and they win from everything else."} />
      <Shared />
      <Entries page="organization" title="What can be fixed" />
    </>
  )
}

/** Where its parts come from. Those of Daychain are always there. */
function Shared() {
  const can = useCan("imports.list")
  const got = useRead("imports.list", can === "yes" || can === "away" ? PART : null)
  const add = useDoing("imports.add")
  const update = useDoing("imports.update")
  if (can === "no" || can === "role") return null
  return (
    <Section title="What this factory is built from" says="Shared parts: who works in it, what each one is told, and its rules. A new version is shown to you before it counts.">
      <Read of={got} what="What this factory is built from">
        {({ items }) =>
          items.length ? (
            <RowList label="What this factory is built from">
              {items.map(({ source, newer }) => (
                <Row
                  key={source}
                  lead={<Icon of={IconFlag} />}
                  title={nameOf(source)}
                  says={newer === null ? "Whether there is a newer version is not known" : newer ? "There is a newer version" : "The newest version"}
                  act={
                    newer && update.drawn ? (
                      <Button off={update.off} onPress={() => openOperation("imports.update", { source })}>
                        Look at the newer one…
                      </Button>
                    ) : null
                  }
                />
              ))}
            </RowList>
          ) : (
            <p className="set-news">It stands on its own. Nothing comes from somewhere else.</p>
          )
        }
      </Read>
      {add.drawn ? (
        <Buttons>
          <Button off={add.off} onPress={() => openOperation("imports.add")}>
            Build on shared parts…
          </Button>
        </Buttons>
      ) : null}
    </Section>
  )
}
/** "github.com:daychain/daychain@v0.1.0 (factory/standard)": the place, and which version of it. */
function nameOf(source: string): string {
  const [, place = source, version] = /^(?:github\.com[:/])?([^@#\s]+)(?:[@#]([^\s(]+))?/.exec(source) ?? []
  const name = place === "daychain/daychain" ? "Daychain itself" : place
  return version ? `${name}, ${/^[0-9a-f]{20,}$/.test(version) ? "an exact version" : version}` : name
}
