// One improvement: what gets better and for whom, how it is, what a person can do with it, whether it helped, who said it, and
// what stands on GitHub.

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRead } from "../calls"
import { exactTime, useNow } from "../format"
import { useTabName } from "../place"
import { Unread } from "../people/Unread"
import { useTabScroll } from "../remember"
import { hasSecret } from "../ask/OwnWords"
import { Wrong } from "../start/Shape"
import type { ScreenProps } from "../tabs"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Facts, Fold } from "../ui/Facts"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton } from "../ui/Menu"
import { Page, PageHead } from "../ui/Page"
import { StateWord } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { IconDots } from "@tabler/icons-react"
import { menuOf, useDeeds, type Deeds } from "./deeds"
import { Join } from "./Join"
import { OnGitHub } from "./OnGitHub"
import { Place } from "./Place"
import { useFresh, useImprovements, useWhere } from "./read"
import { Reason } from "./Reason"
import { Reports } from "./Reports"
import { plain } from "./said"
import { Helped, Tries, Went } from "./Went"
import { MARK, stands, type Improvement, type Whole } from "./words"
import "../styles/start.css"
import "../styles/improve.css"

export function One({ project: given, arg, tabId }: ScreenProps) {
  const { here } = useWhere(given)
  const project = given || here?.project.id || ""
  const page = useRead("improvements.get", project ? { project, improvement: arg } : null)
  const list = useImprovements(project || null, {})
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  useFresh(project || null)
  useTabName(page.data?.improvement.title)
  const titles = useMemo(() => new Map([...(list.data?.items ?? []), ...(page.data?.like ?? [])].map(({ id, title }) => [id, title])), [list.data, page.data])
  const titleOf = useCallback((id: string) => (id === arg ? page.data?.improvement.title : titles.get(id)), [titles, arg, page.data])
  return (
    <div className="improve">
      <div className="improve-scroll" ref={scroll} tabIndex={-1}>
        <Page>
          {page.data ? (
            <>
              {page.is === "old" ? <LastHeard at={page.at} /> : null}
              <Shown of={page.data} titleOf={titleOf} />
            </>
          ) : page.is === "failed" ? (
            page.why.code === "not-found" ? <Empty title="This improvement is not there any more">It was perhaps in another project, or the factory began anew.</Empty> : <Unread title="This improvement could not be read" why={page.why} holds="The list, and everything else." />
          ) : (
            <Loading shape="page" what="The improvement" />
          )}
        </Page>
      </div>
    </div>
  )
}

/** What stands as a button above is not in the menu once more. */
const BUTTONS: readonly string[] = ["work", "start", "seen", "back", "open"]

