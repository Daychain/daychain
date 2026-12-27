// Calling a person from a browser, for whoever does not have the desktop app: the same things, as rarely, and a press on a message
// opens the same place. A browser shows messages only when the person allowed it, on an address it trusts, and while a page of the
// factory is open somewhere in it. The settings say which of these is missing.

import type { Factory } from "../factory"
import { factories } from "../here"
import { readJson, writePref } from "../prefs"
import { inWords } from "../words"
import { alertsOf, sinceLast, watchAlerts, type Alert } from "./alerts"
import { nameOf } from "./number"
import { nameFor, show } from "./show"

/** As in the desktop app: shell/src-tauri/src/notices.rs. */
const EACH_MS = 20 * 60_000
/** An answer to what somebody asked does not wait for that, and does not count for it. */
const ANSWERS_MS = 5 * 60_000
const TOGETHER_MS = 2_000
const TOLD_MOST = 300
const SAYS = { needs_you: "Needs you", finished: "Finished", stuck: "Stuck", answered: "Answered you" } as const

export type Allowed = "yes" | "no" | "not-asked" | "never"
/** "never": this browser has no messages, or not for an address without https on another computer. */
export const allowed = (): Allowed =>
  typeof Notification === "undefined" || !globalThis.isSecureContext ? "never" : Notification.permission === "granted" ? "yes" : Notification.permission === "denied" ? "no" : "not-asked"

/** Asks the person, which a browser allows only after a press. */
export async function allow(): Promise<Allowed> {
  if (allowed() === "not-asked") await Notification.requestPermission()
  if (allowed() === "yes") callFromBrowser()
  return allowed()
}

type New = { factory: Factory; alert: Alert }
type Kept = { told: string[]; last: number; /** When the last answer was told. */ answers?: number }
const isKept = (value: unknown): value is Kept => !!value && typeof value === "object" && Array.isArray((value as Kept).told) && typeof (value as Kept).last === "number"
const keyOf = ({ factory, alert }: New): string => `${factory.id}/${alert.id}`
const isAnswer = ({ alert }: New): boolean => alert.kind === "answered"

/** The words of one message about all of these. */
export function messageOf(news: readonly New[]): { title: string; body: string } {
  const [first] = news
  const one = news.every(({ factory }) => factory === first!.factory)
  const title = one ? nameOf(first!.factory) : "Daychain"
  if (news.length === 1) return { title: `${title}: ${SAYS[first!.alert.kind].toLowerCase()}`, body: first!.alert.says }
  if (news.every(isAnswer)) return { title, body: `${inWords(news.length)} answers for you.` }
  const of = (kind: Alert["kind"]): number => news.filter(({ alert }) => alert.kind === kind).length
  const parts = ([["needs_you", "needs you", "need you"], ["stuck", "is stuck", "are stuck"], ["finished", "is finished", "are finished"]] as const).flatMap(([kind, is, are]) => (of(kind) ? [`${inWords(of(kind)).toLowerCase()} ${of(kind) === 1 ? `thing ${is}` : `things ${are}`}`] : []))
  const body = parts.join(", ")
  return { title, body: `${body[0]!.toUpperCase()}${body.slice(1)}.` }
}

let going = false
/** Begins once for this page, and only where the person allowed it. Of several pages of one browser only one calls. */
export function callFromBrowser(): void {
  if (going || allowed() !== "yes") return
  going = true
  const begin = (): void => void follow()
  // The lock is held for as long as this page is there. Then the next one has it.
  if (navigator.locks) void navigator.locks.request("daychain.calls", () => (begin(), new Promise<never>(() => {})))
  else begin()
}

/** Watches every factory and calls. Returns the function that ends it. */
export function follow(): () => void {
  const heard = new Map<Factory, () => void>()
  const known = new Map<Factory, Set<string>>()
  const waiting = new Map<string, New>()
  const standing = new Map<string, Notification>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const kept = (): Kept => readJson("called", { told: [], last: 0 }, isKept)

  const call = (): void => {
    timer = undefined
    // Whoever looks at a page of the factory sees all of it there.
    const seen = document.visibilityState === "visible" && document.hasFocus()
    const { told, last, answers = 0 } = kept()
    const all = [...waiting.values()].filter((one) => !told.includes(keyOf(one)))
    if (!all.length) return waiting.clear()
    const now = Date.now()
    const rest = (one: New): number => {
      const [since, each] = isAnswer(one) ? [answers, ANSWERS_MS] : [last, EACH_MS]
      const left = since + each - now
      return left <= each ? Math.max(0, left) : 0
    }
    // Answers have a message of their own. What is left has its turn after it.
    const ready = seen ? all : all.filter((one) => !rest(one))
    const news = !seen && ready.some(isAnswer) ? ready.filter(isAnswer) : ready
    for (const one of news) waiting.delete(keyOf(one))
    const later = all.filter((one) => !news.includes(one))
    if (later.length) timer = setTimeout(call, Math.max(TOGETHER_MS, Math.min(...later.map(rest))))
    if (!news.length) return
    const [says, answered] = [!seen && !isAnswer(news[0]!), !seen && isAnswer(news[0]!)]
    writePref("called", JSON.stringify({ told: [...told, ...news.map(keyOf)].slice(-TOLD_MOST), last: says ? now : last, answers: answered ? now : answers } satisfies Kept))
    if (seen) return
    const { title, body } = messageOf(news)
    const message = new Notification(title, { body, tag: keyOf(news[0]!), icon: "/mark.svg", silent: true })
    const to = news.find(({ alert }) => alert.kind === "needs_you") ?? news[0]!
    message.onclick = () => {
      window.focus()
      message.close()
      show(to.alert.to ? { ...to.alert.to, factory: nameFor(to.factory.id) } : { kind: "factory", factory: nameFor(to.factory.id) })
    }
    if (news.length === 1) standing.set(keyOf(to), message)
  }
  const look = (factory: Factory): void => {
    const now = factory.login.get().token ? alertsOf(factory, "browser") : "unknown"
    if (typeof now === "string") return
    if (!known.has(factory)) known.set(factory, new Set())
    const { tell, gone } = sinceLast(now, known.get(factory)!, ({ id }) => id)
    for (const id of gone) {
      // Somebody answered it elsewhere.
      waiting.delete(`${factory.id}/${id}`)
      standing.get(`${factory.id}/${id}`)?.close()
      standing.delete(`${factory.id}/${id}`)
    }
    for (const alert of tell) waiting.set(keyOf({ factory, alert }), { factory, alert })
    if (waiting.size) timer ??= setTimeout(call, TOGETHER_MS)
  }
  const all = (): void => {
    for (const factory of factories.get()) if (!heard.has(factory)) heard.set(factory, watchAlerts(factory, () => look(factory)))
    for (const [factory, stop] of heard) if (!factories.get().includes(factory)) (stop(), heard.delete(factory), known.delete(factory))
    factories.get().forEach(look)
  }
  all()
  const stop = factories.subscribe(all)
  return () => {
    clearTimeout(timer)
    stop()
    for (const end of heard.values()) end()
  }
}
