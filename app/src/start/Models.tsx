// The first step: which models may work. Whoever has a program with a sign-in of their own has nothing to type, one model
// is enough, and what cannot work says why.

import { IconMinus, IconPlus } from "@tabler/icons-react"
import { useEffect, useState } from "react"
import { useCalls, useCan, useChange, useRead, type Output, type Problem } from "../calls"
import { copy } from "../actions"
import { openPage } from "../ask/confirm"
import { useFactory } from "../here"
import { useName } from "../ask/name"
import { Button, Buttons, IconButton } from "../ui/Button"
import { Facts, Fold } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { TroubleCard } from "../ui/Trouble"
import { When } from "../ui/When"
import { useBegun } from "./begun"
import { Another, useOthers } from "./Another"
import { chosenOf, linesOf, nextDay, shortOf, type Chosen, type Line } from "./choose"
import { PAGE, useFresh, useLook } from "./look"
import { Shape, useWhy, Wrong } from "./Shape"
import { isNear, whereIs } from "./where"
import { troubleOf } from "./trouble"
import "../styles/rows.css"

/** Every model of this factory, in lines, and what was chosen among them. */
export function useModels(): { lines: Line[] | null; chosen: Chosen | null; why: Problem | undefined; again: () => void } {
  const { reads } = useCalls()
  const providers = useRead("providers.list", PAGE)
  const accounts = useRead("accounts.list", PAGE)
  const models = useRead("models.list", PAGE)
  const [begun] = useBegun()
  const failed = [providers, accounts, models].find(({ is }) => is === "failed")
  const lines = providers.data && accounts.data && models.data ? linesOf(providers.data.items, accounts.data.items, models.data.items) : null
  return { lines, chosen: lines && chosenOf(lines, begun), why: failed?.is === "failed" ? failed.why : undefined, again: () => reads.again() }
}

/** What stands under the name of one maker of models. */
function saysOf(line: Line, chosen: Chosen | null, lines: readonly Line[], place: string): string {
  const how = { ready: line.program ? "Signed in with your own account" : line.local ? `Runs on ${place}` : "Ready", "signed-out": "Nobody is signed in to it yet", limit: line.says || "Its limit is reached for now", missing: `Not on ${place}`, silent: "It does not answer, or it did not take the key", unknown: "Nobody has looked yet whether it answers" }[line.is]
  if (line.is !== "ready" || !chosen) return `${how}.`
  const makes = chosen.maker.provider === line.id
  const reads = chosen.judge?.provider === line.id
  const other = lines.find(({ id }) => id === chosen.maker.provider)?.name ?? "the other one"
  if (makes && (reads || !chosen.judge)) return `${how}. Makes and plans, and reads it again with fresh eyes`
  if (makes) return `${how}. Makes and plans`
  if (reads) return `${how}. Reads what ${other} made, so nobody checks their own work`
  return `${how}.`
}

function saysAll(lines: readonly Line[], where: string): string {
  const ready = lines.filter(({ is }) => is === "ready")
  if (ready.length === 1) return `I looked on ${where}. You already have one that can work, and one is enough to begin.`
  if (ready.length > 1) return `I looked on ${where}. You already have ${ready.length === 2 ? "two" : ready.length} that ${ready.every(({ program }) => program) ? "are signed in" : "can work"}, so there is nothing to type.`
  const waits = lines.filter(({ is }) => is === "signed-out").map(({ name }) => name)
  if (waits.length) return `I looked on ${where}. ${waits.join(" and ")} ${waits.length === 1 ? "is" : "are"} there, and nobody is signed in yet. One of them is enough.`
  return `I looked on ${where} and found no model that can work yet. One is enough to begin.`
}

