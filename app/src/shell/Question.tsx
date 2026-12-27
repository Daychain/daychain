import { factories } from "../here"
import { useStore } from "../store"
import type { Factory } from "../factory"
import { setQuestion, useUi, type Question } from "../ui"
import { Sheet } from "../ui/Sheet"

function Ask({ question, onDone }: { question: Question; onDone: () => void }) {
  return (
    <div className="question">
      <h2 className="settings-title">{question.title}</h2>
      <p>{question.text}</p>
      <div className="device-actions">
        {/* The safe answer has the focus: Enter that was meant for something else changes nothing. */}
        <button type="button" className="button" data-first="" onClick={() => (onDone(), question.not?.())}>
          {question.no}
        </button>
        <button type="button" className="button" onClick={() => (onDone(), question.run())}>
          {question.yes}
        </button>
      </div>
    </div>
  )
}

/** A question before something that cannot be taken back. */
export function QuestionSheet() {
  const question = useUi((state) => state.question)
  const close = () => setQuestion(null)
  return (
    <Sheet open={!!question} onClose={() => (close(), question?.not?.())} side="center" label={question?.title ?? ""} className="question-sheet">
      {question ? <Ask question={question} onDone={close} /> : null}
    </Sheet>
  )
}

/** A sign-in link for somebody else than the person whose things are on this device. */
function Offer({ factory }: { factory: Factory }) {
  const asking = useStore(factory.login, (login) => login.asking)
  const mine = useStore(factory.app, (state) => state.me?.user.name ?? "")
  const name = asking?.me.user.name || "somebody else"
  return (
    <Sheet open={!!asking} onClose={() => factory.settleOffer(false)} side="center" label="A sign-in link" className="question-sheet">
      <Ask
        question={{
          title: mine ? `Sign in as ${name} instead of ${mine}?` : `Sign in as ${name}?`,
          text: `This link is for ${name}. What ${mine || "somebody else"} typed and arranged on this device is thrown away. If you did not ask for this link, stay as you are.`,
          yes: `Sign in as ${name}`,
          no: mine ? `Stay as ${mine}` : "Leave it",
          run: () => factory.settleOffer(true),
          not: () => factory.settleOffer(false),
        }}
        onDone={() => {}}
      />
    </Sheet>
  )
}
export function Offers() {
  return useStore(factories, (all) => all).map((factory) => <Offer key={factory.id} factory={factory} />)
}
