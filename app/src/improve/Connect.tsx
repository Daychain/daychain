// Connecting a repository, or giving it another key. The key itself is never typed here: this names one that is in the vault.

import { useState } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { useCan } from "../calls"
import { useReadSoon } from "../change/soon"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { Wrong } from "../start/Shape"
import { typeOf } from "../tabs"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import type { Tracker } from "./GitHub"
import { useAct } from "./read"

/** As the vault takes a name. */
const NAME = /^[A-Za-z][A-Za-z0-9_.-]{0,119}$/
/** How the factory says that a key opens more than it has to. A person can use it all the same. */
const MORE = /opens far more than/

/** `of`: it is connected, and gets another key. Then it is a window. */
export function Connect({ project, of, onClose }: { project: string; of?: Tracker; onClose?: () => void }) {
  const factory = useFactory()
  const may = useCan(of ? "issues.change_key" : "issues.connect", project)
  const connect = useAct("issues.connect", project)
  const rekey = useAct("issues.change_key", project)
  const { now, busy, why } = of ? rekey : connect
  const keys = useReadSoon("secrets.list", { project }, project)
  const [place, setPlace] = useState("")
  const [typed, setTyped] = useState("")
  const [picked, setPicked] = useState<string | null>(null)
  const ready = (keys?.data?.items ?? []).filter(({ kind, state, name }) => kind === "key" && state === "ready" && name !== of?.secret)
  const secret = ready.length ? (picked ?? "") : typed.trim()
  const more = now.is === "no" && MORE.test(now.why.detail)

  if (may === "role") return <Section title="No repository is connected">{<p className="improve-text">An owner of the factory can connect one.</p>}</Section>
  if (may === "no" || may === "unknown") return null
  const off = may === "away" ? "The factory does not answer now." : !of && !place.trim() ? "Write which repository." : !secret ? "Say which key." : !NAME.test(secret) ? "That is no name of a key. It looks like GARDEN_ISSUES." : undefined
  const go = async (evenSo = false): Promise<void> => {
    if (off !== undefined) return
    const even = evenSo ? { evenSo: true } : {}
    const end = of ? await rekey.send({ project, secret, ...even }, { says: "the other key" }) : await connect.send({ project, place: place.trim(), secret, ...even }, { says: "the connection" })
    if (end.is !== "done") return
    say(of ? "The other key is used from now on" : `${end.data.name} is connected. Nothing comes in or goes out before you switch it on.`)
    onClose?.()
  }
  const vault = typeOf("vault")?.page ? (
    <Button kind="link" onPress={() => goPage(factory, "vault")}>
      Open the vault
    </Button>
  ) : null
  const fields = (
    <div className="improve-form">
      {of ? null : <Field label="Which repository" value={place} onChange={setPlace} example="garden/shop" says="Its owner and its name, or its address on GitHub." />}
      {ready.length ? (
        <div className="improve-which">
          <p className="field-name">Which key from the vault</p>
          <Choices label="Which key from the vault" of={ready.map(({ name, about }) => ({ id: name, title: about || name, says: about ? name : undefined }))} value={picked} onChoose={setPicked} />
          {vault}
        </div>
      ) : (
        <Field
          label="The name of the key in the vault"
          value={typed}
          onChange={setTyped}
          example="GARDEN_ISSUES"
          says={
            <>
              Only its name. The key itself is never typed on a page. Make one on GitHub that is for this repository alone and may read and write its issues. {vault}
            </>
          }
          onEnter={() => void go()}
        />
      )}
      {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
      {why ? (
        <Wrong
          {...why}
          act={
            more ? (
              <Button busy={busy} onPress={() => void go(true)}>
                Use it all the same
              </Button>
            ) : undefined
          }
        />
      ) : null}
    </div>
  )
  const press = (
    <Button kind="main" busy={busy} off={off} onPress={() => void go()}>
      {of ? "Use this key" : "Connect it"}
    </Button>
  )
  if (of)
    return (
      <Window
        open
        onClose={() => onClose?.()}
        title={`Another key for ${of.name}`}
        foot={
          <Buttons>
            {press}
            <Button kind="bare" onPress={onClose}>
              {SAY.neverMind}
            </Button>
          </Buttons>
        }
      >
        {fields}
      </Window>
    )
  return (
    <Section title="Connect a repository">
      <p className="improve-text">Nothing comes in and nothing goes out by this alone. You switch on afterwards what you want.</p>
      {fields}
      <Buttons>{press}</Buttons>
    </Section>
  )
}