export function Models({ onBack, onGo }: { onBack: () => void; onGo: () => void }) {
  const factory = useFactory()
  const [begun, set] = useBegun()
  const name = useName()
  const { lines, chosen, why, again } = useModels()
  // Null: nobody pressed it. Where nothing can work yet it is the only way on, so it stands open.
  const [open, setOpen] = useState<boolean | null>(null)
  const where = whereIs(factory)
  const place = isNear(factory) ? where : "the computer of the factory"
  const shown = (lines ?? []).filter(({ is, program, local, models }) => is === "ready" || is === "limit" || is === "signed-out" || is === "silent" || (is === "unknown" && !program && !local && models.length > 0))
  const rest = (lines ?? []).filter((line) => !shown.includes(line))
  const others = useOthers(rest, place)

  if (!lines)
    return (
      <Shape at="models" title="Which models may work for you?" says={`I look on ${where}.`} back={{ go: onBack }}>
        {why ? (
          <TroubleCard
            inside
            title="The models could not be read"
            {...troubleOf(why, name, "What you chose before is kept.")}
            onRetry={again}
          />
        ) : (
          <Loading shape="list" what="Which models there are" />
        )}
      </Shape>
    )

  const more = open ?? !shown.length
  const used = (id: string): boolean => !!chosen && (chosen.maker.provider === id || chosen.judge?.provider === id)

  return (
    <Shape
      at="models"
      title="Which models may work for you?"
      says={saysAll(lines, where)}
      back={{ go: onBack }}
      on={{ name: "Go on", go: () => (set({ maker: chosen!.maker.id, judge: chosen!.judge?.id ?? "same" }), onGo()), off: chosen ? undefined : "One model has to be able to work first." }}
    >
      <RowList label="Models">
        {shown.map((line) =>
          line.is === "signed-out" ? (
            <Out key={line.id} line={line} says={saysOf(line, chosen, lines, place)} place={place} />
          ) : (
            <Row
              key={line.id}
              lead={<StateMark of={line.is === "ready" ? (used(line.id) ? "done" : "todo") : "stuck"} quiet />}
              title={line.name}
              says={saysOf(line, chosen, lines, place)}
              end={used(line.id) ? "Used" : null}
              act={line.is === "ready" && !used(line.id) ? <Button onPress={() => set({ maker: chosen!.maker.id, judge: line.models[0]!.id })}>Let it read what is made</Button> : null}
            />
          ),
        )}
        {others ? <Row lead={<Icon of={IconPlus} />} title="Another one" says={others} onOpen={() => setOpen(!more)} /> : null}
      </RowList>
      {more && others ? <Another rest={rest} place={place} /> : null}
      {chosen ? <Who lines={lines} chosen={chosen} set={set} /> : null}
      <Day usd={begun.dayUsd} set={(dayUsd) => set({ dayUsd })} />
    </Shape>
  )
}

/** Which model does what, by its own name. This is one of the few places where the name of a model stands. */
function Who({ lines, chosen, set }: { lines: readonly Line[]; chosen: Chosen; set: (next: { maker?: string; judge?: string }) => void }) {
  const all = lines.flatMap((line) => line.models.map((model) => ({ model, says: `${line.name}, ${shortOf(model, line)}` })))
  const nameOfModel = (id: string): string => all.find(({ model }) => model.id === id)?.says ?? id
  const judge = chosen.judge?.id ?? null
  return (
    <Fold>
      <Facts
        of={[
          [
            "Makes and plans",
            <MenuButton key="maker" label={`Makes and plans: ${nameOfModel(chosen.maker.id)}`} title="Choose another model" className="text-button" placement="bottom-start" items={all.map(({ model, says }) => ({ id: model.id, label: says, checked: model.id === chosen.maker.id, onSelect: () => set({ maker: model.id, judge: judge ?? "same" }) }))}>
              {nameOfModel(chosen.maker.id)}
            </MenuButton>,
          ],
          [
            "Reads and checks",
            <MenuButton
              key="judge"
              label={`Reads and checks: ${judge ? nameOfModel(judge) : "the same one, in a fresh start"}`}
              title="Choose another model"
              className="text-button"
              placement="bottom-start"
              items={[
                { id: "same", label: "The same one, in a fresh start", says: "A weaker check than another model", checked: judge === null, onSelect: () => set({ maker: chosen.maker.id, judge: "same" }) },
                ...all.filter(({ model }) => model.id !== chosen.maker.id).map(({ model, says }) => ({ id: model.id, label: says, checked: model.id === judge, onSelect: () => set({ maker: chosen.maker.id, judge: model.id }) })),
              ]}
            >
              {judge ? nameOfModel(judge) : "The same one, in a fresh start"}
            </MenuButton>,
          ],
        ]}
      />
      <p>There {all.length === 1 ? "is one model" : `are ${all.length} models`} to choose from. You can give each colleague another one later, in the settings.</p>
    </Fold>
  )
}

