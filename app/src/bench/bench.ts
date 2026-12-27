// The workbench of one factory: the panes of each room, what was closed, what was opened lately. A room is a page, a goal,
// or a project. Each keeps its own arrangement, and a tab of any other can stand in it.

import type { Id } from "@protocol"
import { saver, type Shelf } from "../prefs"
import { createStore, own, type Store } from "../store"
import { goalIn, homeRoom, nowCalled, rolesOf, roomOf, splitTab, typeOf } from "../tabs"
import { fillLayout, firstLayout, firstRoom, remOf, type Around, type Kept, type Layout, type Lead } from "./layouts"
import {
  activeTab,
  allTabs,
  beside,
  changePane,
  DEEP,
  depth,
  editGroup,
  evenOut,
  findPane,
  groupTab,
  insertTab,
  lineOf,
  moveLine,
  moveTab,
  newId,
  newPane,
  newTab,
  paneOfTab,
  panes,
  putBeside,
  readNode,
  removeTab,
  takePane,
  type Drop,
  type Node,
  type Pane,
  type PaneRole,
  type Side,
  type Tab,
} from "./tree"

export type Space = {
  root: Node
  /** The pane you are in. */
  active: string
  /** The pane that is shown alone, if one is. */
  full: string | null
  /** The tabs that were in front of you before this one, the latest last. */
  trail: string[]
  /** Earlier arrangements, the latest last. */
  past: Node[]
  /** Nobody arranged it: which of the first arrangements it is. Another width of the window gives it another one. */
  made?: string
  /** Entered from a link before the factory said which workstreams it has. It is kept once the workstream turns out to be there. */
  guess?: true
}

/** `beside` says where its pane stood, when the pane went with it. `whole` is a pane that was closed with all of its tabs. */
export type Closed = { ws: Id | null; id: string; name?: string; pinned?: boolean; pane: string; role: PaneRole; index: number; space: string; at: number; beside?: { pane: string; side: Side; name?: string }; whole?: true }
export type Recent = { ws: Id | null; id: string; at: number }

export type BenchState = {
  /** The project that things belong to when nothing else is said. On a page of the whole factory it is the last one. */
  ws: Id | null
  /** The room that shows: a page, a goal, or the panes of the project, which have no name. See tabs.ts. */
  room: string
  spaces: Record<string, Space>
  closed: Closed[]
  recent: Recent[]
}

const CLOSED_MAX = 50
const RECENT_MAX = 40
const PAST_MAX = 12
const TRAIL_MAX = 20
/** More tabs than anybody finds anything in. From here on, a new one takes the place of the one that was not used for longest. */
const TABS_MAX = 80

export type OpenOptions = {
  /** The workstream it belongs to. Without it: the one that is showing. */
  ws?: Id | null
  /** The pane it was opened from. */
  from?: string | null
  /** In a pane of its own at the right of the one it was opened from. */
  beside?: boolean
  /** The same, as long as no pane is there for things of its kind. Where one is, it comes there as a tab. */
  near?: boolean
  /** In the room that shows, also when it has a room of its own. */
  here?: boolean
  /** Takes the place of the entry in the history of the window instead of adding one. */
  replace?: boolean
}

type Where = Pick<BenchState, "ws" | "room">
/** The name of a room among all of them. An id has no "|", so that of a project alone, as it was from the start, is no other. */
const key = ({ ws, room }: Where) => (room === "" ? (ws ?? "") : goalIn(room) === null ? `|${room}` : `|${room}|${ws ?? ""}`)
/** The project in it. Null for a page, which belongs to none. */
function whereOf(name: string): Where {
  if (!name.startsWith("|")) return { ws: name || null, room: "" }
  const end = name.lastIndexOf("|")
  return end === 0 ? { ws: null, room: name.slice(1) } : { ws: name.slice(end + 1) || null, room: name.slice(1, end) }
}
/** The tab in front of you. */
const frontOf = (space: Space) => findPane(space.root, space.active)?.active ?? null

export type Bench = ReturnType<typeof createBench>

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value)

