// The way to a factory on another computer, one step after the other. The native layer decides what comes next, so no check
// can be left out here. Each step says what it is for, and when one fails, what the matter is and what to do.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { nameIn } from "../ask/name"
import { factoryOf } from "../here"
import { THIS } from "../start/where"
import { Goes } from "../start/Shape"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Facts, type Fact } from "../ui/Facts"
import { Field } from "../ui/Field"
import { StateMark } from "../ui/StateMark"
import { SAY } from "../words"
import type { AddReply, AddStep, Connect } from "./connect"
import { roleOf } from "./roles"
import { doOf, mayBeElsewhere, nextOf, sayWhy, stepOf, titleOf } from "./why"

const NAMES = ["Where it leads", "Whose computer it is", "Which factory", "You are let in"] as const
const AT: Record<Exclude<AddStep["step"], "problem">, number> = { target: 0, "compare-key": 1, choose: 2, known: 2, invited: 3, code: 3, approval: 3, done: 4 }

/** What a door of a factory on that computer says before anybody is let in. */
const DOOR = { open: "", "not-running": "It does not run at the moment.", updating: "It is being updated.", "not-allowed": "Your login may not reach it. Who looks after that computer can allow it." } as const

type Props = { connect: Connect; onDone: (id: string) => void; onClose: () => void; onAnother: () => void } & ({ typed: string; again?: undefined } | { again: Parameters<Connect["again"]>[0]; typed?: undefined })

