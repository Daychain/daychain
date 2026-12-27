import { useState } from "react"
import { hasSecret, OwnWords } from "../ask/OwnWords"
import { ASK, answerWith } from "../ask/words"
import { useDoingSoon } from "../change/soon"
import { Outcome } from "../goal/Reading"
import { useTabDraft } from "../remember"
import { say } from "../ui"
import { Button } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import type { Question } from "./words"

/** No option has this name: what an agent gives has no space in front. */
const OWN = " own"

/** Another answer to a question that was answered already. The factory takes it for as long as nothing was built on the first. */
export function Correct({ project, of, before, onClose }: { project: string; of: Question; before: string; onClose: () => void }) {
  const { send, now, busy } = useDoingSoon("questions.correct", project)
  const [chosen, setChosen] = useState<string>("")
  const [words, setWords] = useTabDraft(`correct:${project}/${of.id}`)
  const option = of.options.find(({ id }) => id === chosen)
  const own = chosen === OWN || !of.options.length
  const off = own && hasSecret(words) ? SAY.looksLikeKey : own ? (words.trim() ? undefined : ASK.writeFirst) : option ? undefined : ASK.chooseFirst
  const press = async (): Promise<void> => {
    if (off !== undefined || busy) return
    const end = await send({ project, question: of.id, seen: of.seen, ...(option ? { option: option.id } : { text: words.trim() }) })
    if (end.is !== "done") return
    setWords("")
    say("The answer is another one now. The team hears of it.")
    onClose()
  }
  const field = <OwnWords label={ASK.own} value={words} onChange={setWords} onEnter={() => void press()} autoFocus={own} />
  return (
    <Window
      open
      onClose={onClose}
      title="Change the answer"
      foot={
        <Button kind="answer" onPress={() => void press()} off={off} busy={busy}>
          {own ? ASK.ownAnswer : answerWith(option?.label ?? null)}
        </Button>
      }
    >
      <div className="foryou-correct">
        <h3>{of.title}</h3>
        {before ? (
          <p>
            Until now: <b>{before}</b>
          </p>
        ) : null}
        {of.options.length ? (
          <Choices
            label={of.title}
            value={chosen}
            onChoose={setChosen}
            off={busy}
            of={[...of.options.filter(({ id }) => id !== of.answered?.option).map((each) => ({ id: each.id, title: each.label, says: each.leadsTo || undefined })), { id: OWN, title: SAY.somethingElse, inside: field }]}
          />
        ) : (
          field
        )}
        {now.is === "no" && now.why.code === "settled" ? (
          <p role="alert">
            <b>It is too late to change it.</b> Something was made from the first answer already. Say in the talk of the goal what should be different.
          </p>
        ) : now.is === "idle" || now.is === "sending" ? (
          <p>What was made from your first answer until now is made again where it does not fit.</p>
        ) : (
          <Outcome of={now} says="your other answer" />
        )}
      </div>
    </Window>
  )
}
