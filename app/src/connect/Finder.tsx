// Finding one more service, skill or plugin among many. Nothing is added from here: each one is looked at first.

import { IconBook, IconPlug, IconPuzzle, IconSearch } from "@tabler/icons-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useName } from "../ask/name"
import { wordsOf, type Got } from "../calls"
import { usePick } from "../remember"
import { useStore } from "../store"
import { Button } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { finding, looking } from "./asked"
import { addressIn, holdsFiles, sayList } from "./sources"
import { Lists, useListsOn } from "./Lists"
import { useCanSoon, useReadSoon } from "../change/soon"
import { isThere, type Row as Of } from "./use"
import { Wrong } from "../start/Shape"

/** So many are asked for at once, and so many stand there before somebody looked for anything. */
const MOST = 50
const FEW = 6
/** How long nobody has to type before it is looked for. */
const STILL_MS = 300

type Which = "all" | "services" | "plugins"
const isWhich = (value: unknown): value is Which => value === "all" || value === "services" || value === "plugins"

type Props = { project: string | undefined; /** What is connected or taken over already, by its id or its address. */ here: ReadonlySet<string>; tabId: string }

export function Finder({ project, here, tabId }: Props) {
  const part = useRef<HTMLDivElement | null>(null)
  const asked = useStore(finding, (all) => all)
  const [find, setFind] = useState("")
  const [words, setWords] = useState("")
  const [whole, setWhole] = useState(false)
  const [which, setWhich] = usePick<Which>(`${tabId}/find`, "all", isWhich)
  const services = useCanSoon("connectors.find", project)
  const plugins = useCanSoon("plugins.find", project)
  const lookService = useCanSoon("connectors.look", project)
  const lookPlugin = useCanSoon("plugins.look", project)
  const on = useListsOn()

  useEffect(() => {
    const timer = setTimeout(() => setWords(find.trim()), STILL_MS)
    return () => clearTimeout(timer)
  }, [find])
  // Somebody was led here: from an empty page, from the box, or by a plugin that names a service.
  const at = asked?.at
  useEffect(() => {
    if (!at) return
    setFind(finding.get()?.words ?? "")
    part.current?.scrollIntoView?.({ block: "start" })
    part.current?.querySelector("input")?.focus({ preventScroll: true })
  }, [at])

  const address = addressIn(find)
  const asks = { ...(project ? { project } : {}), ...(words && !address ? { find: words } : {}), limit: MOST }
  const wantsServices = isThere(services) && which !== "plugins" && !address
  // A list of thousands says nothing before somebody looks for something in it.
  const wantsPlugins = isThere(plugins) && which !== "services" && !address && (!!words || which === "plugins")
  const found = useReadSoon("connectors.find", wantsServices ? asks : null, project)
  const other = useReadSoon("plugins.find", wantsPlugins ? asks : null, project)
  if (!isThere(services) && !isThere(plugins)) return null

  // Without words it is what could be added, so what is in use already stands last.
  const newFirst = (all: readonly Of<"connectors.find">[]) => (words ? all : [...all].sort((a, b) => Number(here.has(a.id)) - Number(here.has(b.id))))
  const rows: ReactNode[] = [
    ...(wantsServices && found?.data ? newFirst(found.data.items).map((one) => <Service key={`s ${one.id}`} one={one} here={here.has(one.id)} look={isThere(lookService)} />) : []),
    ...(wantsPlugins && other?.data ? other.data.items.map((one) => <Other key={`p ${one.list} ${one.source}`} one={one} here={here.has(one.source)} look={isThere(lookPlugin)} />) : []),
  ]
  const reading = (wantsServices && found?.is === "loading") || (wantsPlugins && other?.is === "loading") || (words !== find.trim() && !address)
  const outside = on.filter(({ leaves }) => leaves).map(({ title }) => title.charAt(0).toLowerCase() + title.slice(1))
  const shown = whole || words ? rows : rows.slice(0, FEW)

  return (
    <div className="connect-find" ref={part}>
      <Section title="Add">
        <div className="connect-field">
          <Field label="Find a service, a skill or a plugin, or paste its address" bare icon={IconSearch} type="search" value={find} onChange={setFind} example="Find a service, a skill or a plugin, or paste its address" says={outside.length ? `What you type is also sent to ${outside.join(" and ")}, because it is switched on below.` : undefined} />
          {isThere(services) && isThere(plugins) && !address ? <Segments label="What to look for" of={[{ id: "all", name: "Everything" }, { id: "services", name: "Services" }, { id: "plugins", name: "Skills and plugins" }]} value={which} onChoose={setWhich} /> : null}
        </div>
        {address ? (
          <Address address={address} service={isThere(lookService)} plugin={isThere(lookPlugin)} />
        ) : (
          <>
            {wantsServices ? <NotFound of={found} what="The services" /> : null}
            {wantsPlugins ? <NotFound of={other} what="The skills and plugins" /> : null}
            {shown.length ? <RowList label={words ? "What was found" : "What can be added"}>{shown}</RowList> : null}
            {!rows.length && reading ? <Loading shape="list" what="what can be added" /> : null}
            {!rows.length && !reading && found?.is !== "failed" && other?.is !== "failed" ? <Nothing words={words} which={which} /> : null}
            {shown.length < rows.length ? (
              <div className="connect-more">
                <Button onPress={() => setWhole(true)}>{`Show all ${rows.length}`}</Button>
              </div>
            ) : null}
            {words && rows.length >= MOST ? <p className="connect-says">There are more. Another word makes it fewer.</p> : null}
          </>
        )}
        <Fold name="Where to look">
          <Lists />
        </Fold>
      </Section>
    </div>
  )
}

