// Letting one more outside agent in: which program, on which computer, the lines to copy, and whether it has come.

import { IconCheck, IconChevronDown, IconCopy } from "@tabler/icons-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { copy } from "../actions"
import { Request } from "../ask/Request"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange, useRead, type Ask } from "../calls"
import { useNow } from "../format"
import { useFactory } from "../here"
import { Goes, useWhy, Wrong } from "../start/Shape"
import { isNear, THIS } from "../start/where"
import { useStore } from "../store"
import { Button, Buttons, IconButton } from "../ui/Button"
import { Choices, Segments } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { MenuButton } from "../ui/Menu"
import { Section } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { sayWhen } from "../ui/When"
import { connect, connecting, inviting } from "./asked"
import { useAddress } from "./Given"
import { firstGrant, type Program } from "./allowed"
import { NewKey } from "./Guest"
import { cameOf, signInOf, type Wanted } from "./known"
import { asName, doorOf, settingsFor, stepsFor, wayTo, webOf } from "./lines"
import { useLooking } from "./look"
import { PROGRAMS } from "./programs"

const FIRST = ["claude-code", "codex", "claude-desktop"] as const
const SAYS: Record<string, string> = {
  "claude-code": `On ${THIS} or on another computer. It gets the tools and the skills.`,
  codex: `On ${THIS} or on another computer. It gets the tools and the skills.`,
  "claude-desktop": `On ${THIS} or on another computer. It asks you itself whether to add it.`,
}
/** Any program that is not in the list, and one that calls the plain web address. */
const ANY = "any"
const WEB = "web"
const OTHERS = PROGRAMS.filter(({ id }) => !FIRST.some((first) => first === id))

/** The one that is being connected now. */
export function useWanted(): { id: string | null; wanted: Wanted | null; setName: (name: string) => void; name: string } {
  const id = useStore(connecting, (now) => now?.id ?? null)
  const [name, setName] = useState("")
  const listed = PROGRAMS.find((each) => each.id === id)
  const wanted = listed ?? (id === ANY && asName(name) ? { id: asName(name), name: name.trim(), kind: "agent" as const } : null)
  return { id, wanted, name, setName }
}

type Props = ReturnType<typeof useWanted> & {
  programs: readonly Program[]
  me: string | null
  /** Its request to be let in, when it has come to that. */
  ask: Ask | null
}

export function Connect({ id, wanted, name, setName, programs, me, ask }: Props) {
  const place = useRef<HTMLDivElement | null>(null)
  const at = useStore(connecting, (now) => now?.at ?? 0)
  const drawn = useRef(at)
  // Somebody asked for it from the menu or from another page. What was chosen before is no reason to move the page.
  useEffect(() => {
    if (at === drawn.current && Date.now() - at > 1_000) return
    drawn.current = at
    place.current?.scrollIntoView?.({ block: "start" })
  }, [at])
  const other = id !== null && !FIRST.some((each) => each === id)
  const listed = PROGRAMS.find((each) => each.id === id)
  return (
    <div ref={place} className="people-connect">
      <Section title="Let another one in">
        <Choices
          label="Which program"
          value={other ? "other" : id}
          onChoose={(next) => connect(next === "other" ? ANY : next)}
          of={[
            ...FIRST.map((each) => ({ id: each, title: PROGRAMS.find((program) => program.id === each)!.name, says: SAYS[each] })),
            {
              id: "other",
              title: "Something else",
              says: "Cursor, Zed, Copilot, Gemini and more, any other that speaks MCP, or a script of your own.",
              inside: (
                <MenuButton
                  className="button"
                  label="Which other program"
                  items={[
                    ...OTHERS.map((each) => ({ id: each.id, label: each.name, checked: each.id === id, onSelect: () => connect(each.id) })),
                    { id: ANY, label: "Any other that speaks MCP", checked: id === ANY, divided: true, onSelect: () => connect(ANY) },
                    { id: WEB, label: "A script that calls the web address", checked: id === WEB, onSelect: () => connect(WEB) },
                  ]}
                >
                  <span>{listed?.name ?? (id === WEB ? "A script that calls the web address" : "Any other that speaks MCP")}</span>
                  <Icon of={IconChevronDown} size={14} />
                </MenuButton>
              ),
            },
          ]}
        />
        {id === null ? null : id === WEB ? <Script /> : <Lines key={id} id={id} wanted={wanted} name={name} setName={setName} asks={!!ask} check={wanted ? <Check key={wanted.id} wanted={wanted} program={signInOf(wanted, programs, me)} ask={ask} /> : null} />}
      </Section>
    </div>
  )
}

