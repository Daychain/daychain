// Putting in a key. Here somebody says what it is for and where it may go, and nothing else: this page has no field for the
// value. That is typed in a window of the desktop app, or for the command on the computer of the factory.

import { IconCopy } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { copy } from "../actions"
import { useCanSoon } from "../change/soon"
import { useFactory } from "../here"
import { useAround } from "../settings/around"
import { Wrong } from "../start/Shape"
import { isNear, THIS } from "../start/where"
import { useStore } from "../store"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Segments } from "../ui/Choices"
import { Facts, Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { After } from "./After"
import { putting, type Putting, type Wanted } from "./asked"
import { commandFor, hostsIn, isName, nameFrom, typeKey, useKeyDoor } from "./keys"
import { listed } from "./say"
import { Text } from "./Text"
import { isThere, useAll, useDo, useLooking } from "./use"

const KINDS: readonly { id: Wanted["kind"]; name: string }[] = [{ id: "key", name: "A key" }, { id: "password", name: "A password" }, { id: "client", name: "Name and key of an app" }]

/** Whether a key can be put in from here at all: by the window of the app, or by the command that this factory knows. */
export function useMayPut(): boolean {
  const { project } = useAround()
  return isThere(useCanSoon("secrets.remove", project?.id))
}

/** Once on each page that can lead to it. */
export function PutKey() {
  const asked = useStore(putting, (all) => all)
  return asked ? <Form key={`${asked.do} ${asked.name}`} asked={asked} /> : null
}

function Form({ asked }: { asked: Putting }) {
  const factory = useFactory()
  const { project } = useAround()
  const window = useKeyDoor(factory)
  const { list } = useAll("secrets.list", project ? { project: project.id } : {}, project?.id)
  const prepare = useDo("secrets.prepare", project?.id)
  const [about, setAbout] = useState(asked.about)
  const [where, setWhere] = useState(asked.hosts.join("\n"))
  const [kind, setKind] = useState(asked.kind)
  const [own, setOwn] = useState<string | null>(asked.name || null)
  const [open, setOpen] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  // The command is on the screen, and we look whether the key arrived.
  const [command, setCommand] = useState<string | null>(null)
  const replaces = asked.do === "replace"
  const name = own ?? (about.trim() ? nameFrom(about) : "")
  const door = window && !isName(name) && replaces ? "command" : window
  const { hosts, wrong: bad } = hostsIn(where)
  const there = (list.data?.items ?? []).find((each) => each.name === name && each.state !== "missing") ?? null
  const taken = !replaces && !asked.fixed && !!there && command === null
  const missing = replaces ? null : !about.trim() ? "Write what it is for." : !isName(name) ? "Its name begins with a letter, and has only letters, digits and “_”." : taken ? "There is a key with this name already." : bad.length ? "One of the addresses is none." : !hosts.length && kind !== "password" ? "Write where it may go." : null
  const form: Putting = { do: there ? "replace" : asked.do, name, about: about.trim(), hosts, kind }
  const close = (): void => putting.set(null)
  const saved = (): void => {
    say(replaces ? `“${about || name}” has a new value` : `“${about || name}” is in the vault`)
    close()
  }

  // Only what changed since the command stood here counts: for a new value of an old key there is an entry already.
  const before = useRef<number | null | undefined>(undefined)
  useLooking(command !== null, ["secrets.change"])
  const at = there?.set ?? null
  const ready = there?.state === "ready"
  useEffect(() => {
    if (command !== null && ready && at !== before.current) saved()
  }, [command, ready, at])

  const go = async (): Promise<void> => {
    setWrong(null)
    let known = replaces || !!list.data?.items.some((each) => each.name === name)
    if (!known && prepare.drawn) {
      const end = await prepare.send({ ...(project ? { project: project.id } : {}), name, about: form.about, hosts, kind }, { says: "what the key is for" })
      if (end.is !== "done") return
      known = true
    }
    if (door === "command") {
      before.current = at
      return setCommand(commandFor(form, known))
    }
    setOpen(true)
    const end = await typeKey(factory, form)
    setOpen(false)
    if (end.is === "no") return setWrong(end.why)
    // Closed without a value: what was written here stays, so it can be tried again.
    if (end.is === "closed") return
    saved()
  }

  return (
    <Window
      open
      onClose={close}
      title={replaces ? `A new value for “${about || name}”` : asked.fixed ? `The key for ${about || name}` : "Put in a key"}
      foot={
        command === null ? (
          <Buttons>
            <Button kind="main" busy={prepare.busy || open} off={missing ?? prepare.off ?? (door === null ? "One moment." : undefined)} onPress={() => void go()}>
              {door === "command" ? "Show me the command" : kind === "password" ? "Type the password…" : "Type the key…"}
            </Button>
            <Button onPress={close}>{SAY.neverMind}</Button>
          </Buttons>
        ) : (
          <Buttons>
            <Button onPress={close}>Close</Button>
          </Buttons>
        )
      }
    >
      {command === null ? (
        <div className="connect-form">
          <p className="connect-says">{door === "command" ? "This page never sees the value. You type it once, on the computer of the factory." : `This page never sees the value. You type it once, in a window of ${THIS}.`} After that nobody can read it: not an agent, not an outside agent, and not you.</p>
          {replaces ? (
            <Facts of={[["May go to", hosts.length ? listed(hosts) : "No address on the internet"], ["The old value", "It is gone from the vault at once. At the service it still works until you end it there."]]} />
          ) : (
            <div className="connect-form">
              {asked.fixed ? null : <Field label="What it is for" value={about} onChange={setAbout} example="Sending mails" wrong={taken && own === null ? "There is a key for this already. Say it in other words, or put a new value into the old one." : undefined} first />}
              <Segments label="What it is" of={KINDS} value={kind} onChoose={setKind} />
              <Text label="The only addresses it may go to" plain rows={2} value={where} onChange={setWhere} example="api.mail.example.com" says={kind === "password" ? "Leave it empty when it goes to no address on the internet." : "One on each line. It is sent to these and nowhere else."} wrong={bad.length ? `“${bad[0]}” is no address. It looks like api.mail.example.com.` : undefined} />
              {asked.fixed ? null : (
                <Fold>
                  <Field label="Its name in the files" value={name} onChange={(to) => setOwn(to.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))} example="SENDING_MAILS" says="This is what the files of the factory call it. You can leave it as it is." wrong={taken && own !== null ? "There is a key with this name already. Give this one another name." : undefined} />
                </Fold>
              )}
            </div>
          )}
          {open ? <p className="connect-says" role="status">The window is open. Come back here when you are done.</p> : null}
          <After of={prepare} still="Nothing was put in." />
          {wrong ? <Wrong what={`Nothing was put in. ${wrong}`} /> : null}
        </div>
      ) : (
        <div className="connect-form">
          <p className="connect-says">{isNear(factory) ? `Paste this into the Terminal of ${THIS}.` : "Paste this into a terminal on the computer where the factory runs."} It asks for the value, and does not show what you type.</p>
          <div className="connect-command">
            <code>{command}</code>
            <Button icon={IconCopy} onPress={() => void copy(command, "The command")}>
              Copy
            </Button>
          </div>
          <p className="connect-says" role="status">This window closes by itself when the key is there.</p>
        </div>
      )}
    </Window>
  )
}
