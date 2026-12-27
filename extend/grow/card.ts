// What the owner sees when the factory made something for itself and may not take
// it into use alone. The new text itself is always on the card, because that is
// what a yes puts into the factory.

import type { Card, Proposal } from "../contract"
import { quote } from "../plugins/text"

const money = (usd: number): string => (usd > 0 && usd < 0.01 ? "less than 1 cent" : `$${usd.toFixed(2)}`)

/** `isIn`: it went in without a question. Then the card shows the owner what that was, and offers the way out. */
export function proposalCard({ kind, title, says, change, connectors, asks, madeBy, review, trial, afterStrangers, goesIn, usd }: Proposal, isIn = false): Card {
  if (kind === "connector") return {
    title: "Agents miss access to something", says: [...says, "A yes adds nothing yet. You then look at a connector and choose."], shows: [{ label: "What they said", text: title, strange: true }],
    mind: afterStrangers ? ["Words of people outside had been read in one of these sessions. Look whether it is what you want."] : [],
    answers: connectors.length ? [{ key: "yes", label: "Look at it" }, { key: "no", label: "Not now" }] : [{ key: "yes", label: "Search for one" }, { key: "no", label: "Not now" }], needs: "owner",
  }
  const what = { skill: "skill", check: "check", automation: "automation" }[kind]
  return {
    title: isIn ? `The factory took a new ${what} into use by itself` : `Take a new ${what} into use?`,
    says: [
      ...says,
      `${madeBy.model} made it${review ? `, and ${review.model} read it ${review.ok ? "and found nothing that stands against it" : "and found a problem"}` : ""}. ${trial ? trial.says : "It could not be tried on an earlier task."}${usd ? ` Making and trying it cost ${money(usd)}.` : ""}`,
      ...asks.flatMap(ask => ask.says), isIn ? "It went in without a question, because simple rules found nothing against it. A text that hides its meaning well gets past them, so read it." : "You can take it back later.",
    ],
    shows: [
      { label: "What agents missed", text: title, strange: true },
      ...change.files.map(file => ({ label: file.path, text: file.content === null ? "This file goes away." : String(file.content), strange: true })),
      ...(review?.findings.length ? [{ label: "What the reader noted", text: review.findings.map(item => `${item.severity}: ${item.what}`).join("\n"), strange: true }] : []),
    ],
    mind: [...new Set([...(goesIn.kind === "owner" ? goesIn.because : []), ...(afterStrangers ? [`Look whether ${quote(title)} is what you want, and not what somebody outside wants.`] : [])])],
    answers: isIn ? [{ key: "yes", label: "Keep it" }, { key: "no", label: "Take it out" }] : [{ key: "yes", label: "Take it into use" }, { key: "no", label: "Leave it out" }], needs: "owner",
  }
}
