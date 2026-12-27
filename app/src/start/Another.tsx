// Another model than those that were found: a program with a sign-in of its own, a server for models on the computer of the
// factory, or an address. An address with a key needs the vault: a key is never typed here.

import { useState } from "react"
import type { Input } from "../../../api/operations"
import { openPage } from "../ask/confirm"
import { useCan, useChange } from "../calls"
import { Button, Buttons } from "../ui/Button"
import { Switch } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import type { Line } from "./choose"
import { useLook } from "./look"
import { useWhy, Wrong } from "./Shape"

/** What there is behind "Another one", in words. Null: nothing, and then it is not drawn. */
export function useOthers(rest: readonly Line[], place: string): string | null {
  // An older factory does not have it, and only an owner may do it.
  const address = useCan("providers.add") === "yes"
  const all = [rest.some(({ program }) => program) ? "a program with a plan of your own" : "", rest.some(({ program }) => !program) ? `a model on ${place}` : "", address ? "an address in your network" : ""].filter(Boolean)
  const says = new Intl.ListFormat("en", { type: "disjunction" }).format(all)
  return says ? says[0]!.toUpperCase() + says.slice(1) : null
}

export function Another({ rest, place }: { rest: readonly Line[]; place: string }) {
  return (
    <div className="start-box">
      {rest.length ? (
        <RowList label="Others that can work">
          {rest.map((line) => (
            <Other key={line.id} line={line} place={place} />
          ))}
        </RowList>
      ) : null}
      <Address />
    </div>
  )
}

/** The pages of those who make the programs. Nothing is put on a computer from here. */
const PAGES: Record<string, string> = { "claude-code": "https://claude.com/claude-code", codex: "https://openai.com/codex" }

/** Asked for by a person, the factory looks at this moment. By itself it looks once in a while. */
function Other({ line, place }: { line: Line; place: string }) {
  const can = useCan("providers.test")
  const look = useLook(line.id)
  const { found, why } = look
  const idle = line.program ? `It works with the plan that you have already. Put it on ${place} first.` : `It needs no account, and what it reads stays on ${place}.`
  return (
    <Row
      lead={<StateMark of={found?.state === "ok" ? "done" : found || why ? "stuck" : "todo"} quiet />}
      title={line.name}
      says={found ? (found.state === "ok" ? "It answers. It stands above in a moment." : found.says) : why ? `${why.what} ${why.now}` : idle}
      act={
        <>
          {PAGES[line.id] ? (
            <Button kind="bare" onPress={() => openPage(PAGES[line.id]!)}>
              Where to get it
            </Button>
          ) : null}
          {can === "yes" ? (
            <Button busy={look.busy} onPress={look.go}>
              Look for it
            </Button>
          ) : null}
        </>
      }
    />
  )
}

/** "My models" as the factory writes it: "my-models". */
const shortName = (name: string): string => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)

function Address() {
  const can = useCan("providers.add")
  const add = useChange("providers.add")
  const [name, setName] = useState("")
  const [url, setUrl] = useState("")
  const [mine, setMine] = useState(true)
  const why = useWhy(add.now)
  if (can !== "yes") return null
  const good = URL.canParse(url.trim()) && /^https?:$/.test(new URL(url.trim()).protocol)
  const send = (): void => {
    if (!good || !shortName(name)) return
    const input: Input<"providers.add"> = { name: shortName(name), speaks: "openai", url: url.trim(), local: mine }
    void add.send(input, { says: "the new address" })
  }
  return (
    <div className="start-address">
      <p>
        <b>At an address.</b> A server in your network that answers the way OpenAI does.
      </p>
      <Field label="What do you call it?" value={name} onChange={setName} example="Office server" />
      <Field label="Its address" type="url" value={url} onChange={setUrl} example="http://models.local:8000/v1" wrong={url.trim().length > 8 && !good ? "An address begins with http:// or https://." : undefined} onEnter={send} />
      <div className="start-setting">
        <span>
          <b>It is ours</b>
          <span>It runs in our own network. What the models read does not leave it.</span>
        </span>
        <Switch label="It is ours" on={mine} onTurn={setMine} />
      </div>
      {why ? <Wrong {...why} /> : null}
      <Buttons>
        <Button busy={add.busy} off={good && shortName(name) ? undefined : "It needs a name and an address."} onPress={send}>
          {add.now.is === "done" ? "Add another one" : "Add it"}
        </Button>
      </Buttons>
    </div>
  )
}
