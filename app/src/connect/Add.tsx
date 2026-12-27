// Looking at a service before it is connected: what it can do, where things go, which key it wants. Nothing is connected, and
// nothing of this factory goes there, until somebody presses the button at the end and says yes.

import { useEffect, useMemo, useState } from "react"
import { useCanSoon, useReadSoon } from "../change/soon"
import { useCalls } from "../calls"
import { useName } from "../ask/name"
import { useAround } from "../settings/around"
import { useStore } from "../store"
import { troubleOf } from "../start/trouble"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { TroubleCard } from "../ui/Trouble"
import { SAY } from "../words"
import { After } from "./After"
import { connection, looking, type Looking } from "./asked"
import { KeyFor, useKeys } from "./KeyFor"
import { hostsNamed, sayGoes } from "./keys"
import { BUILD, isSaidAlready, listed, sayAbout, sayFrom, sayMay, sayWho, type Rule } from "./say"
import { Side } from "./Side"
import { SignIn } from "./SignIn"
import { Tools } from "./Tools"
import { isThere, useDo } from "./use"
import { Who } from "./Who"

/** Kept while it closes, so that the sheet does not go empty on its way out. */
export function Add() {
  const asked = useStore(looking, (all) => (all?.what === "service" ? all : null))
  const [last, setLast] = useState<Looking | null>(asked)
  if (asked && asked !== last) setLast(asked)
  return asked ? <Look key={asked.at} at={asked.at} title={asked.title} /> : <Side open={false} onClose={close} title={last?.title ?? "A service"}>{null}</Side>
}
const close = (): void => looking.set(null)

