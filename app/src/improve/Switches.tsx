// The three switches of a repository. What only comes in is switched on at once. What goes out is shown word for word first, and
// the yes counts for exactly these texts.

import { useState } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { useCan, useRead, type Input } from "../calls"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices, Switch } from "../ui/Choices"
import { Fold } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { Window } from "../ui/Window"
import { SAY, inWords } from "../words"
import type { Tracker } from "./GitHub"
import { useAct, useImprovements, useSaid } from "./read"
import { plain } from "./said"
import { Marks, Text, WhoReads } from "./Text"

type What = Input<"issues.switch">["what"]
const WHAT: Record<What, { name: string; says: string; on: string; off: string }> = {
  reads: { name: "Bring issues in", says: "New issues become improvements here. Words from outside are a report, never an order.", on: "Issues come in now", off: "No more issues come in. Those that are here stay." },
  remarks: { name: "Keep issues up to date", says: "One note under each issue says how far it is, and an issue is closed when its repair is proven and in use. It never shows costs, models, names of customers or anything from the vault.", on: "Each issue has a note from now on", off: "Nothing more is written under issues. What stands there stays." },
  issues: { name: "Write new ones", says: "What was found here becomes an issue there, at most three a day.", on: "What is found here becomes an issue there from now on", off: "No new issues are written" },
}
const SINCE: readonly { id: string; days: number | null; title: string; says: string }[] = [
  { id: "90", days: 90, title: "Those that changed in the last three months", says: "The old ones stay on GitHub." },
  { id: "365", days: 365, title: "Those that changed in the last year", says: "The newest come first." },
  { id: "all", days: null, title: "All that are open", says: "The newest come first, as many a day as there is room for." },
]

const THREE = ["reads", "remarks", "issues"] as const

