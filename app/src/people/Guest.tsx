// One outside agent: for whom it works, until when, what it may do, and the way out that works at once.

import { IconDots } from "@tabler/icons-react"
import { useState } from "react"
import { copy } from "../actions"
import { useName } from "../ask/name"
import { offWhileAway, useCan, useChange, useRead } from "../calls"
import { useNow } from "../format"
import { useWhy, Wrong } from "../start/Shape"
import { say, setQuestion } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { AgentFace } from "../ui/Faces"
import { Facts, type Fact } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { sayWhen } from "../ui/When"
import { GrantWindow } from "./Grant"
import { extrasOf, sayHours, sayLimit, sayMay, sayTimes, type Program } from "./allowed"
import { faceIs } from "./known"

/** Shutting out, and letting in again. It is the same in a row of the list and in the card. */
export function useDoor(program: Program) {
  const name = useName()
  const may = useCan("programs.stop")
  const mayStart = useCan("programs.start")
  const stop = useChange("programs.stop")
  const start = useChange("programs.start")
  const [at, setAt] = useState<number | null>(null)
  const stopWhy = useWhy(stop.now)
  const startWhy = useWhy(start.now)
  const out = async (forGood: boolean): Promise<void> => {
    start.again()
    const end = await stop.send({ program: program.id, forGood }, { says: "shutting it out" })
    if (end.is !== "done") return
    setAt(Date.now())
    say(forGood ? `${program.name} is gone for good` : `${program.name} is shut out`)
  }
  return {
    can: may === "yes" || may === "away",
    canStart: mayStart === "yes" || mayStart === "away",
    off: may === "away" || mayStart === "away" ? offWhileAway(name) : undefined,
    /** When it was done here. The factory does not say when or by whom it was done elsewhere. */
    at,
    busy: stop.busy || start.busy,
    why: stopWhy ? { what: `${program.name} is still in. ${stopWhy.what}`, now: stopWhy.now } : startWhy ? { what: `${program.name} is still out. ${startWhy.what}`, now: startWhy.now } : null,
    out,
    letIn: () => {
      stop.again()
      void start.send({ program: program.id }, { says: "letting it in" }).then((end) => void (end.is === "done" && say(`${program.name} is let in again`)))
    },
  }
}

/** The sentence of an operation that was given one by one. */
export function DoesOf({ name }: { name: string }) {
  return <>{useRead("operations.get", { name }).data?.does.replace(/\.$/, "") ?? "One more thing"}</>
}

