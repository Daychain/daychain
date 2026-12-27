// One question on one screen, the same in the app, in the command and for outside
// agents. For a call to a service the card comes along with `ask` of the
// connectors, because it needs to know what the service said about the tool.

import type { Ask, Card, Offer, Proposal } from "../contract"
import { protections } from "../../factory/src/guard"
import { proposalCard } from "../grow/card"
import { offerCard } from "../plugins/card"

export const card = (of: { offer: Offer } | { proposal: Proposal } | { asks: Ask[] }): Card => ("offer" in of ? offerCard(of.offer) : "proposal" in of ? proposalCard(of.proposal) : asksCard(of.asks))

/** What the resolver asks before a change of the files counts. */
function asksCard(asks: Ask[]): Card {
  const label = ({ key, project }: Ask): string => `${protections[key].label}${project ? `, in ${project}` : ""}`
  return {
    title: asks.length === 1 ? `Change this? ${label(asks[0]!)}` : `Change these ${asks.length} things that you protect?`,
    says: asks.length ? ["Until a yes, the factory works as it did before."] : ["Nothing waits for you."],
    shows: asks.map(ask => ({ label: label(ask), text: ask.says.join("\n"), strange: false })),
    mind: [...new Set(asks.map(ask => protections[ask.key].risk))],
    answers: asks.length ? [{ key: "yes", label: asks.length === 1 ? "Change it" : "Change them" }, { key: "no", label: "Leave it as it is" }] : [{ key: "no", label: "Close" }], needs: "owner",
  }
}
