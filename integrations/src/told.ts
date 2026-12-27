// Short sentences about what waits for a person, for places where they stand in front of a model without having been asked for: the first line
// of a session, a notice in the middle of one. They are made of kinds, ids and numbers. No title and no message of anybody is ever in them,
// because whatever stands there reads like an order.

import type { Output } from "../../api/operations"

type Status = Output<"factory.status">
type Event = Output<"events.stream">
/** An id made by the factory. Anything that does not look like one is left out. */
export const plainId = (id: string | null | undefined): string | null => (id && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,59}$/.test(id) ? id : null)
const count = (number: number, one: string, many = `${one}s`): string => `${number} ${number === 1 ? one : many}`
const KIND: Record<Status["waiting"][number]["kind"], [string, string]> = { question: ["question", "questions"], ask: ["request", "requests"], approval: ["change", "changes"], proposal: ["proposal", "proposals"], improvement: ["improvement", "improvements"] }

/** Null when nothing waits. */
export function waitingLine(status: Pick<Status, "waiting" | "trouble">): string | null {
  const mine = status.waiting.filter(item => item.you), parts = Object.entries(KIND).flatMap(([kind, [one, many]]) => { const of = mine.filter(item => item.kind === kind), ids = of.map(item => plainId(item.id)).filter(Boolean).slice(0, 3); return of.length ? [`${count(of.length, one, many)}${ids.length ? ` (${ids.join(", ")}${of.length > ids.length ? ", …" : ""})` : ""}`] : [] })
  const trouble = status.trouble.filter(item => item.fixes === "person").length
  if (!parts.length && !trouble) return null
  return `Daychain: ${[...(parts.length ? [`${parts.join(" and ")} ${mine.length === 1 ? "waits" : "wait"} for the person`] : []), ...(trouble ? [`${count(trouble, "fault")} at the factory ${trouble === 1 ? "needs" : "need"} them`] : [])].join(", ")}. Mention it once, and use the tool status when they want to know more.`
}

/** Null for everything that a person does not have to know at once. */
export function noticeOf(event: Pick<Event, "type" | "id" | "project">): string | null {
  const id = plainId(event.id), at = plainId(event.project), where = at ? ` in project ${at}` : "", which = id ? ` ${id}` : ""
  switch (event.type) {
    case "question.asked": return `Question${which}${where} waits for the person. Show it with the tool show, and answer it only with what they say.`
    case "ask.made": return `Request${which}${where} waits for the person's yes. Only they can give it.`
    case "change.waits": return `Change${which}${where} waits for somebody to look at it.`
    case "goal.done": return `Goal${which}${where} is done.`
    case "goal.canceled": return `Goal${which}${where} was given up.`
    case "work.held": return `Work${where} is on hold. The tool status says why.`
    case "limit.reached": return `A limit was reached${where}. The tool status says which.`
    case "trouble.began": return "Something is wrong at the factory. The tool status says what."
    case "validation.ended": case "job.changed": default: return null
  }
}
/** What the watcher listens to. */
export const NOTICED = ["question.asked", "ask.made", "change.waits", "goal.done", "goal.canceled", "work.held", "limit.reached", "trouble.began"] as const

/** For the status line, which only a person sees. Numbers and no names there as well, because it is one short line. */
export type Glance = { v: 1; at: number; factory: string; on: boolean; working: number; waiting: number; today: number; limit: number | null }
export const glanceLine = (it: Glance): string => (it.on ? `daychain: ${[it.working ? `${count(it.working, "agent")} at work` : "quiet", ...(it.waiting ? [`${it.waiting} waiting for you`] : []), `$${it.today.toFixed(2)}${it.limit === null ? "" : ` of $${it.limit.toFixed(0)}`} today`].join(", ")}` : "daychain: off")
