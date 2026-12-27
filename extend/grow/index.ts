// A factory that extends itself. Agents say what they lack; what is missed often
// becomes a wish; a model makes the smallest thing that helps; another one reads
// it; it is tried on earlier tasks; and then it goes in, or one card asks. What
// nobody uses goes out again. The rule above all this: a factory never lowers a
// protection for itself. docs/extend.md, section 4.

import type { Ask, Change, Grow, Id, Millis, Missing, PartUse, Principal, Proposal, Result, Resolution, Trial, Where, Wish, Workshop } from "../contract"
import { same, textOf } from "../../factory/src/files"
import { apply, approve, resolve } from "../../factory/src/index"
import type { Reading } from "../../factory/src/read"
import { searchCatalogue } from "../src/connect/lists"
import { imagine, no, openTree, type Texts } from "../plugins/tree"
import { count, few, headOf, isMap, textField } from "../plugins/text"
import { briefFor, draftOf, MAY, rolesOf } from "./draft"
import { effectOf, verdictOf, wayIn } from "./judge"
import { keepNote, missingTool, TASKS, TIMES } from "./missing"
import { type Kept, type KeptWish, openStore, type Sides } from "./store"

const A_DAY = 24 * 60 * 60_000
/** Shares of the budget of a day. A run of an earlier task may take half as much again as it took then. */
const SHARE = { make: 0.4, review: 0.15 }
const MOST_RUNS = 2
const UNUSED = { tasks: 50, days: 30 }
export const MAKER: Principal = "service:grow"
/** Said of a wish that went in without a question, until its owner has read what it is. */
export const UNREAD = "It went in by itself, and nobody has read it yet."

type Options = { where: Where; folder: string; workshop: Workshop; strangers(attempt: number): boolean; now?: () => Millis }

