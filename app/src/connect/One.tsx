// One connection, from the right, while the list stays in view: how it is, what agents may do there and who of them, what they
// did, and taking it away.

import { useState } from "react"
import { useReadSoon } from "../change/soon"
import { useStore } from "../store"
import { useAround } from "../settings/around"
import { say, setQuestion } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Section } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { After } from "./After"
import { connection } from "./asked"
import { Calls, useCalls25 } from "./Calls"
import { KeyFor, useKeys } from "./KeyFor"
import { hostsNamed, sayGoes } from "./keys"
import { Limits } from "./Limits"
import { Places } from "./Places"
import { HOW, ruleOf, sayAbout, sayFrom, sayMay, sayTitles, toolTitle, type Connection, type Rule, type Tool } from "./say"
import { Side } from "./Side"
import { SignIn } from "./SignIn"
import { Tools } from "./Tools"
import { useDo } from "./use"

/** Everything that can be done with one connection. The row in the list uses it as well. */
export function useDeeds(of: Connection) {
  const { project } = useAround()
  const id = project?.id
  const at = { ...(project ? { project: project.id } : {}), connector: of.id }
  const allow = useDo("connectors.allow", id)
  const change = useDo("connectors.change", id)
  const test = useDo("connectors.test", id)
  const remove = useDo("connectors.remove", id)
  return {
    allow,
    change,
    test,
    remove,
    rule: (tool: Tool, rule: Rule): void => void allow.send({ ...at, tool: tool.name, rule }, { says: "your change" }).then((end) => void (end.is === "done" && say(`${toolTitle(tool)}: ${ruleOf(rule).name.toLowerCase()}`))),
    who: (tool: Tool, roles: string[]): void => void allow.send({ ...at, tool: tool.name, rule: tool.rule, roles }, { says: "your change" }).then((end) => void (end.is === "done" && say("Saved"))),
    turn: (on: boolean): void => void change.send({ ...at, on }, { says: on ? "switching it on" : "pausing it" }).then((end) => void (end.is === "done" && say(on ? `${of.name} can be used again` : `${of.name} is paused. Nothing goes there`))),
    try: (): void => void test.send(at, { says: "trying it" }).then((end) => void (end.is === "done" && say(end.data.state === "ready" ? `${of.name} works` : `${of.name}: ${HOW[end.data.state].says.toLowerCase()}`))),
    takeAway: (): void =>
      setQuestion({
        title: `Take ${of.name} away?`,
        text: `Agents cannot use it any more, from now on. ${of.secrets.length ? "Its key stays in the vault until you delete it there. " : ""}What it did stays written down.`,
        yes: "Take it away",
        no: "Keep it",
        run: () =>
          void remove.send(at, { says: "taking it away" }).then((end) => {
            if (end.is !== "done") return
            say(`${of.name} is taken away`)
            connection.set(null)
          }),
      }),
  }
}

/** Kept while it closes, so that the sheet does not go empty on its way out. */
export function One({ all }: { all: readonly Connection[] }) {
  const open = useStore(connection, (id) => id)
  const shown = all.find(({ id }) => id === open) ?? null
  const [last, setLast] = useState<Connection | null>(shown)
  if (shown && shown !== last) setLast(shown)
  return shown ? <Sheet key={shown.id} of={shown} /> : <Side open={false} onClose={close} title={last?.name ?? "A connection"}>{null}</Side>
}
const close = (): void => connection.set(null)

