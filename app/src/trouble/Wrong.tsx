import { useMemo, type ReactNode } from "react"
import { useName } from "../ask/name"
import type { Factory } from "../factory"
import { FactoryContext, factories } from "../here"
import { useStore } from "../store"
import { Page, PageHead, Section } from "../ui/Page"
import { Troubles } from "./Trouble"
import { waysOf } from "./ways"

/** Everything that is wrong, at every factory of this window: what still works, what is done about it, and what you can do. */
export function Wrong() {
  const all = useStore(factories, (each) => each)
  return (
    <Page>
      <PageHead title="What is wrong" says="What still works, what we do about it, and what you can do." />
      {all.length > 1 ? all.map((factory) => <Those key={factory.id} factory={factory} among />) : <Those factory={all[0]!} />}
    </Page>
  )
}

/** Whose it is stands above it, when there are several. */
function Those({ factory, among }: { factory: Factory; among?: boolean }) {
  const ways = useMemo(() => waysOf(factory), [factory])
  const all = <Troubles ways={ways} among={among} />
  return <FactoryContext.Provider value={factory}>{among ? <Named>{all}</Named> : all}</FactoryContext.Provider>
}
const Named = ({ children }: { children: ReactNode }) => <Section title={useName()}>{children}</Section>
