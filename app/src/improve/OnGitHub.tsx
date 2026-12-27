// One improvement on GitHub: which issue stands for it, every text that went out, and making an issue of it after somebody
// read the text letter for letter.

import { useState } from "react"
import { NeedsYes } from "../ask/NeedsYes"
import { useCan, useRead, type Said } from "../calls"
import { useFactory } from "../here"
import { goPage } from "../rooms"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Field } from "../ui/Field"
import { Fold } from "../ui/Facts"
import { Loading } from "../ui/Loading"
import { Section } from "../ui/Page"
import { When } from "../ui/When"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import type { Deeds } from "./deeds"
import { useAct, useSaid } from "./read"
import { plain } from "./said"
import { Marks, Text, WhoReads } from "./Text"
import type { Whole } from "./words"

const PART = 200
/** So the factory begins its reason for the one thing that nobody can let out. */
const HOLE = "It is about a hole in security"

export function OnGitHub({ of, deeds }: { of: Whole; deeds: Deeds }) {
  const { improvement: one, texts } = of
  const { project } = one
  const factory = useFactory()
  const can = useCan("issues.tracker", project)
  const mayMake = useCan("issues.create", project)
  const mayLink = useCan("issues.link", project)
  const mayKeep = useCan("improvements.keep_here", project)
  const tracker = useRead("issues.tracker", can === "yes" || can === "away" ? { project } : null).data?.tracker ?? undefined
  const came = useRead("issues.list", tracker?.known ? { project, limit: PART } : null).data?.items ?? []
  // An issue that came with a part of this one belongs to it too, and only the list of issues says so.
  const known = came.filter(({ number, improvement }) => improvement === one.id || number === one.issue?.number)
  const issues: { number: number; url: string; open?: boolean; comment?: unknown; says?: string | null }[] = known.length ? known : one.issue ? [one.issue] : []
  const [open, setOpen] = useState<"make" | "link" | null>(null)
  if (can === "no" || can === "role") return null

  const over = !["new", "ready", "working"].includes(one.state)
  // A hole in security goes to no place that strangers can read, whatever somebody says here.
  const hole = one.stays?.startsWith(HOLE)
  const settings = (
    <Button kind="link" onPress={() => goPage(factory, "github")}>
      Settings for GitHub
    </Button>
  )
  const keep = async (here: boolean): Promise<void> => {
    const end = await deeds.run("improvements.keep_here", { project, improvement: one.id, here }, { says: "what may go out" })
    if (end && "data" in end) say(here ? "Nothing of it goes out" : end.data.stays ? "It still stays here. The reason stands on the page." : "It may go out now")
  }
  return (
    <Section title="On GitHub">
      {issues.length ? (
        issues.map(({ number, url, open: isOpen, comment, says }) => (
          <p key={number} className="improve-text">
            Issue #{number}. {isOpen === undefined ? "" : isOpen ? "Open. " : "Closed. "}
            {comment ? "One note there says how far it is, and changes with it. " : ""}
            {says ? `${plain(says)} ` : ""}
            <a className="text-button" href={/^https:\/\//.test(url) ? url : undefined} target="_blank" rel="noreferrer">
              Open it
            </a>
          </p>
        ))
      ) : (
        <p className="improve-text">
          {tracker ? `It is not on ${tracker.name}.` : "Not there."} {tracker ? null : settings}
        </p>
      )}
      {one.stays ? (
        <p className="improve-text">
          <b>It stays here.</b> {plain(one.stays)}
        </p>
      ) : null}
      {tracker ? (
        <div className="improve-ways">
          {!issues.length && !one.stays && !over && one.about !== "team" && (mayMake === "yes" || mayMake === "away") ? (
            <Button off={deeds.off} onPress={() => setOpen("make")}>
              Make an issue of it…
            </Button>
          ) : null}
          {!issues.length && !one.stays && !over && (mayLink === "yes" || mayLink === "away") && tracker.known ? (
            <Button kind="link" off={deeds.off} onPress={() => setOpen("link")}>
              There is an issue for it already
            </Button>
          ) : null}
          {(mayKeep === "yes" || mayKeep === "away") && one.state !== "joined" && !hole && (one.stays || !over) ? (
            <Button kind="link" off={deeds.off} busy={deeds.busy === "improvements.keep_here"} onPress={() => void keep(!one.stays)}>
              {one.stays ? "It may go out" : "Never tell it outside"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {texts.length ? (
        <Fold name={`What went out, ${texts.length} ${texts.length === 1 ? "text" : "texts"}`}>
          {texts.map(({ at, place, issue, title, text, says }, i) => (
            <div key={`${at}-${i}`} className="improve-sent">
              <Text where={`${!issue ? "A new issue" : title ? `Issue #${issue}` : `Under issue #${issue}`} of ${place}`} title={title} text={text} />
              <p className="improve-quiet">
                {plain(says)} <When at={at} withTime />
              </p>
            </div>
          ))}
          <Marks of={texts.map(({ text }) => text)} />
        </Fold>
      ) : null}
      {open === "make" ? <Make of={of} onClose={() => setOpen(null)} /> : null}
      {open === "link" ? <Link of={of} deeds={deeds} onClose={() => setOpen(null)} /> : null}
    </Section>
  )
}

function Make({ of, onClose }: { of: Whole; onClose: () => void }) {
  const { id, project } = of.improvement
  const shown = useRead("issues.preview", { project, what: "issues", improvement: id })
  const { now, busy, send, why } = useAct("issues.create", project)
  const said = useSaid()
  const text = shown.data?.first[0]
  const go = async (): Promise<void> => {
    if (!shown.data) return
    const end = await send({ project, improvement: id, seen: shown.data.seen }, { says: "the new issue" })
    if (end.is !== "done") return
    say("It goes out in a moment. What was sent stands on this page.")
    onClose()
  }
  return (
    <Window
      open
      onClose={onClose}
      title="Make an issue of it?"
      foot={
        <Buttons>
          <Button kind="main" busy={busy} off={text ? undefined : "The text is not there yet."} onPress={() => void go()}>
            Send exactly this
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      {shown.data && text ? (
        <>
          <WhoReads name={shown.data.name} open={shown.data.public} />
          <Text where={`A new issue of ${shown.data.name}`} title={text.title} text={text.text} />
          <Marks of={[text.text]} />
        </>
      ) : shown.is === "failed" ? (
        <Wrong {...said(shown.why)} />
      ) : (
        <Loading shape="list" what="The text" />
      )}
      {now.is === "asks" ? <NeedsYes ask={now.ask} /> : null}
      {why ? <Wrong {...why} /> : null}
    </Window>
  )
}

function Link({ of, deeds, onClose }: { of: Whole; deeds: Deeds; onClose: () => void }) {
  const { id, project } = of.improvement
  const [number, setNumber] = useState("")
  const issue = Number(number.replace(/^#/, "").trim())
  const right = Number.isInteger(issue) && issue > 0
  const [unknown, setUnknown] = useState<number | null>(null)
  const [wrong, setWrong] = useState<Said | null>(null)
  const said = useSaid()
  const go = async (): Promise<void> => {
    if (!right) return
    const end = await deeds.run("issues.link", { project, improvement: id, issue }, { says: "which issue it is", quiet: true })
    if (!end) return
    if ("no" in end) return end.no.code === "not-found" ? setUnknown(issue) : void setWrong(said(end.no))
    say(`Issue ${issue} stands for it now`)
    onClose()
  }
  return (
    <Window
      open
      onClose={onClose}
      title="Which issue is it?"
      foot={
        <Buttons>
          <Button kind="main" busy={deeds.busy !== null} off={right ? undefined : "Write its number."} onPress={() => void go()}>
            This one
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <Field label="Its number on GitHub" value={number} onChange={(next) => (setNumber(next), setUnknown(null), setWrong(null))} example="42" first onEnter={() => void go()} says="What was written there comes along, and both are one from then on." />
      {unknown !== null ? <Wrong what={`Issue ${unknown} is not known here.`} now="Only issues that came in can be chosen. Switch on that they come in, or look at the number once more." /> : wrong ? <Wrong {...wrong} /> : null}
    </Window>
  )
}
