// Everything a yes to going live is about, on one card: what is new, where it goes, what was seen working and what was not,
// what could go wrong, the data, and the way back. Nothing on it is decided here: a model wrote what is new, code the rest.

import { useState, type ReactNode } from "react"
import { hasSecret } from "../ask/OwnWords"
import { useNow } from "../format"
import { goGoal } from "../rooms"
import { useFactory } from "../here"
import { say } from "../ui"
import { Button, Buttons } from "../ui/Button"
import { Facts, type Fact } from "../ui/Facts"
import { SAY } from "../words"
import { Wrong } from "../start/Shape"
import { useAct } from "./read"
import { withoutCommands } from "./said"
import { Shown } from "./Shown"
import { cardOf, hostOf, moment, placeName, type LiveOffer, type LivePlace, type Release } from "./words"

const list = (of: readonly string[]): ReactNode =>
  of.length === 1 ? (
    <span dir="auto">{of[0]}</span>
  ) : (
    <ul className="product-lines">
      {of.map((line, i) => (
        <li key={i} dir="auto">
          {line}
        </li>
      ))}
    </ul>
  )

type Props = { project: string; release: Release; offer: LiveOffer; place: LivePlace | null; /** It was answered, or is under way. Then nothing on it can be changed. */ still: boolean }

export function ReleaseCard({ project, release, offer, place, still }: Props) {
  const now = useNow()
  const factory = useFactory()
  const word = useAct("releases.word", project)
  const [text, setText] = useState<string | null>(null)
  const card = cardOf(release, offer)
  const goal = release.goals.at(-1)
  const lines = (text ?? "").split("\n").map((line) => line.trim()).filter(Boolean)
  const wrong = !lines.length ? "Write one line at least." : lines.length > MOST_LINES ? `${MOST_LINES} lines fit.` : lines.some((line) => line.length > MOST_LETTERS) ? `One of the lines is too long. ${MOST_LETTERS} letters fit.` : hasSecret(text ?? "") ? SAY.looksLikeKey : undefined
  const keep = async (): Promise<void> => {
    if (wrong) return
    const end = await word.send({ project, release: release.id, changes: lines }, { says: "your words" })
    if (end.is !== "done") return
    setText(null)
    say("Your words are in the offer")
  }
  const news =
    text === null ? (
      <div className="product-news">
        {card.news.length ? list(card.news) : <span className="product-quiet">Nobody has written it yet.</span>}
        {word.drawn && !still ? (
          <Button kind="link" off={word.off} onPress={() => setText(card.news.join("\n"))}>
            Say it in your words
          </Button>
        ) : null}
      </div>
    ) : (
      <div className="product-form">
        <textarea className="field product-own" rows={Math.max(3, lines.length + 1)} value={text} aria-label="What is new for customers, one thing on each line" autoFocus onChange={(event) => setText(event.target.value)} />
        {word.why ? <Wrong what={withoutCommands(word.why.what)} now={word.why.now} /> : null}
        <Buttons>
          <Button busy={word.busy} off={word.off ?? wrong} onPress={() => void keep()}>
            Keep these words
          </Button>
          <Button kind="bare" onPress={() => setText(null)}>
            {SAY.neverMind}
          </Button>
        </Buttons>
      </div>
    )
  const facts: Fact[] = [
    ["New for customers", news],
    ["Goes to", list(card.goes.length ? card.goes.map(hostOf) : [place ? placeName(place) : "Your customers. It has no address yet."])],
    [
      "Proven",
      <div key="proven" className="product-news">
        {list(card.proven)}
        {goal ? (
          <Button kind="link" onPress={() => goGoal(factory, project, goal, "result", true)}>
            Look at the proof
          </Button>
        ) : null}
      </div>,
    ],
    ["Not proven", card.unproven.length ? list(card.unproven) : "Nothing. All of it was seen."],
    ...(card.wrong.length ? ([["Could go wrong", list(card.wrong)]] as Fact[]) : []),
    ["Your data", card.data],
    ["Going back", card.back || "Nobody has said yet how it goes back."],
    ...(card.rest.length ? ([["What was worked out", list(card.rest)]] as Fact[]) : []),
    ["May reach", offer.hosts.length ? offer.hosts.join(", ") : "Nothing outside of itself"],
    ...(offer.secrets.length ? ([["Gets the keys", `${offer.secrets.join(", ")}. Only their names stand here.`]] as Fact[]) : []),
  ]
  return (
    <div className="product-offer">
      <Shown project={project} goals={release.goals} />
      <Facts of={facts} />
      {offer.minds.length ? (
        <div className="product-minds">
          <h2>Why you are asked</h2>
          {list(offer.minds)}
        </div>
      ) : null}
      {still ? null : <p className="product-quiet">You can answer until {moment(offer.ends, now)}. After that it is tried once more.</p>}
    </div>
  )
}
const MOST_LINES = 20
const MOST_LETTERS = 300
