// Everything that waits for you, at all factories, as one list. Home, For you and the number beside them all come from here,
// so they never say different things. It draws nothing and is small, because the number is there from the start.

import { useMemo, useSyncExternalStore } from "react"
import type { Role } from "@protocol"
import { callsOf, useEach, type Ask, type Got, type Item, type Output, type Problem } from "../calls"
import { RANK, type Factory } from "../factory"
import { useMany } from "../home/many"
import { own } from "../store"
import type { Question } from "./classes"
import { givenOf, isOnItsWay, keyOf } from "./given"
import { nameIn } from "./name"
import { OPEN } from "./now"

export type Proposal = Item<"proposals.list">
export type Approval = Output<"approvals.get">
type At = {
  /** The same thing has the same key for as long as it waits. */
  key: string
  factory: Factory
  /** Where it comes from, when there are several factories or projects. "" when it is clear. */
  place: string
  /** Null: the factory does not say. */
  since: number | null
}
export type Thing = At & ({ kind: "question"; question: Question } | { kind: "request"; ask: Ask } | { kind: "proposal"; proposal: Proposal } | { kind: "approval"; approval: Approval; project: string })

/** A factory where it is not known what waits. `why` is null while it is read for the first time. */
export type Unknown = { factory: Factory; why: Problem | null }
export type Waiting = { things: Thing[]; unknown: Unknown[] }

const PAGE = { limit: 200 } as const
const NOTHING = {} as const
/** A factory that does not have such a list has nothing in it, and somebody who may not read it is not asked. "not-now": it has no project yet. */
const NOT_THERE = ["protocol", "not-built", "not-found", "not-now", "role", "not-allowed", "person-only"]
const lacks = (got: Got<unknown>): boolean => got.is === "failed" && NOT_THERE.includes(got.why.code)

type Person = Output<"me.get">["person"]
/**
 * Who may answer a request is decided by the factory. This only leaves out those of other people, and what you pressed in an app:
 * there the window for it is open. What you asked for in a browser or in a terminal waits here as well, and so does another app that
 * wants to be let in, because that one cannot say yes yet.
 */
const forMe = (ask: Ask, me: Person): boolean => (ask.by.kind === "person" ? ask.by.id === me.id && (ask.by.through !== "app" || ask.operation === "proofs.add") : me.role === "owner" || ask.by.for === me.name)

/** A limit stops everything, so it comes first. After that who has waited longest: what you are reading never moves down. */
const inOrder = (a: Thing, b: Thing): number => {
  const first = (thing: Thing): number => Number(thing.kind === "question" && thing.question.kind === "limit")
  return first(b) - first(a) || (a.since ?? Infinity) - (b.since ?? Infinity) || a.key.localeCompare(b.key)
}

/** What waits for you at these factories. Pass those where you are signed in, as a list that stays the same. */
export function useWaiting(factories: readonly Factory[]): Waiting {
  const me = useEach(factories, "me.get", NOTHING)
  const status = useEach(factories, "factory.status", NOTHING)
  const questions = useEach(factories, "questions.list", OPEN)
  const asks = useEach(factories, "asks.list", PAGE)
  const proposals = useEach(factories, "proposals.list", PAGE)
  // The new rules of a factory are those of a project, so each project is asked. One without a factory of its own, and a
  // factory without a project, have none.
  const ruled = useMemo(
    () => factories.flatMap((factory, i) => (status[i]?.got.data?.projects ?? []).filter((project) => project.can.includes("approvals.get")).map((project) => ({ factory, input: { project: project.id } }))),
    [factories, status],
  )
  const approvals = useMany("approvals.get", ruled)
  const given = useGivens(factories)
  return useMemo(() => {
    const things: Thing[] = []
    const unknown: Unknown[] = []
    factories.forEach((factory, i) => {
      const [who, all, requests, wishes] = [me[i]?.got, questions[i]?.got, asks[i]?.got, proposals[i]?.got]
      const rules = ruled.flatMap((each, at) => (each.factory === factory ? [{ project: each.input.project, got: approvals[at] }] : []))
      const parts = [who, all, requests, wishes, ...rules.map(({ got }) => got)].filter((got) => got && !lacks(got)) as Got<unknown>[]
      const bad = parts.find((got) => got.is === "failed" || got.is === "old")
      if (bad) unknown.push({ factory, why: (bad as { why: Problem }).why })
      else if (parts.some((got) => got.is === "loading")) unknown.push({ factory, why: null })
      const person = who?.data?.person
      if (!person) return

      const projects = status[i]?.got.data?.projects ?? []
      const names = (project: string | null): string => {
        const its = projects.length > 1 ? projects.find(({ id }) => id === project)?.name : undefined
        return [factories.length > 1 ? nameIn(factory, status[i]?.got.data?.name) : "", its].filter(Boolean).join(", ")
      }
      const pressed = new Set(callsOf(factory).asks.get().map(({ id }) => id))
      const asked = (requests?.data?.items ?? []).filter((ask) => ask.state === "open" && !pressed.has(ask.id) && forMe(ask, person))
      // An answer that only waits for a yes, because the app was closed in the middle of it, is one decision and not two.
      const answers = new Set(asked.filter(({ operation }) => operation === "questions.answer").map(({ input }) => `${String(input.project)}/${String(input.question)}`))
      for (const question of all?.data?.items ?? []) {
        if (answers.has(keyOf(question))) continue
        const mine = RANK[person.role as Role] >= RANK[question.needs]
        const given = own(givenOf(factory).get(), keyOf(question))
        if (mine && (!given || isOnItsWay(given))) things.push({ kind: "question", key: `${factory.id}/question/${keyOf(question)}`, factory, place: names(question.project), since: question.opened, question })
      }
      for (const ask of asked) things.push({ kind: "request", key: `${factory.id}/request/${ask.id}`, factory, place: names(ask.project), since: ask.made, ask })
      if (person.role !== "owner") return
      for (const proposal of wishes?.data?.items ?? []) if (proposal.state === "open") things.push({ kind: "proposal", key: `${factory.id}/proposal/${proposal.id}`, factory, place: names(null), since: null, proposal })
      for (const { project, got } of rules) {
        const approval = got?.data
        if (approval?.digest && approval.asks.length) things.push({ kind: "approval", key: `${factory.id}/approval/${project}/${approval.digest}`, factory, place: names(project), since: null, approval, project })
      }
    })
    return { things: things.sort(inOrder), unknown }
  }, [factories, me, status, questions, asks, proposals, ruled, approvals, given])
}

/** Changes whenever an answer goes out or arrives at one of them, and when this window asks for a yes itself. */
function useGivens(factories: readonly Factory[]): unknown {
  const [subscribe, get] = useMemo(() => {
    let last: unknown[] = []
    return [
      (tell: () => void) => {
        const stops = factories.flatMap((factory) => [givenOf(factory).subscribe(tell), callsOf(factory).asks.subscribe(tell)])
        return () => stops.forEach((stop) => stop())
      },
      () => {
        const now = factories.flatMap((factory) => [givenOf(factory).get(), callsOf(factory).asks.get()])
        return now.length === last.length && now.every((each, i) => each === last[i]) ? last : (last = now)
      },
    ] as const
  }, [factories])
  return useSyncExternalStore(subscribe, get)
}
