// One key, from the right: what it is for, who used it and where it went, what it may never do, a new value for it, and its end.

import { useState } from "react"
import { useList, type Got, type Listed, type ListName } from "../calls"
import { useCanSoon } from "../change/soon"
import { Moment } from "../every/Moment"
import { exactTime, useNow } from "../format"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { useAround } from "../settings/around"
import { Read } from "../settings/Read"
import { createStore, useStore } from "../store"
import { say, setQuestion } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { When } from "../ui/When"
import { Window } from "../ui/Window"
import { After } from "./After"
import { connection, secret } from "./asked"
import { hostsIn } from "./keys"
import { useMayPut } from "./PutKey"
import { listed } from "./say"
import { endsSoon, IS, KIND, replacing, sayOf, sayPlace, titleOf, upper, userOf, type Secret } from "./secrets"
import { Side } from "./Side"
import { isThere, useDo, type Row as Of } from "./use"
import { useNamed } from "./named"
import "../styles/every.css"

const PART = 25

/** What stopped with a key that was deleted, and where it has to be ended as well. It stays until somebody read it. */
export const gone = createStore<{ title: string; stopped: readonly string[]; next: string | null } | null>(null)
export function Gone() {
  const now = useStore(gone, (all) => all)
  const named = useNamed()
  if (!now) return null
  const close = (): void => gone.set(null)
  return (
    <Window open onClose={close} title={`“${now.title}” is deleted`} foot={<Buttons><Button onPress={close}>Close</Button></Buttons>}>
      <Facts
        of={[
          ["Here", "The value is gone. Nobody can use it any more or get it back."],
          ["What stopped", now.stopped.length ? upper(listed(now.stopped.map((each) => userOf(each, named)))) : "Nothing. Nobody was using it."],
          ["At the service", now.next ? `The key itself still works there until you end it: ${now.next}` : "The key itself still works there until you end it at the service."],
        ]}
      />
    </Window>
  )
}

export function Key({ all }: { all: readonly Secret[] }) {
  const open = useStore(secret, (id) => id)
  const shown = all.find(({ id }) => id === open) ?? null
  const [last, setLast] = useState<Secret | null>(shown)
  if (shown && shown !== last) setLast(shown)
  return shown ? <Sheet key={shown.id} of={shown} /> : <Side open={false} onClose={close} title={last ? titleOf(last) : "A key"}>{null}</Side>
}
const close = (): void => secret.set(null)

function Sheet({ of }: { of: Secret }) {
  const { project } = useAround()
  const factory = useFactory()
  const now = useNow()
  const named = useNamed()
  const mayPut = useMayPut()
  const at = { ...(project ? { project: project.id } : {}), name: of.name }
  const test = useDo("secrets.test", project?.id)
  const remove = useDo("secrets.remove", project?.id)
  const is = IS[of.state]
  const here = !of.place || of.place === "file"
  const users = [...new Set((of.usedBy ?? []).map((each) => userOf(each, named)))]
  const signIn = of.kind === "sign_in" ? (of.usedBy ?? []).find((each) => each.startsWith("connector "))?.slice(10) : undefined
  const ends = of.ends ? <span key="ends"><When at={of.ends} withTime />{of.ends < now ? ". That is over." : endsSoon(of, now) ? ". Put in a new one before that." : ""}</span> : null
  const facts: Fact[] = [
    ...(of.usedBy ? [["Used by", users.length ? upper(listed(users)) : "Nothing at the moment"] as const] : []),
    ...(of.lastUsed !== undefined ? [["Last used", of.lastUsed ? <When key="last" at={of.lastUsed} withTime /> : "Never so far"] as const] : []),
    ...(of.hosts ? [["May go to", of.hosts.length ? `${listed(of.hosts)}, and nowhere else` : "No address on the internet"] as const] : []),
    ...(of.set ? [["Put in", <When key="set" at={of.set} withTime />] as const] : []),
    ...(of.ends !== undefined ? [["Ends", ends ?? "The service did not say when"] as const] : []),
    ["For", sayOf(of)],
    ...(of.place ? [["Kept", sayPlace(of.place)] as const] : []),
  ]
  const end = (): void =>
    setQuestion({
      title: `Delete “${titleOf(of)}”?`,
      text: `${users.length ? `${upper(listed(users))} cannot use it from then on. ` : "Nothing uses it at the moment. "}Nobody can get the value back: not an agent, not you. At the service the key itself still works until you end it there, and we say where.`,
      yes: "Delete the key",
      no: "Keep it",
      run: () =>
        void remove.send(at, { says: "deleting the key" }).then((done) => {
          if (done.is !== "done") return
          gone.set({ title: titleOf(of), stopped: done.data.stopped, next: done.data.next })
          close()
        }),
    })
  return (
    <Side
      open
      onClose={close}
      title={titleOf(of)}
      foot={
        mayPut || test.drawn || remove.drawn ? (
          <Buttons
            aside={
              remove.drawn && here && of.state !== "missing" ? (
                <Button kind="bare" busy={remove.busy} off={remove.off} onPress={end}>
                  Delete it…
                </Button>
              ) : undefined
            }
          >
            {signIn ? (
              <Button
                onPress={() => {
                  close()
                  goPage(factory, "connections")
                  connection.set(signIn)
                }}
              >
                {of.state === "sign_in_again" ? "Sign in again…" : "Look at the connection"}
              </Button>
            ) : mayPut && here && of.state !== "closed" ? (
              <Button onPress={() => replacing(of)}>{is.act ?? "Replace it"}…</Button>
            ) : null}
            {test.drawn && of.state !== "missing" && of.state !== "closed" ? (
              <Button kind="bare" busy={test.busy} off={test.off} onPress={() => void test.send(at, { says: "trying the key" }).then((done) => void (done.is === "done" && say(done.data.state === "ready" ? `“${titleOf(of)}” works` : `“${titleOf(of)}”: ${IS[done.data.state].says.toLowerCase()}`)))}>
                Try whether it works
              </Button>
            ) : null}
          </Buttons>
        ) : undefined
      }
    >
      <div className="connect-one">
        <p className="connect-how" data-first tabIndex={-1}>
          <StateMark of={is.mark} quiet />
          <span>
            <b>{is.says}.</b> {is.means}
          </span>
        </p>
        <After of={test} still="It could not be tried." />
        <After of={remove} still="It is still there." />
        <Facts of={facts} />
        <p className="connect-says">The value cannot be shown, copied or changed by anybody. It can only be replaced by a new one, or deleted.</p>
        {here || of.place === undefined ? null : <p className="connect-says">It is not kept here, so a new value is put in at that place.</p>}
        <Uses of={of} />
        <Edit of={of} />
        <Fold>
          <Facts of={[["Name in the files", of.name], ...(of.kind ? [["What it is", KIND[of.kind]] as const] : [])]} />
        </Fold>
      </div>
    </Side>
  )
}

