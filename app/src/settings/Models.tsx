// Which models can work, a look at each one at this moment, and which of them does what. Names of models stand here and
// nowhere else.

import { IconChevronDown, IconPlus } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { copy } from "../actions"
import { openPage } from "../ask/confirm"
import { useName } from "../ask/name"
import { useCan, useRead, type Output } from "../calls"
import { useDoingSoon, useReadSoon } from "../change/soon"
import { useFactory } from "../here"
import { useNow } from "../format"
import { useDoing } from "../goal/use"
import { Another, useOthers } from "../start/Another"
import { shortOf, type Line as Maker } from "../start/choose"
import { crewOf } from "../start/crew"
import { useFresh, useLook } from "../start/look"
import { troubleOf } from "../start/trouble"
import { isNear, whereIs } from "../start/where"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, Fold } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { TroubleCard } from "../ui/Trouble"
import { When } from "../ui/When"
import { useAround } from "./around"
import { Entries } from "./Entries"
import { Line, Lines } from "./Line"
import { useMakers } from "./lines"
import { Read } from "./Read"
import { modelOf, saidWhen } from "./shows"
import { Way } from "./Way"

export function Models() {
  const { project } = useAround()
  const factory = useFactory()
  const name = useName()
  const { makers, why, again } = useMakers()
  const [more, setMore] = useState(false)
  const place = isNear(factory) ? whereIs(factory) : "the computer of the factory"
  // A program that is not there, and an address that nobody gave, stand behind "Add another".
  const shown = (makers ?? []).filter(({ is, models, program }) => is !== "missing" && (is !== "unknown" || (models.length > 0 && !program)))
  const rest = (makers ?? []).filter((each) => !shown.includes(each))
  const others = useOthers(rest, place)
  return (
    <>
      <PageHead title="Models" says="Who does the thinking. Signing in is done with your own account, on the page of whoever makes the model." />
      {why ? (
        <TroubleCard inside title="The models could not be read" {...troubleOf(why, name, "Work goes on with the models it has.")} onRetry={again} />
      ) : !makers ? (
        <Loading shape="list" what="The models" />
      ) : (
        <>
          <RowList label="Models">
            {shown.map((maker) => (
              <One key={maker.id} maker={maker} place={place} />
            ))}
            {others ? <Row lead={<Icon of={IconPlus} />} title="Add another" says={others} onOpen={() => setMore(!more)} /> : null}
          </RowList>
          {more && others ? <Another rest={rest} place={place} /> : null}
          {project ? <Left project={project.id} makers={makers} /> : null}
          {project ? <Who project={project.id} makers={makers} /> : null}
          <Each makers={shown} />
        </>
      )}
      <Entries page="models" first={["judges", "workerDefaults.model", "workers/<worker>/model", "workers/<worker>/ladder"]} />
    </>
  )
}

const HOW: Record<Maker["is"], string> = { ready: "Ready", "signed-out": "Nobody is signed in to it", limit: "Its limit is reached for now", missing: "It is not there", silent: "It does not answer", unknown: "Nobody has looked yet" }
const MARK = { ready: "done", "signed-out": "out", limit: "paused", missing: "todo", silent: "away", unknown: "todo" } as const

/** One maker of models: how it is, a look at it right now, and signing in where nobody is. */
function One({ maker, place }: { maker: Maker; place: string }) {
  const { id, name, is, local, program, models, says } = maker
  const mayLook = useCan("providers.test")
  const look = useLook(id)
  const begun = useRef<number | null>(null)
  const [took, setTook] = useState<number | null>(null)
  const sign = useDoing("accounts.sign_in")
  // Whoever has just signed in should not wait for half a minute.
  useFresh(sign.now.is === "done" && is !== "ready")
  useEffect(() => {
    if (look.busy) begun.current ??= performance.now()
    else if (begun.current !== null) {
      setTook(performance.now() - begun.current)
      begun.current = null
    }
  }, [look.busy])
  const go = (): void => {
    setTook(null)
    look.go()
  }
  const how = is === "ready" ? (program ? "Signed in with your own account" : local ? `Runs on ${place}, and nothing leaves it` : HOW.ready) : is === "limit" ? says || HOW.limit : HOW[is]
  const found = look.found
  const answered = found?.state === "ok" ? `It answered${took === null ? "" : ` after ${(took / 1_000).toFixed(1)} seconds`}.` : found ? found.says : null
  return (
    <>
      <Row
        lead={<StateMark of={MARK[is]} quiet={is === "ready"} />}
        title={name}
        says={[how, models.length > 1 ? `${models.length} models` : ""].filter(Boolean).join(". ")}
        act={
          <>
            {is === "signed-out" && program && sign.drawn && sign.now.is !== "done" ? (
              <Button off={sign.off} busy={sign.busy} onPress={() => void sign.send({ program: id }, { says: "your sign-in" })}>
                Sign in
              </Button>
            ) : null}
            {mayLook === "yes" && is !== "missing" ? (
              <Button kind="bare" busy={look.busy} onPress={go}>
                Try it
              </Button>
            ) : null}
          </>
        }
      />
      {answered || look.why ? (
        <li className="set-under" role="status">
          {answered ?? `${look.why!.what} ${look.why!.now}`}
        </li>
      ) : null}
      {sign.now.is === "done" && is !== "ready" ? (
        <li className="set-under">
          <SignIn of={sign.now.data} name={name} again={sign.again} />
        </li>
      ) : sign.now.is !== "done" && sign.now.is !== "idle" && sign.now.is !== "sending" ? (
        <li className="set-under">
          <Way of={sign.now} />
        </li>
      ) : null}
    </>
  )
}