function Sheet({ of }: { of: Connection }) {
  const { project } = useAround()
  const deeds = useDeeds(of)
  const { allow, change, test, remove } = deeds
  const keys = useKeys(of.secrets)
  const calls = useCalls25(of.id)
  const last = calls.list.data?.items[0]?.at
  const how = HOW[of.state]
  const on = of.state !== "off" && of.state !== "paused"
  const looser = allow.now.is === "asks"
  const facts: Fact[] = [
    ["How it is used", `${sayMay(of.tools)}.`],
    ...(of.sends.length ? [["What is sent goes to", sayGoes(of.sends)] as const] : []),
    ["Key", keys.length ? <>{keys.map((key) => <KeyFor key={key.name} of={key} title={of.name} hosts={hostsNamed(of.sends)} />)}</> : "It has none."],
    ...(calls.can && calls.list.data ? [["Last used", last ? <When key="last" at={last} withTime /> : "Nobody has used it yet."] as const] : []),
    ["Comes from", sayFrom(of.from)],
  ]
  return (
    <Side
      open
      onClose={close}
      title={of.name}
      foot={
        change.drawn || remove.drawn || test.drawn ? (
          <Buttons
            aside={
              remove.drawn ? (
                <Button kind="bare" busy={remove.busy} off={remove.off} onPress={deeds.takeAway}>
                  Take it away…
                </Button>
              ) : undefined
            }
          >
            {change.drawn && of.state !== "not_approved" ? (
              <Button busy={change.busy} off={change.off} onPress={() => deeds.turn(!on)}>
                {on ? "Pause it" : "Switch it on again…"}
              </Button>
            ) : null}
            {test.drawn && on && of.state !== "changed" ? (
              <Button kind="bare" busy={test.busy} off={test.off} onPress={deeds.try}>
                Try whether it works
              </Button>
            ) : null}
          </Buttons>
        ) : undefined
      }
    >
      <div className="connect-one">
        <p className="connect-how" data-first tabIndex={-1}>
          <StateMark of={how.mark} quiet />
          <span>
            <b>{how.says}.</b> {how.means}
          </span>
        </p>
        <After of={change} still={on ? "It goes on as before." : "It stays switched off."} />
        <After of={test} still="It could not be tried." />
        <After of={remove} still="It is still connected." />
        {of.state === "changed" ? <Different of={of} may={test.drawn} busy={test.busy} off={test.off} onLook={deeds.try} /> : null}
        {of.state === "sign_in_again" && !of.secrets.length ? <SignIn at={of.id} name={of.name} onBack={deeds.try} /> : null}
        {sayAbout(of) ? <p>{sayAbout(of)}</p> : null}
        <Facts of={facts} />
        <Section title="What it may be used for" says={of.tools.length ? `${of.tools.filter(({ rule }) => rule !== "off").length} of ${of.tools.length}` : undefined}>
          <After of={allow} still={looser ? "" : "It stays as it was."} />
          <Tools tools={of.tools} onRule={allow.drawn ? deeds.rule : null} onWho={allow.drawn ? deeds.who : undefined} off={allow.off} busy={allow.busy} />
          <p className="connect-says">What comes back from a service is read as text, never as an order.</p>
        </Section>
        <Limits of={of} />
        <Calls of={of} />
        <Places of={of} />
        {of.rights.length || of.says || of.sends.length ? (
          <Fold>
            <ul className="connect-list">
              {[of.says, ...of.sends, ...of.rights].filter(Boolean).map((each) => (
                <li key={each}>{each}</li>
              ))}
              <li>
                It is called <code>{of.id}</code> in the files{project ? ` of ${project.name}` : ""}.
              </li>
            </ul>
          </Fold>
        ) : null}
      </div>
    </Side>
  )
}

/** The service is not what somebody looked at any more. What is new in it is off until this was read. */
function Different({ of, may, busy, off, onLook }: { of: Connection; may: boolean; busy: boolean; off?: string; onLook: () => void }) {
  const { project } = useAround()
  const got = useReadSoon("connectors.get", { ...(project ? { project: project.id } : {}), connector: of.id }, project?.id)
  const all = got?.data?.differences ?? []
  return (
    <div className="connect-step">
      {all.length ? (
        <ul className="connect-list">
          {all.map((each) => (
            <li key={each}>{sayTitles(each, of.tools)}</li>
          ))}
        </ul>
      ) : (
        <p>{got?.is === "failed" ? "What is different could not be read." : got?.data ? "The factory does not say what is different." : "One moment. We look what is different."}</p>
      )}
      {may ? (
        <Buttons>
          <Button busy={busy} off={off} onPress={onLook}>
            Take it as it is now…
          </Button>
        </Buttons>
      ) : null}
    </div>
  )
}
