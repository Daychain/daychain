// The answers to improvements.*, signals.* and issues.* of api/operations, in its words. The list and the window decide; this file says who calls, looks
// whether the improvement belongs to the project that was named, and turns the shapes around. What a program may do at all is settled in api/ before.
//
// A program always speaks for a person. It comes in as that person with its own name beside it, and the list counts that as less than the person.

import type { CallAt, Given, Handlers, Input, Name, Output } from "../../../api/contract"
import { isBuilt, operation } from "../../../api/operations"
import { No, no } from "../no"
import { pageOf } from "../page"
import type { Id } from "../protocol"
import type { Connection, GitHub, Preview } from "./github"
import type { Loop } from "./loop"
import { DAY } from "./numbers"
import { said } from "./reports"
import type { Improvement, Said, State, Taken, Way, Who, Whole } from "./types"
import { BAD, count, idOf, quote, upper } from "./words"

type Shown = Output<"improvements.edit">
type Report = Output<"signals.list">["items"][number]
type Tracker = Output<"issues.sync">
type Settings = Output<"improvements.settings">

export type CallsOptions = {
  loop: Loop
  window: GitHub
  /** Throws "not-found" when the service has no such project. */
  project(id: Id): void
  /** Called before a key is used for this project for the first time, and after it is not used any more. */
  keys(project: Id, trying: string | null): Promise<void>
  /** Whether a key with this name is in the vault and may be used for this project. Null: the vault is not open. */
  hasKey(project: Id, name: string): Promise<boolean | null>
}

const STATES: State[] = ["working", "ready", "new", "watching", "better", "quiet", "declined"]

const whoIs = (who: Who): Report["by"] => ({ kind: who.kind === "foreman" ? "factory" : who.kind, name: who.name, through: who.kind === "person" ? (who.through ?? null) : null })
const versionOf = (one: Pick<Improvement, "version">): string => `v${one.version}`

export function toShown(one: Improvement): Shown {
  const { proof, issue } = one
  return {
    id: idOf(one.number), project: one.project, title: one.title, sentence: one.sentence, about: one.about, kind: one.kind, severity: one.severity, state: one.state, reason: one.reason, place: one.order.place, pinned: one.order.pinned, why: one.order.why,
    times: one.times, outside: one.timesOutside, cameBack: one.cameBack, alone: one.itself, goal: one.goal, into: one.into === null ? null : idOf(one.into), parts: one.parts.map(idOf),
    proof: proof && { how: proof.how, says: proof.says, at: proof.at, until: proof.watchUntil, version: proof.revision, onMain: proof.onMain, points: proof.points },
    stays: one.stays, issue: issue && { tracker: issue.tracker, number: issue.number, url: issue.url }, first: one.first, last: one.last, version: versionOf(one),
  }
}
const toReport = (project: Id, one: Said & { number?: number }): Report => ({
  id: `s_${one.id}`, project, improvement: idOf(one.number ?? one.home), source: one.source, kind: one.kind, severity: one.severity, title: one.title, text: one.text, by: whoIs(one.by), version: one.version, times: one.times, first: one.first, last: one.last,
})
const toTracker = (one: Connection): Tracker => ({
  tracker: one.tracker, name: one.name, url: one.url, public: one.public, secret: one.key, by: one.by, since: one.since, ...one.switches, asks: one.asks, trouble: one.trouble, tooMuch: one.tooMuch, looked: one.looked, known: one.issues.known, waiting: one.issues.waiting, left: one.left, notes: one.notes,
})
const toText = (one: Preview): Output<"issues.preview"> => ({
  name: one.name, public: one.public, all: one.all, first: one.first.map(({ improvement, issue, title, text }) => ({ improvement: idOf(improvement), issue, title, text })), example: one.example && { title: one.example.title, text: one.example.text },
  left: one.staying.map(({ improvement, why }) => ({ improvement: idOf(improvement), why })), seen: one.seen,
})

/** Names of fields and things as the operations have them, wherever a refusal of the list names one. */
const FIELDS: Record<string, string> = { key: "secret", switch: "what", number: "improvement", why: "note" }
async function inWords<T>(work: () => T | Promise<T>): Promise<T> {
  try { return await work() } catch (error) {
    if (!(error instanceof No)) throw error
    const now = error.now as Partial<Improvement & Connection & Preview> | undefined
    throw new No(error.code, error.message, {
      ...(error.at === undefined ? {} : { at: FIELDS[error.at] ?? error.at }), ...(error.retry === undefined ? {} : { retry: error.retry }),
      ...(now === undefined ? {} : { now: now.order ? toShown(now as Improvement) : now.switches ? toTracker(now as Connection) : now.staying ? toText(now as Preview) : now }),
    })
  }
}