function Look({ at, title }: { at: string; title?: string }) {
  const { reads } = useCalls()
  const factory = useName()
  const { project, projects } = useAround()
  const look = useReadSoon("connectors.look", { ...(project ? { project: project.id } : {}), connector: at }, project?.id)
  const may = useCanSoon("connectors.add", project?.id)
  const add = useDo("connectors.add", project?.id)
  const [rules, setRules] = useState<Record<string, Rule>>({})
  const [roles, setRoles] = useState<readonly string[]>(BUILD)
  const [filled, setFilled] = useState<Record<string, string>>({})
  const [who, setWho] = useState(false)
  const [into, setInto] = useState<readonly string[]>(project ? [project.id] : [])
  const [done, setDone] = useState<readonly string[]>([])

  const found = look?.data ?? null
  const one = found?.connector ?? null
  const name = one?.name ?? title ?? "This service"
  const keys = useKeys(one?.secrets ?? [])
  const tools = useMemo(() => (one?.tools ?? []).map((tool) => ({ ...tool, rule: rules[tool.name] ?? tool.rule, roles: [...roles] })), [one, rules, roles])
  const on = tools.filter(({ rule }) => rule !== "off")
  const again = (): void => reads.look("connectors.look" as never, { ...(project ? { project: project.id } : {}), connector: at } as never)

  // A key that came in lets the service say what it offers, so it is asked once more.
  const ready = keys.filter(({ is }) => is === "ready").length
  const [had, setHad] = useState<number | null>(null)
  useEffect(() => {
    if (!keys.length || keys.some(({ is }) => is === "unknown")) return
    if (had !== null && ready > had) again()
    setHad(ready)
  }, [ready, keys.length])

  const asks = found?.asks ?? []
  const missing = keys.some(({ is }) => is === "missing" || is === "wrong")
  const off =
    !one ? "One moment. The service is still being asked."
    : one.state === "sign_in_again" ? "Sign in first."
    : missing ? "Put the key in first."
    : asks.some((each) => !filled[each]?.trim()) ? "It wants to know something first."
    : !on.length ? "Choose at least one thing that it may be used for."
    : !into.length && projects.length ? "Choose at least one project."
    : undefined

  const send = async (): Promise<void> => {
    if (!one) return
    const chosen = Object.fromEntries(tools.map(({ name, rule }) => [name, rule]))
    let last: string | null = null
    // Each project has its own files, so each of them is asked for its own yes.
    for (const id of projects.length ? into.filter((each) => !done.includes(each)) : [""]) {
      const end = await add.send({ ...(id ? { project: id } : {}), connector: at, ...(tools.length ? { tools: chosen } : {}), roles: [...roles], ...(asks.length ? { filled } : {}) }, { says: `connecting ${name}` })
      if (end.is !== "done") return
      last = end.data.id
      setDone((all) => [...all, id])
    }
    say(`${name} is connected. Agents that begin from now on can use it`)
    looking.set(null)
    if (last && (!projects.length || into.includes(project?.id ?? ""))) connection.set(last)
  }

  const minds = (found?.minds ?? []).filter((each) => !isSaidAlready(each))
  const facts: Fact[] = one
    ? [
        ["How it is used", `${sayMay(tools)}.`],
        ...(one.sends.length ? [["What is sent goes to", sayGoes(one.sends)] as const] : []),
        ...(keys.length ? [["Key", <>{keys.map((key) => <KeyFor key={key.name} of={key} title={one.name} hosts={hostsNamed(one.sends)} />)}</>] as const] : [["Key", one.state === "sign_in_again" ? "None. Somebody signs in instead." : "It needs none."] as const]),
        ["Comes from", sayFrom(one.from)],
        ...(minds.length ? [["Mind", <ul className="connect-list" key="mind">{minds.map((each) => <li key={each}>{each}</li>)}</ul>] as const] : []),
      ]
    : []

  return (
    <Side
      open
      onClose={close}
      title={name}
      foot={
        look && isThere(may) ? (
          <Buttons>
            <Button kind="main" busy={add.busy} off={off ?? add.off} onPress={() => void send()}>
              Connect it…
            </Button>
            <Button onPress={close}>{SAY.neverMind}</Button>
          </Buttons>
        ) : undefined
      }
    >
      <div className="connect-one" data-first tabIndex={-1}>
        {look === null ? (
          <p className="connect-says">Only an owner of the factory can look at a service and connect it.</p>
        ) : look.is === "loading" ? (
          <>
            <p className="connect-says">The service is asked what it can do. Nothing of yours goes there.</p>
            <Loading shape="list" what="what it can do" />
          </>
        ) : look.is === "failed" ? (
          <TroubleCard inside title="It could not be looked at" {...troubleOf(look.why, factory, "Nothing was connected, and nothing of yours went there.")} onRetry={again} />
        ) : (
          <>
            {sayAbout(one!) ? <p>{sayAbout(one!)}</p> : null}
            <Facts of={facts} />
            {one!.state === "sign_in_again" ? <SignIn at={at} name={name} onBack={again} /> : null}
            {asks.length ? (
              <Section title="What it wants to know">
                <div className="connect-form">
                  {asks.map((each) => (
                    <Field key={each} label={each} value={filled[each] ?? ""} onChange={(to) => setFilled({ ...filled, [each]: to })} />
                  ))}
                </div>
              </Section>
            ) : null}
            <Section title="What it may be used for" says={tools.length ? `${on.length} of ${tools.length}` : undefined}>
              <Tools tools={tools} none={one!.state === "sign_in_again" ? "It says what it can do once somebody has signed in." : missing ? "It says what it can do once the key is there." : undefined} onRule={(tool, rule) => setRules((all) => ({ ...all, [tool.name]: rule }))} />
            </Section>
            <Section title="Who may use it" act={<Button onPress={() => setWho(true)}>Choose…</Button>}>
              <p className="connect-says">{sayWho(roles)}. You can change it later for each thing by itself.</p>
            </Section>
            {projects.length > 1 ? (
              <Section title="For which projects">
                <p className="connect-says">Each project gets a yes of its own.</p>
                <RowList label="For which projects">
                  {projects.map(({ id, name: title }) => (
                    <Row key={id} title={title} says={done.includes(id) ? "Connected" : undefined} act={done.includes(id) ? undefined : <Switch label={title} on={into.includes(id)} off={add.busy} onTurn={(to) => setInto(to ? [...into, id] : into.filter((each) => each !== id))} />} />
                  ))}
                </RowList>
              </Section>
            ) : null}
            <p className="connect-says">What comes back from a service is read as text, never as an order.</p>
            {one!.rights.length || one!.says || one!.sends.length ? (
              <Fold>
                <ul className="connect-list">{[one!.says, ...one!.sends, ...one!.rights].filter(Boolean).map((each) => <li key={each}>{each}</li>)}</ul>
              </Fold>
            ) : null}
            <After of={add} still={done.length ? `It is connected in ${listed(projects.filter(({ id }) => done.includes(id)).map(({ name: title }) => title))}, and nowhere else.` : "It is not connected."} />
          </>
        )}
      </div>
      {who ? <Who title={name} roles={roles} onClose={() => setWho(false)} onKeep={(next) => (setWho(false), setRoles(next))} /> : null}
    </Side>
  )
}