/** What they do, before there is anything to switch. */
export function What() {
  return (
    <ul className="improve-switches">
      {THREE.map((what) => (
        <li key={what}>
          <div>
            <b>{WHAT[what].name}</b>
            <p>{WHAT[what].says}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function Switches({ project, of }: { project: string; of: Tracker }) {
  const may = useCan("issues.switch", project)
  const [open, setOpen] = useState<{ what: What; turn: boolean } | null>(null)
  const { busy, send, why } = useAct("issues.switch", project)
  const mine = may === "yes"
  const turn = async (what: What, on: boolean): Promise<void> => {
    if (on) return setOpen({ what, turn: true })
    const end = await send({ project, what, on }, { says: "the switch" })
    if (end.is === "done") say(WHAT[what].off)
  }
  return (
    <section className="section" aria-label="What is switched on">
      <ul className="improve-switches">
        {THREE.map((what) => (
          <li key={what}>
            <div>
              <b>{WHAT[what].name}</b>
              <p>{WHAT[what].says}</p>
              {what !== "reads" && !of[what] ? (
                <Button kind="link" onPress={() => setOpen({ what, turn: false })}>
                  See the first texts
                </Button>
              ) : null}
            </div>
            <Switch label={WHAT[what].name} on={of[what]} off={!mine || busy} onTurn={(on) => void turn(what, on)} />
          </li>
        ))}
      </ul>
      {may === "role" ? <p className="improve-quiet">An owner of the factory switches these.</p> : may === "away" ? <p className="improve-quiet">They can be switched when the factory answers again.</p> : null}
      {why ? <Wrong {...why} /> : null}
      {open?.what === "reads" ? <Since project={project} onClose={() => setOpen(null)} /> : open ? <First project={project} what={open.what} may={mine} onClose={() => setOpen(null)} /> : null}
    </section>
  )
}

/** Which of the old ones come along. */
function Since({ project, onClose }: { project: string; onClose: () => void }) {
  const [since, setSince] = useState("90")
  const { busy, send, why } = useAct("issues.switch", project)
  const go = async (): Promise<void> => {
    const days = SINCE.find(({ id }) => id === since)!.days
    const end = await send({ project, what: "reads", on: true, ...(days ? { days } : {}) }, { says: "that issues come in" })
    if (end.is !== "done") return
    say(WHAT.reads.on)
    onClose()
  }
  return (
    <Window
      open
      onClose={onClose}
      title="Which issues come in?"
      foot={
        <Buttons>
          <Button kind="main" busy={busy} onPress={() => void go()}>
            Bring them in
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <Choices label="Which issues come in" of={SINCE} value={since} onChoose={setSince} />
      <p className="improve-quiet">They stand under New until somebody looks at them. None of them starts any work.</p>
      {why ? <Wrong {...why} /> : null}
    </Window>
  )
}

/** The texts as they would go out, and the yes to exactly these. */
function First({ project, what, may, onClose }: { project: string; what: "remarks" | "issues"; may: boolean; onClose: () => void }) {
  const shown = useRead("issues.preview", { project, what })
  const list = useImprovements(project, {})
  const said = useSaid()
  const { now, busy, send, why } = useAct("issues.switch", project)
  const data = shown.data
  const titleOf = (id: string | null): string | undefined => list.data?.items.find((one) => one.id === id)?.title
  const go = async (): Promise<void> => {
    if (!data) return
    const end = await send({ project, what, on: true, seen: data.seen }, { says: "your yes to these texts" })
    if (end.is !== "done") return
    say(WHAT[what].on)
    onClose()
  }
  const count = data?.first.length ?? 0
  return (
    <Window
      open
      onClose={onClose}
      title="The first texts, as they would go out"
      foot={
        may ? (
          <Buttons>
            <Button kind="main" busy={busy} off={data ? undefined : "The texts are not there yet."} onPress={() => void go()}>
              {count > 1 ? `Say yes to these ${inWords(count).toLowerCase()}` : count ? "Say yes to this text" : "Switch it on"}
            </Button>
            <Button kind="bare" onPress={onClose}>
              {SAY.neverMind}
            </Button>
          </Buttons>
        ) : (
          <Buttons>
            <Button onPress={onClose}>{SAY.close}</Button>
          </Buttons>
        )
      }
    >
      {data ? (
        <>
          <WhoReads name={data.name} open={data.public} />
          <p>
            {data.all ? `${inWords(data.all)} ${data.all === 1 ? "is" : "are"} ready to go out${what === "issues" ? ", at most three a day" : ""}.${data.all > count ? ` These are the first ${inWords(count).toLowerCase()}.` : ""}` : "There is nothing to say there yet. This one is made up, so that you see what it looks like."} Later ones are kept at each improvement, word for word.
          </p>
          {data.first.map(({ improvement, issue, title, text }, i) => (
            <Text key={`${improvement}-${i}`} where={issue ? `Under issue #${issue}${titleOf(improvement) ? `, about “${titleOf(improvement)}”` : ""}` : "A new issue"} title={title} text={text} />
          ))}
          {data.example ? <Text where="Made up" title={data.example.title} text={data.example.text} /> : null}
          <Marks of={[...data.first, ...(data.example ? [data.example] : [])].map(({ text }) => text)} />
          {data.left.length ? (
            <Fold name={`${inWords(data.left.length)} ${data.left.length === 1 ? "stays" : "stay"} here, and why`}>
              <ul className="improve-left">
                {data.left.map(({ improvement, why: reason }) => (
                  <li key={improvement}>
                    <bdi>{titleOf(improvement) ?? "One that is not in the list any more"}</bdi>
                    <span>{plain(reason, titleOf)}</span>
                  </li>
                ))}
              </ul>
            </Fold>
          ) : null}
        </>
      ) : shown.is === "failed" ? (
        <Wrong {...said(shown.why)} />
      ) : (
        <Loading shape="list" what="The texts" />
      )}
      {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
      {why ? <Wrong {...why} /> : null}
    </Window>
  )
}