function Uses({ of }: { of: Secret }) {
  const { project } = useAround()
  const named = useNamed()
  const can = isThere(useCanSoon("secrets.used", project?.id))
  const [got, readMore] = useList("secrets.used" as ListName, (can ? { ...(project ? { project: project.id } : {}), name: of.name, limit: PART } : null) as never)
  const list = got as unknown as Got<Listed<Of<"secrets.used">>>
  if (!can) return null
  return (
    <Section title="Where it was used">
      <Read of={list} what="Where it was used" holds="Every use is written down all the same.">
        {({ items, more }) =>
          items.length ? (
            <>
              <RowList label="Where it was used">
                {items.map((use, i) => (
                  <Row key={`${use.at}/${i}`} lead={<StateMark of={use.ok ? "done" : "wrong"} quiet />} title={upper(userOf(use.by, named))} says={use.ok ? `Went to ${use.host || "a program of the factory"}` : `Was not let through${use.host ? ` to ${use.host}` : ""}`} end={<When at={use.at} withTime />} />
                ))}
              </RowList>
              {more ? (
                <div className="connect-more">
                  <Button onPress={readMore}>Show earlier ones too</Button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="connect-says">Nobody has used it yet.</p>
          )
        }
      </Read>
    </Section>
  )
}

/** What can be changed without the value: what it is for, where it may go, and when it ends. */
function Edit({ of }: { of: Secret }) {
  const { project } = useAround()
  const change = useDo("secrets.change", project?.id)
  const [about, setAbout] = useState(of.about)
  const [where, setWhere] = useState((of.hosts ?? []).join(", "))
  const [ends, setEnds] = useState<number | undefined>(of.ends ?? undefined)
  if (!change.drawn || of.state === "missing") return null
  const { hosts, wrong } = hostsIn(where)
  const before = of.hosts ?? []
  const next = {
    ...(about.trim() && about.trim() !== of.about ? { about: about.trim() } : {}),
    ...(of.hosts && (hosts.length !== before.length || hosts.some((host) => !before.includes(host))) ? { hosts } : {}),
    ...(ends !== (of.ends ?? undefined) ? { ends: ends ?? null } : {}),
  }
  const further = !!next.hosts?.some((host) => !before.includes(host))
  const off = wrong.length ? "One of the addresses is none." : !Object.keys(next).length ? "Nothing is different yet." : of.hosts && !hosts.length && of.kind !== "password" ? "It needs one address at least." : change.off
  const send = async (): Promise<void> => {
    const end = await change.send({ ...(project ? { project: project.id } : {}), name: of.name, ...next }, { says: "your change" })
    if (end.is === "done") say("Saved")
  }
  return (
    <Fold name="Change what it is for, where it may go, or when it ends">
      <div className="connect-form">
        <Field label="What it is for" value={about} onChange={setAbout} />
        {of.hosts ? <Field label="The only addresses it may go to" value={where} onChange={setWhere} says="With a comma between them. Another one needs a yes." wrong={wrong.length ? `“${wrong[0]}” is no address. It looks like api.mail.example.com.` : undefined} /> : null}
        <div>
          <p className="field-name">When it ends{ends ? <span className="connect-says">, {exactTime(ends)}</span> : null}</p>
          <Moment label="When it ends" field="ends" ahead value={ends} onChange={setEnds} wrong={false} />
        </div>
        <Buttons>
          <Button busy={change.busy} off={off} onPress={() => void send()}>
            {further ? "Let it go there as well…" : "Keep it like this"}
          </Button>
        </Buttons>
        <After of={change} still="It stays as it was." />
      </div>
    </Fold>
  )
}
