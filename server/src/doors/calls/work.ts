// Protocol 2: the light picture, projects and their work, and the decisions that wait on a person.

import type { SinceThen, Workstream } from "../../../../shell/connect/contract/client-contract"
import type { SignedIn } from "../../auth"
import { need, reads } from "../../http/work"
import { whole } from "../../http/read"
import { type Call, DELETE, GET, type Inside, type Maybe, type Change, POST, type Route } from "../../http/types"
import { no } from "../../no"
import { isHuman } from "../../people/roles"
import type { Id, Millis, Overview } from "../../protocol"
import type { Answers } from "../answers"
import { isReason, liftRestored } from "../holds"
import type { Shapes } from "../shapes"
import { yesOf } from "../yes"

const DAY = 24 * 3_600_000
/** So many finished tasks are named. `more` says that there are others. */
const NAMED = 50

export function workCalls(inside: Inside, shape: Shapes, answers: Answers): Route[] {
  const { o, store, now } = inside, read = reads(inside), { all, one } = store.sql
  const project = (c: Call): Workstream => shape.workstream(read.workstream(c.params.ws!))
  const notices = () => o.notices ?? no("not-built", "This service keeps no notices.")
  /** The engine is another program. What it says no to is told in its own words. */
  const engine = async (ws: Id, kind: "pause" | "resume", who: SignedIn): Promise<void> => {
    const done = await read.adapter(ws).act({ kind }, `person:${who.person}`)
    if (!done.ok) no("engine-silent", done.note)
  }

  const item = (c: Call) => store.attentionItem(c.params.id!) ?? no("not-found", "There is no item with that id.")
  const time = (value: unknown): Millis | null => (value === null || value === undefined ? null : Number.isSafeInteger(value) ? (value as Millis) : no("wrong", `"until" must be a time in milliseconds, or null.`, { at: "until" }))

  return [
    GET("/api/summary", "viewer", (_, who) => shape.summary(who)),

    GET("/api/workstreams", "viewer", (): Workstream[] => store.workstreams().map(shape.workstream)),
    GET("/api/workstreams/:ws", "viewer", (c, who): Omit<Overview, "workstream" | "attention"> & { workstream: Workstream; attention: ReturnType<Shapes["attentions"]> } => {
      const workstream = project(c)
      return { workstream, agents: store.agents(workstream.id), attention: shape.attentions(store.attention(workstream.id, true), who), decided: read.recent(workstream.id), direction: store.workstreamExtra(workstream.id).direction }
    }),
    GET("/api/workstreams/:ws/tasks", "viewer", read.tasks),
    GET("/api/workstreams/:ws/tasks/:task", "viewer", read.task),
    GET("/api/workstreams/:ws/tasks/:task/patch", "viewer", read.patch),
    GET("/api/workstreams/:ws/agents", "viewer", read.agents),
    GET("/api/workstreams/:ws/messages", "viewer", read.messages),
    GET("/api/workstreams/:ws/attention", "viewer", (c, who) => shape.attentions(store.attention(project(c).id, c.query.get("open") === "1"), who)),
    GET("/api/workstreams/:ws/decisions", "viewer", read.decisions),
    GET("/api/workstreams/:ws/spend", "viewer", read.spend),
    GET("/api/workstreams/:ws/since", "viewer", (c, who): SinceThen => {
      const { id } = project(c), from = c.query.get("at") === null ? (o.notices?.lookedAt(who.person, id) ?? now() - DAY) : whole(c.query, "at", 0, Number.MAX_SAFE_INTEGER)
      const finished = all<{ task: Id; title: string }>("SELECT id task, title FROM task WHERE workstream=? AND status='done' AND updated>=? ORDER BY updated DESC LIMIT ?", id, from, NAMED + 1)
      return {
        from, finished: finished.slice(0, NAMED), more: finished.length > NAMED, decidedWithoutYou: store.decisions(id, from).length, waiting: shape.waitsOn(who, id).length + shape.improving(who, id).length,
        spent: one<{ spent: number }>("SELECT coalesce(sum(cost), 0) spent FROM attempt WHERE workstream=? AND started>=?", id, from)!.spent,
      }
    }),

    // Anybody who may work here may stop it. Going on is for an owner, who first has to have seen why it was held.
    POST("/api/workstreams/:ws/pause", "viewer", async (c, who) => {
      const { id } = project(c)
      need(inside, who, "member", id)
      await engine(id, "pause", who)
      // The engine has said yes. What is read of it next says the same, a few seconds later.
      const now = project(c)
      return { reply: { ...now, state: "paused", reason: `${who!.user} paused it. No new work starts.`, holds: [...new Set([...now.holds, "person" as const])] }, audit: { action: "work.pause", target: id, detail: "" } }
    }),
    POST("/api/workstreams/:ws/continue", "viewer", async (c, who) => {
      const { id, holds } = project(c), there = shape.liftable(holds)
      need(inside, who, "owner", id)
      const lifts = Array.isArray(c.body.lifts) && c.body.lifts.every(one => typeof one === "string" && isReason(one)) ? (c.body.lifts as string[]) : no("wrong", `"lifts" must name the reasons that you saw.`, { at: "lifts" })
      if (lifts.length !== there.length || there.some(hold => !lifts.includes(hold))) no("changed", "Another reason came or went since you looked. Look again, then decide.")
      if (!there.length) no("not-now", "Nothing holds this project that an owner can end.")
      await yesOf(o)(who, "work.resume", { project: id, lifts: there }, c.req.signal)
      if (there.some(hold => hold !== "restored")) await engine(id, "resume", who)
      // Last, so that a restored factory does not go on when the rest could not be lifted. It counts for all projects.
      if (there.includes("restored")) liftRestored(o.home!)
      const now = project(c), left = now.holds.filter(hold => !there.includes(hold))
      return { reply: { ...now, ...(now.state === "paused" ? (left.length ? { reason: "Something else still holds it back." } : { state: "running" as const, reason: "Work goes on." }) : {}), holds: left }, audit: { action: "work.resume", target: id, detail: `lifted: ${there.join(", ")}` } }
    }),

    POST("/api/attention/:id/resolve", "viewer", async (c, who) => {
      const { item, detail } = await answers.answer(who, c.params.id!, c.body, typeof c.body.seen === "string" ? c.body.seen : null)
      return { reply: shape.attention(item, who), audit: { action: "attention.resolve", target: item.id, detail } }
    }),
    // Not in the client contract yet. It is each person's own list, so nothing of it goes to others and nothing into the record.
    POST("/api/attention/:id/aside", "viewer", (c, who): Maybe<Change> => {
      const found = item(c)
      if (!isHuman(found.class) || found.resolved !== null) no("not-now", "Nothing waits here any more.")
      notices().putAside(who.person, found.id, time(c.body.until))
      return { reply: shape.attention(found, who), audit: null }
    }),
    DELETE("/api/attention/:id/aside", "viewer", (c, who) => {
      const found = item(c)
      notices().takeBack(who.person, found.id)
      return { reply: shape.attention(found, who), audit: null }
    }),
    GET("/api/looked", "viewer", (c, who) => ({ at: notices().lookedAt(who.person, c.query.get("workstream")) })),
    POST("/api/looked", "viewer", (c, who) => {
      const ws = c.body.workstream === undefined || c.body.workstream === null ? null : read.workstream(String(c.body.workstream)).id
      notices().look(who.person, ws)
      return { reply: { at: notices().lookedAt(who.person, ws) }, audit: null }
    }),
  ]
}
