// The second step: what they will work on. A folder that is only read, something new, a project from an address, or the
// example. Then what was found in it, in the words of the factory, before anything is decided.

import { IconFolder } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { useCalls, useCan, useChange, useRead, useStatus, type Output } from "../calls"
import { useFactory } from "../here"
import { useName } from "../ask/name"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Facts, Fold, type Fact } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { StateMark } from "../ui/StateMark"
import { TroubleCard } from "../ui/Trouble"
import { EXAMPLE, useBegun } from "./begun"
import { useBring, useByPath, type Bringing, type Starter } from "./bring"
import { nameFrom, sizeOf, type Found } from "./folder"
import { factsOf } from "./ready"
import { Goes, Shape, useWhy, whyNot, Wrong } from "./Shape"
import { isNear, whereIs } from "./where"
import { troubleOf } from "./trouble"

const TITLE = "What will they work on?"

export function Project({ onBack, onGo, onLook }: { onBack?: () => void; onGo: () => void; onLook: () => void }) {
  const [begun, set] = useBegun()
  if (begun.project) return <Seen project={begun.project} onGo={onGo} onOther={() => set({ project: null, about: "", check: "", start: "", from: null })} />
  return <Choose onBack={onBack} onLook={onLook} />
}

const STARTERS: readonly { id: Starter; title: string; says: string }[] = [
  { id: "web", title: "A website", says: "One page and the small server that shows it. It works from the first minute." },
  { id: "api", title: "Something other programs talk to", says: "A small service that answers." },
  { id: "cli", title: "A program without windows", says: "Something that does one thing when it is started." },
  { id: "none", title: "Nothing at all", says: "An empty project. The team begins from your first wish." },
]

function Choose({ onBack, onLook }: { onBack: (() => void) | undefined; onLook: () => void }) {
  const factory = useFactory()
  const [, set] = useBegun()
  const [way, setWay] = useState<string>("folder")
  const [name, setName] = useState("")
  const [starter, setStarter] = useState<Starter>("web")
  const [address, setAddress] = useState("")
  const files = useRef<HTMLInputElement | null>(null)
  const byPath = useByPath(factory)
  const bring = useBring((project) => set({ project, from: way === "folder" ? "folder" : way === "address" ? "address" : "nothing" }))
  const mayMake = useCan("projects.create")
  const mayShow = useCan("projects.restore")
  const show = useChange("projects.restore")
  const why = useWhy(show.now)
  const { state } = bring
  const fromFiles = (): void => files.current?.click()
  const typed = address.trim()
  const goodAddress = /^(?:https:\/\/|ssh:\/\/|git@[^\s:]+:|\/)\S+$/.test(typed)

  const go = {
    folder: state.is === "seen" ? { name: "Bring it in", go: () => void bring.bring(state.found) } : { name: "Choose the folder", go: () => (byPath ? void bring.choose() : fromFiles()) },
    nothing: { name: "Begin with this", go: () => void bring.make({ name: name.trim(), from: "empty", starter }), off: name.trim() ? undefined : "It needs a name first." },
    address: { name: "Look at it", go: () => void bring.make({ name: nameFrom(typed.split(/[/:]/).filter(Boolean).at(-1) ?? "") || "My project", from: "repository", repository: typed }), off: goodAddress ? undefined : "Paste its address first." },
    example: { name: "Show me the example", go: () => void show.send({ project: EXAMPLE }, { says: "the example" }).then(({ is }) => is === "done" && onLook()), off: undefined },
  }[way as "folder" | "nothing" | "address" | "example"]

  if (mayMake === "role") return <Shape at="project" title={TITLE} says="An owner of this factory adds a project. You can look at everything that is here." back={onBack && { go: onBack }} />
  return (
    <Shape at="project" title={TITLE} says="Choose the folder. It is only read, and nothing in it is started or changed. Or begin with something new." back={onBack && { go: onBack }} on={{ ...go, busy: bring.busy || show.busy }}>
      {/* The browser gives the files of the folder and does not say where it is. */}
      <input
        ref={files}
        type="file"
        hidden
        {...{ webkitdirectory: "" }}
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])]
          event.target.value = ""
          if (chosen.length) void bring.see(chosen)
        }}
      />
      <Choices
        label={TITLE}
        value={way}
        off={bring.busy}
        onChoose={(next) => {
          if (next === way) return
          setWay(next)
          bring.reset()
        }}
        of={[
          { id: "folder", title: "A folder that I have", says: byPath ? "The factory makes a copy with its history and works in that." : `A copy of its files goes to ${isNear(factory) ? "the factory" : whereIs(factory)}. The folder stays as it is.`, inside: state.is === "seen" ? <Comes found={state.found} onOther={fromFiles} /> : null },
          {
            id: "nothing",
            title: "Something new",
            says: "The team begins with a small thing that works.",
            inside: (
              <>
                <Field label="What is it called?" value={name} onChange={setName} example="Garden shop" off={bring.busy} />
                <Choices label="What is it?" value={starter} onChoose={(id) => setStarter(id as Starter)} of={STARTERS} off={bring.busy} />
              </>
            ),
          },
          {
            id: "address",
            title: "A project at an address",
            says: "On GitHub, or wherever its code is kept.",
            inside: <Field label="Its address" value={address} onChange={setAddress} example="https://github.com/anna/garden-shop" off={bring.busy} onEnter={() => goodAddress && go.go()} wrong={typed.length > 8 && !goodAddress ? "An address begins with https:// or git@." : undefined} />,
          },
          ...(mayShow === "yes" || mayShow === "away" ? [{ id: "example", title: "The example first", says: "A made-up project with work in it. Nothing in it is real, and it costs nothing." }] : []),
        ]}
      />
      <Now of={state} onFiles={fromFiles} />
      {why ? <Wrong {...why} /> : null}
    </Shape>
  )
}

