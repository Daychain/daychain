// The window that puts an improvement together with another one. Those that use much the same words stand first: they are only
// likely, so a person says whether it is the same.

import { IconSearch } from "@tabler/icons-react"
import { useEffect, useMemo, useState } from "react"
import { hasSecret, OwnWords } from "../ask/OwnWords"
import { Wrong } from "../start/Shape"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Loading } from "../ui/Loading"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import type { Deeds } from "./deeds"
import { useImprovements } from "./read"
import { stands, type Improvement, type Whole } from "./words"

const SHOWN = 6
/** Those that another one can still be put into. */
const OPEN = new Set(["new", "ready", "working", "watching"])

export function Join({ of, like, open, onClose, deeds }: { of: Improvement; like: Whole["like"]; open: boolean; onClose: () => void; deeds: Deeds }) {
  const list = useImprovements(open ? of.project : null, {})
  const [find, setFind] = useState("")
  const [into, setInto] = useState<string | null>(null)
  const [words, setWords] = useState("")
  useEffect(() => {
    if (open) (setFind(""), setInto(like[0]?.id ?? null), setWords(""))
  }, [open])
  const likely = useMemo(() => new Set(like.map(({ id }) => id)), [like])
  const parts = find.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = (list.data?.items ?? [])
    .filter((one) => one.id !== of.id && OPEN.has(one.state) && parts.every((part) => `${one.title} ${one.sentence}`.toLowerCase().includes(part)))
    .sort((a, b) => Number(likely.has(b.id)) - Number(likely.has(a.id)))
  // What was chosen stays in view, also when other words are looked for.
  const chosen = found.find(({ id }) => id === into)
  const shown = chosen && found.indexOf(chosen) >= SHOWN ? [chosen, ...found.slice(0, SHOWN - 1)] : found.slice(0, SHOWN)
  const text = words.trim()
  const go = async (): Promise<void> => {
    if (!chosen) return
    const end = await deeds.run("improvements.join", { project: of.project, improvement: of.id, into: chosen.id, ...(text ? { note: text } : {}) }, { says: "that they are the same" })
    if (!end || "no" in end) return
    say(`They are one now: “${chosen.title}”`)
    onClose()
    deeds.see(chosen)
  }
  return (
    <Window
      open={open}
      onClose={onClose}
      title="Put it together with another"
      foot={
        <Buttons>
          <Button kind="main" busy={deeds.busy !== null} off={deeds.off ?? (chosen ? (hasSecret(text) ? SAY.looksLikeKey : undefined) : "Choose which one it is the same as.")} onPress={() => void go()}>
            Put them together
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      }
    >
      <div className="improve-form">
        <p>
          <bdi>“{of.title}”</bdi> becomes a part of the one you choose. Its reports go along, and it can be taken out again.
        </p>
        <Field label="Find the other one" bare first icon={IconSearch} type="search" example="Find the other one" value={find} onChange={setFind} />
        <div className="improve-which">
          {shown.length ? (
            <Choices label="Which one it is the same as" of={shown.map((one) => ({ id: one.id, title: one.title, says: one.sentence || stands(one, Date.now()), tag: likely.has(one.id) ? "Sounds like it" : undefined }))} value={into} onChoose={setInto} />
          ) : list.is === "loading" ? (
            <Loading shape="list" what="The others" />
          ) : list.is === "failed" ? (
            <Wrong what="The others could not be read." now="Close this and try it again." />
          ) : (
            <p className="improve-quiet">{parts.length ? "None of the others has these words." : "There is no other one."}</p>
          )}
          {found.length > shown.length ? <p className="improve-quiet">{found.length - shown.length} more. A word above brings what you look for.</p> : null}
        </div>
        <OwnWords label="Why they are the same. You can leave it empty." value={words} onChange={setWords} onEnter={() => void go()} />
        {deeds.why ? <Wrong {...deeds.why} /> : null}
      </div>
    </Window>
  )
}