/** A line for a terminal or a file, whole, with the sign that copies it. */
export function Line({ text, says }: { text: string; says: string }) {
  return (
    <div className="people-command">
      <pre tabIndex={0} aria-label={says}>
        {text}
      </pre>
      <IconButton icon={IconCopy} label={`Copy ${says}`} onPress={() => void copy(text, says.charAt(0).toUpperCase() + says.slice(1))} />
    </div>
  )
}

/** `check` says whether it has come, and `asks` that its request is in it. */
function Lines({ id, wanted, name, setName, check, asks }: { id: string; wanted: Wanted | null; name: string; setName: (name: string) => void; check: ReactNode; asks: boolean }) {
  const factory = useFactory()
  const called = useName()
  const near = isNear(factory)
  const { address } = useAddress()
  const [where, setWhere] = useState<"here" | "there">(near ? "here" : "there")
  const mayAdd = useCan("invites.create")
  const listed = PROGRAMS.find((each) => each.id === id)
  const { where: seat } = factory.seat.get()
  const way = wayTo(address ?? seat, called)
  const place = (
    <>
      {near ? (
        <div className="people-line">
          <span>Where does it work?</span>
          <Segments label="Where it works" of={[{ id: "here", name: THIS === "this Mac" ? "On this Mac" : "On this computer" }, { id: "there", name: "On another computer" }]} value={where} onChoose={setWhere} />
        </div>
      ) : null}
    </>
  )
  const nowhere = (
    <p className="people-lead">
      <b>Nothing outside reaches this factory yet.</b> It only answers on {near ? THIS : seat}. An owner gives it an address from outside in the settings of the factory, and then the right lines stand here.
    </p>
  )

  const outside = !!listed?.says
  const any = id === ANY
  const lines = outside ? address !== null : !(any && !wanted) && !(where === "there" && !way)
  const steps = stepsFor({ id: wanted?.id ?? "" }, where === "there" ? way : null)
  // Everything stands in one place of the page, whichever part is shown: a field that moved would lose the cursor.
  return (
    <>
      {any ? <Field label="What is it called?" value={name} onChange={setName} example="Night helper" says="It works here under this name." /> : null}
      {outside || (any && !wanted) ? null : place}
      {lines || (any && !wanted) ? null : nowhere}
      {/* The computers of its makers come to the factory, so no command can do it. */}
      {lines && outside ? (
        <>
          <p className="people-lead">{listed.says}</p>
          <Line text={doorOf(address!)} says="the address" />
        </>
      ) : null}
      {lines && !outside ? (
        <>
          <ol className="people-steps">
            {(any ? steps.slice(0, -1) : steps).map(({ says, line }, i) => (
              <li key={line}>
                <p>{says}</p>
                <Line text={line} says="the command" />
                {steps.length > 1 && i === 1 && mayAdd === "yes" ? (
                  <Button kind="link" onPress={() => inviting.set("computer")}>
                    Make the code for it
                  </Button>
                ) : null}
              </li>
            ))}
            {any ? (
              <li>
                <p>Put this into its settings, where it has the servers for MCP. It asks to come in when it is first used, and you say yes here.</p>
                <Line text={settingsFor(wanted!.id)} says="the settings" />
              </li>
            ) : null}
          </ol>
          <p className="people-says">
            {`The lines need Daychain's own command on that computer. Nothing secret stands in them.${listed && !listed.tried ? ` They follow what the makers of ${listed.name} write, and we have not tried them with it yet.` : ""}`}
          </p>
        </>
      ) : null}
      {/* Where there are no lines, nothing can come and nothing waits for it. What came all the same is shown. */}
      {lines || asks ? check : null}
    </>
  )
}