/** The way to the page where somebody signs in. The address comes from a program, so it only counts when it is one of the web. */
function SignIn({ of, name, again }: { of: Output<"accounts.sign_in">; name: string; again: () => void }) {
  const over = useNow() >= of.ends
  const url = of.url && URL.canParse(of.url) && new URL(of.url).protocol === "https:" ? new URL(of.url) : null
  if (over || !url)
    return (
      <>
        <p>{over ? "The time for signing in is over." : `${name} gave no address. Sign in on the computer of the factory itself.`}</p>
        <Buttons>
          <Button onPress={again}>Begin again</Button>
        </Buttons>
      </>
    )
  return (
    <>
      <p>Sign in on the page of {name} with your own account, and come back. Daychain never sees your password.</p>
      <Facts of={[["The page", url.host], ...(of.code ? [["Type this there", <strong key="code">{of.code}</strong>] as const] : []), ["It waits until", <When key="ends" at={of.ends} withTime />]]} />
      <Buttons>
        <Button onPress={() => openPage(url.href)}>Open the page</Button>
        {of.code ? (
          <Button kind="bare" onPress={() => void copy(of.code!, "The code")}>
            Copy the code
          </Button>
        ) : null}
      </Buttons>
    </>
  )
}

/** The engine names what it left alone as "program/model", or "program@service/model". */
function leftName(name: string, makers: readonly Maker[]): string {
  const [who = "", ...model] = name.split("/")
  const [program = "", provider] = who.split("@")
  const maker = makers.find(({ id }) => id === (provider ?? program))
  return maker ? [maker.name, model.join("/")].filter(Boolean).join(", ") : name
}

/** Those that are left alone for a while because they failed. */
function Left({ project, makers }: { project: string; makers: readonly Maker[] }) {
  const now = useNow()
  const got = useReadSoon("breakers.list", { project, limit: 100 }, project)
  const reset = useDoingSoon("breakers.reset", project)
  const items = got?.data?.items ?? []
  if (!items.length) return null
  return (
    <Section title="Left alone for a while" says="They failed several times. Others do their work until then.">
      <RowList label="Left alone for a while">
        {items.map((each) => (
          <Row
            key={each.name}
            lead={<StateMark of="paused" />}
            title={leftName(each.name, makers)}
            says={`${each.says.replace(/\.$/, "")}. It is left alone until ${saidWhen(each.until, now)}`}
            act={
              reset.drawn ? (
                <Button off={reset.off} busy={reset.busy} onPress={() => void reset.send({ project, name: each.name }, { says: "trying it again" }).then(({ is }) => is === "done" && say("It is tried again with the next piece of work"))}>
                  Try it again now
                </Button>
              ) : null
            }
          />
        ))}
      </RowList>
      <Way of={reset.now} />
    </Section>
  )
}

type Picks = Output<"routing.get">["roles"][number]
const keyOf = ({ program, provider, model }: Picks["picks"][number]["pick"]): string => [provider ?? program, model].filter(Boolean).join("/")

/** Which model does what, from the first one asked to the strongest. */
function Who({ project, makers }: { project: string; makers: readonly Maker[] }) {
  const can = useCan("routing.get", project)
  const got = useRead("routing.get", can === "yes" || can === "away" ? { project } : null)
  if (can === "no" || can === "role") return null
  return (
    <Section title="Who uses what" says="The first one begins. When it is stuck, the next one goes on.">
      <Read of={got} what="Who uses which model">
        {({ roles }) => {
          const crew = crewOf(roles.map(({ role }) => ({ name: role, about: "" })))
          return (
            <Lines label="Who uses what">
              {crew.map((colleague) => {
                const of = roles.find(({ role }) => crewOf([{ name: role, about: "" }])[0]!.id === colleague.id)!
                return <Role key={of.role} of={of} name={colleague.name} does={colleague.does} makers={makers} project={project} />
              })}
            </Lines>
          )
        }}
      </Read>
    </Section>
  )
}