export function Steps({ connect, typed, again, onDone, onClose, onAnother }: Props) {
  const [step, setStep] = useState<AddStep | null>(null)
  const [busy, setBusy] = useState(true)
  /** The app itself could not do it, which is no answer of any computer. */
  const [broken, setBroken] = useState(false)
  const [code, setCode] = useState("")
  const [picked, setPicked] = useState<string | null>(null)
  /** Where it leads, for the sentences of every step after it. */
  const [target, setTarget] = useState<{ server: string; login: string } | null>(null)
  const alive = useRef(true)
  const attempt = useRef<string | null>(null)
  const head = useRef<HTMLHeadingElement | null>(null)

  const hear = useCallback(async (going: Promise<AddStep>): Promise<void> => {
    setBusy(true)
    setBroken(false)
    const next = await going.catch(() => null)
    // Whoever closed the box in the meantime does not want it any more.
    if (!alive.current) return void (next && next.step !== "done" && connect.cancel(next.attempt).catch(() => undefined))
    setBusy(false)
    if (!next) return setBroken(true)
    attempt.current = next.step === "done" ? null : next.attempt
    if (next.step === "target") setTarget({ server: next.server, login: next.login })
    if (next.step === "compare-key") setTarget((before) => ({ login: "", ...before, server: next.server }))
    setStep(next)
    if (next.step === "done") onDone(next.connection)
  }, [])

  const begin = useCallback(() => hear(again ? connect.again(again) : connect.start(typed!)), [again, typed])
  useEffect(() => {
    alive.current = true
    void begin()
    return () => {
      alive.current = false
      if (attempt.current) void connect.cancel(attempt.current).catch(() => undefined)
    }
  }, [])
  useEffect(() => {
    if (!busy) head.current?.focus({ preventScroll: true })
  }, [step, busy])

  const reply = (what: AddReply): void => {
    if (step && !busy) void hear(connect.reply(step.attempt, what))
  }
  // Of an address or a link only the name is ever shown: a part of a link lets people in.
  const web = typed && /^https:/i.test(typed) && URL.canParse(typed) ? new URL(typed).host : null
  const server = target?.server ?? web ?? typed ?? "the other computer"
  const at = step ? (step.step === "problem" ? stepOf(step.why) : AT[step.step]) : 0
  const stuck = !busy && (broken || step?.step === "problem")

  const shape = (title: string, says: ReactNode, on: { name: string; go: () => void; off?: string } | null, inside: ReactNode = null, close: string = SAY.neverMind, or: ReactNode = null): ReactNode => (
    <>
      <h2 ref={head} tabIndex={-1}>
        {title}
      </h2>
      <p className="factories-says">{says}</p>
      {inside}
      <Buttons>
        {on ? (
          <Button kind="main" onPress={on.go} off={on.off}>
            {on.name}
          </Button>
        ) : null}
        {or}
        <Button kind="bare" onPress={onClose}>
          {close}
        </Button>
      </Buttons>
    </>
  )
  const codeField = <Field label="Your code" value={code} onChange={setCode} example="ABCD-EFGH-JKLM" says="It has twelve letters and digits, and works once." onEnter={() => code.trim() && reply({ code: code.trim() })} first />
  const useCode = { name: "Go in", go: () => reply({ code: code.trim() }), off: code.trim() ? undefined : "Type the code first." }

  const view = (): ReactNode => {
    if (broken) return shape("The app could not do this", "Nothing was sent and nothing was added. Try it again, and when it stays like this, start the app anew.", { name: "Try it again", go: () => void begin() })
    if (!step) return null
    if (step.step === "target") {
      const facts: Fact[] = [["Computer", step.server], ["You log in as", step.login], ...(step.port === 22 ? [] : ([["Port", String(step.port)]] as Fact[])), ...(step.through ? ([["On the way through", step.through]] as Fact[]) : [])]
      return shape("Does this lead to the right place?", "This is how your ssh settings read it. Nothing was asked there yet.", { name: "Go on", go: () => reply({ go: true }) }, <Facts of={facts} />)
    }
    if (step.step === "compare-key")
      return shape(
        "Is this your computer?",
        <>{step.server} says it is this one. Compare it with what you see there.</>,
        { name: "Yes, that is it", go: () => reply({ keyIsRight: true }) },
        <Facts
          of={[
            ["Its key", <span className="factories-key">{step.fingerprint}</span>],
            ["Where to see it", "Beside the code, when the computer made one for you. Who looks after it can also read it to you."],
            ["What happens then", `${THIS === "this Mac" ? "This Mac" : "This computer"} remembers the key, and stops when another one ever answers there.`],
          ]}
        />,
        "No",
      )
    if (step.step === "choose") {
      const { factories } = step
      const value = picked ?? factories.find(({ can }) => can === "open")?.short ?? null
      const one = factories.find(({ short }) => short === value)
      return shape(
        "Which one do you want?",
        `There are ${factories.length} factories on ${server}.`,
        { name: "Go on", go: () => value && reply({ factory: value }), off: !one ? "Choose one first." : one.can === "not-allowed" ? DOOR["not-allowed"] : undefined },
        <Choices label="Which one do you want?" value={value} onChoose={setPicked} of={factories.map(({ short, name, can }) => ({ id: short, title: name, says: DOOR[can] || undefined }))} />,
      )
    }
    if (step.step === "invited")
      return shape(
        `${step.factoryName} lets you in`,
        "Look whether this is what you expected. The link works once.",
        { name: "Go in", go: () => reply({ go: true }) },
        <Facts
          of={[
            ["Factory", step.factoryName],
            ["Where", step.address],
            ["From", step.by],
            ["You come in as", `${step.as}. ${roleOf(step.role)}`],
          ]}
        />,
      )
    if (step.step === "code") return shape(`${step.factoryName} asks who you are`, "Type the code that somebody gave you for it. An owner of the factory makes one, or the person who looks after its computer.", useCode, codeField)
    if (step.step === "approval") return shape("An owner has to let you in", `Nothing more to do here. An owner of ${step.factoryName} sees that this device asks, and says yes or no.`, { name: "Look again", go: () => reply({ go: true }) })
    if (step.step === "known") {
      const factory = factoryOf(step.connection)
      return shape("You have this one already", `${factory ? nameIn(factory) : "It"} is the same factory, and is in your list. It can use this way from now on.`, { name: "Use this way from now on", go: () => reply({ useThisWay: true }) })
    }
    if (step.step === "problem") {
      const next = nextOf(step.why)
      return shape(
        titleOf(step.why),
        `${sayWhy(step.why, { name: "the factory", server, login: target?.login || null })} ${doOf(step.why)}`,
        next === "code" ? { ...useCode, name: "Try this code" } : next === "address" ? { name: "Another address", go: onAnother } : { name: "Try it again", go: () => reply({ go: true }) },
        next === "code" ? codeField : null,
        SAY.neverMind,
        !again && mayBeElsewhere(step.why) ? <Button onPress={onAnother}>Another address</Button> : null,
      )
    }
    return null
  }

  return (
    <section className="factories-box" aria-label="Another computer">
      <ol className="start-steps factories-steps" aria-label="Steps">
        {NAMES.map((name, i) => {
          const is = i < at ? "done" : i === at ? "now" : undefined
          return (
            <li key={name} data-is={is} aria-current={is === "now" ? "step" : undefined}>
              <StateMark of={is === "done" ? "done" : is !== "now" ? "todo" : stuck ? "stuck" : "in_progress"} quiet />
              <span>
                {name}
                {is === "done" ? <span className="sr-only">, done</span> : null}
              </span>
            </li>
          )
        })}
      </ol>
      {busy ? (
        <>
          <Goes>{step === null ? (web ? `${web} is asked who it is.` : again ? "It is asked who it is." : "Your ssh settings are read.") : at < 1 ? `${server} is asked. This can take half a minute.` : at < 3 ? `${server} is asked what is there.` : "The factory looks at it."}</Goes>
          <Buttons>
            <Button kind="bare" onPress={onClose}>
              Stop
            </Button>
          </Buttons>
        </>
      ) : (
        view()
      )}
    </section>
  )
}