/** Whether it has come. It says so only when the factory heard a call with the sign-in of this program. */
function Check({ wanted, program, ask }: { wanted: Wanted; program: Program | null; ask: Ask | null }) {
  const now = useNow()
  const first = useRef<{ id: string; used: number } | null>(null)
  if (program?.used && first.current?.id !== program.id) first.current = { id: program.id, used: program.used }
  const came = program ? cameOf(program, first.current?.used ?? null) : "not"
  useLooking(came !== "yes", "programs")
  if (ask) return <div className="people-asks"><Request key={ask.id} of={ask} /></div>
  if (!program) return <div className="people-check"><Goes>Waiting for {wanted.name} to ask. Its request shows here, with a code to compare.</Goes></div>
  if (came === "yes")
    return (
      <p className="people-check people-news" role="status">
        <StateMark of="done" quiet />
        <span>
          <b>{wanted.name} is connected.</b> It last asked the factory something {program.used! > now - 60_000 ? "just now" : `at ${sayWhen(program.used!, now)}`}.
        </span>
      </p>
    )
  return (
    <div className="people-check">
      <Goes>
        {came === "tried" ? `It is let in, and the line to the factory works. Start ${wanted.name} anew and ask it: how is my factory doing? Then it says here that it is connected.` : `It is let in and has not asked anything yet. Start ${wanted.name} anew and ask it: how is my factory doing?`}
      </Goes>
    </div>
  )
}

/** For what speaks no MCP: a sign-in of its own for the plain web address. */
function Script() {
  const factory = useFactory()
  const name = useName()
  const { address } = useAddress()
  const [typed, setTyped] = useState("")
  const can = useCan("programs.create")
  const make = useChange("programs.create")
  const why = useWhy(make.now)
  const role = useRead("me.get", {}).data?.person.role
  const { where } = factory.seat.get()
  const base = address ?? (where.includes("@") ? null : `${typeof location !== "undefined" && location.host === where ? location.protocol : "http:"}//${where}`)
  const go = async (): Promise<void> => {
    const grant = firstGrant(Date.now())
    await make.send({ kind: "script", name: typed.trim(), grant: role === "viewer" ? { ...grant, role: "viewer", may: ["look"] } : grant }, { says: "the sign-in for it" })
  }
  if (can !== "yes" && can !== "away") return <p className="people-says">Your role does not let programs in.</p>
  if (make.now.is === "done")
    return (
      <>
        <NewKey token={(make.now.data as { token?: string | null }).token ?? ""} onDone={() => (make.again(), setTyped(""))} />
        {base ? <Line text={`curl -H "Authorization: Bearer $DAYCHAIN_TOKEN" ${webOf(base)}/status`} says="an example" /> : null}
      </>
    )
  return (
    <>
      <Field label="What is it called?" value={typed} onChange={setTyped} example="Night script" says="It works here under this name, with the usual limits. You can change them at any time." onEnter={() => void (typed.trim() && !make.busy && go())} />
      {base ? <Line text={webOf(base)} says="the address" /> : null}
      {why ? <Wrong what={why.what} now={why.now} /> : null}
      <Buttons>
        <Button icon={IconCheck} busy={make.busy} off={!typed.trim() ? "Type a name first." : can === "away" ? offWhileAway(name) : undefined} onPress={() => void go()}>
          Make its sign-in…
        </Button>
      </Buttons>
    </>
  )
}
