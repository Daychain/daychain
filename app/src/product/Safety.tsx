// Copies of everything that the factory needs to go on: where they are, how old, whether they open, and putting one back.

import { IconDots } from "@tabler/icons-react"
import { useState } from "react"
import { useAll } from "../connect/use"
import { plural, useNow } from "../format"
import { Unread } from "../people/Unread"
import { Line, Lines } from "../settings/Line"
import { sizeOf } from "../start/folder"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Field } from "../ui/Field"
import { Icon } from "../ui/Icon"
import { Loading } from "../ui/Loading"
import { MenuButton, type MenuItem } from "../ui/Menu"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { StateMark } from "../ui/StateMark"
import { LastHeard } from "../ui/Trouble"
import { Became } from "./Became"
import { SILENT } from "./Newer"
import { useGoing, useDoes } from "./read"
import { Steps } from "./Steps"
import { Sure } from "./Sure"
import { WordWindow } from "./WordWindow"
import { copyState, moment, type Backup, type Output } from "./words"

type Settings = Output<"factory.settings">
const NAMES = ["backups.create", "backups.check"] as const
const FEW = 5
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
/** The folder that a copy lies in, without its own name. */
const folderOf = ({ where }: Backup): string => where.slice(0, where.lastIndexOf("/")) || where

export function Safety({ settings }: { settings: Settings | null }) {
  const now = useNow()
  const { can, list } = useAll("backups.list", {})
  const make = useDoes("backups.create")
  const check = useDoes("backups.check")
  const restore = useDoes("backups.restore")
  const remove = useDoes("backups.remove")
  const running = useGoing(NAMES, null)
  const [asked, setAsked] = useState<{ does: "back" | "away"; copy: Backup } | null>(null)
  const [all, setAll] = useState(false)
  if (can === "no" || can === "role") return null
  const title = "Copies of everything"
  if (list.is === "loading") return <Section title={title}><Loading shape="list" what="The copies" /></Section>
  if (list.is === "failed") return <Section title={title}><Unread title="The copies could not be read" why={list.why} holds="The factory itself, and the copies that are there." /></Section>
  const copies = [...list.data.items].sort((a, b) => b.made - a.made)
  // Copies of another factory can lie in the same folder. They say nothing about whether this one is safe.
  const own = copies.filter(({ of }) => !of)
  const [last] = own
  const good = own.find(({ wrong }) => !wrong)
  const working = make.now.is === "works" ? make.now.job : check.now.is === "works" ? check.now.job : running
  const busy = working !== null || make.busy || check.busy
  const menu = (copy: Backup): MenuItem[] => [
    ...(check.drawn ? [{ id: "check", label: "Try it out", says: "Beside the factory. Work goes on.", disabled: check.off !== undefined || busy, onSelect: () => void check.send({ backup: copy.id }, { says: "trying the copy" }).then(({ is }) => is === "done" && say("The copy was tried out, and it opens")) }] : []),
    ...(restore.drawn ? [{ id: "back", label: "Put it back…", disabled: restore.off !== undefined || !!copy.wrong, onSelect: () => setAsked({ does: "back", copy }) }] : []),
    ...(remove.drawn ? [{ id: "away", label: "Delete it…", disabled: remove.off !== undefined, onSelect: () => setAsked({ does: "away", copy }) }] : []),
  ]
  const word = asked ? moment(asked.copy.made, now) : ""
  return (
    <Section
      title={title}
      says="Your factories, the record, the vault and the settings."
      act={
        make.drawn ? (
          <Button kind="bare" busy={make.busy} off={make.off ?? (busy ? "One thing after the other." : undefined)} onPress={() => void make.send({}, { says: "making a copy" }).then(({ is }) => is === "done" && say("A copy was made"))}>
            Make one now
          </Button>
        ) : null
      }
    >
      {list.is === "old" ? <LastHeard at={list.at} /> : null}
      {last && good !== last ? (
        <p className="product-note">
          <StateMark of="stuck" quiet />
          <span>{good ? `The newest one is damaged. The last whole one is from ${moment(good.made, now)}.` : "None of them is whole. Make one now."}</span>
        </p>
      ) : null}
      {!last && copies.length ? (
        <p className="product-note">
          <StateMark of="stuck" quiet />
          <span>None of them is a copy of this factory. Make one now.</span>
        </p>
      ) : null}
      {last?.missing && good === last ? (
        <p className="product-note">
          <StateMark of="stuck" quiet />
          <span>The newest one does not have everything. {last.missing}</span>
        </p>
      ) : null}
      {working ? <Steps job={working} title={working.operation === "backups.create" ? "A copy is made" : "The copy is tried out"} /> : null}
      <Became of={make.now.is === "works" ? { is: "idle" } : make.now} />
      <Became of={check.now.is === "works" ? { is: "idle" } : check.now} />
      {copies.length ? (
        <RowList label={title}>
          {copies.slice(0, all ? copies.length : FEW).map((copy) => {
            const { mark, word: says } = copyState(copy)
            const items = menu(copy)
            return (
              <Row
                key={copy.id}
                lead={<StateMark of={mark} quiet />}
                title={capital(moment(copy.made, now))}
                says={`${copy.of ? `Of ${copy.of}, not of this factory · ` : ""}Version ${copy.version} · ${says}${copy.missing ? " · Something is missing in it" : ""}`}
                end={sizeOf(copy.bytes)}
                act={
                  items.length ? (
                    <MenuButton label={`What to do with the copy of ${moment(copy.made, now)}`} title="What to do with it" items={items} placement="bottom-end">
                      <Icon of={IconDots} />
                    </MenuButton>
                  ) : null
                }
              />
            )
          })}
        </RowList>
      ) : (
        <p className="product-quiet product-none">There is none yet. One is made every night, and before every new version.</p>
      )}
      {copies.length > FEW && !all ? (
        <Button kind="bare" onPress={() => setAll(true)}>
          Show all {copies.length}
        </Button>
      ) : null}
      <Lines label="How copies are kept">
        <Where settings={settings} last={last ?? null} />
        <Word />
      </Lines>
      <Sure open={asked?.does === "back"} onClose={() => setAsked(null)} title={`Put the copy of ${word} back?`} name="backups.restore" input={asked?.does === "back" ? { backup: asked.copy.id } : null} of={restore} yes="Put it back" says="putting the copy back" steps="The copy is put back" silent={SILENT} onDone={() => say("The factory is as it was in the copy")} />
      <Sure open={asked?.does === "away"} onClose={() => setAsked(null)} title={`Delete the copy of ${word}?`} name="backups.remove" input={asked?.does === "away" ? { backup: asked.copy.id } : null} of={remove} yes="Delete it for good" says="deleting the copy" onDone={() => say("The copy is deleted")} />
    </Section>
  )
}

