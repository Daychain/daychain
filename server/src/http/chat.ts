// Protocol 1: the Orchestrator's chat and its proposals.

import { isName, operation } from "../../../api/operations"
import { proposalLine } from "../audit"
import type { SignedIn } from "../auth"
import type { Id, Proposal, Role } from "../protocol"
import { refuse } from "./answers"
import { BODY_LIMIT, brake, NAME_MAX, text } from "./read"
import { type By, type Call, type Change, GET, type Inside, type Orchestrator, POST, type Route } from "./types"
import { need } from "./work"

/** New chats and chat messages one token may make in ten minutes. A brake, not a budget: the Orchestrator has its own limits. */
const SESSIONS_PER_WINDOW = 20
const MESSAGES_PER_WINDOW = 60
const WINDOW = 10 * 60_000

export const talk = ({ o }: Inside) => (): Orchestrator => ("unavailable" in o.orchestrator ? refuse(503, o.orchestrator.unavailable) : o.orchestrator)

/** The sign-in as the Orchestrator has to know it. */
export const byOf = (who: SignedIn): By => ({ id: who.id, user: who.user, role: who.role, person: who.person, surface: who.surface === "desktop" ? "app" : who.surface })
/** Whoever may do a thing themselves may also say yes to it on a card that came of their own words. Everything else is for an owner. */
export function needsFor({ store }: Inside, who: SignedIn, card: Pick<Proposal, "id" | "kind">): Role {
  if (!isName(card.kind)) return "owner"
  const found = store.proposal(card.id), asked = found && store.chatAsked(found.message)
  return asked?.person === who.person ? operation(card.kind).role : "owner"
}

/** What a call of either protocol does with a chat. */
export function chatting(inside: Inside) {
  const { store, now } = inside
  const chat = talk(inside)
  const newChats = brake(SESSIONS_PER_WINDOW, "new chats", WINDOW)
  const chatMessages = brake(MESSAGES_PER_WINDOW, "messages", WINDOW)
  const session = (id: Id, who: SignedIn) => (chat().mayRead(id, who.person) ? store.chatSession(id) : null) ?? refuse(404, "There is no chat session with that id.")
  /** May this person talk here? Asked before anything is looked up, so that a viewer learns nothing from the answer. */
  const mayTalk = (c: Call, who: SignedIn) => need(inside, who, "member", store.chatSession(c.params.id!)?.workstream ?? null)
  return {
    chat,
    session,
    list: (c: Call, who: SignedIn) => {
      const id = c.query.get("workstream") ?? refuse(400, `"workstream" is missing.`)
      return chat().listSessions((store.workstream(id) ?? refuse(404, "There is no workstream with that id.")).id, who.person)
    },
    messages: (c: Call, who: SignedIn) => chat().listMessages(session(c.params.id!, who).id),
    async create(c: Call, who: SignedIn): Promise<Change> {
      need(inside, who, "member", typeof c.body.workstream === "string" ? c.body.workstream : null)
      const orchestrator = chat()
      const w = store.workstream(text(c.body, "workstream", NAME_MAX)) ?? refuse(404, "There is no workstream with that id.")
      newChats(who.id, now())
      const made = await orchestrator.createSession(w.id, who)
      return { reply: made, audit: { action: "chat.session", target: made.id, detail: w.id } }
    },
    async send(c: Call, who: SignedIn): Promise<Change> {
      mayTalk(c, who)
      const orchestrator = chat()
      // The Orchestrator has its own limit on the length.
      const said = text(c.body, "text", BODY_LIMIT)
      const s = session(c.params.id!, who)
      chatMessages(who.id, now())
      const turn = await orchestrator.send(s.id, said, byOf(who))
      // The text itself stays out of the log.
      return { reply: turn, audit: { action: "chat.send", target: turn.user.session, detail: `${said.length} characters` } }
    },
    async stop(c: Call, who: SignedIn): Promise<Change> {
      mayTalk(c, who)
      const orchestrator = chat()
      const s = session(c.params.id!, who)
      await orchestrator.stop(s.id)
      return { reply: { ok: true }, audit: { action: "chat.stop", target: s.id, detail: "" } }
    },
  }
}

export function chatRoutes(inside: Inside): Route[] {
  const { store } = inside
  const { chat, list, messages, create, send, stop } = chatting(inside)

  async function settle(c: Call, who: SignedIn, verb: "confirm" | "dismiss"): Promise<Change> {
    const orchestrator = chat()
    const found = store.proposal(c.params.id!) ?? refuse(404, "There is no proposal with that id.")
    if (!orchestrator.mayRead(found.session, who.person)) refuse(404, "There is no proposal with that id.")
    need(inside, who, needsFor(inside, who, found.proposal), store.chatSession(found.session)?.workstream ?? null)
    if (found.proposal.state !== "open") refuse(409, `This proposal is already ${found.proposal.state}.`)
    const proposal = await (verb === "confirm" ? orchestrator.confirmProposal(found.proposal.id, byOf(who)) : orchestrator.dismissProposal(found.proposal.id, byOf(who)))
    return { reply: proposal, audit: { action: `proposal.${verb}`, target: proposal.id, detail: `${proposalLine(proposal)}, now ${proposal.state}` } }
  }

  return [
    GET("/api/chat/sessions", "viewer", list),
    POST("/api/chat/sessions", "viewer", create),
    GET("/api/chat/sessions/:id/messages", "viewer", messages),
    POST("/api/chat/sessions/:id/messages", "viewer", send),
    POST("/api/chat/sessions/:id/stop", "viewer", stop),
    POST("/api/proposals/:id/confirm", "viewer", (c, who) => settle(c, who, "confirm")),
    POST("/api/proposals/:id/dismiss", "viewer", (c, who) => settle(c, who, "dismiss")),
  ]
}
