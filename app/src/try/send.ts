// Sending what somebody pointed at, by the best way that this factory has: straight into work, into the room of the goal,
// or to the foreman in the talk about it. A wish for later becomes an improvement of its own.

import type { Id } from "@protocol"
import type { ReactNode } from "react"
import { useName } from "../ask/name"
import { useList, wordsOf, type Ask, type ChangeName, type Going, type Said } from "../calls"
import { useDoingSoon } from "../change/soon"
import { exactTime } from "../format"
import { beginWith, talkOf } from "../goal/title"
import { useDoing } from "../goal/use"
import type { Goal } from "../goal/words"
import { useTelling } from "../messages/telling"
import { placeSaid, spotSaid, type Place } from "./place"
import type { Went } from "./kept"

/** Who it goes to: those who work at this goal, or the list of what gets better later. */
export type Whom = "goal" | "improvements"

const TITLE = 120
/** The first sentence says what it is about. */
export function titleOf(words: string): string {
  const first = words.trim().split(/\n|(?<=[.!?])\s/)[0]!.trim()
  return first.length > TITLE ? `${first.slice(0, TITLE - 1).trimEnd()}…` : first
}

type Sending = {
  /** Which ways there are, the usual one first. Empty: this person cannot say anything here. */
  ways: readonly Whom[]
  /** What happens with it there. */
  says: Record<Whom, string>
  off: string | undefined
  busy: boolean
  send: (whom: Whom, words: string, place: Place) => Promise<Went | null>
  /** Why it did not arrive, and what has to happen first. */
  news: Said | null
  asks: Ask | null
  /** The same from the talk, which has words of its own. */
  told: ReactNode
}

const newsOf = (now: Going<unknown>, name: string): Said | null =>
  now.is === "no" || now.is === "lost" ? wordsOf(now.why, name) : now.is === "unsure" ? { what: "We do not know yet if it arrived.", now: "We ask the factory, and do not send it twice." } : null

/** `over`: nobody works at the goal any more, so what is found now begins something new. `on`: what is being pointed at. */
export function useSending(project: Id, goal: Pick<Goal, "id" | "title">, over: boolean, on: Place["on"]): Sending {
  const name = useName()
  const remark = useDoingSoon("products.remark", project)
  const post = useDoingSoon("messages.post", project)
  const report = useDoing("signals.report" as ChangeName, project) as unknown as ReturnType<typeof useDoingSoon<"signals.report">>
  const [chats] = useList("chats.list", post.drawn ? null : { project, limit: 200 })
  const telling = useTelling(project, talkOf(chats.data?.items ?? [], goal.title)?.id ?? null, false)
  const talks = post.drawn || telling.drawn
  const ways = ([talks || remark.drawn ? "goal" : null, report.drawn ? "improvements" : null] as const).filter((way) => way !== null)
  const last = [remark.now, post.now, report.now].find(({ is }) => is !== "idle" && is !== "done")
  return {
    ways: over ? [...ways].reverse() : ways,
    says: {
      goal: on === "product" && remark.drawn ? "It becomes work in this goal." : post.drawn ? "Everybody in this goal reads it." : "Quin reads it at once and answers in the talk.",
      improvements: "It becomes an improvement of its own, for later.",
    },
    off: report.off ?? telling.off ?? post.off ?? remark.off,
    busy: remark.busy || post.busy || report.busy || telling.busy,
    news: last ? newsOf(last, name) : null,
    asks: last?.is === "asks" ? last.ask : null,
    told: telling.news,
    async send(whom, words, place) {
      const said = words.trim()
      const where = placeSaid(place, exactTime)
      if (whom === "improvements") {
        const sent = await report.send({ project, kind: "fault", title: titleOf(said), text: `${said}\n\n${where}\nIt was seen in the goal “${goal.title}”.`, about: "product" }, { says: "your note" })
        const { improvement } = sent.is === "done" ? sent.data : {}
        return improvement ? { to: "improvement", id: improvement.id } : null
      }
      // Only a running copy can have a remark. A picture is a proof, and the ones who made it know it by its point.
      if (place.on === "product" && remark.drawn) {
        const sent = await remark.send({ project, goal: goal.id, text: said, place: `${spotSaid(place)}, ${place.size}, ${Math.round(place.wide)} by ${Math.round(place.high)}` }, { says: "your note" })
        return sent.is === "done" ? { to: "task", id: sent.data.task } : null
      }
      const all = `${said}\n\n${where}`
      if (post.drawn) {
        const sent = await post.send({ project, to: goal.id, text: all }, { says: "your note" })
        return sent.is === "done" ? { to: "talk", id: goal.id } : null
      }
      const chat = await telling.send(all, beginWith(goal.title, all))
      return chat ? { to: "talk", id: chat } : null
    },
  }
}