function Day({ usd, set }: { usd: number; set: (usd: number) => void }) {
  const less = nextDay(usd, -1)
  const more = nextDay(usd, 1)
  return (
    <div className="start-setting">
      <span>
        <b id="start-day">At most in a day</b>
        <span>Work stops when it is reached. Your plans have their own limits too.</span>
      </span>
      <span className="start-stepper" role="group" aria-labelledby="start-day">
        <IconButton icon={IconMinus} label="Less" off={less === null ? "This is the least." : undefined} onPress={() => less !== null && set(less)} />
        <output aria-live="polite">${usd}</output>
        <IconButton icon={IconPlus} label="More" off={more === null ? "This is the most. You can write a higher one in the settings." : undefined} onPress={() => more !== null && set(more)} />
      </span>
    </div>
  )
}

/**
 * One that nobody is signed in to. Signing in is done on the page of who makes the model. Daychain only shows the way
 * there, and looks whether it worked.
 */
function Out({ line, says, place }: { line: Line; says: string; place: string }) {
  const can = useCan("accounts.sign_in")
  const sign = useChange("accounts.sign_in")
  const look = useLook(line.id)
  const why = useWhy(sign.now)
  // Whoever has just signed in should not wait for half a minute.
  useFresh(sign.now.is === "done")
  return (
    <>
      <Row
        lead={<StateMark of="out" quiet />}
        title={line.name}
        says={can === "role" ? `${says} An owner of the factory can sign in.` : says}
        act={
          can === "yes" && sign.now.is !== "done" ? (
            <Button busy={sign.busy} onPress={() => void sign.send({ program: line.id }, { says: "your sign-in" })}>
              Sign in
            </Button>
          ) : null
        }
      />
      {sign.now.is === "done" || why ? <li className="start-under">{sign.now.is === "done" ? <Way of={sign.now.data} name={line.name} again={sign.again} /> : <Wrong what={why!.what} now={why!.now || `You can also sign in with ${line.name} itself on ${place}, and have it looked at again.`} act={<Button busy={look.busy} onPress={look.go}>Look again</Button>} />}</li> : null}
    </>
  )
}

function Way({ of, name, again }: { of: Output<"accounts.sign_in">; name: string; again: () => void }) {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), Math.max(0, of.ends - Date.now()))
    return () => clearTimeout(timer)
  }, [of.ends])
  // The address comes from the program. It is only a way out of here when it is one of the web.
  const url = of.url && URL.canParse(of.url) && new URL(of.url).protocol === "https:" ? new URL(of.url) : null
  if (over || !url)
    return (
      <div className="start-box" role="status">
        <p>{over ? "The time for signing in is over." : `${name} gave no address. Sign in on the computer of the factory itself.`}</p>
        <Buttons>
          <Button onPress={again}>Begin again</Button>
        </Buttons>
      </div>
    )
  return (
    <div className="start-box" role="status">
      <p>Sign in on the page of {name} with your own account, and come back here. Daychain never sees your password.</p>
      <Facts
        of={[
          ["The page", url.host],
          ...(of.code
            ? [
                [
                  "Type this there",
                  <span key="code" className="start-code">
                    <strong>{of.code}</strong>
                    <Button kind="bare" onPress={() => void copy(of.code!, "The code")}>
                      Copy
                    </Button>
                  </span>,
                ] as const,
              ]
            : []),
          ["It waits until", <When key="ends" at={of.ends} withTime />],
        ]}
      />
      <Buttons>
        <Button kind="main" onPress={() => openPage(url.href)}>
          Open the page
        </Button>
      </Buttons>
    </div>
  )
}