/** What happens with the folder now, as far as anybody knows. */
function Now({ of, onFiles }: { of: Bringing; onFiles: () => void }) {
  const away = useStatus().is === "away"
  if (of.is === "looking") return <Goes>I look through the folder. Nothing leaves this computer yet.</Goes>
  if (of.is === "packing") return <Goes>{`${of.done} of ${of.all} files are ready to go.`}</Goes>
  // Whether it arrived is not known now. The line about the factory says so.
  if (away && (of.is === "sending" || of.is === "making")) return null
  if (of.is === "sending") return <Goes>{`On its way to the factory, ${sizeOf(of.bytes)}. Keep this window open until it is there.`}</Goes>
  if (of.is === "making") return <Goes>{of.says || "The factory makes your project."}</Goes>
  if (of.is === "wrong") return <Wrong what={of.what} now={of.plain ? "If it is a folder without git, its files can still come along, without a history." : of.now} act={of.plain ? <Button onPress={onFiles}>Bring its files</Button> : null} />
  return null
}

/** What of a folder would go to the factory, before it goes. */
function Comes({ found, onOther }: { found: Found; onOther: () => void }) {
  const { pieces, bytes, keys, left, git } = found
  return (
    <div className="start-comes">
      <Facts
        of={[
          ["Goes along", `${pieces.length} ${pieces.length === 1 ? "file" : "files"}, ${sizeOf(bytes)}`],
          ...(keys.length ? [["Stays here, because a key may be in it", keys.slice(0, 5).join(", ") + (keys.length > 5 ? ` and ${keys.length - 5} more` : "")] as const] : []),
          ...(left ? [["Stays here", `${left} ${left === 1 ? "file" : "files"} that programs made${git ? ", or that git leaves out" : ""}`] as const] : []),
          ...(git ? [["Its history", "Stays here. The team begins from how it is today"] as const] : []),
        ]}
      />
      <Button icon={IconFolder} onPress={onOther}>
        Another folder
      </Button>
    </div>
  )
}

const LEAVES: Record<string, string> = { folder: "The folder itself. The team works in copies", address: "Where it came from. The team works in copies" }

