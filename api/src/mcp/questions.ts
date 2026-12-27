// Questions to the person, for clients that can show one. There are two and no more: which project, and whether to open the factory's own page
// for something that only a person decides. A form never carries a decision, because the factory cannot know who filled it in.
//
// With the newest protocol the question is the answer to the call, and the client calls again with what the person said. What we have to know
// then goes to the client and back. It is signed, so that nobody changes it, and it holds for this caller and this call only.

import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import type { Ask, ClientCan } from "../../contract"
import type { Choice } from "./call"
import { flat } from "../../../factory/src/text"
import { isNewest, isThing, type Thing } from "./protocol"
import { visible } from "./render"

export type Question = { method: "elicitation/create"; params: Thing }

export const whichProject = (among: Choice[], can: ClientCan): Question => ({ method: "elicitation/create", params: {
  // The oldest form does not know the word "mode" yet.
  ...(can.protocol === "2025-06-18" ? {} : { mode: "form" }), message: "Which project of the factory is this about?",
  requestedSchema: { type: "object", properties: { project: { type: "string", title: "Project", enum: among.slice(0, 50).map(it => it.id) } }, required: ["project"] },
} })

/** The page of the factory where this one request is settled. No other address is ever given to a client to open. */
export function pageOf(ask: Pick<Ask, "code" | "ways">): string | null {
  for (const way of ask.ways) {
    const found = /https?:\/\/[^\s"'<>]+/.exec(way)?.[0]
    if (!found || !URL.canParse(found)) continue
    const url = new URL(found), local = url.hostname === "localhost" || url.hostname === "127.0.0.1"
    if (url.pathname === `/confirm/${ask.code}` && !url.search && !url.hash && !url.username && !url.password && (url.protocol === "https:" || local)) return url.href
  }
  return null
}
export const openPage = (ask: Ask, url: string, can: ClientCan): Question => ({ method: "elicitation/create", params: {
  mode: "url", url, message: `Only you can decide this: ${visible(flat(ask.does[0] ?? ask.operation)).slice(0, 400)} The page of your factory shows all of it. Nothing happens before you say yes there.`,
  // 2025-11-25 wants a name for it. The newest protocol has none any more, but Codex 0.177.4 still fails without one, and then the person never
  // hears of the request.
  ...(isNewest(can) && !/^codex/i.test(can.says ?? "") ? {} : { elicitationId: ask.id }),
} })

// ── What goes to the client and comes back ───────────────────────────────────

export type State = { about: "project" | "page"; ask?: string; of: string; ends: number }
/** The call that the question belongs to. An answer to one call does not open another. */
export const callDigest = (name: string, input: unknown): string => createHash("sha256").update(JSON.stringify([name, input ?? null])).digest("base64url").slice(0, 22)

const sign = (secret: Uint8Array, who: string, body: string): Buffer => createHmac("sha256", secret).update(`${who}\n${body}`).digest()
export function seal(secret: Uint8Array, who: string, state: State): string {
  const body = Buffer.from(JSON.stringify(state)).toString("base64url")
  return `${body}.${sign(secret, who, body).toString("base64url")}`
}
/** Null when it is not ours, not for this caller, not for this call, or too old. */
export function unseal(secret: Uint8Array, who: string, text: unknown, of: string, now: number): State | null {
  if (typeof text !== "string" || text.length > 2_000) return null
  const [body = "", mac = ""] = text.split("."), given = Buffer.from(mac, "base64url"), right = sign(secret, who, body)
  if (given.length !== right.length || !timingSafeEqual(given, right)) return null
  try { const state = JSON.parse(Buffer.from(body, "base64url").toString()) as State; return isThing(state) && state.of === of && state.ends > now ? state : null } catch { return null }
}