export function openGrow({ where, folder, workshop, strangers, now = Date.now }: Options): Grow {
  const store = openStore(folder)
  let busy = false

  /** What is in force, and never what still waits for a yes. A factory without a yes makes nothing for itself. */
  const settings = ({ resolution: { inForce } }: Reading): { usd: number; auto: boolean } => ({ usd: inForce?.budgets.extendUsd ?? 0, auto: inForce?.autonomy.extend === "auto" })
  const left = (reading: Reading): number => Math.max(0, settings(reading).usd - store.spentSince(now() - A_DAY))
  /** Runs one paid step. Until it says what it took, all it may take counts as gone. */
  async function paid<T extends { usd: number }>(wish: Id, usd: number, what: string, step: () => Promise<T>): Promise<T> {
    const line = store.spend(wish, usd, what, now()), done = await step()
    store.really(line, done.usd)
    return done
  }

  const ready = (wish: KeptWish): boolean => wish.missing.length >= TIMES && wish.tasks >= TASKS
  /** The one to work on now: what was begun first, then what cost the most time. */
  function next(): KeptWish | null {
    const all = store.wishes(), minutes = (wish: KeptWish): number => store.notes(wish.id).reduce((sum, note) => sum + note.minutes, 0)
    return all.find(wish => wish.state === "making" || wish.state === "trying") ?? all.filter(wish => wish.state === "collecting" && ready(wish)).sort((a, b) => minutes(b) - minutes(a))[0] ?? null
  }

  // ── Making ─────────────────────────────────────────────────────────────────

  async function step(wish: KeptWish, reading: Reading): Promise<Proposal | null> {
    const kept = wish.proposal ? store.proposal(wish.proposal) : null
    if (wish.state === "collecting" || !kept || kept.stage === "ready") return wish.kind === "access" ? access(wish) : make(wish, reading, [])
    // The tree can have changed since it was made. What was worked out for another one is worth nothing.
    if (Object.entries(kept.sides).some(([path, side]) => current(reading, path) !== side.before)) return aside(wish, "The files it builds on were changed in the meantime.")
    return kept.stage === "review" ? review(wish, reading, kept) : trial(wish, reading, kept)
  }
  const current = (reading: Reading, path: string): string | null => { const bytes = reading.files.get(path); return bytes ? textOf(bytes) : null }
  /** Not enough is left of today's money. What an earlier try showed is more useful than that, so it stays. */
  function later(wish: KeptWish): null { if (!wish.note) store.setWish(wish.id, { note: "The money for this is used up for today. It goes on when there is some again." }); return null }
  function aside(wish: KeptWish, note: string): null { store.setWish(wish.id, { state: "put_aside", note }); return null }

  /** No model thinks up an address. The owner gets the wish, and what Daychain knows. */
  function access(wish: KeptWish): Proposal {
    const notes = store.notes(wish.id), fits = searchCatalogue(wish.words.join(" ")).slice(0, 3)
    const { proposal } = store.newProposal(wish.id, id => ({
      id, wish: wish.id, kind: "connector", title: wish.title, change: { files: [], says: [] }, connectors: fits.map(entry => entry.name), asks: [], madeBy: { attempt: 0, model: "none" }, review: null, trial: null, afterStrangers: notes.some(note => note.afterStrangers), usd: 0, at: now(),
      says: [`Agents could not reach something, ${count(notes.length, "time")} in ${count(wish.tasks, "task")}.`, fits.length ? `Daychain knows ${few(fits.map(entry => entry.title))}. You look at it and choose what they may do there.` : "Daychain has nothing in its own list for this. You can search the public lists, or leave it."],
      goesIn: { kind: "owner", because: ["It would reach something outside."] },
    }), {}, "ready")
    store.setWish(wish.id, { state: "waiting", proposal: proposal.id })
    return proposal
  }

  /** The maker hears of every task but the last ones. On those it is tried first, because nobody could write for them. */
  function tasksOf(notes: Missing[]): { told: Id[]; kept: Id[] } {
    const all = [...new Set(notes.flatMap(note => note.task ?? []))], at = all.length < 2 ? all.length : all.length - Math.max(1, Math.floor(all.length / 3))
    return { told: all.slice(0, at), kept: all.slice(at) }
  }

  async function make(wish: KeptWish, reading: Reading, findings: string[]): Promise<Proposal | null> {
    const notes = store.notes(wish.id), { told, kept: secret } = tasksOf(notes), budget = settings(reading).usd, usd = budget * SHARE.make
    if (left(reading) < usd || usd <= 0) return later(wish)
    if (wish.tries > 2) return aside(wish, "It was begun three times and never finished.")
    store.setWish(wish.id, { state: "making", tries: wish.tries + 1 })
    const tree = new Map([...reading.files].flatMap(([path, bytes]) => { const text = textOf(bytes); return text === null ? [] : [[path, text] as const] }))
    const made = await paid(wish.id, usd, "make", () => workshop.make({ brief: briefFor(wish, notes.filter(note => !note.task || !secret.includes(note.task)), reading, findings, rolesOf(notes)), tree, may: MAY, usd })), again = { ...wish, tries: wish.tries + 1 }
    const draft = draftOf(made.files, reading, wish, notes)
    if (!draft) return aside(wish, "Whoever was asked to make it found that nothing new is needed.")
    if ("findings" in draft) return redo(again, reading, draft.findings)

    const seen = imagine(reading, where, draft.texts, [])
    if (!seen.ok) return redo(again, reading, seen.problems.map(item => `${item.file ?? "the factory"}: ${item.what}. ${item.fix}`))
    const effect = effectOf(reading.resolution.asked!, seen.value.draft.factory!), roles = [...new Set(effect.added.flatMap(skill => skill.roles))]
    const who = roles.map(role => role.replace("_", " ")).join(", "), says = [
      draft.kind === "skill" ? `A new skill, "${draft.name}"${roles.length ? `, for ${who}` : ""}.` : draft.kind === "check" ? `A new check: ${effect.checksAdded.join(", ") || "none that counts"}.` : `An automation, "${draft.name}". It is off until you switch it on.`,
      notes.every(note => note.attempt === 0) ? "You said that it is missing." : `Agents missed it ${count(notes.length, "time")} in ${count(wish.tasks, "task")}. They say that it cost them about ${count(notes.reduce((sum, note) => sum + note.minutes, 0), "minute")}.`,
    ]
    const sides: Sides = Object.fromEntries(Object.entries(draft.texts).map(([path, after]) => [path, { before: current(reading, path), after }]))
    const kept = store.newProposal(wish.id, id => ({
      id, wish: wish.id, kind: draft.kind, title: draft.title, says, change: { ...seen.value.change, says }, connectors: [], asks: seen.value.asks, madeBy: { attempt: made.attempt, model: made.model, saw: told }, review: null, trial: null,
      afterStrangers: made.afterStrangers || notes.some(note => note.afterStrangers), goesIn: { kind: "owner", because: ["It is not finished."] }, usd: store.spentOn(wish.id), at: now(),
    }), sides, "review")
    store.setWish(wish.id, { proposal: kept.proposal.id, part: draft.kind === "skill" ? `skills/${draft.name}` : null })
    return review(again, reading, kept)
  }
  /** Once more, with what was wrong. After that it is put aside, because a third try rarely helps. */
  const redo = (wish: KeptWish, reading: Reading, findings: string[]): Promise<Proposal | null> | null => { store.setWish(wish.id, { state: "making", proposal: null, note: `The last version had problems: ${findings.join(" ")}`.slice(0, 2000) }); return wish.tries < 2 ? make(wish, reading, findings) : aside(wish, `It was made twice and had problems both times: ${findings.join(" ")}`.slice(0, 2000)) }

  async function review(wish: KeptWish, reading: Reading, kept: Kept): Promise<Proposal | null> {
    const usd = settings(reading).usd * SHARE.review, { proposal } = kept
    if (left(reading) < usd) return later(wish)
    const { usd: _, ...read } = await paid(wish.id, usd, "review", () => workshop.review({ change: proposal.change, why: proposal.says.join(" "), not: proposal.madeBy.model, usd }))
    const next: Kept = { ...kept, stage: "trial", proposal: { ...proposal, review: read, usd: store.spentOn(wish.id) } }
    store.setProposal(next)
    if (!read.ok) return redo(wish, reading, read.findings.map(item => item.what))
    store.setWish(wish.id, { state: "trying" })
    return trial(wish, reading, next)
  }

  async function trial(wish: KeptWish, reading: Reading, kept: Kept): Promise<Proposal | null> {
    let { proposal } = kept
    const seen = imagine(reading, where, afterOf(kept.sides), proposal.change.says)
    if (!seen.ok) return aside(wish, "The factory has changed, and it does not fit any more.")
    const { usd: budget } = settings(reading), runs: Trial["runs"] = [...(proposal.trial?.runs ?? [])]
    // First one that the maker did not hear of, then one that it did, and so on.
    const all = [...new Set(store.notes(wish.id).flatMap(note => note.task ?? []))], saw = proposal.madeBy.saw ?? all, [fresh, told] = [all.filter(task => !saw.includes(task)), all.filter(task => saw.includes(task))]
    if (proposal.kind !== "automation") for (const task of Array.from({ length: Math.max(fresh.length, told.length) }, (_, index) => [fresh[index], told[index]]).flat().filter(task => task !== undefined).slice(0, 6)) {
      if (runs.length >= MOST_RUNS) break
      if (runs.some(run => run.task === task)) continue
      const earlier = await workshop.earlier(task)
      // Without its start it cannot be done again. One that costs more than a whole day may take is left out as well.
      const usd = earlier ? Math.max(earlier.usd * 1.5, budget * 0.1) : 0
      if (!earlier || usd > budget) continue
      if (left(reading) < usd) return later(wish)
      const { pick, ...before } = earlier, after = await paid(wish.id, usd, `trial of ${task}`, () => workshop.again({ task, factory: seen.value.draft.factory!, usd }))
      runs.push({ task, benchmark: null, model: pick.model, before, after })
      proposal = { ...proposal, trial: { runs, verdict: verdictOf(runs).verdict, says: verdictOf(runs).says }, usd: store.spentOn(wish.id) }
      store.setProposal({ ...kept, proposal })
      // One that went wrong is enough. The rest would only cost money.
      if (proposal.trial!.verdict === "worse") return aside(wish, proposal.trial!.says)
    }

    const effect = effectOf(reading.resolution.asked!, seen.value.draft.factory!)
    proposal = { ...proposal, change: seen.value.change, asks: seen.value.asks }
    proposal = { ...proposal, goesIn: wayIn(proposal, effect, { auto: settings(reading).auto, files: Object.entries(kept.sides).flatMap(([path, side]) => (side.after === null ? [] : [{ path, text: side.after }])), ready: reading.resolution.state === "ready" }) }
    store.setProposal({ ...kept, proposal, stage: "ready" })
    if (proposal.goesIn.kind === "by_itself") {
      const done = await apply(where, proposal.change)
      if (done.ok) { wentIn(wish.id, UNREAD); return proposal }
      proposal = { ...proposal, goesIn: { kind: "owner", because: [`It could not be written: ${done.problems[0]!.what}.`] } }
      store.setProposal({ ...kept, proposal, stage: "ready" })
    }
    store.setWish(wish.id, { state: "waiting", note: "" })
    return proposal
  }
  const afterOf = (sides: Sides): Texts => Object.fromEntries(Object.entries(sides).map(([path, side]) => [path, side.after]))
  /** Also after a yes of a person it is the factory's own, so it may go out again by itself. */
  function wentIn(id: Id, note = ""): void { store.setWish(id, { state: "in", note }); const { part } = store.wish(id)!; if (part) store.setPart(part, "factory", now()) }

  // ── Answers ────────────────────────────────────────────────────────────────

  const isPerson = (by: Principal): boolean => /^person:./.test(by), nobody = no("only a person can answer this", "Answer it in the app, signed in as the owner.")
  const key = (asks: Ask[]): string[] => asks.map(ask => JSON.stringify([ask.key, ask.project, ask.after])).sort()
  async function settle(id: Id, yes: boolean, by: Principal): Promise<Result<Resolution>> {
    if (!isPerson(by)) return nobody
    const kept = store.proposal(id), wish = kept && store.wish(kept.proposal.wish)
    // What went in without a question is read afterwards: a yes keeps it, a no takes it out.
    if (kept && wish?.proposal === id && wish.state === "in" && wish.note === UNREAD) {
      if (!yes) return undo(id, by)
      store.setWish(wish.id, { note: "" })
      return { ok: true, value: await resolve(where) }
    }
    if (!kept || !wish || wish.proposal !== id || wish.state !== "waiting") return no("this proposal does not wait for an answer", "Look at the list again. It may have been answered already.")
    const { proposal } = kept
    if (!yes) { store.setWish(wish.id, { state: "refused" }); return { ok: true, value: await resolve(where) } }
    if (proposal.kind === "connector") { store.setWish(wish.id, { state: "in" }); return { ok: true, value: await resolve(where) } }
    const done = await apply(where, proposal.change)
    if (!done.ok) return done
    wentIn(wish.id)
    const { asks, toApprove } = done.value
    // Only what stood on the card. When something else waits as well, that needs an answer of its own.
    return toApprove && same(key(asks), key(proposal.asks)) ? approve(where, { digest: toApprove, by, via: "app" }) : done
  }

  /** Puts the old texts back, as long as nobody touched the files since. */
  async function back(sides: Sides, says: string): Promise<Result<Change>> {
    const opened = await openTree(where)
    if (!opened.ok) return opened
    const touched = Object.entries(sides).filter(([path, side]) => current(opened.reading, path) !== side.after).map(([path]) => path)
    if (touched.length) return no(`${few(touched)} ${touched.length === 1 ? "was" : "were"} changed since`, "Change it by hand, so that nothing of yours is lost.", touched[0]!)
    const made = imagine(opened.reading, where, Object.fromEntries(Object.entries(sides).map(([path, side]) => [path, side.before])), [says])
    return made.ok ? { ok: true, value: made.value.change } : made
  }
  async function undo(id: Id, by: Principal): Promise<Result<Resolution>> {
    if (!isPerson(by)) return nobody
    const kept = store.proposal(id), wish = kept && store.wish(kept.proposal.wish)
    if (!kept || wish?.state !== "in" || wish.proposal !== id || kept.proposal.kind === "connector") return no("this did not go in, or is out already", "Look at the list again.")
    const change = await back(kept.sides, `Takes back "${kept.proposal.title}".`)
    if (!change.ok) return change
    const done = await apply(where, change.value)
    if (done.ok) { store.setWish(wish.id, { state: "taken_out" }); if (wish.part) store.dropPart(wish.part) }
    return done
  }

  // ── Use ────────────────────────────────────────────────────────────────────

  /** The skills in the factory's own files. Those of the box and of imports go with their import. */
  async function parts(): Promise<{ part: string; by: "factory" | "person"; since: Millis; bytes: number; judges: boolean }[]> {
    const opened = await openTree(where)
    if (!opened.ok) return []
    const { files, resolution } = opened.reading
    return [...files.keys()].flatMap(path => {
      const name = /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1]
      if (!name) return []
      const part = `skills/${name}`, { meta } = headOf(textOf(files.get(path)!) ?? ""), by = isMap(meta["metadata"]) && textField(meta["metadata"], "by") === "factory" ? "factory" as const : "person" as const
      // The database can be new and the skill old. Then its time begins now, and not before.
      const known = store.part(part) ?? (store.setPart(part, by, now()), { by, since: now() })
      const crew = resolution.asked?.crew, judges = (["tester", "reviewer", "signer", "user_tester"] as const).some(role => crew?.[role].skills.some(skill => skill.name === name))
      return [{ part, by: known.by, since: known.since, judges, bytes: [...files].reduce((sum, [file, bytes]) => sum + (file.startsWith(`${part}/`) ? bytes.length : 0), 0) }]
    })
  }
  const counted = async (): Promise<(PartUse & { judges: boolean })[]> => (await parts()).map(part => ({ ...part, ...store.usesOf(part.part, part.since) }))

  return {
    tool: missingTool(store, strangers, now),
    missing: note => keepNote(store, { ...note, at: now() }).note,
    wishes: () => store.wishes().map(({ id, title, missing, tasks, state, proposal, note }): Wish => ({ id, title, missing, tasks, state, proposal, note })),
    proposal: id => store.proposal(id)?.proposal ?? null,
    async work(id) {
      if (busy) return null
      busy = true
      try {
        const opened = await openTree(where)
        // A broken or refused factory is mended by its owner first.
        if (!opened.ok || !opened.reading.resolution.asked || opened.reading.resolution.state === "refused") return null
        const wish = id === null ? next() : store.wish(id)
        if (!wish || ["in", "waiting"].includes(wish.state)) return wish?.proposal ? store.proposal(wish.proposal)?.proposal ?? null : null
        // A person who asks for it again starts from the beginning.
        if (id !== null && ["refused", "put_aside", "taken_out"].includes(wish.state)) { store.setWish(wish.id, { state: "collecting", tries: 0, proposal: null }); return await step({ ...wish, state: "collecting", tries: 0, proposal: null }, opened.reading) }
        return await step(wish, opened.reading)
      } finally { busy = false }
    },
    settle, undo,
    used: ({ attempt, task, part, what }) => store.use(part, attempt, task, what, now()),
    usage: async () => (await counted()).map(({ judges: _, ...use }) => use),
    async tidy() {
      const out: string[] = [], proposed: string[] = []
      for (const { part, by, since, lastOpened, judges } of await counted()) {
        const from = Math.max(since, lastOpened ?? 0)
        if (now() - from < UNUSED.days * A_DAY || store.tasksOffered(part, from) < UNUSED.tasks) continue
        if (by === "person" || judges) { proposed.push(part); continue }
        const opened = await openTree(where)
        if (!opened.ok) break
        const made = imagine(opened.reading, where, Object.fromEntries([...opened.reading.files.keys()].filter(path => path.startsWith(`${part}/`)).map(path => [path, null])), [`Takes out ${part}, which nobody opened in ${store.tasksOffered(part, from)} tasks.`])
        // Something else can need it, or taking it out would ask. Then it is for a person.
        if (!made.ok || made.value.asks.length || opened.reading.resolution.state !== "ready" || !(await apply(where, made.value.change)).ok) { proposed.push(part); continue }
        const wish = store.wishes().find(item => item.part === part && item.state === "in")
        if (wish) store.setWish(wish.id, { state: "taken_out", note: "Nobody used it." })
        store.dropPart(part); out.push(part)
      }
      return { out, proposed }
    },
    close: () => store.close(),
  }
}
