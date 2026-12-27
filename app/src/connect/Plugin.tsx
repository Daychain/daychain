// Looking at a skill or a plugin before anything of it is used: what is in it, what is taken, what stays out and why, and where it
// would reach. It was looked at in a sealed copy, and nothing of it ran.

import { IconBook, IconFileText, IconPlug, IconUser } from "@tabler/icons-react"
import { useState } from "react"
import { useName } from "../ask/name"
import { useCalls } from "../calls"
import type { Output } from "../../../api/operations"
import { useCanSoon, useReadSoon } from "../change/soon"
import { useAround } from "../settings/around"
import { troubleOf } from "../start/trouble"
import { useStore } from "../store"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { TroubleCard } from "../ui/Trouble"
import { SAY } from "../words"
import { After } from "./After"
import { find, looking, type Looking } from "./asked"
import { kindName } from "./Plugins"
import { listed, plainName } from "./say"
import { Side } from "./Side"
import { isThere, useDo } from "./use"

type Offer = Output<"plugins.look">
type Part = Offer["parts"][number]

const ICON = { skill: IconBook, connector: IconPlug, worker: IconUser, shared: IconFileText } as const
const idOf = ({ kind, name }: Part): string => `${kind} ${name}`
/** What can be taken. A service in it is connected on its own, after somebody looked at that one. */
const takes = ({ kind }: Part): boolean => kind !== "connector"
const counts = (parts: readonly Part[]): string => listed((["skill", "worker", "shared", "connector"] as const).flatMap((kind) => (parts.some((part) => part.kind === kind) ? [kindName(kind, parts.filter((part) => part.kind === kind).length)] : [])))
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? "" : ".")
/** The address of a service in what a plugin says about it. */
const addressOf = (says: string): string | null => /https:\/\/[^\s"'<>),]+/.exec(says)?.[0] ?? null
type Left = Offer["left"][number]
/** Something that wants to run on its own. It is the first thing that somebody should see of what stays out. */
const runs = ({ what, why }: Left): boolean => /^hooks\b/i.test(what) || /\b(they|it) (would )?runs?\b|\bkeep running\b|\b(they are programs|it is a program)\b/i.test(why)
const atStart = ({ what }: Left): boolean => /^hooks\b.*\b(SessionStart|Setup)\b/i.test(what)
/** What other programs call "hooks" nobody has to know. That something would run by itself, and when, everybody should. */
const sayLeft = (each: Left): string => (atStart(each) ? "It wants to run a program at every start" : /^hooks\b/i.test(each.what) ? "It wants to run programs by itself" : sentence(each.what).replace(/\.$/, ""))

export function PluginSheet() {
  const asked = useStore(looking, (all) => (all?.what === "plugin" ? all : null))
  const [last, setLast] = useState<Looking | null>(asked)
  if (asked && asked !== last) setLast(asked)
  return asked ? <Look key={`${asked.at} ${asked.plugin ?? ""}`} asked={asked} /> : <Side open={false} onClose={close} title={last?.title ?? "A plugin"}>{null}</Side>
}
const close = (): void => looking.set(null)

function Look({ asked: { at, title, plugin } }: { asked: Looking }) {
  const { reads } = useCalls()
  const factory = useName()
  const { project } = useAround()
  const input = { ...(project ? { project: project.id } : {}), source: at }
  const look = useReadSoon("plugins.look", input, project?.id)
  const install = useDo("plugins.install", project?.id)
  const update = useDo("plugins.update", project?.id)
  const mayService = isThere(useCanSoon("connectors.look", project?.id))
  const [out, setOut] = useState<ReadonlySet<string>>(new Set())
  const offer = look?.data ?? null
  const all = offer?.parts ?? []
  const taken = all.filter((part) => takes(part) && !out.has(idOf(part)))
  const services = all.filter((part) => !takes(part))
  const does = plugin ? update : install
  const again = (): void => reads.look("plugins.look" as never, input as never)
  const send = async (): Promise<void> => {
    if (!offer) return
    const end = plugin
      ? await update.send({ ...(project ? { project: project.id } : {}), plugin, digest: offer.digest }, { says: "the newer one" })
      : await install.send({ ...(project ? { project: project.id } : {}), source: offer.source, digest: offer.digest, parts: taken.map(idOf) }, { says: `taking over ${offer.title}` })
    if (end.is !== "done") return
    say(`${offer.title} is here. Agents that begin from now on know it`)
    close()
  }
  const turn = (part: Part, on: boolean): void => setOut((now) => new Set(on ? [...now].filter((each) => each !== idOf(part)) : [...now, idOf(part)]))
  const facts: Fact[] = offer
    ? [
        ["From", offer.by || "Nobody is named"],
        ["What is in it", sentence(counts(all) || "Nothing that can be used here")],
        ...(offer.left.some(runs) ? [["Runs by itself", `${offer.left.some(atStart) ? "It wants to, at every start" : "It wants to"}. That part stays out.`] as const] : []),
        ...(offer.reaches.length ? [["It wants to reach", <span key="reaches">{listed(offer.reaches)}. Nothing is reached before you connect it.</span>] as const] : []),
        ...(offer.secrets.length ? [["Keys", `It asks for ${offer.secrets.length === 1 ? "one key" : `${offer.secrets.length} keys`}. You put ${offer.secrets.length === 1 ? "it" : "them"} in the vault when you connect the service.`] as const] : []),
        ["Licence", offer.licence || "None is named"],
        ["Fixed to", "This exact version. A new one is shown to you first."],
      ]
    : []
  return (
    <Side
      open
      onClose={close}
      title={offer?.title ?? title ?? "What is at this address"}
      foot={
        look ? (
          <Buttons>
            {does.drawn && offer?.fits !== "no" ? (
              <Button kind="main" busy={does.busy} off={!offer ? "One moment. It is still being looked at." : !taken.length ? (services.length ? "There is nothing to take over. The service in it is connected on its own." : "Choose at least one part.") : does.off} onPress={() => void send()}>
                {plugin ? "Use the new one…" : taken.length ? `Take over ${counts(taken)}…` : "Take it over…"}
              </Button>
            ) : null}
            <Button onPress={close}>{offer?.fits === "no" ? "Close" : SAY.neverMind}</Button>
          </Buttons>
        ) : undefined
      }
    >
      <div className="connect-one" data-first tabIndex={-1}>
        {look === null ? (
          <p className="connect-says">You cannot look at this from here. An owner of the factory can.</p>
        ) : look.is === "loading" ? (
          <>
            <p className="connect-says">It is fetched into a sealed copy and looked at there. Nothing of it runs.</p>
            <Loading shape="list" what="what is in it" />
          </>
        ) : look.is === "failed" ? (
          <TroubleCard inside title="It could not be looked at" {...troubleOf(look.why, factory, "Nothing of it is here, and nothing of it ran.")} onRetry={again} />
        ) : offer ? (
          <>
            <p className="connect-how">
              <StateMark of={offer.fits === "no" ? "out" : "watching"} quiet />
              <span>
                <b>{offer.fits === "no" ? "Nothing of it can be used here." : offer.fits === "partly" ? "A part of it can be used here." : "All of it can be used here."}</b> We looked at it in a sealed copy. Nothing of it ran.
              </span>
            </p>
            {offer.mind.length ? (
              <div className="connect-step">
                <b>Read this first</b>
                <ul className="connect-list">{offer.mind.map((each) => <li key={each}>{each}</li>)}</ul>
              </div>
            ) : null}
            {offer.differences ? (
              <Section title="What is different">
                {offer.differences.length ? <ul className="connect-list">{offer.differences.map((each) => <li key={each}>{each}</li>)}</ul> : <p className="connect-says">Nothing. You have the newest one.</p>}
              </Section>
            ) : null}
            <Facts of={facts} />
            {all.some(takes) ? (
              <Section title="What we take">
                <RowList label="What we take">
                  {all.filter(takes).map((part) => (
                    <Row key={idOf(part)} lead={<Icon of={ICON[part.kind]} />} title={plainName(part.name)} says={part.says} act={plugin ? undefined : <Switch label={plainName(part.name)} on={!out.has(idOf(part))} onTurn={(on) => turn(part, on)} />} />
                  ))}
                </RowList>
              </Section>
            ) : null}
            {services.length ? (
              <Section title="Services in it">
                <p className="connect-says">Each of them is connected on its own, after you looked at what it can do.</p>
                <RowList label="Services in it">
                  {services.map((part) => {
                    const url = addressOf(part.says)
                    return (
                      <Row
                        key={idOf(part)}
                        lead={<Icon of={ICON.connector} />}
                        title={plainName(part.name)}
                        says={part.says}
                        act={mayService ? <Button onPress={() => (url ? looking.set({ what: "service", at: url, title: plainName(part.name) }) : (close(), find(part.name)))}>{url ? "Look" : "Find it"}<span className="sr-only">: {plainName(part.name)}</span></Button> : undefined}
                      />
                    )
                  })}
                </RowList>
              </Section>
            ) : null}
            {offer.left.length ? (
              <Section title="What we leave out">
                <RowList label="What we leave out">
                  {[...offer.left].sort((a, b) => Number(runs(b)) - Number(runs(a))).map((each) => (
                    <Row key={each.what} lead={<StateMark of={runs(each) ? "blocked" : "todo"} quiet />} title={sayLeft(each)} says={sentence(each.why)} />
                  ))}
                </RowList>
              </Section>
            ) : null}
            <Fold>
              <Facts of={[["Address", offer.source], ["Exactly", offer.digest], ...(offer.left.some(({ what }) => /^hooks\b/i.test(what)) ? [["Left out", offer.left.map(({ what }) => what).join(", ")] as const] : []), ...(offer.secrets.length ? [["Names of the keys", offer.secrets.join(", ")] as const] : [])]} />
            </Fold>
            <After of={does} still={plugin ? "The one you had stays." : "Nothing of it is here."} />
          </>
        ) : null}
      </div>
    </Side>
  )
}