/** Reads what was kept. A part that cannot be read is left out, and the rest stays. */
export function readBench(value: unknown): BenchState | null {
  if (!isObject(value) || !isObject(value.spaces)) return null
  const spaces = Object.entries(value.spaces).flatMap(([ws, raw]): [string, Space][] => {
    const root = isObject(raw) ? readNode(raw.root) : null
    if (!root || !isObject(raw)) return []
    const all = panes(root)
    const has = (id: unknown): id is string => all.some((pane) => pane.id === id)
    const tabs = allTabs(root)
    const space: Space = {
      root,
      active: has(raw.active) ? raw.active : all[0]!.id,
      full: has(raw.full) ? raw.full : null,
      trail: Array.isArray(raw.trail) ? raw.trail.filter((uid): uid is string => tabs.some((tab) => tab.uid === uid)) : [],
      past: Array.isArray(raw.past) ? raw.past.flatMap((each) => readNode(each) ?? []) : [],
      // It was made for another window, on another day.
      ...(typeof raw.made === "string" ? { made: "before" } : {}),
    }
    return [[ws, space]]
  })
  const list = <T extends { ws: Id | null; id: string; at: number }>(raw: unknown) =>
    (Array.isArray(raw) ? raw : []).filter((each): each is T => isObject(each) && typeof each.id === "string" && typeof each.at === "number" && (each.ws === null || typeof each.ws === "string"))
  return {
    ws: typeof value.ws === "string" ? value.ws : null,
    room: typeof value.room === "string" ? value.room : "",
    // Not one by one into an object: a workstream can be called "__proto__".
    spaces: Object.fromEntries(spaces),
    closed: list<Closed>(value.closed).filter((each) => typeof each.pane === "string" && typeof each.index === "number" && typeof each.space === "string" && (each.beside === undefined || isObject(each.beside))),
    recent: list<Recent>(value.recent),
  }
}

const EMPTY: BenchState = { ws: null, room: "", spaces: {}, closed: [], recent: [] }

/** The same panes, with every tab under the name it has now. Two that lead to the same place have become one. */
function renewed(root: Node): Node {
  let next = root
  for (const pane of panes(root)) {
    if (pane.tabs.every((tab) => nowCalled(tab.id) === tab.id)) continue
    const tabs = pane.tabs
      .map((tab): Tab => ({ ...tab, id: nowCalled(tab.id), ws: typeOf(nowCalled(tab.id))?.whole ? null : tab.ws }))
      .filter((tab, i, all) => all.findIndex((each) => each.id === tab.id && each.ws === tab.ws) === i)
    next = changePane(next, pane.id, (each) => ({ ...each, tabs, active: tabs.some(({ uid }) => uid === each.active) ? each.active : (tabs[0]?.uid ?? null) }))
  }
  return next
}

