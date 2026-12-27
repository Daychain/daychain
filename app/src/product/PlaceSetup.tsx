// A new place where the product runs. First the factory looks whether the computer can carry it, and only then it offers one:
// what was found stands here before anything is made.

import { useEffect, useState } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { withoutCommands } from "./said"
import { SettingsField } from "./SettingsField"
import { Sure } from "./Sure"
import { useAct, useDoes } from "./read"
import { memoryIn, settingsIn } from "./words"

type Kind = "live" | "trial"
/** The same rule as in live/contract.ts: the name becomes part of the names of its containers and folders. */
const NAME = /^[a-z][a-z0-9-]{0,30}$/
const SERVER = /^[a-z_][a-z0-9_.-]*@[A-Za-z0-9.:[\]-]+$/i

/** What a new one is called when nobody says anything: the usual name, or that with a number. */
export function nameFor(kind: Kind, taken: readonly string[]): string {
  const usual = kind === "live" ? "live" : "trial"
  for (let i = 1; ; i++) if (!taken.includes(i === 1 ? usual : `${usual}-${i}`)) return i === 1 ? usual : `${usual}-${i}`
}

type Props = { project: string; taken: readonly string[]; open: boolean; onClose: () => void }

export function PlaceSetup({ project, taken, open, onClose }: Props) {
  const create = useAct("places.create", project)
  const look = useDoes("places.look", project)
  const [kind, setKind] = useState<Kind>("live")
  const [where, setWhere] = useState<"here" | "server">("here")
  const [server, setServer] = useState("")
  const [name, setName] = useState("")
  const [memory, setMemory] = useState("512 MB")
  const [text, setText] = useState("")
  /** For which computer the answer below is. Another one has to be looked at anew. */
  const [looked, setLooked] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    const first = taken.includes("live") ? "trial" : "live"
    ;(setKind(first), setName(nameFor(first, taken)), setWhere("here"), setServer(""), setMemory("512 MB"), setText(""), setLooked(null), look.again())
  }, [open])
  const at = where === "here" ? "" : server.trim()
  const there = where === "here" || SERVER.test(at)
  const found = looked === at && look.now.is === "done" ? look.now.data : null
  const mb = memoryIn(memory)
  const own = settingsIn(text)
  const wrongName = !NAME.test(name) ? "Small letters, numbers and lines between them, for example shop-live." : taken.includes(name) ? "There is a place with this name already." : null
  const right = !!found?.ok && !wrongName && mb !== null && mb >= 32 && "settings" in own
  const off = !there ? "Write which server first." : !found ? "Let the factory look first whether this computer can carry it." : !found.ok ? "This computer cannot carry it yet." : right ? undefined : "Something is not right yet."
  const lookAt = (): void => {
    setLooked(at)
    void look.send({ project, ...(at ? { server: at } : {}) }, { says: "looking at the computer" })
  }
  return (
    <Sure
      open={open}
      onClose={onClose}
      title="A place where your product runs"
      name="places.create"
      input={right ? { project, place: name, kind, ...(at ? { server: at } : {}), ...("settings" in own && Object.keys(own.settings).length ? { settings: own.settings } : {}), memoryMb: mb! } : null}
      of={create}
      yes="Make this place"
      says="the new place"
      off={off}
      onDone={() => say("The place is there. Nothing runs in it yet.")}
    >
      <div className="product-form">
        <Choices
          label="What it is for"
          of={[
            { id: "live", title: "For your customers", says: "What goes live there, they see." },
            { id: "trial", title: "To try things", says: "Your customers do not see it." },
          ]}
          value={kind}
          onChoose={(id) => (setKind(id as Kind), setName(nameFor(id as Kind, taken)))}
        />
        <Choices
          label="On which computer"
          of={[
            { id: "here", title: "On the computer of this factory", says: "It has to be on day and night, or your customers find nothing." },
            { id: "server", title: "On a server of yours", says: "You can already sign in there with ssh.", inside: <Field label="Your sign-in there" value={server} example="deploy@shop.example.com" onChange={setServer} wrong={server.trim() && !there ? "Write it like this: deploy@shop.example.com" : undefined} onEnter={() => there && lookAt()} /> },
          ]}
          value={where}
          onChoose={(id) => setWhere(id as typeof where)}
        />
        <div className="product-look">
          <Button busy={look.busy} off={look.off ?? (there ? undefined : "Write which server first.")} onPress={lookAt}>
            {found ? "Look once more" : "Look whether it can carry your product"}
          </Button>
          {found ? null : <p className="product-quiet">The factory only looks. It installs nothing.</p>}
        </div>
        {looked === at && look.now.is === "asks" ? <NeedsYes ask={look.now.ask} /> : null}
        {looked === at && look.why ? <Wrong what={withoutCommands(look.why.what)} now={look.why.now} /> : null}
        {found ? (
          <div role="status">
            <p className="product-found">{found.ok ? "It can carry your product." : "Something is missing there."}</p>
            <RowList label="What was found">
              {found.lines.map(({ what, ok, found: is, fix }, i) => (
                <Row key={i} lead={<StateMark of={ok ? "done" : "stuck"} />} title={what} says={[is, ok ? "" : (fix ?? "")].filter(Boolean).join(". ").replace(/\.\. /g, ". ")} />
              ))}
            </RowList>
          </div>
        ) : null}
        {found?.ok ? (
          <>
            <Field label="Its name" value={name} onChange={setName} wrong={wrongName ?? undefined} />
            <Field label="The most memory" value={memory} example="512 MB" onChange={setMemory} wrong={mb === null || mb < 32 ? "Write it like this: 512 MB. It needs 32 MB at least." : undefined} />
            <SettingsField value={text} wrong={"wrong" in own ? own.wrong : null} onChange={setText} />
          </>
        ) : null}
      </div>
    </Sure>
  )
}
