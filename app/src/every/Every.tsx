// The box of every operation: the list, and the form of the one that was chosen in the same place. As a window over the app, and
// as a page with an address of its own that can stand beside others.

import { IconArrowLeft } from "@tabler/icons-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { contextOf } from "../actions"
import { useFactory } from "../here"
import { usePlace, useTabName } from "../place"
import { useStore } from "../store"
import { splitTab, type ScreenProps } from "../tabs"
import { Button, Buttons, IconButton } from "../ui/Button"
import { When } from "../ui/When"
import { About } from "./About"
import { Answer } from "./Answer"
import { isKnown, type Name } from "./book"
import { Form } from "./Form"
import { answerOf, hasAnswer, type Done } from "./kept"
import { ENDED, List, Star } from "./List"
import { box, type Asked } from "./open"
import { sayOf } from "./sentences"
import type { Values } from "./things"
import "../styles/every.css"

type At = { name: Name; filled?: Values; done?: Done; /** A new number for the same form with other things in it. */ time: number }

/** What is in front, so that nobody chooses again what they are looking at. */
function useAround(): Values {
  const factory = useFactory()
  const { ws } = usePlace()
  return useMemo(() => {
    const { tab } = contextOf(factory)
    const project = tab?.ws ?? ws ?? factory.bench.store.get().ws
    const { kind, arg } = tab ? splitTab(tab.id) : { kind: "", arg: "" }
    const goal = /^goal(?:-(?:talk|result|plan|changes|team))?$/.test(kind) && arg ? { goal: arg } : {}
    const task = /^(?:goal-)?(?:task|change)$/.test(kind) && arg ? { task: arg, change: arg } : {}
    return { ...(project ? { project } : {}), ...goal, ...task }
    // What was in front when it opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}

type Props = {
  asked: Pick<Asked, "words" | "name" | "filled">
  /** Closes the window. A page has none. */
  onClose?: () => void
  /** Back to the box for everything. */
  onLeave?: () => void
  /** A page says which operation it shows. */
  onShow?: (name: Name | null) => void
}

export function Every({ asked, onClose, onLeave, onShow }: Props) {
  const factory = useFactory()
  const around = useAround()
  const [words, setWords] = useState(asked.words)
  const [at, setAt] = useState<At | null>(() => (asked.name && isKnown(asked.name) ? { name: asked.name, filled: asked.filled, time: 0 } : null))
  const show = useRef(onShow)
  show.current = onShow
  useEffect(() => show.current?.(at?.name ?? null), [at?.name])
  const open = useCallback((name: Name, filled?: Values, done?: Done) => setAt((before) => ({ name, filled, done, time: (before?.time ?? 0) + 1 })), [])

  if (!at)
    return (
      <div className="every" data-page={onClose ? undefined : true}>
        {asked.name && !isKnown(asked.name) ? <p className="every-note">The factory has nothing that is called {asked.name}. Here is all it can do.</p> : null}
        <List
          words={words}
          onWords={setWords}
          onClose={onClose}
          onLeave={onLeave}
          onOpen={(name, beside, done) => {
            if (!beside) return open(name, done?.input, done)
            factory.bench.open(`every:${name}`, { ws: factory.bench.store.get().ws, beside: true })
            onClose?.()
          }}
        />
      </div>
    )
  return (
    <div className="every" data-page={onClose ? undefined : true}>
      <One key={`${at.name}/${at.time}`} at={at} around={around} onBack={() => setAt(null)} onClose={onClose} onOpen={open} />
    </div>
  )
}

function One({ at, around, onBack, onClose, onOpen }: { at: At; around: Values; onBack: () => void; onClose?: () => void; onOpen: (name: Name, filled?: Values) => void }) {
  const { name, filled, done } = at
  const [now, setNow] = useState<{ values: Values; version: string | null }>({ values: filled ?? {}, version: null })
  const [past, setPast] = useState(done && hasAnswer(done.id) ? done : null)
  const here = useRef<HTMLDivElement | null>(null)
  const onChange = useCallback((values: Values, version: string | null) => setNow({ values, version }), [])
  // Whoever chose it in the list goes on with the keyboard in the form: its first field, and without one its button.
  useEffect(() => {
    const first = here.current?.querySelector<HTMLElement>("input:not([hidden]):not(:disabled), textarea, select, .every-choose, [role=radio][tabindex='0'], .every-chip, .button")
    ;(first ?? here.current)?.focus({ preventScroll: true })
  }, [past])
  return (
    <>
      <div className="every-head">
        <IconButton icon={IconArrowLeft} label="Back to the list" onPress={onBack} />
        <h2>{sayOf(name)}</h2>
        {/* A phone has the title of a page in its own bar. */}
        {onClose ? null : (
          <span className="every-back" aria-hidden="true" onClick={onBack}>
            Every operation
          </span>
        )}
        <Star name={name} />
        {onClose ? (
          <Button kind="bare" onPress={onClose}>
            Close
          </Button>
        ) : null}
      </div>
      <div className="every-halves" data-form>
        <div ref={here} className="every-main" tabIndex={-1}>
          {done ? (
            <p className="every-note">
              {past ? "This is what came of it." : done.ended === "done" ? "You did this already. What came of it is not kept on this device." : "You did this already."} {ENDED[done.ended]}, <When at={done.at} withTime />
            </p>
          ) : null}
          {past ? (
            <div className="every-form">
              <Answer name={name} data={answerOf(past.id)} />
              <Buttons>
                <Button first onPress={() => setPast(null)}>
                  Do it again…
                </Button>
              </Buttons>
            </div>
          ) : (
            <Form name={name} filled={filled} around={around} onChange={onChange} onOpen={onOpen} />
          )}
        </div>
        <aside className="every-side" aria-label="About it">
          <About name={name} values={now.values} version={now.version} onOpen={onOpen} beside />
        </aside>
      </div>
    </>
  )
}

/** The same as a page: `arg` is the operation, and without it the list. */
export function EveryPage({ arg, tabId }: ScreenProps) {
  const asked = useStore(box, (it) => it)
  // What somebody asked for while no window was there, for exactly this page.
  const mine = asked && !asked.over && tabId === (asked.name ? `every:${asked.name}` : "every") ? asked : null
  const [shown, setShown] = useState<Name | null>(null)
  useTabName(shown ? sayOf(shown) : "Every operation")
  return <Every key={mine?.time ?? 0} asked={mine ?? { words: "", name: arg || null }} onShow={setShown} />
}
