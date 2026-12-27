// Which operation of the service each call of the app stands for, by the name it has in api/operations. The command line
// and the tools for agents use the same names, so a test can lay the three beside each other. A call that is missing here
// does not compile.

import type { Api } from "./api"

export const OPERATION = {
  health: "factory.health",
  me: "me.get",
  about: "factory.about",
  workstreams: "projects.list",
  overview: "projects.status",
  pause: "work.pause",
  goOn: "work.resume",
  tasks: "tasks.list",
  task: "tasks.get",
  patch: "changes.diff",
  agents: "agents.list",
  messages: "messages.list",
  attention: "questions.list",
  resolveAttention: "questions.answer",
  decisions: "decisions.list",
  spend: "spending.get",
  chatSessions: "chats.list",
  newChatSession: "chats.create",
  chatMessages: "chats.get",
  sendChat: "chats.send",
  stopChat: "chats.stop",
  confirmProposal: "proposals.confirm",
  dismissProposal: "proposals.dismiss",
  tokens: "tokens.list",
  newToken: "tokens.create",
  revokeToken: "tokens.revoke",
  pairStart: "invites.create",
  pairClaim: "invites.accept",
  audit: "records.list",
  search: "search.all",
} as const satisfies Record<keyof Api, string>

/** An operation that the app can really ask for. */
export type Operation = (typeof OPERATION)[keyof Api]