/** `titled`: its name stands above it already, as the title of the sheet. */
export function Guest({ program, titled = false }: { program: Program; titled?: boolean }) {
  const now = useNow()
  const name = useName()
  const door = useDoor(program)
  const projects = useRead("factory.status", {}).data?.projects ?? []
  const mayChange = useCan("programs.change")
  const mayRenew = useCan("programs.renew")
  const renew = useChange("programs.renew")
  const renewWhy = useWhy(renew.now)
  const [editing, setEditing] = useState(false)
  const [key, setKey] = useState<string | null>(null)
  const { grant, state } = program
  const on = state === "on" || state === "waits"
  const extras = extrasOf(grant)
  const only = grant.projects?.map((id) => projects.find((project) => project.id === id)?.name ?? "one that is not there any more")
  const facts: Fact[] = [
    ["May", sayMay(grant)],
    ...(extras.length ? [["Also", <ul className="people-also">{extras.map((each) => <li key={each}><DoesOf name={each} /></li>)}</ul>] as const] : []),
    ...(only ? [["Only in", only.join(", ") || "No project"] as const] : []),
    ["Limit", sayLimit(program)],
    ...(grant.limits.hours ? [["Changes things", `${sayHours(grant.limits.hours)}. It can look at any time.`] as const] : []),
    ["When it asks for something of yours", "It comes to Home with a code. The same code stands on its side."],
    // It has no key that could be stolen: GitHub itself vouches for this one workflow.
    ...(program.trusts ? [["Comes from", `The workflow ${program.trusts.workflow} of ${program.trusts.repository}${program.trusts.branch ? `, on ${program.trusts.branch}` : ""}, and nothing else.`] as const] : []),
    ["Last here", program.used ? sayWhen(program.used, now) : "It has not come in yet"],
  ]
  const forGood = (): void =>
    setQuestion({
      title: `End ${program.name} for good?`,
      text: "Its sign-in never works again. What it did stays in the record, and goals that it started go on. To come back it has to ask anew.",
      yes: "End it for good",
      no: "Keep it",
      run: () => void door.out(true),
    })
  const more: MenuItem[] = [
    ...(on && (mayRenew === "yes" || mayRenew === "away")
      ? [
          {
            id: "renew",
            label: "Give it a new sign-in",
            says: "For a program that keeps its sign-in itself. The old one works for ten more minutes.",
            disabled: mayRenew === "away" || renew.busy,
            onSelect: () => void renew.send({ program: program.id }, { says: "the new sign-in" }).then((end) => void (end.is === "done" && setKey(end.data.token ?? ""))),
          },
        ]
      : []),
    ...(state !== "ended" ? [{ id: "end", label: "End it for good…", says: "It has to ask anew to come back.", disabled: door.off !== undefined, onSelect: forGood }] : []),
  ]
  return (
    <article className="people-guest" aria-label={program.name}>
      <header>
        <AgentFace id={program.id} name={program.name} state={faceIs(program, now)} size="x" guest quiet />
        <p>
          {titled ? null : <b>{program.name}</b>}
          <span>{on ? sayTimes(program, now) : state === "ended" ? `${sayTimes(program, now)} It does not come back.` : door.at ? `Shut out by you, at ${sayWhen(door.at, now)}.` : "Shut out. Nothing of it gets through."}</span>
        </p>
        <span className="people-guest-act">
          {on && door.can ? (
            <Button busy={door.busy} off={door.off} onPress={() => void door.out(false)}>
              Shut out
            </Button>
          ) : null}
          {state === "off" && door.canStart ? (
            <Button busy={door.busy} off={door.off} onPress={door.letIn}>
              Let it in again
            </Button>
          ) : null}
          {more.length && door.can ? (
            <MenuButton label={`More for ${program.name}`} title="More" items={more}>
              <Icon of={IconDots} />
            </MenuButton>
          ) : null}
        </span>
      </header>
      {door.why ? <Wrong what={door.why.what} now={door.why.now} /> : null}
      {renewWhy ? <Wrong what={`Its sign-in stays as it was. ${renewWhy.what}`} now={renewWhy.now} /> : null}
      {key !== null ? <NewKey token={key} onDone={() => setKey(null)} /> : null}
      {on ? (
        <>
          <Facts of={facts} />
          {mayChange === "yes" || mayChange === "away" ? (
            <Buttons>
              <Button off={mayChange === "away" ? offWhileAway(name) : undefined} onPress={() => setEditing(true)}>
                Change what it may do…
              </Button>
            </Buttons>
          ) : null}
        </>
      ) : null}
      <GrantWindow program={program} open={editing} onClose={() => setEditing(false)} />
    </article>
  )
}

/** A sign-in for a program, once. It is never drawn: whoever looks over your shoulder could use it. */
export function NewKey({ token, onDone }: { token: string; onDone: () => void }) {
  return (
    <div className="people-key">
      <p>{token ? "Here is its new sign-in, this one time. Whoever has it can do what this program may do, so put it straight into the program." : "The new sign-in was shown where you said yes, and only there. If you do not have it any more, make another one."}</p>
      <Buttons>
        {token ? (
          <Button kind="main" onPress={() => void copy(token, "The sign-in")}>
            Copy the sign-in
          </Button>
        ) : null}
        <Button onPress={onDone}>Done</Button>
      </Buttons>
    </div>
  )
}
