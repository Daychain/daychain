// What can be done with all improvements that somebody chose. That is how three hundred old ones are one evening.

import { useState } from "react"
import { copy } from "../actions"
import type { Input } from "../calls"
import { hasSecret, OwnWords } from "../ask/OwnWords"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Window } from "../ui/Window"
import { SAY, howMany } from "../words"
import type { Deeds } from "./deeds"
import { plain } from "./said"
import type { Improvement } from "./words"

/** So many go in one call. */
const AT_ONCE = 200
/** So many are named in a window. */
const NAMED = 8

type Left = { title: string; why: string }
type Does = Input<"improvements.sort">["does"]
type Props = {
  chosen: readonly Improvement[]
  /** So many match, also those that do not show. */
  all: number
  onAll: () => void
  onNone: () => void
  deeds: Deeds
  project: string
  titleOf: (id: string) => string | undefined
}

export function Chosen({ chosen, all, onAll, onNone, deeds, project, titleOf }: Props) {
  const [asked, setAsked] = useState<"decline" | "join" | null>(null)
  const [words, setWords] = useState("")
  const [stays, setStays] = useState<string | null>(null)
  const [left, setLeft] = useState<Left[] | null>(null)
  const { can, busy, off, run } = deeds
  const many = howMany(chosen.length, "improvement")
  const them = chosen.length === 1 ? "it" : "them"
  const fresh = chosen.filter(({ state }) => state === "new")
  const text = words.trim()
  const into = chosen.find(({ id }) => id === stays) ?? chosen[0]
  const secret = hasSecret(text) ? SAY.looksLikeKey : undefined

  /** `what`: "are understood". The factory says of each one that was left why it was. */
  const sort = async (does: Does, ids: readonly string[], what: (count: number) => string): Promise<void> => {
    const not: Left[] = []
    let done = 0
    for (let at = 0; at < ids.length; at += AT_ONCE) {
      const end = await run("improvements.sort", { project, does, improvements: ids.slice(at, at + AT_ONCE), ...(does === "join" ? { into: into!.id } : {}), ...(text ? { note: text } : {}) }, { says: "what you chose" })
      if (!end || "no" in end) return
      done += end.data.done.length
      not.push(...end.data.left.map(({ improvement, why }) => ({ title: titleOf(improvement) ?? "", why: plain(why, titleOf) })))
    }
    setAsked(null)
    setWords("")
    if (done) say(what(done))
    if (not.length) setLeft(not)
    else onNone()
  }
  const is = (count: number, what: string): string => `${howMany(count, "improvement")} ${count === 1 ? "is" : "are"} ${what}`

  return (
    <div className="improve-chosen" role="toolbar" aria-label="With the selected improvements">
      <b role="status">{chosen.length} selected</b>
      {can.sort && fresh.length ? (
        <Button busy={busy !== null} off={off} tip="They stand in the order from then on" onPress={() => void sort("understood", fresh.map(({ id }) => id), (count) => is(count, "in the order now"))}>
          {fresh.length === chosen.length ? `I looked at ${them}` : `I looked at ${fresh.length}`}
        </Button>
      ) : null}
      {can.sort && can.decline ? (
        <Button off={off} onPress={() => setAsked("decline")}>
          Put aside…
        </Button>
      ) : null}
      {can.sort && can.join && chosen.length > 1 ? (
        <Button off={off} onPress={() => (setStays(null), setAsked("join"))}>
          Put together…
        </Button>
      ) : null}
      <Button kind="bare" onPress={() => void copy(chosen.map(({ title, sentence }) => (sentence ? `${title}\n  ${sentence}` : title)).join("\n"), "The list")}>
        Copy as text
      </Button>
      <span className="improve-space" />
      {chosen.length < all ? (
        <Button kind="link" onPress={onAll}>
          Select all {all}
        </Button>
      ) : null}
      <Button kind="link" onPress={onNone}>
        Select none
      </Button>

      <Window
        open={asked !== null}
        onClose={() => setAsked(null)}
        title={asked === "join" ? `Put ${many} together?` : `Put ${many} aside?`}
        foot={
          <Buttons>
            <Button
              kind="main"
              busy={busy !== null}
              off={off ?? secret ?? (asked === "decline" && !text ? "Write why in a line first." : undefined)}
              onPress={() =>
                void (asked === "join"
                  ? sort("join", chosen.filter((one) => one !== into).map(({ id }) => id), () => `They are one now: “${into!.title}”`)
                  : sort("decline", chosen.map(({ id }) => id), (count) => is(count, "put aside")))
              }
            >
              {asked === "join" ? "Put them together" : `Put ${them} aside`}
            </Button>
            <Button kind="bare" onPress={() => setAsked(null)}>
              {SAY.neverMind}
            </Button>
          </Buttons>
        }
      >
        <div className="improve-form">
          {asked === "join" ? (
            <>
              <p>They are about the same thing. Which one stays, and holds the reports of the others?</p>
              <div className="improve-which">
                <Choices label="Which one stays" of={chosen.map(({ id, title, sentence }) => ({ id, title, says: sentence || undefined }))} value={into?.id ?? null} onChoose={setStays} />
              </div>
              <p className="improve-quiet">Each can be taken out again on the page of the one that stays.</p>
            </>
          ) : (
            <>
              <ul className="improve-names">
                {chosen.slice(0, NAMED).map(({ id, title }) => (
                  <li key={id}>
                    <bdi>{title}</bdi>
                  </li>
                ))}
                {chosen.length > NAMED ? <li>and {chosen.length - NAMED} more</li> : null}
              </ul>
              <p>
                Nobody works on {them}, and only a person brings {them} back. One reason counts for all of {them}.
              </p>
            </>
          )}
          <OwnWords label={asked === "join" ? "Why they are the same. You can leave it empty." : "Why, so that nobody has to ask later"} value={words} onChange={setWords} onEnter={() => {}} autoFocus={asked === "decline"} />
        </div>
      </Window>

      <Window
        open={left !== null}
        onClose={() => (setLeft(null), onNone())}
        title={left?.length === 1 ? "One was left as it is" : `${left?.length ?? 0} were left as they are`}
        foot={
          <Buttons>
            <Button onPress={() => (setLeft(null), onNone())}>{SAY.close}</Button>
          </Buttons>
        }
      >
        <ul className="improve-left">
          {left?.map(({ title, why }, i) => (
            <li key={i}>
              <bdi>{title || "One that is not in this list"}</bdi>
              <span>{why}</span>
            </li>
          ))}
        </ul>
      </Window>
    </div>
  )
}
