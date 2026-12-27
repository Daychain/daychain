// The window on GitHub: which repository, what comes in, what goes out, and who is right when both changed. It is all off
// until an owner turns it on, and every text is read letter for letter before the first one goes out.

import { IconChevronDown } from "@tabler/icons-react"
import { useState } from "react"
import { useCan, useRead, type Output } from "../calls"
import { Unread } from "../people/Unread"
import { useTabScroll } from "../remember"
import type { ScreenProps } from "../tabs"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Facts, Fold } from "../ui/Facts"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Page, PageHead, Section } from "../ui/Page"
import { StateMark } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { When } from "../ui/When"
import { Window } from "../ui/Window"
import { Wrong } from "../start/Shape"
import { SAY } from "../words"
import { Connect } from "./Connect"
import { Issues } from "./Issues"
import { Nowhere } from "./Nowhere"
import { useAct, useFresh, useWhere } from "./read"
import { plain } from "./said"
import { Switches, What } from "./Switches"
import "../styles/start.css"
import "../styles/improve.css"

export type Tracker = NonNullable<Output<"issues.tracker">["tracker"]>

const SAYS = "Your improvements can stand on GitHub too, for people who follow the project there. It is off until you turn it on, and you see every text before it goes out."
const RIGHT = ["What a person wrote on GitHub stays as it is.", "Open or closed: the last one who may decide counts.", "The order, the start and the proof are only made here.", "An issue is closed when the proof is there, never before."]

export function GitHub({ tabId }: ScreenProps) {
  const scroll = useTabScroll<HTMLDivElement>(tabId)
  return (
    <div className="improve">
      <div className="improve-scroll" ref={scroll} tabIndex={-1}>
        <Page>
          <GitHubPage />
        </Page>
      </div>
    </div>
  )
}

/** The page without its room, so that the settings can show it as well. */
export function GitHubPage() {
  const { places, here, show } = useWhere()
  const project = here?.project.id ?? null
  const can = useCan("issues.tracker", project ?? undefined)
  const got = useRead("issues.tracker", project && (can === "yes" || can === "away") ? { project } : null)
  useFresh(project)
  const tracker = got.data?.tracker ?? null
  return (
    <>
      <PageHead
        title="GitHub"
        says={SAYS}
        act={
          places.length > 1 && here ? (
            <MenuButton label="Which project" className="button" items={places.map((each): MenuItem => ({ id: each.project.id, label: each.project.name, checked: each.project.id === project, onSelect: () => show(each.project.id) }))}>
              {here.project.name}
              <Icon of={IconChevronDown} size={14} />
            </MenuButton>
          ) : null
        }
      />
      {got.is === "old" ? <LastHeard at={got.at} /> : null}
      {!project ? (
        <Nowhere what="GitHub" shape="list" then="Its improvements can stand on GitHub then." />
      ) : can === "unknown" || (got.is === "loading" && can !== "no" && can !== "role") ? (
        <Loading shape="list" what="GitHub" />
      ) : can === "no" || can === "role" ? (
        <Empty title="This factory cannot do this yet">It is older than this app. After an update it stands here.</Empty>
      ) : got.is === "failed" ? (
        <Unread title="What stands on GitHub could not be read" why={got.why} holds="The list of improvements. It lives here and needs no GitHub." />
      ) : tracker ? (
        <Connected key={project} project={project} of={tracker} />
      ) : (
        <>
          <Connect project={project} />
          <Section title="What you can switch on then" says="Each for itself, and off again at any time.">
            <What />
          </Section>
        </>
      )}
      <Section title="Who is right when both changed">
        <ol className="improve-right">
          {RIGHT.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ol>
      </Section>
    </>
  )
}

const listed = (all: readonly string[]): string => (all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : (all[0] ?? ""))

function Connected({ project, of }: { project: string; of: Tracker }) {
  const mayLook = useCan("issues.sync", project)
  const mayKey = useCan("issues.change_key", project)
  const mayEnd = useCan("issues.disconnect", project)
  const look = useAct("issues.sync", project)
  const [open, setOpen] = useState<"key" | "end" | null>(null)
  const on = of.reads || of.remarks || of.issues
  const lookNow = async (): Promise<void> => {
    const end = await look.send({ project }, { says: "the look at GitHub" })
    if (end.is === "done") say("Looked. What changed there stands here now.")
  }
  return (
    <>
      <div className="improve-place">
        <div>
          <p>
            <b>
              <a className="text-button" href={/^https:\/\//.test(of.url) ? of.url : undefined} target="_blank" rel="noreferrer">
                {of.name}
              </a>
            </b>{" "}
            {of.public ? "Everybody can read it." : "Only who may see it can read it."}
          </p>
          <p className="improve-quiet">
            Connected by {of.by}, <When at={of.since} />. {of.looked === null ? "Nobody has looked there yet." : "Last looked "}
            {of.looked === null ? null : (
              <>
                <When at={of.looked} withTime />.
              </>
            )}
          </p>
        </div>
        {on && (mayLook === "yes" || mayLook === "away") ? (
          <Button busy={look.busy} off={mayLook === "away" ? "The factory does not answer now." : undefined} onPress={() => void lookNow()}>
            Look now
          </Button>
        ) : null}
      </div>
      {look.why ? <Wrong {...look.why} /> : null}
      {of.asks ? (
        <div className="improve-asks" role="status">
          <StateMark of="waiting" quiet />
          <p>
            <b>Writing there was switched off.</b> {plain(of.asks)}
          </p>
        </div>
      ) : null}
      {of.trouble ? <Wrong what="It does not work at the moment." now={plain(of.trouble)} /> : null}
      <Switches project={project} of={of} />
      <Issues project={project} of={of} />
      <Fold>
        <Facts
          of={[
            ["The key", `${of.secret}, in the vault`],
            ...(of.tooMuch.length ? ([["It opens more", `Whoever has it can ${listed(of.tooMuch)}. A key for ${of.name} alone would be safer.`]] as const) : []),
            ["Issues known here", of.known],
            ...(of.waiting ? ([["Issues without room", `${of.waiting}. They come in when others are finished or put aside.`]] as const) : []),
            ["Still possible", `${of.left.texts} texts in this hour, ${of.left.issues} new issues today`],
          ]}
        />
      </Fold>
      <div className="improve-ways">
        {mayKey === "yes" ? (
          <Button kind="link" onPress={() => setOpen("key")}>
            Use another key
          </Button>
        ) : null}
        {mayEnd === "yes" ? (
          <Button kind="link" onPress={() => setOpen("end")}>
            End the connection
          </Button>
        ) : null}
      </div>
      {open === "key" ? <Connect project={project} of={of} onClose={() => setOpen(null)} /> : null}
      {open === "end" ? <End project={project} of={of} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

function End({ project, of, onClose }: { project: string; of: Tracker; onClose: () => void }) {
  const { busy, send, why } = useAct("issues.disconnect", project)
  const go = async (): Promise<void> => {
    const end = await send({ project }, { says: "that the connection ends" })
    if (end.is !== "done") return
    say(`${of.name} is not connected any more`)
    onClose()
  }
  return (
    <Window
      open
      onClose={onClose}
      title={`End the connection to ${of.name}?`}
      foot={
        <Buttons>
          <Button kind="main" busy={busy} onPress={() => void go()}>
            End it
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <p>Nothing is read there or written there any more. What was written stays there, and the improvements stay here.</p>
      {why ? <Wrong {...why} /> : null}
    </Window>
  )
}
