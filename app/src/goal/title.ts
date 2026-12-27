// The talk with the foreman about a goal, in a factory that has no rooms yet. It belongs to a project there, and the service
// does not know about which goal it is. This file goes when every factory has a room for each goal.

import type { Item } from "../calls"

export type Chat = Item<"chats.list">

/**
 * The first line of it says which goal it is about, which the foreman has to know anyway, and the service takes that line as
 * the title. That is how it is found again, also by somebody else.
 */
const TITLE_MOST = 60
const lineOf = (goal: string): string => `About “${goal.replace(/\s+/g, " ").trim()}”`
const titled = (goal: string): string => {
  const line = lineOf(goal)
  return line.length > TITLE_MOST ? `${line.slice(0, TITLE_MOST - 1).trimEnd()}…` : line
}
/** A talk about a goal stands at that goal, and nowhere a second time. */
export const isOfGoal = (chat: Chat): boolean => chat.title.startsWith("About “")
export const talkOf = (chats: readonly Chat[], goal: string): Chat | undefined => chats.find((chat) => chat.title === titled(goal))
/** The text of the first message. Later ones need no such line. */
export const beginWith = (goal: string, text: string): string => `${lineOf(goal)}\n\n${text}`
/** The same text as the person wrote it. */
export const without = (goal: string, text: string): string => (text.startsWith(`${lineOf(goal)}\n`) ? text.slice(lineOf(goal).length).trimStart() : text)
