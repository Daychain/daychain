import { IconAdjustments, IconArrowRight, IconBolt, IconBuildingFactory2, IconFolderPlus, IconGitPullRequest, IconLayoutBoard, IconLayoutGrid, IconMessage, IconPlayerPause, IconPlugConnected, IconPlus, IconQuote, IconSearch, IconSettings, IconSun, IconX } from "@tabler/icons-react"
import { lazy, Suspense, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { ACTIONS, ask, can, contextOf, labelOf, perform, thingMark, type Action, type Context, type Group } from "../actions"
import { formatRoute } from "../address"
import { lineOf } from "../ask/line"
import { OPEN } from "../ask/now"
import { useWaiting as useThingsThatWait } from "../ask/waiting"
import { keptLayouts } from "../bench/layouts"
import { callsOf } from "../calls"
import type { Factory } from "../factory"
import { enterPane } from "../focus"
import { factories, useFactory } from "../here"
import { hidden, HIDEABLE, setHidden, showAll, useHidden } from "../hidden"
import { seatOf } from "../shell/seat"
import { hasMod } from "../shell/shortcuts"
import { hint } from "../keys"
import { LOOK, setLook } from "../look"
import type { AppState, LoadState } from "../state"
import { useStore } from "../store"
import { useAble, useGoals, usePlaces, useTeam } from "../goals"
import { sayPlace, useFactories } from "../home/places"
import { goFactory, goPage } from "../rooms"
import { openEvery } from "../every/open"
import { PLACES } from "../settings/places"
import { goalRoom, splitTab, typeOf } from "../tabs"
import { current, routeOf, useViewport } from "../ui"
import { ErrorBoundary } from "../ui/ErrorBoundary"
import { AgentFace } from "../ui/Faces"
import { Icon, type TablerIcon } from "../ui/Icon"
import { AgentTile, SymbolTile } from "../ui/Tiles"
import { StateMark } from "../ui/StateMark"
import { asksIn } from "./box"
import { useElsewhere } from "./elsewhere"
import { ofColleagues, ofGoals, ofThings, readQuery, search, SIGNS, thingsOf, type Entry, type Kind } from "./search"

/** How many of what you opened lately stand there before anything is typed. */
const RECENT = 6

/** The groups of actions look different, so that a list of them can be read by its left edge. A page has its own. */
const GROUP: Record<Group, TablerIcon> = { Do: IconBolt, "Go to": IconArrowRight, Talk: IconMessage, Work: IconBolt, Tabs: IconLayoutGrid, Panes: IconLayoutGrid, Layouts: IconLayoutGrid, Look: IconSun, App: IconSettings }
const OWN: Record<string, TablerIcon> = { "goal.new": IconPlus, "waits.next": IconArrowRight, "project.add": IconFolderPlus, "factory.add": IconBuildingFactory2, "guests.connect": IconPlugConnected, "pause.all": IconPlayerPause }
const iconOf = ({ id, group }: Action): TablerIcon => (OWN[id] ?? ((id.startsWith("go.") ? typeOf(id.slice(3))?.page?.Icon : undefined) ?? GROUP[group]))

/** What an action is about, by its name. */
function nameOfThing({ thing, factory }: Context): string | undefined {
  const type = thing && typeOf(thing.id)
  return type ? type.title({ workstream: thing.ws ?? "", arg: thing.arg, state: factory.app.get() }) : undefined
}

/** What the app itself can do and where it can go. It stands still while the box is open. */
function useOwn(context: Context): Entry[] {
  const kept = useStore(keptLayouts, (all) => all)
  const away = useStore(hidden, (all) => all)
  return useMemo(() => {
    const { factory } = context
    const own: Entry[] = []
    for (const action of ACTIONS) {
      if (["box.open", "thing.open", "thing.beside", "tab.go", "factory.go"].includes(action.id) || !can(action, context)) continue
      if (action.on !== "app" && action.on !== "tab" && action.on !== "pane" && action.on !== "thing" && action.on !== context.thing?.kind) continue
      const name = labelOf(action, context)
      const about = action.on === "thing" || action.on === context.thing?.kind ? nameOfThing(context) : undefined
      own.push({ key: `do/${action.id}`, kind: "do", name, note: action.does, where: about, words: `${name} ${action.name} ${action.does} ${action.group} ${action.find ?? ""}`.toLowerCase(), hint: hint(action.id), Icon: iconOf(action), run: () => void perform(action, context) })
    }
    for (const layout of kept) own.push({ key: `do/${layout.id}`, kind: "do", name: `Arrange: ${layout.name}`, note: "An arrangement you kept.", words: `layout arrange ${layout.name}`.toLowerCase(), run: () => factory.bench.applyKept(layout) })
    for (const part of LOOK)
      for (const choice of part.choices)
        own.push({ key: `setting/${part.part}/${choice.id}`, kind: "setting", name: `${part.title}: ${choice.label}`, note: part.does, words: `${part.title} ${choice.label} ${part.words} settings`.toLowerCase(), run: () => setLook(part.part, choice.id) })
    // People and outside agents are pages of their own as well, and are found as those.
    for (const { id, title, Icon: Sign, words } of PLACES)
      if (!typeOf(id)?.page) own.push({ key: `setting/${id}`, kind: "setting", name: title, note: "Settings", words: `${title} ${words} settings`.toLowerCase(), Icon: Sign, run: () => goPage(factory, `setting:${id}`) })
    for (const part of HIDEABLE) {
      const off = away.has(part.id)
      const name = `${off ? "Show" : "Hide"}: ${part.name}`
      own.push({ key: `setting/hidden/${part.id}`, kind: "setting", name, note: part.does, words: `${name} ${part.does} hide show button tab settings`.toLowerCase(), run: () => setHidden(part.id, !off) })
    }
    if (away.size) own.push({ key: "setting/hidden", kind: "setting", name: "Show everything again", note: `${away.size} hidden`, words: "show everything again hidden settings", run: showAll })
    const all = factories.get()
    if (all.length > 1)
      for (const each of all) own.push({ key: `factory/${each.id}`, kind: "factory", name: seatOf(each).name, note: "Factory", words: `${seatOf(each).name} factory`.toLowerCase(), run: () => goFactory(each) })
    return own
  }, [context, kept, away])
}

/** What each factory knows, and who has not answered yet. */
function useThings(): { parts: Entry[][]; says: string } {
  const all = useStore(factories, (list) => list)
  const [, redraw] = useState(0)
  // Every factory is asked for its lists when the box opens. The answers come in while you type.
  useEffect(() => {
    const stops = all.flatMap((factory) => {
      let names: (() => void) | null = null
      let known = ""
      const read = () => {
        const { workstreams } = factory.app.get()
        const now = workstreams.map((ws) => ws.id).join("\n")
        if (now !== known && factory.login.get().token) {
          known = now
          names?.()
          names = factory.loadNames()
        }
      }
      read()
      // Not more often than a frame: a busy factory changes many times in that.
      let timer: ReturnType<typeof setTimeout> | undefined
      const stop = factory.app.subscribe(() => {
        read()
        timer ??= setTimeout(() => ((timer = undefined), redraw((n) => n + 1)), 80)
      })
      return [stop, () => clearTimeout(timer), () => names?.()]
    })
    return () => stops.forEach((stop) => stop())
  }, [all])

  const places = usePlaces()
  const { works } = useGoals(places)
  const goals = useMemo(() => ofGoals(works, (work) => sayPlace(work, places)), [works, places])
  const waits = useWaits()
  const able = useAble(places, "agents.list")
  const teams = useTeam(able)
  const colleagues = useMemo(() => ofColleagues(able.map((place, i) => ({ factory: place.factory, project: place.project.id, where: sayPlace(place, places), agents: teams[i]?.agents ?? [] }))), [able, teams, places])
  const states = all.map((factory) => factory.app.get())
  return useMemo(() => {
    const several = all.length > 1
    const parts: Entry[][] = [goals, waits.entries, colleagues]
    const silent: string[] = []
    const failed: string[] = []
    const out: string[] = []
    all.forEach((factory, i) => {
      const state = states[i]!
      const { name } = seatOf(factory)
      const things = thingsOf(factory, state.workstreams, state.data, name, several)
      // What waits is told by the list that Home has, and who works here by `agents.list`. Only a service from before
      // those lists tells them in its own way.
      const newer = able.some((place) => place.factory === factory)
      parts.push(...things.map((part) => ((part[0]?.kind === "waiting" && waits.told.has(factory)) || (part[0]?.kind === "agent" && newer) ? [] : part)))
      const says = factory.login.get().token ? answerOf(state) : "out"
      if (says === "out") out.push(name)
      else if (says === "loading") silent.push(name)
      else if (says === "failed") failed.push(name)
    })
    return { parts, says: whoIsMissing(silent, failed, out) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, goals, waits, colleagues, ...states])
}

/** What waits for you, as Home says it. */
function useWaits(): { entries: Entry[]; told: ReadonlySet<Factory> } {
  const { here } = useFactories()
  const { things, unknown } = useThingsThatWait(here)
  return useMemo(() => {
    const told = new Set(here.filter((factory) => things.some((thing) => thing.factory === factory) || (callsOf(factory).reads.get("questions.list", OPEN).is === "there" && !unknown.some((each) => each.factory === factory))))
    return { entries: ofThings(things, lineOf), told }
  }, [here, things, unknown])
}

/** One plain sentence for each reason why something may not be found. */
export function whoIsMissing(silent: string[], failed: string[], out: string[]): string {
  return [
    silent.length ? `${silent.join(" and ")} ${silent.length > 1 ? "have" : "has"} not answered yet.` : "",
    failed.length ? `Not everything of ${failed.join(" and ")} could be loaded, so something may be missing.` : "",
    out.length ? `You are not signed in to ${out.join(" and ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ")
}

function answerOf(state: AppState): "ready" | "loading" | "failed" {
  if (state.connection.status === "down") return "failed"
  const loads: (LoadState | undefined)[] = [state.loads.workstreams, ...state.workstreams.flatMap(({ id }) => ["tasks", "agents", "sessions", "attention"].map((each) => state.loads[`${each}:${id}`]))]
  if (loads.some((load) => typeof load === "object")) return "failed"
  return loads.some((load) => load !== "ready") ? "loading" : "ready"
}

const ICON: Record<Exclude<Kind, "agent" | "workstream" | "goal" | "task" | "waiting">, typeof IconBolt> = {
  do: IconBolt,
  change: IconGitPullRequest,
  chat: IconMessage,
  setting: IconAdjustments,
  factory: IconBuildingFactory2,
  page: IconLayoutBoard,
  text: IconQuote,
}

function Lead({ entry }: { entry: Entry }): ReactNode {
  if (entry.kind === "agent") return <AgentTile id={splitTab(entry.open!.id).arg} name={entry.name} size={16} />
  if (entry.kind === "workstream") return <SymbolTile name={entry.name} size={16} />
  if (entry.kind === "goal" || entry.kind === "task" || entry.kind === "waiting") return <StateMark of={entry.state!} />
  return <Icon of={entry.Icon ?? ICON[entry.kind]} className="found-icon" />
}

// ── What is found, and the list of it ────────────────────────────────────────

type Part = { title: string; entries: Entry[] }
export type Found = {
  parts: Part[]
  /** Every entry, in the order of the list. */
  entries: Entry[]
  kind: Kind | null
  text: string
  /** What may be missing, in words. */
  says: string
}

/** Everything that fits what was typed: from what the app holds, and under it what the service finds in the texts. */
export function useFound(query: string, context: Context, short = false): Found {
  const here = context.factory
  const own = useOwn(context)
  const { parts: things, says } = useThings()
  const recents = useStore(here.bench.store, (state) => state.recent)
  const recent = useMemo(() => new Map(recents.map((each, i) => [`${here.id}/${each.ws ?? ""}/${each.id.replace(":", "/")}`, i])), [recents, here.id])
  // The letters show at once. The list follows, and gives way to the next letter when it is late.
  const late = useDeferredValue(query)
  const { kind, words, text } = useMemo(() => readQuery(late), [late])
  const elsewhere = useElsewhere(text, kind, things)
  const parts = useMemo((): Part[] => {
    if (!words.length && !kind) {
      const groups: Part[] = []
      for (const entry of begin(here, recents, things, own, short)) {
        const title = groupOf(entry)
        if (groups.at(-1)?.title !== title) groups.push({ title, entries: [] })
        groups.at(-1)!.entries.push(entry)
      }
      return groups
    }
    const from = { factory: here.id, ws: context.tab?.ws ?? here.bench.store.get().ws }
    const all = [own, ...things]
    const exact = search(all, kind, words, recent, undefined, from)
    // Behind ">" also every operation of the factory, each with a form of its own.
    if (kind === "do") return [...inGroups(exact, kind), { title: "Everything the factory can do", entries: [everyOperation(text)] }]
    if (exact.length || !words.length) return inGroups(exact, kind)
    return [{ title: "Nothing is called exactly that. This is close to it", entries: search(all, kind, words, recent, 8, from, true) }]
  }, [own, things, kind, words, text, recent, recents, here, short, context.tab])
  return useMemo(() => {
    const shown = [...parts, { title: "In what was said and written", entries: elsewhere.entries }].filter((part) => part.entries.length)
    return { parts: shown, entries: shown.flatMap((part) => part.entries), kind, text, says: [says, text ? elsewhere.says : ""].filter(Boolean).join(" ") }
  }, [parts, elsewhere, says, kind, text])
}

const everyOperation = (words: string): Entry => ({ key: "do/every-operation", kind: "do", name: words ? `Every operation about “${words}”` : "Every operation", note: "Each with a form of its own.", words: "", run: () => openEvery(words), Icon: IconBolt })

/** So many of a kind stand there while everything is looked through. A sign shows all of one kind. */
const MOST: Record<string, number> = { Found: 12, Do: 6, Settings: 5 }
/** Things, what can be done, and settings, each under its name. The kind with the best hit comes first, so Enter takes that. */
function inGroups(entries: readonly Entry[], kind: Kind | null): Part[] {
  if (kind) return [{ title: SIGNS.find((each) => each.kind === kind)?.name ?? "Found", entries: [...entries] }]
  const groups = new Map<string, Entry[]>()
  for (const entry of entries) {
    const title = entry.kind === "do" ? "Do" : entry.kind === "setting" ? "Settings" : "Found"
    const group = groups.get(title) ?? []
    if (group.length < MOST[title]!) groups.set(title, [...group, entry])
  }
  return [...groups].map(([title, group]) => ({ title, entries: group }))
}

/** The place in a list that the keys move, while the focus stays in the field. */
export function usePicking(count: number, again: unknown, pick: (index: number, beside: boolean) => void) {
  const [active, setActive] = useState(0)
  const name = useId()
  const list = useRef<HTMLDivElement | null>(null)
  const at = Math.min(active, Math.max(0, count - 1))
  useEffect(() => setActive(0), [again])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" })
  }, [at, again])
  /** True when the key was one of the list. */
  const keys = (event: KeyboardEvent<HTMLElement>): boolean => {
    if (event.nativeEvent.isComposing || !count) return false
    const last = count - 1
    if (event.key === "ArrowDown") setActive(at === last ? 0 : at + 1)
    else if (event.key === "ArrowUp") setActive(at === 0 ? last : at - 1)
    else if (event.key === "PageDown") setActive(Math.min(last, at + 8))
    else if (event.key === "PageUp") setActive(Math.max(0, at - 8))
    else if (event.key === "Enter") pick(at, hasMod(event))
    else return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  const option = (index: number) => ({
    id: `${name}-${index}`,
    className: "found",
    role: "option",
    "aria-selected": index === at,
    onPointerMove: () => index !== at && setActive(index),
    // The field keeps the focus, so the next letter goes on.
    onPointerDown: (event: MouseEvent) => event.preventDefault(),
    onClick: (event: MouseEvent) => pick(index, hasMod(event)),
  })
  return { list, at, id: `${name}-list`, current: count ? `${name}-${at}` : undefined, keys, option }
}

/** The entries as rows, each group under its name. */
export function FoundRows({ found, option }: { found: Found; option: ReturnType<typeof usePicking>["option"] }) {
  const name = useId()
  let index = 0
  return found.parts.map((part) => {
    const rows = part.entries.map((entry) => (
      <div key={entry.key} {...option(index++)} {...(entry.open && entry.kind !== "waiting" && entry.kind !== "text" ? thingMark(entry.open.ws, thingIn(entry.open.id)) : {})}>
        <span className="found-lead">
          <Lead entry={entry} />
        </span>
        <span className="found-name truncate">{entry.name}</span>
        <span className="found-says truncate">{saysOf(entry, part.title)}</span>
        {entry.hint ? <kbd className="kbd">{entry.hint}</kbd> : null}
      </div>
    ))
    const label = `${name}-${part.title.replaceAll(" ", "-")}`
    return (
      <div key={part.title} role="group" aria-labelledby={label}>
        <p id={label} className="finder-group" role="presentation">
          {part.title}
        </p>
        {rows}
      </div>
    )
  })
}
/** A goal is one thing, whichever part of it opens. */
const thingIn = (id: string): string => (typeOf(id)?.goal ? goalRoom(splitTab(id).arg) : id)
const WHAT: Partial<Record<Kind, string>> = { goal: "Goal", task: "Task", change: "Change", waiting: "Waits for you", chat: "Talk" }
/** What it is and where, in a few words at the end of its line. The group above it is not said again. */
function saysOf({ kind, note, where }: Entry, group: string): string {
  if (kind === "do" || kind === "setting") return where ?? ""
  const what = WHAT[kind] ?? note
  return [what === group ? "" : what, where].filter(Boolean).join(" · ")
}

/** Does what an entry stands for. When it leads to another place, the keyboard goes along, and not back to where the box was opened. */
export function pickEntry(entry: Entry, beside: boolean, onOpen: Props["onOpen"]): void {
  const at = () => formatRoute(routeOf(current()))
  const before = at()
  if (entry.run) entry.run()
  else if (entry.open) onOpen(entry.open, beside)
  if (at() !== before) enterPane()
}

type Props = {
  /** What stands in the field when it opens. */
  first?: string
  /** The factory whose recent things stand first. */
  onDone: () => void
  /** Opens something. The box and the page of a new tab put it in different places. */
  onOpen: (open: NonNullable<Entry["open"]>, beside: boolean) => void
  /** More under the results while nothing is typed. */
  children?: ReactNode
  inTab?: boolean
}

/**
 * The box for everything: find, open and do, over all factories. Arrows move, Enter picks, Enter with the shortcut key
 * opens beside. A sign at the start narrows it.
 */
export function Finder({ first = "", onDone, onOpen, children, inTab }: Props) {
  const here = useFactory()
  const [query, setQuery] = useState(first)
  const field = useRef<HTMLInputElement | null>(null)
  // What the actions act on is where you were when it opened.
  const [context] = useState(() => contextOf(here))
  const found = useFound(query, context, !!inTab)
  const noSigns = useHidden("signs")
  const viewport = useViewport()
  const { entries, kind, text, says } = found
  const canAsk = here.may("member") && !!here.bench.store.get().ws && !!text
  const count = entries.length + (canAsk ? 1 : 0)

  const picking = usePicking(count, query, (index, beside) => {
    const entry = entries[index]
    if (!entry && !canAsk) return
    onDone()
    if (entry) pickEntry(entry, beside, onOpen)
    else ask(here, context.tab?.ws ?? null, text)
  })

  const chosen = entries[picking.at]
  return (
    <div className="finder" data-tab={inTab || undefined}>
      <div className="finder-field">
        <Icon of={IconSearch} />
        <input
          ref={field}
          className="finder-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={picking.id}
          aria-activedescendant={picking.current}
          aria-label={asksIn(inTab)}
          placeholder={asksIn(inTab)}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={picking.keys}
        />
        {inTab ? null : (
          <button type="button" className="finder-close" aria-label="Close" onClick={onDone}>
            <kbd className="kbd">Esc</kbd>
            <Icon of={IconX} />
          </button>
        )}
      </div>
      {kind && !noSigns ? <Signs on={kind} pick={(sign) => (setQuery(`${sign}${text}`), field.current?.focus())} /> : null}
      <div className="finder-both">
        <div className="finder-list">
          {!entries.length && (text || kind) ? <p className="empty-line">Nothing here is called that.</p> : null}
          <div ref={picking.list} id={picking.id} role="listbox" aria-label="Results">
            <FoundRows found={found} option={picking.option} />
            {canAsk ? (
              <div role="group" aria-label="Nothing fits?">
                <p className="finder-group" role="presentation">
                  Nothing fits?
                </p>
                <div {...picking.option(entries.length)}>
                  <span className="found-lead">
                    <AgentFace id="foreman" name="Quin" size="s" quiet />
                  </span>
                  <span className="found-name truncate">Ask Quin: “{text}”</span>
                  <span className="found-says">Answers, or does it</span>
                </div>
              </div>
            ) : null}
          </div>
          {!text && !kind ? children : null}
        </div>
        {chosen && !inTab && viewport !== "phone" ? (
          <ErrorBoundary name="The look inside" view={chosen.key}>
            <Suspense fallback={<aside className="inside" />}>
              <Inside key={chosen.key} entry={chosen} />
            </Suspense>
          </ErrorBoundary>
        ) : null}
      </div>
      <p className="finder-foot">
        <span className="finder-keys" aria-hidden="true">
          <span>↑ ↓ choose</span>
          <span>↩ open</span>
          <span>{hint("box.open")?.replace("K", "↩") ?? "Ctrl+↩"} open beside</span>
        </span>
        <span role="status">{says || "Type > for what can be done, @ for a colleague, # for a task"}</span>
      </p>
    </div>
  )
}
const Inside = lazy(() => import("./Inside").then((all) => ({ default: all.Inside })))

/** Once a sign was typed: which kinds there are, and the one that is on. A press on that one looks through everything again. */
function Signs({ on, pick }: { on: Kind; pick: (sign: string) => void }) {
  return (
    <div className="finder-signs" role="group" aria-label="Search only in">
      {SIGNS.map(({ sign, kind, name }) => (
        <button key={sign} type="button" className="finder-sign" aria-pressed={kind === on} onPointerDown={(event) => event.preventDefault()} onClick={() => pick(kind === on ? "" : sign)}>
          <span className="mono" aria-hidden="true">
            {sign}
          </span>
          {name}
        </button>
      ))}
    </div>
  )
}

/** Before anything is typed: what waits for you, what people do most, and what you opened lately. */
function begin(factory: Factory, recents: Parameters<typeof latest>[1], parts: Entry[][], own: Entry[], short: boolean): Entry[] {
  const lately = latest(factory, recents, parts)
  if (short) return lately
  const waiting = parts.flat().filter((entry) => entry.kind === "waiting").sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
  return [...waiting.slice(0, 4), ...FIRST_ACTIONS.flatMap((id) => own.find((entry) => entry.key === `do/${id}`) ?? []), ...lately]
}
/** What people come for, and what is hard to find by its place. */
const FIRST_ACTIONS = ["goal.new", "waits.next", "project.add", "guests.connect", "factory.add", "pause.all", "app.settings"]
const groupOf = (entry: Entry) => (entry.kind === "waiting" ? "Waits for you" : entry.kind === "do" ? "Do" : "Opened lately")

/** What you opened lately, without what is in front of you now. */
function latest(factory: Factory, recents: { ws: string | null; id: string; at: number }[], parts: Entry[][]): Entry[] {
  const known = new Map(parts.flatMap((part) => part.map((entry): [string, Entry] => [entry.open ? `${entry.open.factory.id}/${entry.open.ws ?? ""}/${entry.open.id}` : entry.key, entry])))
  const state = factory.app.get()
  const goals = new Set<string>()
  return recents.slice(1).flatMap((each): Entry[] => {
    const type = typeOf(each.id)
    if (!type || type.page?.phone) return []
    const { arg } = splitTab(each.id)
    // Whichever parts of a goal were opened, it is one goal.
    const goal = type.goal && arg ? parts[0]?.find(({ key }) => key === `${factory.id}/${each.ws ?? ""}/goal/${arg}`) : undefined
    if (type.goal && arg) return goal && !goals.has(arg) && goals.add(arg) ? [{ ...goal, at: each.at }] : []
    const entry = known.get(`${factory.id}/${each.ws ?? ""}/${each.id}`)
    if (entry && entry.kind !== "waiting") return [{ ...entry, at: each.at }]
    const where = state.workstreams.find((ws) => ws.id === each.ws)?.name
    const title = splitTab(each.id).kind === "foreman" ? "Talk with Quin" : type.title({ workstream: each.ws ?? "", arg: splitTab(each.id).arg, state })
    return [{ key: `recent/${each.ws}/${each.id}`, kind: splitTab(each.id).kind === "foreman" ? "chat" : "page", name: title, where, at: each.at, words: "", open: { factory, ws: each.ws, id: each.id } }]
  }).slice(0, RECENT)
}