/** The project is there: what was found in it, and what only a person can say about it. */
function Seen({ project, onGo, onOther }: { project: string; onGo: () => void; onOther: () => void }) {
  const name = useName()
  const [begun, set] = useBegun()
  const { reads } = useCalls()
  const it = useRead("projects.get", { project })
  const found = useRead("projects.found", { project })
  const ready = useRead("projects.readiness", { project })
  const rename = useChange("projects.rename")
  const wrong = useWhy(rename.now)
  const [called, setCalled] = useState<string | null>(null)
  const [about, setAbout] = useState<string | null>(null)
  const gone = it.is === "failed" && it.why.code === "not-found"
  const forget = useRef(onOther)
  forget.current = onOther
  // Somebody took it away meanwhile. Then the choice is open again.
  useEffect(() => void (gone && forget.current()), [gone])

  if (!it.data || !found.data) {
    const why = whyNot(it, found)
    return (
      <Shape at="project" title={TITLE} says="I look at what is there.">
        {why && !gone ? (
          <TroubleCard inside title="What was found could not be read" {...troubleOf(why, name, "The project is there, and nothing of it is lost.")} onRetry={() => reads.again()} />
        ) : (
          <Loading shape="list" what="What was found" />
        )}
      </Shape>
    )
  }
  const sentence = about ?? (begun.about || (found.data.about ?? ""))
  const title = called ?? it.data.name
  const own = found.data.hasFactory
  const go = async (): Promise<void> => {
    if (title.trim() !== it.data!.name && (await rename.send({ project, name: title.trim() }, { says: "the name" })).is !== "done") return
    set({ about: sentence.trim() })
    onGo()
  }
  return (
    <Shape
      at="project"
      title={TITLE}
      says={own ? "It has been set up before, so there is nothing to answer. The next step shows what they may do." : begun.from === "nothing" ? "It is there, and this is what it begins with." : "This is what I found. Nothing in it was started or changed."}
      back={{ name: "Another one", go: () => (say(`${it.data!.name} stays with your projects`), onOther()) }}
      on={{ name: "Go on", go: () => void go(), busy: rename.busy, off: !title.trim() ? "It needs a name." : !own && !sentence.trim() ? "Say in a sentence what it is." : undefined }}
    >
      <div className="start-picked">
        <Icon of={IconFolder} />
        <span>
          <b>{it.data.name}</b>
          <span>{begun.from === "folder" ? "A copy of your folder, with this factory" : begun.from === "address" ? "A copy from its address, with this factory" : "New, with this factory"}</span>
        </span>
        <StateMark of="done" quiet />
      </div>
      <Box found={found.data} own={own} lines={ready.data?.lines ?? null} leaves={begun.from ? (LEAVES[begun.from] ?? null) : null} />
      <div className="start-fields">
        <Field label="What is it called?" value={title} onChange={setCalled} />
        {own ? null : <Field label="What is it, in a sentence?" value={sentence} onChange={setAbout} example="A website where customers book an appointment" says="The whole team reads this first." onEnter={() => void go()} />}
      </div>
      {own ? null : (
        <Fold>
          <p>The team tests its work with what the project has. When it was not found, or is another one, write it here.</p>
          <div className="start-fields">
            <Field label="How it is tested" value={begun.check} onChange={(check) => set({ check })} example="npm test" />
            <Field label="How it is started" value={begun.start} onChange={(start) => set({ start })} example="npm start" />
          </div>
        </Fold>
      )}
      {wrong ? <Wrong {...wrong} /> : null}
    </Shape>
  )
}

function Box({ found, own, lines, leaves }: { found: Output<"projects.found">; /** Nobody writes the sentence about it below. */ own: boolean; lines: Output<"projects.readiness">["lines"] | null; leaves: string | null }) {
  const facts: Fact[] = [...(own && found.about ? [["It is", found.about] as const] : []), ...factsOf(lines ?? []), ...(leaves ? [["I leave alone", leaves] as const] : [])]
  const notes = found.notes.filter((note) => !/model/i.test(note))
  if (!facts.length && !notes.length) return null
  return (
    <section className="start-box" aria-label="What I found">
      <h2>What I found</h2>
      {facts.length ? <Facts of={facts} /> : null}
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </section>
  )
}