/** Where they lie, and how many stay. On the same disk they are lost together with the factory. */
function Where({ settings, last }: { settings: Settings | null; last: Backup | null }) {
  const change = useDoes("factory.change_settings")
  const [open, setOpen] = useState(false)
  const [folder, setFolder] = useState("")
  const [count, setCount] = useState("")
  if (!settings) return null
  const { copiesIn, copiesKept } = settings
  const to = folder.trim()
  const many = /^\d{1,4}$/.test(count.trim()) ? Number(count) : 0
  const input = { ...(to !== (copiesIn ?? "") ? { copiesIn: to || null } : {}), ...(many !== copiesKept ? { copiesKept: many } : {}) }
  const wrongMany = many < 1 || many > 1_000 ? "A number from 1 to 1000." : null
  const wrongTo = to && !to.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(to) ? "Write the whole way to it, for example /Volumes/Backup." : null
  const off = wrongMany || wrongTo ? "Something is not right yet." : Object.keys(input).length ? undefined : "Nothing is different yet."
  return (
    <Line title={copiesIn ? "In a folder that you chose" : "On the same disk as the factory"} says={`${copiesIn ? "" : "When this disk breaks, they are gone too. Choose a folder on another one. "}${copiesKept > 3 ? `The newest copy of each day stays for ${plural(copiesKept, "day", "days")}, and every copy of the last three days.` : "Every copy of the last three days stays."}`} from={[copiesIn ?? (last ? folderOf(last) : null)]}>
      {change.drawn ? (
        <Button off={change.off} onPress={() => (setFolder(copiesIn ?? ""), setCount(String(copiesKept)), setOpen(true))}>
          Change…
        </Button>
      ) : null}
      <Sure open={open} onClose={() => setOpen(false)} title="Where copies go" name="factory.change_settings" input={off === undefined ? input : null} of={change} yes="Keep them like this" says="where copies go" off={off} onDone={() => say("The next copy goes there")}>
        <div className="product-form">
          <Field label="The folder, best on another disk" first value={folder} example="/Volumes/Backup" onChange={setFolder} says="Left empty: beside the factory, on the same disk." wrong={wrongTo ?? undefined} />
          <Field label="For how many days" type="number" value={count} onChange={setCount} says="The newest copy of each day stays that long. Every copy of the last three days stays as well, and so does the last one that opened." wrong={count.trim() && wrongMany ? wrongMany : undefined} />
        </div>
      </Sure>
    </Line>
  )
}

/** The recovery word: what opens the keys of a copy on another computer. It is shown once, and kept nowhere. */
function Word() {
  const set = useDoes("backups.set_word")
  const [open, setOpen] = useState(false)
  if (!set.drawn) return null
  return (
    <Line title="Recovery word" says="With it, the keys in a copy open on another computer. Without it, a copy brings back everything but the keys.">
      <Button off={set.off} onPress={() => (set.again(), setOpen(true))}>
        Make one…
      </Button>
      <WordWindow of={set} open={open} onClose={() => setOpen(false)} />
    </Line>
  )
}