/** One of the two could not be asked. The other one is still there, so this is a line and no card. */
function NotFound({ of, what }: { of: Got<unknown> | null; what: string }) {
  const name = useName()
  if (of?.is !== "failed") return null
  const { what: why, now } = wordsOf(of.why, name)
  return <Wrong what={`${what} could not be looked for. ${why}`} now={now} />
}

function Nothing({ words, which }: { words: string; which: Which }) {
  if (!words) return <p className="connect-says">{which === "plugins" ? "Write what you look for. The lists that are on stand below." : "Nothing can be added from here at the moment. You can still paste an address."}</p>
  return <p className="connect-says">Nothing fits “{words}”. Look with another word, switch one more list on below, or paste an address.</p>
}

const open = (what: "service" | "plugin", at: string, title?: string) => () => looking.set({ what, at, title })

/** What a list says of something can end with what is known about it, in brackets. That is for the sheet, not for one line. */
const short = (about: string): string => about.replace(/\s*\([^()]*\)\s*$/, "").trim()

function Service({ one, here, look }: { one: Of<"connectors.find">; here: boolean; look: boolean }) {
  return (
    <Row
      lead={<Icon of={IconPlug} />}
      title={one.name}
      says={`Service. ${short(one.about)}${one.from === "daychain" ? "" : " Nobody at Daychain has looked at it."}`}
      end={here ? "In use" : undefined}
      act={here || !look ? undefined : <Look of={one.name} go={open("service", one.id, one.name)} />}
    />
  )
}
function Other({ one, here, look }: { one: Of<"plugins.find">; here: boolean; look: boolean }) {
  const skill = one.list === "collections"
  return (
    <Row
      lead={<Icon of={skill ? IconBook : IconPuzzle} />}
      title={one.name}
      says={`${skill ? "Skill" : "Plugin"}. ${short(one.about)} From: ${sayList(one.list).charAt(0).toLowerCase()}${sayList(one.list).slice(1)}.${one.looked ? "" : " Nobody at Daychain has looked at it."}`}
      end={here ? "In use" : undefined}
      act={here || !look ? undefined : <Look of={one.name} go={open("plugin", one.source, one.name)} />}
    />
  )
}
const Look = ({ of, go }: { of: string; go: () => void }) => (
  <Button onPress={go}>
    Look <span className="sr-only">at {of}</span>
  </Button>
)

/** Nobody can tell from an address what is there, so the person says what it should be looked at as. The likely one stands first. */
function Address({ address, service, plugin }: { address: string; service: boolean; plugin: boolean }) {
  const all = [
    ...(service && /^https?:/i.test(address) ? [<Row key="service" lead={<Icon of={IconPlug} />} title="A service at this address" says="Asks it what it can do. Nothing of yours goes there." act={<Look of="the service at this address" go={open("service", address)} />} />] : []),
    ...(plugin ? [<Row key="plugin" lead={<Icon of={IconPuzzle} />} title="A skill or a plugin at this address" says="Fetches its files into a sealed copy. Nothing of it runs." act={<Look of="the plugin at this address" go={open("plugin", address)} />} />] : []),
  ]
  return <RowList label="What is at this address">{holdsFiles(address) ? all.reverse() : all}</RowList>
}