function Shown({ of, titleOf }: { of: Whole; titleOf: (id: string) => string | undefined }) {
  const one = of.improvement
  const now = useNow()
  const settings = useRead("improvements.settings", { project: one.project })
  const deeds = useDeeds(one.project, titleOf)
  const [joins, setJoins] = useState(false)
  const [writes, setWrites] = useState(false)
  const { can, off, busy, why } = deeds
  const waits = one.state === "new" || one.state === "ready"
  const over = one.state === "declined" || one.state === "quiet"
  // Proven, and nobody can see that it reached the main branch. Then it is asked once.
  const used = one.state === "watching" && one.proof?.how === "goal" && !one.proof.onMain && can.repaired
  const more = menuOf(one, deeds, { onWords: () => setWrites(true) }).filter(({ id }) => !BUTTONS.includes(id) && !(waits && id === "aside"))
  const inUse = async (): Promise<void> => {
    const end = await deeds.run("improvements.repaired", { project: one.project, improvement: one.id, note: "It is in use." }, { says: "that it is in use", seen: one.version })
    if (end && "data" in end) say("Noted. We look for 14 days whether it comes back.")
  }
  return (
    <>
      <PageHead title={<bdi>{one.title}</bdi>} />
      <p className="improve-stands">
        <StateWord of={MARK[one.state]} says={stands(one, now, settings.data?.way)} />
      </p>
      {one.sentence ? (
        <p className="improve-lead" dir="auto">
          {one.sentence}
        </p>
      ) : (
        <p className="improve-lead improve-quiet">Nobody has written yet what gets better by it, and for whom.</p>
      )}
      {one.state === "joined" && one.into ? (
        <p className="improve-text">
          It is about the same as{" "}
          <Button kind="link" onPress={() => deeds.see({ id: one.into! })}>
            {titleOf(one.into) ?? "another one"}
          </Button>
          .
        </p>
      ) : null}
      {over || (one.state !== "working" && one.cameBack) || one.goal && one.state === "ready" ? <p className="improve-text">{plain(one.reason, titleOf)}</p> : null}
      {used ? (
        <article className="ask improve-shall" aria-label="Is it in use?">
          <h3>Is it in use?</h3>
          <p className="ask-why">It is proven, and nobody can see from here whether your customers have it. From the day it is in use we look for 14 days whether it comes back.</p>
          <Buttons>
            <Button kind="answer" busy={busy === "improvements.repaired"} off={off} onPress={() => void inUse()}>
              Yes, it is in use
            </Button>
          </Buttons>
        </article>
      ) : null}
      <div className="improve-deeds">
        {one.state === "working" && one.goal ? <Button onPress={() => deeds.goal(one.goal!)}>See the work</Button> : null}
        {waits && can.start && one.about === "product" ? (
          <Button kind="main" busy={busy === "improvements.start"} off={off} onPress={() => void deeds.start(one)}>
            Start it now
          </Button>
        ) : null}
        {one.state === "new" && can.edit ? (
          <Button busy={busy === "improvements.edit"} off={off} onPress={() => void deeds.understood(one)}>
            I looked at it
          </Button>
        ) : null}
        {waits && can.decline ? (
          <Button off={off} onPress={() => deeds.ask("aside", one)}>
            Put it aside…
          </Button>
        ) : null}
        {over && can.bring ? (
          <Button off={off} onPress={() => deeds.ask("open", one)}>
            Take it up again…
          </Button>
        ) : null}
        {(one.state === "watching" || one.state === "better") && can.bring ? (
          <Button off={off} onPress={() => deeds.ask("back", one)}>
            It came back…
          </Button>
        ) : null}
        {one.state === "joined" && can.unjoin ? (
          <Button busy={busy === "improvements.unjoin"} off={off} onPress={() => void deeds.unjoin(one.id)}>
            Take it out again
          </Button>
        ) : null}
        {more.length ? (
          <MenuButton label="More to do with it" items={more}>
            <Icon of={IconDots} />
          </MenuButton>
        ) : null}
      </div>
      {why && !deeds.asked && !joins && !writes ? <Wrong {...why} /> : null}

      <Helped of={of} titleOf={titleOf} />
      <Tries of={of} deeds={deeds} titleOf={titleOf} />
      {waits ? <Place of={one} deeds={deeds} settings={settings.data} titleOf={titleOf} /> : null}
      <Reports of={of} deeds={deeds} onJoin={() => setJoins(true)} />
      <Went of={of} titleOf={titleOf} />
      <OnGitHub of={of} deeds={deeds} />
      <Fold>
        <Facts
          of={[
            ["Its number", one.id],
            ["First reported", exactTime(one.first)],
            ["Last reported", exactTime(one.last)],
            ["From outside", `${one.outside} of ${one.times}`],
            ...(one.goal ? ([["The goal", one.goal]] as const) : []),
            ...(one.proof?.version ? ([["Repaired in", one.proof.version]] as const) : []),
            ...(of.reports.some(({ version }) => version) ? ([["Seen in", [...new Set(of.reports.flatMap(({ version }) => version ?? []))].join(", ")]] as const) : []),
          ]}
        />
      </Fold>

      <Reason deeds={deeds} project={one.project} />
      <Join of={one} like={of.like} open={joins} onClose={() => setJoins(false)} deeds={deeds} />
      <Words of={one} open={writes} onClose={() => setWrites(false)} deeds={deeds} />
    </>
  )
}

const TITLE = 200
const SENTENCE = 400

/** What it is called, and what gets better by it. */
function Words({ of, open, onClose, deeds }: { of: Improvement; open: boolean; onClose: () => void; deeds: Deeds }) {
  const [title, setTitle] = useState(of.title)
  const [sentence, setSentence] = useState(of.sentence)
  /** The version that is being changed. Somebody else can change it while this window is open. */
  const [seen, setSeen] = useState(of.version)
  useEffect(() => {
    if (open) (setTitle(of.title), setSentence(of.sentence), setSeen(of.version))
  }, [open])
  const [name, means] = [title.trim(), sentence.trim()]
  const off = deeds.off ?? (!name ? "It needs a title." : hasSecret(name) || hasSecret(means) ? SAY.looksLikeKey : name === of.title && means === of.sentence ? "Nothing is different yet." : undefined)
  const go = async (): Promise<void> => {
    if (off !== undefined) return
    const end = await deeds.run("improvements.edit", { project: of.project, improvement: of.id, ...(name !== of.title ? { title: name } : {}), ...(means !== of.sentence ? { sentence: means } : {}) }, { says: "the new words", seen })
    if (!end) return
    // Somebody else was faster: what they wrote stands above, and what was typed here stays.
    if ("no" in end) return void (end.no.code === "changed" && setSeen(of.version))
    say("The words are changed")
    onClose()
  }
  return (
    <Window
      open={open}
      onClose={onClose}
      title="Change the words"
      foot={
        <Buttons>
          <Button kind="main" busy={deeds.busy !== null} off={off} onPress={() => void go()}>
            Keep it like this
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <div className="improve-form">
        <Field label="What it is called" first value={title} onChange={(to) => setTitle(to.slice(0, TITLE))} />
        <Field label="What gets better, and for whom" value={sentence} example="Customers can pay for more than one plant at once." onChange={(to) => setSentence(to.slice(0, SENTENCE))} onEnter={() => void go()} says="What people reported stays as they wrote it." />
        {deeds.why ? <Wrong {...deeds.why} /> : null}
      </div>
    </Window>
  )
}