/** Without the marks by which the factory finds its own texts again. Nobody sees them there either, and `seen` counts for the whole text. */
const readable = (text: string): string => text.replace(/<!--[^>]*-->/g, "").trim()

export function loopHandlers({ loop, window, project: known, keys, hasKey }: CallsOptions): Handlers {
  const who = ({ caller }: Pick<CallAt, "caller">): Extract<Who, { kind: "person" }> =>
    caller.kind === "nobody" ? no("signed-out", "Sign in first.") : { kind: "person", id: caller.person.id, name: caller.person.name, ...(caller.kind === "program" ? { through: caller.program.name } : {}) }
  /** Only of this project. One of another project is not there, whatever its number, so that nobody finds out by counting. */
  function number(project: Id, id: string, at = "improvement"): number {
    known(project)
    const n = Number(/^im_(\d{1,12})$/.exec(id)?.[1] ?? Number.NaN), one = Number.isSafeInteger(n) ? loop.get(n) : null
    return one?.project === project ? n : no("not-found", `There is no improvement ${quote(id, 40)} in this project.`, { at })
  }
  const whole = (project: Id, id: string): Whole => loop.get(number(project, id))!
  const seenIn = ({ options }: CallAt): { seen?: number } => {
    if (options.if === undefined) return {}
    return { seen: Number(/^v(\d{1,12})$/.exec(options.if)?.[1] ?? no("wrong", "Give the `version` of the improvement as you read it, for example v7.", { at: "if" })) }
  }
  /** Whoever reads that it may begin also reads why it has not. */
  const shown = (one: Improvement): Shown => { const waits = one.itself.may ? loop.waits(one.project) : null; return waits === null ? toShown(one) : { ...toShown(one), alone: { may: true, why: `It may begin when there is time. ${waits}` } } }
  const gives = (one: Improvement): Given<Shown> => ({ data: shown(one), version: versionOf(one) })
  const here = (project: Id): Connection => { known(project); return window.get(project) ?? no("not-found", "This project is not connected to a place with issues.", { at: "project" }) }
  const settings = (project: Id): Settings => { const asks = loop.asks(project); return { ...loop.settings(project), asks: asks && toShown(asks), asked: loop.asked(project), waits: loop.waits(project), daychain: loop.home() === project } }

  /** A decision about one improvement: what it does, and what it would do in a sentence, which is what a person says yes to. */
  type OfOne = { [N in Name]: Input<N> extends { project: string; improvement: string } ? (Output<N> extends Shown ? N : never) : never }[Name]
  const decision = <N extends OfOne>(does: (one: Whole, input: Input<N>, at: CallAt) => Improvement | Promise<Improvement>, says: (one: Whole, input: Input<N>) => string | string[]) => ({
    run: (input: Input<N>, at: CallAt) => inWords(async () => { const { project, improvement } = input as { project: Id; improvement: string }; return gives(await does(whole(project, improvement), input, at)) }),
    would: (input: Input<N>) => inWords(async () => { const { project, improvement } = input as { project: Id; improvement: string }; return { would: [says(whole(project, improvement), input)].flat(), possible: true, checked: false, costs: null, files: [] } }),
  })
  const named = (one: Improvement): string => `${idOf(one.number)}, ${quote(one.title, 200)}`
  const noted = (note: string | undefined): string => (note ? ` The reason: ${quote(note, 500)}` : "")
  const would = (...lines: string[]) => ({ would: lines, possible: true, checked: false, costs: null, files: [] })

  return {
    // ── Reports ──
    "signals.report": {
      run: (input, at) => inWords(() => {
        const { project, kind = "fault", severity, title, text, paths, version, hole, about = "product" } = input, by = who(at)
        known(project)
        // What people say about Daychain goes to where Daychain is worked on. There it is about the product.
        const home = about === "daychain" ? loop.home() : null, to = home ?? project
        const taken = loop.put({ ...said({ project: to, by, kind, title, ...(text === undefined ? {} : { text }), ...(severity === undefined ? {} : { severity: severity as 0 | 1 | 2 | 3 }), ...(paths ? { paths } : {}), ...(version === undefined || to !== project ? {} : { version }), ...(hole ? { hole } : {}) }), about: home ? "product" : about })
        if (!taken.taken) return no("not-now", taken.why)
        const sees = to === project || at.caller.kind === "person" || (at.caller.kind === "program" && (at.caller.program.grant.projects === null || at.caller.program.grant.projects.includes(to)))
        return { improvement: sees ? shown(loop.get(taken.number)!) : null, is: taken.is, says: sees ? heard(loop.get(taken.number)!, taken, input) : "It is noted where Daychain itself is worked on." }
      }),
    },
    "signals.list": {
      run: (input, at) => inWords(() => {
        known(input.project)
        const by = who(at), before = input.after === undefined ? undefined : Number(/^s_(\d{1,12})$/.exec(input.after)?.[1] ?? no("wrong", "That is not a part of this list. Give the `next` of the last answer.", { at: "after" }))
        const { items, next } = loop.reports({ project: input.project, limit: input.limit ?? 50, ...(before === undefined ? {} : { before }), ...(input.mine ? { by: { id: by.id, ...(by.through ? { through: by.through } : {}) } } : {}) })
        return { items: items.map(one => toReport(input.project, one)), next: next === null ? null : `s_${next}`, mark: null }
      }),
    },

    // ── The list ──
    "improvements.list": {
      run: (input, at) => inWords(() => {
        known(input.project)
        const by = who(at), all: Improvement[] = [], states = input.state ? [input.state] : STATES
        let notes: string[] = []
        for (let after: number | undefined; ;) { const found = loop.list({ project: input.project, states, limit: 500, ...(after === undefined ? {} : { after }) }); all.push(...found.items); if (after === undefined) ({ notes } = found); if (found.next === null) break; after = found.next }
        // Each of these gives numbers, also of those that are part of another one. That one stands for them.
        const only = [
          ...(input.mine ? [minesOf(input.project, by)] : []), ...(input.program === undefined ? [] : [loop.from(input.project, input.program)]), ...(input.words === undefined ? [] : [loop.saying(input.project, input.words)]),
          ...(input.like === undefined ? [] : [loop.like(number(input.project, input.like, "like")).map(one => one.number)]),
        ].map(numbers => new Set(numbers)), before = input.days === undefined ? Infinity : at.now - input.days * DAY
        const found = all.filter(one => (!input.kind || one.kind === input.kind) && (!input.about || one.about === input.about) && (!input.outside || one.issue !== null) && one.last <= before && only.every(numbers => [one.number, ...one.parts].some(number => numbers.has(number))))
        return { ...pageOf(found.map(shown), input), notes }
      }),
    },
    "improvements.get": {
      run: ({ project, improvement }) => inWords(() => {
        const one = whole(project, improvement)
        return {
          data: {
            improvement: shown(one), like: loop.like(one.number).map(({ number, title }) => ({ id: idOf(number), title })), reports: one.reports.map(report => toReport(project, report)), goals: one.goals.map(({ itself, ...rest }) => ({ ...rest, alone: itself })), events: one.events.map(({ at, what, by, says }) => ({ at, what, by: whoIs(by), says })),
            texts: window.texts(one.number).map(({ at, name, issue, title, text, url, says }) => ({ at, place: name, issue, title, text, url, says })),
          },
          version: versionOf(one),
        }
      }),
    },
    "improvements.edit": {
      run: (input, at) => inWords(() => {
        const one = whole(input.project, input.improvement), by = who(at), { title, sentence, kind, severity } = input
        const wanted = { ...(title === undefined ? {} : { title }), ...(sentence === undefined ? {} : { sentence }), ...(kind ? { kind } : {}), ...(severity === undefined ? {} : { severity: severity as 0 | 1 | 2 | 3 }) }
        if (!Object.keys(wanted).length && !input.understood) no("wrong", "Say what changes: title, sentence, kind, severity or understood.", { at: "title" })
        const { seen } = seenIn(at)
        if (seen !== undefined && seen !== one.version) no("changed", "It changed while you read it. Look at it again.", { now: one })
        return gives(input.understood ? loop.look(one.number, wanted, by) : loop.edit(one.number, wanted, by))
      }),
    },
    "improvements.start": decision<"improvements.start">(
      ({ number }, { budgetUsd }, at) => loop.start(number, { ...(budgetUsd === undefined ? {} : { budgetUsd }), ...seenIn(at) }, who(at)),
      (one, { budgetUsd }) => [`Makes a goal of ${named(one)}. The factory plans it, does it and proves it.`, budgetUsd === undefined ? "It costs at most what this project gives to one goal." : `It costs at most $${budgetUsd.toFixed(2)}.`, ...loop.restsOn(one.number)],
    ),
    "improvements.later": decision<"improvements.later">(({ number }, _, at) => loop.later(number, who(at)), one => `Says "not now" to ${named(one)}. It is asked about again in a week, and nothing else is asked for a day.`),
    "improvements.place": decision<"improvements.place">(({ number }, { first = true }, at) => loop.place(number, first ? "first" : null, who(at)), (one, { first = true }) => (first ? `Puts ${named(one)} before all others.` : `Gives ${named(one)} back to the order of points.`)),
    "improvements.decline": decision<"improvements.decline">(({ number }, { note }, at) => loop.decline(number, note, who(at)), (one, { note }) => `Puts ${named(one)} aside.${noted(note)}`),
    "improvements.open": decision<"improvements.open">(
      ({ number, state }, { note }, at) => (state === "watching" || state === "better" ? loop.back(number, note ?? "", who(at)) : loop.open(number, note ?? "", who(at))),
      (one, { note }) => `${one.state === "watching" || one.state === "better" ? `Says that ${named(one)} is there again after its repair` : `Brings back ${named(one)}`}.${noted(note)}`,
    ),
    "improvements.repaired": decision<"improvements.repaired">(({ number }, { note, version }, at) => loop.repaired(number, { how: "said", note, revision: version ?? null }, who(at)), (one, { note }) => `Says that ${one.state === "watching" ? `the repair of ${named(one)} is in use` : `${named(one)} was repaired without the factory`}. It is watched from then on.${noted(note)}`),
    "improvements.join": {
      run: ({ project, improvement, into, note }, at) => inWords(() => gives(loop.join(number(project, improvement), number(project, into, "into"), note ?? "", who(at)))),
      would: ({ project, improvement, into }) => inWords(async () => would(`Makes ${named(whole(project, improvement))} a part of ${named(loop.get(number(project, into, "into"))!)}.`)),
    },
    "improvements.sort": {
      run: ({ project, does, improvements, into, note }, at) => inWords(() => {
        known(project)
        const by = who(at), to = does === "join" ? number(project, into ?? no("wrong", "Say which one stays.", { at: "into" }), "into") : null, done: string[] = [], left: { improvement: string; why: string }[] = []
        if (does === "decline" && !note) no("wrong", "Say why, so that nobody has to ask later.", { at: "note" })
        // Each one is a step of its own. One that cannot be done keeps none of the others back, and it says so.
        for (const id of new Set(improvements)) try {
          const n = number(project, id)
          if (does === "understood") loop.look(n, {}, by)
          else if (does === "decline") loop.decline(n, note!, by)
          else if (n !== to) loop.join(n, to!, note ?? "", by)
          done.push(id)
        } catch (error) { if (!(error instanceof No)) throw error; left.push({ improvement: id, why: error.message }) }
        return { done, left }
      }),
      would: ({ project, does, improvements, into, note }) => inWords(async () => {
        const all = [...new Set(improvements)].map(id => whole(project, id)), them = all.length === 1 ? named(all[0]!) : count(all.length, "improvement")
        if (does === "decline" && !note) no("wrong", "Say why, so that nobody has to ask later.", { at: "note" })
        const says = does === "understood" ? `Says that somebody looked at ${them}, so that they stand in the order.` : does === "decline" ? `Puts ${them} aside.${noted(note)}` : `Makes ${them} a part of ${named(whole(project, into ?? no("wrong", "Say which one stays.", { at: "into" })))}.`
        return would(says, ...(all.length === 1 ? [] : all.slice(0, 50).map(named)), ...(all.length > 50 ? [`And ${all.length - 50} more: ${all.slice(50).map(one => idOf(one.number)).join(", ")}.`] : []))
      }),
      decides: async ({ does }) => (does === "decline" ? "A person says what is not done." : null),
    },
    "improvements.unjoin": decision<"improvements.unjoin">(({ number }, _, at) => loop.part(number, who(at)), one => `Takes ${named(one)} out of ${one.into === null ? "the one that it is part of" : idOf(one.into)}. It stands for itself again.`),
    "improvements.keep_here": decision<"improvements.keep_here">(
      ({ number }, { here = true, note }, at) => loop.keepHere(number, here ? (note || "A person said so.") : null, who(at)),
      (one, { here = true, note }) => (here ? `Nothing of ${named(one)} leaves the factory any more.${noted(note)}` : `${upper(named(one))} may be told outside, where a tracker is connected.`),
    ),
    "improvements.verdict": {
      run: ({ project, improvement }) => inWords(() => {
        const { proof, cameBack } = whole(project, improvement), numbers = proof?.numbers ?? null
        if (!proof) return { verdict: null, lines: [cameBack ? `It came back ${count(cameBack, "time")}.` : "Nothing was repaired yet."], besides: [] }
        const sample = (what: string, one: { cases: number; value: number } | null, unit: string): string[] => (one ? [`${what}: ${unit === "share" ? `${Math.round(one.value * one.cases)} of ${one.cases}` : `${Math.round(one.value * 10) / 10} ${unit}, in ${count(one.cases, "case")}`}.`] : [])
        const verdict = proof.verdict === null ? null : ({ better: "better", "the same": "same", worse: "worse", mixed: "mixed", "too early": "too_early" } as const)[proof.verdict]
        return { verdict: verdict ?? "too_early", lines: [proof.says, ...(numbers ? [...sample("Before", numbers.before, numbers.unit), ...sample("Since then", numbers.after, numbers.unit)] : []), ...(cameBack ? [`It came back ${count(cameBack, "time")}.`] : [])], besides: numbers?.also ?? [] }
      }),
    },
    "improvements.settings": { run: async ({ project }) => { known(project); return settings(project) } },
    "improvements.set": {
      run: ({ project, way, daychain }, at) => inWords(() => {
        known(project)
        if (way === undefined && daychain === undefined) no("wrong", "Say what changes: way or daychain.", { at: "way" })
        if (daychain !== undefined) everywhere(at)
        if (daychain !== undefined) loop.setHome(project, daychain, who(at))
        if (way !== undefined) loop.set(project, way, who(at))
        return settings(project)
      }),
      async would({ project, way, daychain }, at) {
        known(project)
        if (daychain !== undefined) everywhere(at)
        const SAYS: Record<Way, string> = {
          off: "No improvement begins by itself in this project any more.", ask: "One improvement at a time waits for a yes in this project. Without it nothing begins.",
          itself: "Improvements begin by themselves in this project when there is time, if the factory saw them where it is agreed how it should be: one at a time, at most three a day, with at most half the limit of a goal and a quarter of the day. Of all others one at a time waits for a yes.",
        }
        return would(...(way === undefined ? [] : [SAYS[way]]), ...(daychain === undefined ? [] : [daychain ? "This project becomes the one in which Daychain itself is worked on. What people report about Daychain goes here." : "This project is no longer the one in which Daychain itself is worked on."]))
      },
      decides: async ({ way, daychain }) => (way === "itself" ? "Work begins by itself from then on, and it costs money." : daychain !== undefined ? "It changes where the reports of all projects about Daychain go." : null),
    },

    // ── The window on a tracker ──
    "issues.tracker": { run: async ({ project }) => { known(project); const found = window.get(project); return { tracker: found && toTracker(found) } } },
    "issues.connect": {
      run: ({ project, place, secret, evenSo }, at) => inWords(async () => {
        known(project)
        await ready(project, secret)
        // The vault gives a key only where a rule says so. The rule is there while it is tried, and stays when it was good.
        await keys(project, secret)
        try { return toTracker(await window.connect(project, { place, key: secret, ...(evenSo ? { evenSo } : {}) }, who(at))) } finally { await keys(project, null) }
      }),
      // Asked before the yes, so that nobody proves who they are only to hear that something is missing.
      would: ({ project, place, secret }) => inWords(async () => { known(project); await ready(project, secret); return would(`Connects this project to the issues of ${quote(place, 300)}, with the key ${secret}. Nothing comes in and nothing goes out before you switch it on.`) }),
    },
    "issues.change_key": {
      would: ({ project, secret }) => inWords(async () => { const { name } = here(project); await ready(project, secret); return would(`Uses the key ${secret} for the issues of ${name} from now on.`) }),
      run: ({ project, secret, evenSo }, at) => inWords(async () => {
        here(project)
        await ready(project, secret)
        await keys(project, secret)
        try { return toTracker(await window.rekey(project, { key: secret, ...(evenSo ? { evenSo } : {}) }, who(at))) } finally { await keys(project, null) }
      }),
    },
    "issues.disconnect": {
      run: ({ project }, at) => inWords(async () => { here(project); window.end(project, who(at)); await keys(project, null); return { tracker: null } }),
      would: async ({ project }) => would(`Ends the connection of this project to ${here(project).name}. What was written there stays there, and nothing is read or written any more.`),
    },
    "issues.preview": {
      run: ({ project, what = "remarks", improvement }) => inWords(async () => {
        here(project)
        if (improvement === undefined) return toText(await window.preview(project, what))
        const one = await window.previewOf(number(project, improvement))
        return { name: one.name, public: one.public, all: 1, first: [{ improvement, issue: null, title: one.title, text: one.text }], example: null, left: [], seen: one.seen }
      }),
    },
    "issues.switch": {
      run: ({ project, what, on, seen, days }, at) => inWords(async () => { here(project); return toTracker(await window.turn(project, what, on, { ...(seen === undefined ? {} : { seen }), ...(days === undefined ? {} : { days }) }, who(at))) }),
      would: ({ project, what, on, seen, days }) => inWords(async () => {
        const { name, public: open } = here(project)
        const SAYS = { reads: `Issues of ${name} come in as reports.`, remarks: `Under each issue of ${name} that is known here the factory keeps one comment that says how it stands, and it closes issues that are repaired with proof.`, issues: `Improvements that were found here become issues of ${name}, at most three a day.` }
        if (!on) return would(`Switches this off: ${SAYS[what]}`)
        if (what === "reads") return would(SAYS[what], days === undefined ? "All open ones come in, the newest first, as many a day as there is room for. With --days 90 only those that changed in the last 90 days do." : `Only those that changed in the last ${count(days, "day")} come in.`)
        // Whoever says yes says it to these texts. They stand in the question itself, and with other texts it is another question.
        const shown = await window.preview(project, what)
        if (seen !== undefined && seen !== shown.seen) no("changed", "The texts changed since you looked at them. Look again.", { at: "seen", now: shown })
        const { first, all, example, staying } = shown, text = (one: { title: string; text: string }): string => `${one.title ? `Its title: ${quote(one.title, 300)} ` : ""}Its text: ${quote(readable(one.text), 3_500)}`
        return would(
          SAYS[what], shown.public || open ? "Everybody can read them." : "Whoever may see that repository can read them.",
          all ? `${upper(count(all, "text"))} ${all === 1 ? "goes" : "go"} out at first.${all > first.length ? ` These are the first ${count(first.length, "text")}.` : ""}` : "There is nothing to say there yet. This is what one looks like:",
          ...first.map(text), ...(example ? [text(example)] : []), ...(staying.length ? [`${upper(count(staying.length, "improvement"))} ${staying.length === 1 ? "stays" : "stay"} here. See why with: daychain issues:preview --what ${what}`] : []),
          // Bound to every letter of them, also to what does not fit here.
          `Your yes counts for exactly these texts. Their mark is ${shown.seen}.`,
        )
      }),
      decides: async ({ what, on }) => (on && what !== "reads" ? "Texts about your project then stand where others read them." : null),
    },
    "issues.list": {
      run: (input) => inWords(() => {
        here(input.project)
        return pageOf(window.issues(input.project).filter(({ open }) => input.state === undefined || open === (input.state === "open")).map(one => ({ number: one.number, improvement: one.improvement === null ? null : idOf(one.improvement), url: one.url, open: one.open, ours: one.ours, comment: one.remark, says: one.says })), input)
      }),
    },
    "issues.create": {
      run: ({ project, improvement, seen }, at) => inWords(async () => { const n = number(project, improvement); here(project); await window.post(n, { seen }, who(at)); return gives(loop.get(n)!) }),
      would: ({ project, improvement, seen }) => inWords(async () => {
        const n = number(project, improvement), shown = await window.previewOf(n)
        if (shown.seen !== seen) no("changed", "The text changed since you looked at it. Look again.", { at: "seen" })
        return would(`Makes an issue of ${named(loop.get(n)!)} at ${shown.name}. ${shown.public ? "Everybody can read it there." : "Whoever may see that repository can read it."}`, `Its title: ${quote(shown.title, 300)}`, `Its text: ${quote(shown.text, 2_000)}`)
      }),
    },
    // An issue that is known here has an improvement of its own already. So saying that it stands for this one is saying that the two are the same.
    "issues.link": {
      run: ({ project, improvement, issue }, at) => inWords(() => {
        const n = number(project, improvement), one = loop.get(n)!, { name } = here(project), by = who(at)
        if (issue === null) {
          const parts = one.parts.filter(part => loop.get(part)!.issue !== null)
          if (!parts.length) no("not-now", one.issue ? `Issue ${one.issue.number} is where it came from, or it was made of it. Put the improvement aside when it is over.` : "No issue stands for it.", { at: "issue" })
          for (const part of parts) loop.part(part, by)
          return gives(loop.get(n)!)
        }
        const other = window.issues(project).find(one => one.number === issue)?.improvement ?? no("not-found", `Issue ${issue} of ${name} is not known here. It comes in when "issues come in" is switched on.`, { at: "issue" })
        return gives(other === n ? one : loop.join(other, n, `Issue ${issue} is about it.`, by))
      }),
      would: ({ project, improvement, issue }) => inWords(async () => { const one = whole(project, improvement), { name } = here(project); return would(issue === null ? `No issue stands for ${named(one)} any more.` : `Issue ${issue} of ${name} is about the same as ${named(one)}. The two become one, and our comment about it stands there from then on.`) }),
    },
    "issues.write_again": {
      run: ({ project, issue }, at) => inWords(async () => { here(project); return toTracker(window.again(project, issue, who(at))) }),
      would: async ({ project, issue }) => would(`The factory writes its comment under issue ${issue} of ${here(project).name} again, over what somebody else made of it.`),
    },
    "issues.sync": { run: ({ project }) => inWords(async () => { here(project); return toTracker(await window.look(project)) }) },
  }

  /** What was understood of a report, and what whoever made it can still say. Short: it is read once and in passing. */
  function heard(one: Improvement, { is }: Extract<Taken, { taken: true }>, { kind, severity }: { kind?: unknown; severity?: unknown }): string {
    const id = idOf(one.number), place = one.state === "ready" || one.state === "new" ? `, at place ${one.order.place}${one.state === "new" ? " of those that nobody has looked at" : ""}` : ""
    const asks = [...(kind === undefined && is === "new" ? ["It counts as something that is broken. For a wish: --kind wish."] : []), ...(severity === undefined && one.order.why.includes("Nobody has said yet how bad it is") ? [`How bad is it? ${BAD.map((says, n) => `${n}: ${says.replace("it is ", "")}`).join(", ")}. Say it with: daychain improvements:edit ${id} --severity 2`] : [])]
    return [is === "new" ? `Noted as ${id}${place}.` : `It belongs to ${id}, ${quote(one.title, 120)}, which was reported ${count(one.times, "time")} by now.`, one.state === "new" ? "Nobody has looked at it yet." : one.state === "ready" ? "" : one.reason, ...asks].filter(Boolean).join(" ")
  }
  /** Where the reports of every project go is no matter of one project. */
  function everywhere({ caller }: Pick<CallAt, "caller">): void {
    if (caller.kind === "program" && caller.program.grant.projects !== null) no("not-allowed", "It changes where the reports of all projects go, and this program was given only some of them.", { at: "daychain" })
  }
  /** Whatever can be known beforehand is known before somebody is asked. */
  async function ready(project: Id, secret: string): Promise<void> {
    const has = await hasKey(project, secret)
    if (has === null) no("not-now", "The vault with the keys is not open, or nobody has approved the factory of this project yet. Look at what is wrong with: daychain doctor")
    if (!has) no("not-now", `There is no key called ${secret} for this project in the vault. ${isBuilt(operation("secrets.set")) ? `Put it in with: daychain secrets:set ${secret}` : "This version has no command yet that puts one in, so issues cannot be connected now."}`, { at: "secret" })
  }

  function minesOf(project: Id, by: Extract<Who, { kind: "person" }>): number[] {
    const found: number[] = []
    for (let before: number | undefined; ;) {
      const { items, next } = loop.reports({ project, by: { id: by.id, ...(by.through ? { through: by.through } : {}) }, limit: 500, ...(before === undefined ? {} : { before }) })
      found.push(...items.map(one => one.number))
      if (next === null) return found
      before = next
    }
  }
}