export function createBench(shelf: Shelf, around: (ws: Id | null) => Around) {
  const read = () => shelf.read<unknown>("bench", null, (_): _ is unknown => true)
  const store: Store<BenchState> = createStore(readBench(read()) ?? EMPTY)
  // A line that is dragged changes it many times in a second. It is written once that rests, and when the window goes.
  const keep = saver(() => shelf.write("bench", lasting(store.get())), 120)
  /** The last room that is really there. A place from a link is not written before that is known. */
  let sure: Where = store.get()
  const lasting = (state: BenchState): BenchState => {
    const spaces = Object.entries(state.spaces).filter(([, space]) => !space.guess)
    return spaces.length === Object.keys(state.spaces).length && sure.ws === state.ws && sure.room === state.room ? state : { ...state, ws: sure.ws, room: sure.room, spaces: Object.fromEntries(spaces) }
  }
  store.subscribe(() => {
    const { ws, room, spaces } = store.get()
    if (!own(spaces, key({ ws, room }))?.guess) sure = { ws, room }
    keep.soon()
  })

  /** Whether the next change of the address adds an entry to the history of the window or takes the place of the last. */
  let how: "push" | "replace" = "push"
  const quietly = <T>(run: () => T): T => {
    how = "replace"
    try {
      return run()
    } finally {
      how = "push"
    }
  }

  // ── Reading ────────────────────────────────────────────────────────────────

  /** How wide the window is, in rem, and what stands beside where there is much room. See `fit`. */
  let rem: number | undefined
  let lead: Lead | null = null
  /** The pane you are in at first: the result of a goal, and elsewhere what you talk with. */
  const firstPane = (root: Node, room: string): Pane => {
    const role: PaneRole = goalIn(room) === null ? "talk" : "result"
    return panes(root).find((pane) => pane.role === role) ?? panes(root)[0]!
  }
  const firstOf = ({ ws, room }: Where, width: number): { id: string; make: () => Node } => {
    if (room !== "") return firstRoom(room, ws, width, lead)
    const layout = firstLayout(width)
    return { id: layout.id, make: () => layout.make(around(ws)) }
  }
  const fresh = (where: Where): Space => {
    const first = firstOf(where, rem ?? remOf())
    const root = first.make()
    return { root, active: firstPane(root, where.room).id, full: null, trail: [], past: [], made: first.id }
  }
  /** Workbenches that nobody has touched yet: the same one every time it is asked for. */
  const blank = new Map<string, Space>()
  const spaceOf = (state: BenchState): Space => {
    const known = own(state.spaces, key(state)) ?? blank.get(key(state))
    if (known) return known
    const made = fresh(state)
    blank.set(key(state), made)
    return made
  }
  const space = () => spaceOf(store.get())
  const before = (elsewhere = false): Tab | null => {
    const { root, trail, active } = space()
    for (const uid of [...trail].reverse()) {
      const pane = paneOfTab(root, uid)
      if (pane && !(elsewhere && pane.id === active)) return pane.tabs.find((tab) => tab.uid === uid)!
    }
    return null
  }
  const activePane = (): Pane => findPane(space().root, space().active) ?? panes(space().root)[0]!

  // ── Changing ───────────────────────────────────────────────────────────────

  const change = (next: (space: Space, state: BenchState) => Space, more?: (state: BenchState) => BenchState): void =>
    store.set((state) => {
      const before = spaceOf(state)
      let after = next(before, state)
      const led = after.trail !== before.trail
      // Whatever happened to the panes, the active one and the one at full size are there.
      if (after.root !== before.root) {
        const all = panes(after.root)
        const has = (id: string | null) => all.some((pane) => pane.id === id)
        const trail = after.trail.filter((uid) => paneOfTab(after.root, uid))
        const back = paneOfTab(after.root, trail[trail.length - 1] ?? "")
        after = { ...after, active: has(after.active) ? after.active : (back?.id ?? all[0]!.id), full: has(after.full) ? after.full : null, trail }
        if (after.full && after.full !== after.active) after = { ...after, full: after.active }
      }
      // Another tab in front of you: the way back goes to the one before.
      const was = frontOf(before)
      const now = frontOf(after)
      if (!led && was !== now && was && paneOfTab(after.root, was)) after = { ...after, trail: [...after.trail.filter((uid) => uid !== was && uid !== now), was].slice(-TRAIL_MAX) }
      const kept = after === own(state.spaces, key(state)) ? state : { ...state, spaces: { ...state.spaces, [key(state)]: after } }
      return more ? more(kept) : kept
    })

  /** A change of the arrangement, which "Put back as it was" takes back. One that puts panes too far inside each other is not made. */
  const arrange = (next: (root: Node, space: Space) => Node, then: (space: Space) => Space = (each) => each): void =>
    change((before) => {
      const root = next(before.root, before)
      return root === before.root || depth(root) > DEEP ? before : then(arranged({ ...before, root, past: [...before.past, before.root].slice(-PAST_MAX) }))
    })
  /** From here on it is the person's own, and no width of the window changes what stands in it. */
  const arranged = ({ made: _, ...space }: Space): Space => space

  const goTo = (space: Space, id: string): Space => {
    if (space.active === id && (space.full === null || space.full === id)) return space
    return { ...space, active: id, full: space.full === null ? null : id }
  }

  const seen = (state: BenchState, ws: Id | null, id: string): BenchState => {
    if (id === "new") return state
    const [first] = state.recent
    if (first?.ws === ws && first.id === id) return state
    return { ...state, recent: [{ ws, id, at: Date.now() }, ...state.recent.filter((each) => each.ws !== ws || each.id !== id)].slice(0, RECENT_MAX) }
  }

  const front = (space: Space, pane: string, uid: string): Space => {
    const root = changePane(space.root, pane, (each) => (each.active === uid ? each : { ...each, active: uid }))
    return goTo(root === space.root ? space : { ...space, root }, pane)
  }

  /**
   * Shows a room: its panes as they were left, or as it begins. `guess` is for a link that nobody checked yet. False when
   * it shows already.
   */
  function go(room: string, ws: Id | null = store.get().ws, guess = false): boolean {
    const before = store.get()
    store.set((state) => {
      const to = { ws, room }
      const spaces = own(state.spaces, key(to)) ? state.spaces : { ...state.spaces, [key(to)]: { ...fresh(to), ...(guess ? { guess: true as const } : {}) } }
      return state.ws === ws && state.room === room && spaces === state.spaces ? state : { ...state, ws, room, spaces }
    })
    return key(before) !== key({ ws, room })
  }
  /** Shows the room of a project: the talks, with its tasks, team and changes beside them. */
  const enter = (ws: Id | null, guess = false): void => void go("", ws, guess)

  /** The factory said which projects it has. What a link only guessed at stays when it is one of them, and goes when not. */
  function know(ids: readonly Id[]): void {
    store.set((state) => {
      let next = state
      if (Object.values(state.spaces).some((space) => space.guess)) {
        const spaces = Object.entries(state.spaces).flatMap(([name, space]): [string, Space][] => {
          if (!space.guess) return [[name, space]]
          const { guess: _, ...rest } = space
          return ids.includes(whereOf(name).ws ?? "") ? [[name, rest]] : []
        })
        next = { ...state, spaces: Object.fromEntries(spaces) }
      }
      if (next.room === "" || !ids.length || ids.includes(next.ws ?? "")) return next
      // A page stays where it is and gets a project that is there. A goal of a project that is gone is gone too.
      return { ...next, ws: ids[0]!, room: goalIn(next.room) === null ? next.room : homeRoom() }
    })
  }

  /**
   * The window has this much room, in rem, and this is what stands beside when there is very much of it. A room that nobody
   * arranged gets the panes that belong to the width. What was opened in it stays, and so does what is in front.
   */
  function fit(width: number, beside: Lead | null = null): void {
    rem = width
    lead = beside
    quietly(() =>
      store.set((state) => {
        const now = spaceOf(state)
        const first = firstOf(state, width)
        // Something that would come beside waits for the next time: nothing changes while somebody looks at it.
        if (now.made === undefined || now.made.startsWith(first.id)) return state
        const root = carry(now.root, first.make())
        const front = panes(root).find((pane) => pane.tabs.some((tab) => tab.uid === frontOf(now))) ?? firstPane(root, state.room)
        const after: Space = { ...now, root, made: first.id, full: null, active: front.id, trail: now.trail.filter((uid) => paneOfTab(root, uid)) }
        return { ...state, spaces: { ...state.spaces, [key(state)]: after } }
      }),
    )
  }

  /** The panes of `next`, with the tabs of `old` that are the same, so what is open in them stays as it is. */
  function carry(old: Node, next: Node): Node {
    const same = (a: Tab, b: Tab) => a.ws === b.ws && a.id === b.id
    const were = panes(old)
    const all = were.flatMap((pane) => pane.tabs)
    const inFront = were.flatMap((pane) => pane.active ?? [])
    const front = were.find((pane) => pane.tabs.some((tab) => tab.uid === pane.active && lately(tab.uid)))?.active
    let root = next
    for (const pane of panes(next)) {
      const tabs = pane.tabs.map((tab) => all.find((each) => same(each, tab)) ?? tab)
      const known = tabs.filter((tab) => inFront.includes(tab.uid))
      const active = (known.find((tab) => tab.uid === front) ?? known[0] ?? tabs[0])?.uid ?? null
      // A pane that begins with the same as one before is that one, so it is not drawn from nothing.
      const as = were.find((each) => each.tabs[0] && tabs[0] && each.tabs[0].uid === tabs[0].uid)
      root = changePane(root, pane.id, (each) => ({ ...each, ...(as ? { id: as.id } : {}), tabs, active }))
    }
    root = withOpen(old, root)
    // What is in front of you stays in front, also when it was only opened and does not belong to the room.
    const its = front ? paneOfTab(root, front) : null
    return its ? changePane(root, its.id, (each) => ({ ...each, active: front! })) : root
  }
  /** The tab that is in front of you now. */
  const lately = (uid: string) => frontOf(spaceOf(store.get())) === uid

  /** Room for one more tab: when there are far too many, the one that was not used for longest goes. */
  const thinned = (space: Space): Space => {
    const tabs = allTabs(space.root)
    if (tabs.length < TABS_MAX) return space
    const front = new Set(panes(space.root).map((pane) => pane.active))
    const spare = tabs.filter((tab) => !tab.pinned && !tab.name && !front.has(tab.uid))
    const old = spare.find((tab) => !space.trail.includes(tab.uid)) ?? spare[0]
    if (!old) return space
    return { ...space, root: changePane(space.root, paneOfTab(space.root, old.uid)!.id, (pane) => removeTab(pane, old.uid)) }
  }

  /** The pane something goes to when it is opened from another. */
  function paneFor(space: Space, id: string, from: Pane): Pane {
    const all = panes(space.root)
    const latest = [...space.trail].reverse().map((uid) => paneOfTab(space.root, uid)?.id)
    for (const role of rolesOf(typeOf(id))) {
      if (from.role === role) return from
      const fit = all.filter((pane) => pane.role === role)
      if (fit.length) return latest.map((each) => fit.find((pane) => pane.id === each)).find((pane) => pane) ?? fit[0]!
    }
    return from
  }

  /** Opens something and shows it, in the room that it belongs to. What is open already comes to the front. */
  function open(called: string, options: OpenOptions = {}): void {
    const id = nowCalled(called)
    const now = store.get()
    const ws = options.ws === undefined ? now.ws : options.ws
    const there = options.beside || options.near || options.here ? null : roomOf(id, now.room)
    const known = (tab: Tab) => tab.id === id && tab.ws === (typeOf(id)?.whole ? null : ws)
    // From a view, what stands beside it already is near enough.
    if (there === null || (options.from && allTabs(space().root).some(known))) return openHere(id, options)
    const to = goalIn(there) === null && there !== "" ? now.ws : ws
    if (key(now) === key({ ws: to, room: there })) return openHere(id, options)
    const run = () => go(there, to)
    if (options.replace) quietly(run)
    else run()
    openHere(id, { ...options, from: null, replace: true })
  }

  function openHere(id: string, options: OpenOptions): void {
    const run = () =>
      change(
        (now, state) => {
          const type = typeOf(id)
          const space = allTabs(now.root).some((tab) => tab.id === id) ? now : thinned(now)
          const ws = type?.whole ? null : options.ws === undefined ? state.ws : options.ws
          const from = findPane(space.root, options.from ?? null) ?? findPane(space.root, space.active) ?? panes(space.root)[0]!
          const known = allTabs(space.root).find((tab) => tab.ws === ws && tab.id === id)
          if (known) {
            const pane = paneOfTab(space.root, known.uid)!
            // Beside what you came from: out of the pane it shares with it.
            const moved = options.beside && pane.id === from.id ? moveTab(space.root, known.uid, { pane: from.id, side: "right" }) : space.root
            const root = depth(moved) > DEEP ? space.root : moved
            const shown = root === space.root ? space : arranged({ ...space, root, past: [...space.past, space.root].slice(-PAST_MAX) })
            return front(shown, paneOfTab(root, known.uid)!.id, known.uid)
          }
          const pane = newPane(rolesOf(type)[0]!, [newTab(ws, id)])
          const besides = options.beside || (options.near && !panes(space.root).some(({ role }) => rolesOf(type).includes(role)))
          const split = besides ? putBeside(space.root, from.id, "right", pane) : null
          if (split && depth(split) <= DEEP) {
            return goTo(arranged({ ...space, root: split, past: [...space.past, space.root].slice(-PAST_MAX) }), pane.id)
          }
          const into = (pane: Pane, tab: Tab): Space => {
            const next = { ...tab, id, ws }
            delete next.name
            delete next.title
            return goTo({ ...space, root: changePane(space.root, pane.id, (each) => ({ ...each, tabs: each.tabs.map((old) => (old === tab ? next : old)), active: tab.uid })) }, pane.id)
          }
          // The page of a new tab gives its place to what was picked on it.
          const blank = activeTab(from)
          if (blank?.id === "new") return into(from, blank)
          if (type?.moves) {
            const same = (tab: Tab) => tab.ws === ws && splitTab(tab.id).kind === splitTab(id).kind
            const pane = from.tabs.some(same) ? from : panes(space.root).find((each) => each.tabs.some(same))
            if (pane) return into(pane, pane.tabs.find((tab) => tab.uid === pane.active && same(tab)) ?? pane.tabs.find(same)!)
          }
          const target = paneFor(space, id, from)
          const [tab] = pane.tabs as [Tab]
          const after = target.tabs.findIndex((each) => each.uid === target.active) + 1
          return goTo({ ...space, root: changePane(space.root, target.id, (pane) => insertTab(pane, tab, after || undefined)) }, target.id)
        },
        (state) => seen(state, typeOf(id)?.whole ? null : options.ws === undefined ? state.ws : options.ws, id),
      )
    if (options.replace) quietly(run)
    else run()
  }

  const select = (pane: string, uid: string) =>
    change(
      // Where one pane shows at a time, its strip has the tabs of all of them.
      (space) => front(space, paneOfTab(space.root, uid)?.id ?? pane, uid),
      (state) => {
        const tab = paneOfTab(spaceOf(state).root, uid)?.tabs.find((each) => each.uid === uid)
        return tab ? seen(state, tab.ws, tab.id) : state
      },
    )

  const focus = (pane: string) => change((space) => (findPane(space.root, pane) ? goTo(space, pane) : space))

  function closeTabs(uids: string[]): void {
    quietly(() =>
      change(
        (space) => {
          let root = space.root
          for (const uid of uids) {
            const pane = paneOfTab(root, uid)
            if (!pane) continue
            // The last tab takes its pane with it. The last pane stays, and offers what to open.
            const left = pane.tabs.length === 1 ? takePane(root, pane.id) : null
            root = left ?? changePane(root, pane.id, (each) => removeTab(each, uid))
          }
          if (root === space.root) return space
          return panes(root).length < panes(space.root).length ? { ...space, root, past: [...space.past, space.root].slice(-PAST_MAX) } : { ...space, root }
        },
      ),
    )
  }

  /** Closes tabs and remembers them. */
  const close = (...uids: string[]): void => closeAll(uids, false)
  function closeAll(uids: string[], whole: boolean): void {
    const at = Date.now()
    const { root } = space()
    const gone = uids.flatMap((uid): Closed[] => {
      const pane = paneOfTab(root, uid)
      const index = pane?.tabs.findIndex((tab) => tab.uid === uid) ?? -1
      const tab = pane?.tabs[index]
      if (!pane || !tab || tab.id === "new") return []
      const place = pane.tabs.every((each) => uids.includes(each.uid)) ? placeOf(root, pane.id) : null
      return [{ ...(place ? { beside: place } : {}), ...(whole ? { whole: true as const } : {}), ws: tab.ws, id: tab.id, ...(tab.name ? { name: tab.name } : {}), ...(tab.pinned ? { pinned: true } : {}), pane: pane.id, role: pane.role, index, space: key(store.get()), at }]
    })
    closeTabs(uids)
    if (gone.length) store.set((state) => ({ ...state, closed: [...[...gone].reverse(), ...state.closed].slice(0, CLOSED_MAX) }))
  }

  /** The pane beside this one, and on which side of it this one stands. */
  const placeOf = (root: Node, id: string): Closed["beside"] | null => {
    for (const [at, side] of [["left", "right"], ["up", "down"], ["right", "left"], ["down", "up"]] as const) {
      const pane = beside(root, id, at)
      const name = findPane(root, id)?.name
      if (pane) return { pane, side, ...(name ? { name } : {}) }
    }
    return null
  }

  /** Brings back a closed tab, where it was. A pane that went with it comes back as well, and one that was closed whole comes back whole. */
  function reopen(which = 0): boolean {
    const item = store.get().closed[which]
    if (!item) return false
    const { ws, room } = whereOf(item.space)
    go(room, ws ?? (room === "" ? null : store.get().ws))
    const items = item.whole ? store.get().closed.filter((each) => each.whole && each.at === item.at && each.pane === item.pane).sort((a, b) => a.index - b.index) : [item]
    store.set((state) => ({ ...state, closed: state.closed.filter((each) => !items.includes(each)) }))
    for (const each of items) bringBack(each)
    return true
  }

  function bringBack(item: Closed): void {
    change(
      (space) => {
        const open = allTabs(space.root).find((tab) => tab.ws === item.ws && tab.id === item.id)
        if (open) return front(space, paneOfTab(space.root, open.uid)!.id, open.uid)
        const all = panes(space.root)
        const tab = newTab(item.ws, item.id, { ...(item.name ? { name: item.name } : {}), ...(item.pinned ? { pinned: true } : {}) })
        const known = all.find((each) => each.id === item.pane)
        if (!known && item.beside && all.some((each) => each.id === item.beside!.pane)) {
          const root = putBeside(space.root, item.beside.pane, item.beside.side, { ...newPane(item.role, [tab]), id: item.pane, ...(item.beside.name ? { name: item.beside.name } : {}) })
          if (depth(root) <= DEEP) return goTo({ ...space, root, past: [...space.past, space.root].slice(-PAST_MAX) }, item.pane)
        }
        const pane = known ?? all.find((each) => each.role === item.role) ?? all[0]!
        return goTo({ ...space, root: changePane(space.root, pane.id, (each) => insertTab(each, tab, item.index)) }, pane.id)
      },
      (state) => seen(state, item.ws, item.id),
    )
  }

  const editTab = (uid: string, edit: (tab: Tab) => Tab) =>
    change((space) => {
      const pane = paneOfTab(space.root, uid)
      return pane ? { ...space, root: changePane(space.root, pane.id, (each) => ({ ...each, tabs: each.tabs.map((tab) => (tab.uid === uid ? edit(tab) : tab)) })) } : space
    })

  function pin(uid: string, on: boolean): void {
    change((space) => {
      const pane = paneOfTab(space.root, uid)
      const tab = pane?.tabs.find((each) => each.uid === uid)
      if (!pane || !tab || !!tab.pinned === on) return space
      const next: Tab = { ...tab, pinned: on }
      if (!on) delete next.pinned
      else delete next.group
      const line = pane.tabs.filter((each) => each.pinned && each !== tab).length
      return { ...space, root: changePane(space.root, pane.id, (each) => ({ ...insertTab(removeTab(each, uid), next, line), active: each.active })) }
    })
  }

  /** What was open and has no place among other panes stays, in the pane that takes its kind. */
  function withOpen(old: Node, root: Node): Node {
    let next = root
    for (const tab of allTabs(old)) {
      if (tab.id === "new" || allTabs(next).some((each) => each.ws === tab.ws && each.id === tab.id)) continue
      const { kind, arg } = splitTab(tab.id)
      // A list that a workbench always has is one click away. Only what somebody opened has to stay.
      const type = typeOf(tab.id)
      if (tab.pinned && !tab.name && (type?.goal || type?.page || (!arg && type?.project))) continue
      if (typeOf(tab.id)?.moves && allTabs(next).some((each) => each.ws === tab.ws && splitTab(each.id).kind === kind)) {
        // The conversation you were in, and not the start of another one.
        const place = panes(next).find((pane) => pane.tabs.some((each) => each.ws === tab.ws && splitTab(each.id).kind === kind))!
        next = changePane(next, place.id, (pane) => ({ ...pane, tabs: pane.tabs.map((each) => (each.ws === tab.ws && each.id === kind ? { ...each, id: tab.id } : each)) }))
        continue
      }
      const all = panes(next)
      const place = rolesOf(typeOf(tab.id)).map((role) => all.find((pane) => pane.role === role)).find((pane) => pane) ?? all[0]!
      next = changePane(next, place.id, (pane) => ({ ...insertTab(pane, tab), active: pane.active ?? tab.uid }))
    }
    return next
  }

  /** The panes after a layout. */
  const arrangeAs = (root: Node): void =>
    arrange(
      (old) => withOpen(old, root),
      (space) => ({ ...space, active: (panes(space.root).find((pane) => pane.role === "talk") ?? panes(space.root)[0]!).id, full: null, trail: [] }),
    )

  /** The panes as this room began. What was opened in it can be brought back one by one, and "Put back as it was" undoes it all. */
  function begin(): void {
    const { ws, room } = store.get()
    const first = fresh({ ws, room })
    const extra = allTabs(space().root).filter((tab) => tab.id !== "new" && !allTabs(first.root).some((each) => each.ws === tab.ws && each.id === tab.id))
    quietly(() => {
      closeAll(extra.map((tab) => tab.uid), false)
      arrange(
        () => first.root,
        (space) => ({ ...first, past: space.past }),
      )
    })
  }

  return {
    store,
    space,
    activePane,
    go,
    enter,
    know,
    fit,
    begin,
    open,
    select,
    focus,
    close,
    reopen,
    pin,
    how: () => how,
    /** Writes what waits to be written. */
    flush: keep.now,
    quietly,

    /** The person's own name for a pane. Empty takes it away. */
    namePane: (id: string, name: string) =>
      change((each) => ({ ...each, root: changePane(each.root, id, ({ name: _old, ...pane }) => (name.trim() ? { ...pane, name: name.trim().slice(0, 60) } : pane)) })),

    /** Puts a tab into a group of its pane, or into a new one. Null takes it out. Returns the group. */
    group(uid: string, group: string | null | "new"): string | null {
      const id = group === "new" ? newId("g") : group
      const pane = paneOfTab(space().root, uid)
      if (pane) change((each) => ({ ...each, root: changePane(each.root, pane.id, (one) => groupTab(one, uid, id)) }))
      return id
    },
    nameGroup: (pane: string, id: string, name: string) => change((each) => ({ ...each, root: changePane(each.root, pane, (one) => editGroup(one, id, (group) => ({ ...group, name: name.trim().slice(0, 60) || group.name }))) })),
    /** Folds a group to its name, or opens it again. */
    fold: (pane: string, id: string) =>
      change((each) => ({ ...each, root: changePane(each.root, pane, (one) => editGroup(one, id, ({ folded, ...group }) => (folded ? group : { ...group, folded: true }))) })),

    rename: (uid: string, name: string) =>
      editTab(uid, ({ name: _old, ...tab }) => (name.trim() ? { ...tab, name: name.trim().slice(0, 60) } : tab)),

    /** What the view of a tab is called. It is not of the person, so it goes when the tab shows something else. */
    titled: (uid: string, title: string) => quietly(() => editTab(uid, (tab) => (tab.title === title ? tab : { ...tab, title: title.slice(0, 200) }))),

    /** The tab goes on to show something else, as a chat does with its next conversation. */
    turn: (uid: string, id: string) =>
      quietly(() =>
        editTab(uid, (tab) => {
          if (tab.id === id) return tab
          const { title: _of, ...rest } = tab
          return { ...rest, id }
        }),
      ),

    move: (uid: string, drop: Drop) =>
      arrange(
        (root) => moveTab(root, uid, drop),
        (space) => {
          const pane = paneOfTab(space.root, uid)
          return pane ? front(space, pane.id, uid) : space
        },
      ),

    /** One place to the left or right among its neighbours. */
    shift(uid: string, by: -1 | 1): void {
      const pane = paneOfTab(space().root, uid)
      const at = pane?.tabs.findIndex((tab) => tab.uid === uid) ?? -1
      if (pane && at + by >= 0 && at + by < pane.tabs.length) change((each) => ({ ...each, root: moveTab(each.root, uid, { pane: pane.id, at: by < 0 ? at - 1 : at + 2 }) }))
    },

    /** The tab to the pane at that side. Without one there: to a new one. */
    push(uid: string, side: Side): void {
      const pane = paneOfTab(space().root, uid)
      if (!pane) return
      const next = beside(space().root, pane.id, side)
      this.move(uid, next ? { pane: next } : { pane: pane.id, side })
    },

    /** A tab that offers what to open. */
    newTab: (pane: string) =>
      quietly(() =>
        change((each) => {
          const tab = newTab(store.get().ws, "new")
          return goTo({ ...each, root: changePane(each.root, pane, (one) => insertTab(one, tab)) }, pane)
        }),
      ),

    /** A new pane at one side. It offers what to open. False when panes lie too far inside each other for one more. */
    split(side: Side, from = activePane().id): boolean {
      const role = findPane(space().root, from)?.role ?? "talk"
      const pane = newPane(role, [newTab(store.get().ws, "new")])
      arrange(
        (root) => putBeside(root, from, side, pane),
        (each) => goTo(each, pane.id),
      )
      return !!findPane(space().root, pane.id)
    },

    closePane(id: string): void {
      const pane = findPane(space().root, id)
      if (pane?.tabs.length) closeAll(pane.tabs.map((tab) => tab.uid), true)
      else arrange((root) => takePane(root, id) ?? root)
    },

    /** Goes to the pane at that side. False when there is none. */
    step(side: Side): boolean {
      const next = beside(space().root, space().active, side)
      if (next) focus(next)
      return !!next
    },

    /** The next or the last tab of the active pane, round and round. */
    turnTab(by: -1 | 1): void {
      const pane = activePane()
      const at = pane.tabs.findIndex((tab) => tab.uid === pane.active)
      const next = pane.tabs[(at + by + pane.tabs.length) % pane.tabs.length]
      if (next) select(pane.id, next.uid)
    },

    before,

    /** Goes to the tab that was in front of you before this one, or to the last one in another pane. */
    back(elsewhere = false): boolean {
      const last = before(elsewhere)
      if (!last) return false
      change((each) => ({ ...front(each, paneOfTab(each.root, last.uid)!.id, last.uid), trail: each.trail.filter((uid) => uid !== last.uid) }))
      return true
    },

    /** Moves the line after part `at` of a split. `least` is the smallest share a part may get. */
    drag: (split: string, at: number, by: number, least?: number) => change((each) => arranged({ ...each, root: moveLine(each.root, split, at, by, least) })),
    /** The arrangement before a line was dragged, once the drag is over. */
    dragged: (before: Node) => change((each) => (each.root === before ? each : { ...each, past: [...each.past, before].slice(-PAST_MAX) })),

    /** The line back to where it was, when the drag is given up. */
    undrag: (before: Node) => change((each) => ({ ...each, root: before })),

    grow(side: Side, by = 0.05): void {
      const line = lineOf(space().root, space().active, side)
      if (line) arrange((root) => moveLine(root, line.split, line.at, by * line.sign))
    },

    even: () => arrange(evenOut),

    full: (id: string | null) => change((each) => (id && findPane(each.root, id) ? { ...goTo(each, id), full: id } : { ...each, full: null })),

    apply: (layout: Layout) => arrangeAs(layout.make({ ...around(store.get().ws), goal: goalIn(store.get().room) })),
    /** The goal that was opened last. An arrangement is about one, also when it is asked for from a page. */
    lastGoal: (): { ws: Id | null; goal: string } | null => {
      const { recent } = store.get()
      const tab = recent.find((each) => typeOf(each.id)?.goal && splitTab(each.id).arg)
      return tab ? { ws: tab.ws, goal: splitTab(tab.id).arg } : null
    },
    applyKept: (kept: Kept) => arrangeAs(renewed(fillLayout(kept, store.get().ws))),

    /** The arrangement before the last change of it. What you opened since then stays open; what only a layout put there goes. */
    putBack(): boolean {
      if (!space().past.length) return false
      change((each, state) => {
        let root = each.past[each.past.length - 1]!
        for (const tab of allTabs(each.root)) {
          if (tab.id === "new" || allTabs(root).some((old) => old.uid === tab.uid || (old.ws === tab.ws && old.id === tab.id))) continue
          if (!state.recent.some((one) => one.ws === tab.ws && one.id === tab.id)) continue
          const all = panes(root)
          const place = rolesOf(typeOf(tab.id)).map((role) => all.find((pane) => pane.role === role)).find((pane) => pane) ?? all[0]!
          root = changePane(root, place.id, (pane) => ({ ...insertTab(pane, tab), active: pane.active ?? tab.uid }))
        }
        return { ...each, root, past: each.past.slice(0, -1) }
      })
      return true
    },

    /** Leaves out tabs of a kind this version does not know. Runs once the tab types are registered. */
    settle(): void {
      store.set((state) => {
        const spaces = Object.fromEntries(
          Object.entries(state.spaces).map(([ws, each]) => {
            let { root } = each
            root = renewed(root)
            for (const tab of allTabs(root)) if (!typeOf(tab.id)) root = changePane(root, paneOfTab(root, tab.uid)!.id, (pane) => removeTab(pane, tab.uid))
            return [ws, root === each.root ? each : { ...each, root, past: each.past.map(renewed) }]
          }),
        )
        const called = <T extends { id: string }>(all: T[]): T[] => all.map((each) => ({ ...each, id: nowCalled(each.id) }))
        return { ...state, spaces, closed: called(state.closed), recent: called(state.recent) }
      })
    },

    /** Everything away, also what still waits to be written: another person uses this factory now, or nobody. */
    clear(): void {
      blank.clear()
      store.set(EMPTY)
      sure = EMPTY
      keep.drop()
    },
  }
}