function Role({ of, name, does, makers, project }: { of: Picks; name: string; does: string; makers: readonly Maker[]; project: string }) {
  const set = useDoingSoon("routing.set", project)
  const [first, ...next] = of.picks
  if (!first) return null
  const nameOf = (pick: typeof first.pick): string => modelOf(pick) ?? "The usual one"
  const tried = of.picks.filter(({ tries }) => tries > 0)
  const all = makers.flatMap((maker) => maker.models.map((model) => ({ model, label: `${maker.name}, ${shortOf(model, maker)}` })))
  const pick = (id: string): void => {
    const [program = "", ...model] = id.split("/")
    const kept = next.filter((each) => keyOf(each.pick) !== id).map((each) => each.pick)
    void set.send({ project, role: of.role, picks: [{ program, provider: null, model: model.join("/"), effort: "" }, ...kept] }, { says: "the choice of a model" }).then(({ is }) => is === "done" && say("Saved. It counts from the next piece of work on"))
  }
  return (
    <Line
      title={name}
      says={does}
      from={[
        next.length ? `Then ${next.map((each) => nameOf(each.pick)).join(", then ")}` : null,
        ...tried.map(({ pick, landed }) => (landed === null ? null : `${nameOf(pick)} finished ${Math.round(landed * 100)} percent of its work`)),
      ]}
      below={<Way of={set.now} />}
    >
      {set.drawn && !set.off ? (
        <MenuButton
          label={`${name} begins with ${nameOf(first.pick)}`}
          title="Choose another model"
          className="button set-pick"
          placement="bottom-end"
          items={all.map(({ model, label }) => ({ id: model.id, label, checked: model.id === keyOf(first.pick), disabled: !model.usable, says: model.usable ? undefined : model.why, onSelect: () => model.id !== keyOf(first.pick) && pick(model.id) }))}
        >
          <span className="set-short">{nameOf(first.pick)}</span>
          <Icon of={IconChevronDown} size={12} />
        </MenuButton>
      ) : (
        <span className="set-read">
          <span className="set-short">{nameOf(first.pick)}</span>
        </span>
      )}
    </Line>
  )
}

/** Every single model, with what is known about it, and a small piece of work to try it with. */
function Each({ makers }: { makers: readonly Maker[] }) {
  const count = makers.reduce((sum, { models }) => sum + models.length, 0)
  if (!count) return null
  return (
    <Fold name={count === 1 ? "The one model" : `All ${count} models`}>
      <RowList label="Every model">{makers.flatMap((maker) => maker.models.map((model) => <Model key={model.id} model={model} maker={maker} />))}</RowList>
    </Fold>
  )
}

/** What came of the small task, in the words of the factory when it has some. */
function cameOf(result: unknown): string {
  const { ok, says } = (typeof result === "object" && result !== null ? result : {}) as { ok?: unknown; says?: unknown }
  if (typeof says === "string" && says) return says
  return ok === false ? "It could not do the small task." : "It is through with the small task."
}

function Model({ model, maker }: { model: Maker["models"][number]; maker: Maker }) {
  const trying = useDoingSoon("models.try")
  const { price, usable, why, local } = model
  const facts = [
    usable ? "" : why.replace(/\.$/, ""),
    local ? "Nothing leaves the computer" : "",
    // What it costs stands on the page with money. That it has no price matters here: then its time is what counts.
    price ? "" : "It has no known price, so its time is counted",
  ]
  const [program = "", ...rest] = model.id.split("/")
  return (
    <>
      <Row
        lead={<StateMark of={usable ? "done" : "out"} quiet />}
        title={`${maker.name}, ${shortOf(model, maker)}`}
        says={facts.filter(Boolean).join(". ")}
        act={
          trying.drawn && usable ? (
            <Button kind="bare" off={trying.off} busy={trying.busy} onPress={() => void trying.send({ pick: { program, provider: null, model: rest.join("/"), effort: "" } }, { says: "the small piece of work" })}>
              Give it a small task
            </Button>
          ) : null
        }
      />
      {trying.now.is === "idle" || trying.now.is === "sending" ? null : (
        <li className="set-under" role="status">
          {trying.now.is === "done" ? cameOf(trying.now.data) : <Way of={trying.now} />}
        </li>
      )}
    </>
  )
}
