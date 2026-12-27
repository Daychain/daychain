// Protocol 2: the Orchestrator's chat, where every proposal says who led to it and can only be confirmed as it was seen.

import { proposalLine } from "../../audit"
import type { SignedIn } from "../../auth"
import { byOf, chatting, needsFor } from "../../http/chat"
import { type Call, type Change, GET, type Inside, POST, type Route } from "../../http/types"
import { no } from "../../no"
import type { ChatMessage, ChatSession } from "../../protocol"
import type { Shapes } from "../shapes"
import { need } from "../../http/work"

export function chatCalls(inside: Inside, shape: Shapes): Route[] {
  const { store } = inside, { chat, list, messages, create, send, stop } = chatting(inside)

  async function settle(c: Call, who: SignedIn, verb: "confirm" | "dismiss"): Promise<Change> {
    const orchestrator = chat(), id = c.params.id!, card = store.proposal(id), project = () => (card ? (store.chatSession(card.session)?.workstream ?? null) : null)
    const find = () => { const found = store.proposal(id); return found && shape.proposal(found.proposal, project(), shape.asker(found.message)) }
    need(inside, who, card ? needsFor(inside, who, card.proposal) : "owner", project())
    if (card && !orchestrator.mayRead(card.session, who.person)) no("not-found", "There is no proposal with that id.")
    const now = find() ?? no("not-found", "There is no proposal with that id.")
    if (now.state !== "open" && now.state !== "stale") no("settled", `This proposal is already ${now.state}.`, { now })
    // Saying no to something that no longer fits is always right.
    if (c.body.seen !== now.seen || c.body.kind !== now.kind || (now.state === "stale" && verb === "confirm")) no("changed", now.state === "stale" ? "This no longer fits: the project is not as it was." : "The proposal is not the one you saw. Read it again.", { now })
    const settled = await (verb === "confirm" ? orchestrator.confirmProposal(id, byOf(who)) : orchestrator.dismissProposal(id, byOf(who)))
    return { reply: find()!, audit: { action: `proposal.${verb}`, target: id, detail: `${proposalLine(settled)}, now ${settled.state}` } }
  }

  return [
    GET("/api/chat/sessions", "viewer", async (c, who) => (await list(c, who)).map(shape.session)),
    POST("/api/chat/sessions", "viewer", async (c, who) => { const made = await create(c, who); return { ...made, reply: shape.session(made.reply as ChatSession) } }),
    GET("/api/chat/sessions/:id/messages", "viewer", async (c, who) => (await messages(c, who)).map(shape.message)),
    POST("/api/chat/sessions/:id/messages", "viewer", async (c, who) => {
      const made = await send(c, who), { user, reply } = made.reply as { user: ChatMessage; reply: ChatMessage }
      return { ...made, reply: { user: shape.message(user), reply: shape.message(reply) } }
    }),
    POST("/api/chat/sessions/:id/stop", "viewer", stop),
    POST("/api/proposals/:id/confirm", "viewer", (c, who) => settle(c, who, "confirm")),
    POST("/api/proposals/:id/dismiss", "viewer", (c, who) => settle(c, who, "dismiss")),
  ]
}
