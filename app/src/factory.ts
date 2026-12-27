// One factory: its calls, what it told us, its live stream, its panes and drafts, and the rights of the person there.
// The app holds as many as it is connected to. Nothing here is shared between two of them, so two factories whose
// workstreams, tasks and chats have the same ids never mix. A screen gets its own through `useFactory`.

import type { Attention, Id, Live, Me, Resolve, Role, Workstream } from "@protocol"
import { createApi, type Failure, type Fetcher, type MessageQuery, type Result } from "./api"
import { createBench } from "./bench/bench"
import type { Held } from "./check"
import type { Around } from "./bench/layouts"
import { byRecent } from "./derive"
import { backoff, startLive } from "./live"
import { createMemory } from "./memory"
import { onElsewhere, readPref, shelf as shelfOf, writePref } from "./prefs"
import {
  addSession,
  applyLive,
  changedBy,
  dataOf,
  dropMessages,
  emptyData,
  forgetLoads,
  initialState,
  mergeAttention,
  mergeDecisions,
  mergeMessages,
  olderKey,
  putChat,
  putProposal,
  setAgents,
  setChat,
  setConnection,
  setLoad,
  setMe,
  setOlder,
  setOpenAttention,
  setSessions,
  setTasks,
  setWorkstreams,
  type AppState,
} from "./state"
import { createStore } from "./store"

/** The factory that these pages come from. In a browser it is the only one: a page may only talk to where it came from. */
export const HERE = "here"

export type Login = {
  token: string | null
  /**
   * A token from the address this device was opened with, while it already holds one. It is checked
   * with the service first and replaces the held one only when it works.
   */
  offered: string | null
  /** The offered token works and belongs to somebody else than what is on this device. The person says what to do. */
  asking: { token: string; me: Me } | null
  /** Why the sign-in is showing again, if it is. */
  note: string
}

export type Seat = {
  id: string
  /** What the person calls it. */
  name: string
  /** Where it runs, in words. Two factories with the same name are told apart by it. */
  where: string
  /** How a call gets there. The browser version uses fetch; the desktop app hands calls to its native layer. */
  door: Fetcher
  /** The token this device was opened with. */
  login?: Partial<Login>
}

export type Factory = ReturnType<typeof createFactory>

const WEEK = 7 * 24 * 60 * 60 * 1000
/** The person left while something was on its way. Nobody is there to read this. */
const LEFT: Failure = { ok: false, status: 0, error: "You signed out before this was done." }
const GONE = "This token is not valid any more. Paste a new one."
const OLD_LINK = "That sign-in link does not work any more. Ask for a new one, or paste a token."
/** Reasons that an owner can end. All others end by themselves, or not from here. */
const LIFTS: Record<string, string> = { person: "a person paused it", integrity: "something in its record does not fit", restored: "it was put back from a copy" }
export const liftable = (ws: Held | undefined): string[] => (ws?.holds ?? []).filter((hold) => Object.hasOwn(LIFTS, hold))
/** Why it stands still, as an owner has to see it before it goes on. */
export const whyHeld = (ws: Held | undefined): string => liftable(ws).map((hold) => LIFTS[hold]).join(", and ")
export const RANK: Record<Role, number> = { viewer: 0, member: 1, owner: 2 }

// The token of the factory these pages come from keeps the name it has had from the start, so nobody is signed out.
const tokenName = (id: string) => (id === HERE ? "token" : `token/${encodeURIComponent(id)}`)
export const heldToken = (id: string) => readPref(tokenName(id))
/** Whose drafts and panes are on this device: the id of the person who signed in here last and did not sign out. */
export const heldPerson = (id: string): string | null => {
  const person = shelfOf(id).entry("person", "id", true)
  return typeof person === "string" ? person : null
}

/** Live events are put into the store together, at most this often. Ten agents at work send many in one frame. */
const TOGETHER_MS = 12

export function createFactory(seat: Seat) {
  const { id, door } = seat
  const shelf = shelfOf(id)
  // Another person signed in while this window was away, or another factory began there: what it kept for itself is not theirs.
  if (shelf.entry("person", "id") !== heldPerson(id) || shelf.entry("factory", "key") !== shelf.entry("factory", "key", true)) shelf.clear(false)
  const app = createStore<AppState>(initialState)
  const login = createStore<Login>({ token: heldToken(id), offered: null, asking: null, note: "", ...seat.login })
  /** Whether the device really kept the token. Where it cannot keep anything, nothing can be read from it either. */
  let keeps = heldToken(id) === login.get().token
  /** Whose things this window holds. */
  let whose = heldPerson(id)
  const seatStore = createStore({ name: seat.name, where: seat.where })
  const memory = createMemory(shelf)
  /** The last answer to each question that one view asked on its own. See `useFetched`. */
  const cache = new Map<string, unknown>()

  const around = (ws: Id | null): Around => {
    const data = dataOf(app.get(), ws) ?? emptyData
    const recent = [...data.tasks].sort(byRecent)
    return {
      ws,
      // Who works is asked for where it is needed: the record of before names colleagues that nobody has. See team/following.ts.
      working: [],
      change: (recent.findLast((task) => task.status === "in_review") ?? recent.find((task) => task.status === "done"))?.id ?? null,
      task: recent.find((task) => task.status !== "todo")?.id ?? null,
    }
  }
  const bench = createBench(shelf, around)
  const leftOut = (count: number) => app.set((state) => ({ ...state, left: state.left + count }))
  const plain = createApi(() => login.get().token, door, leftOut)
  /** Some of these calls need a yes first. Then the window for it opens, and this resolves with what came of it. */
  const afterYes = async <T>(first: Result<T>, read: Parameters<typeof import("./native/asked").afterYes<T>>[2]): Promise<Result<T>> =>
    first.ok || !first.ask ? first : (await import("./native/asked")).afterYes(factory, first, read)
  const api = {
    ...plain,
    newToken: async (body: Parameters<typeof plain.newToken>[0]) =>
      afterYes(await plain.newToken(body), async ({ id, token }) => {
        const all = await plain.tokens()
        const info = all.ok ? all.data.find((each) => each.id === id) : undefined
        return typeof token === "string" && info ? { token, info } : null
      }),
    revokeToken: async (id: Id) => afterYes(await plain.revokeToken(id), () => ({ ok: true as const })),
    pairStart: async () =>
      afterYes(await plain.pairStart(), ({ code, invite }) => {
        const ends = invite && typeof invite === "object" && "ends" in invite ? Number(invite.ends) : NaN
        return typeof code === "string" && ends ? { code, expires: ends } : null
      }),
  }

  /**
   * Which sign-in this is. An answer that comes back after the person signed out, or after another one signed in, is
   * not for whoever is there now: it is dropped, and so is its refusal.
   */
  let turn = 0
  const sameTurn = () => {
    const mine = turn
    return () => turn === mine
  }

  function setToken(token: string | null, note = ""): void {
    writePref(tokenName(id), token)
    keeps = heldToken(id) === token
    if (token !== login.get().token) {
      turn += 1
      cache.clear()
    }
    login.set({ token, offered: null, asking: null, note })
  }

  /** Throws away what was made here: another person uses this device now, or nobody does. `device` is false when another window did that already. */
  function forget(device = true): void {
    bench.clear()
    memory.clear()
    cache.clear()
    shelf.clear(device)
    whose = null
  }

  /** What was typed and arranged belongs to one person. For another one the app begins afresh. */
  function meet(me: Me): void {
    const known = heldPerson(id)
    if (known !== null && known !== me.user.id) forget()
    else if (whose !== null && whose !== me.user.id) forget(false)
    whose = me.user.id
    if (shelf.entry("person", "id") !== whose || known !== whose) shelf.put("person", "id", whose)
  }

  /** The key that a factory is known by. Null: it does not say one. */
  async function keyWith(token: string | null): Promise<string | null> {
    const about = await createApi(() => token, door).about()
    return about.ok ? about.data.key : null
  }

  /**
   * Another factory can answer at the same address: in the desktop app it does so when the first one was put away and a new one began.
   * What was chosen and typed belongs to the one before, and the person can have the same id in both, so only the key tells.
   */
  function begin(key: string | null): void {
    const known = shelf.entry("factory", "key", true)
    if (key !== null && known !== null && known !== key) forget()
  }

  /** Another window of the app signed in or out, or typed something. This one follows. */
  const hear = (name: string | null): void => {
    memory.heard(name)
    if (!keeps || (name !== null && name !== tokenName(id))) return
    const kept = heldToken(id)
    if (kept === login.get().token) return
    stop()
    if (kept === null) {
      // The person signed out there, and nothing of theirs stays here either. Or the service ended it: then the words wait.
      const left = heldPerson(id) === null
      if (left) forget(false)
      const { offered } = login.get()
      login.set(offered && !left ? { token: null, offered, asking: null, note: "" } : { token: null, offered: null, asking: null, note: left ? "" : GONE })
    } else login.set({ token: kept, offered: null, asking: null, note: "" })
  }
  onElsewhere(hear)

  // ── Loading ──────────────────────────────────────────────────────────────────

  // Every load can be run again: after the stream lost events, and when it failed.
  const loaders = new Map<string, () => Promise<void>>()
  const failed = new Set<string>()
  /** The questions that are on their way. `newer` are the rows that a live event changed since; `again` asks once more after it. */
  const asked = new Map<string, { newer: Set<Id>; again: boolean }>()

  // What is on screen right now, by load key, with how many views show it.
  const shown = new Map<string, number>()
  /** The app itself always needs these two. */
  const ALWAYS = new Set(["me", "workstreams"])

  /** Says that a view shows what these loads hold. Returns the function that says it no longer does. */
  function show(...keys: string[]): () => void {
    for (const key of keys) shown.set(key, (shown.get(key) ?? 0) + 1)
    return () => {
      for (const key of keys) {
        const left = (shown.get(key) ?? 1) - 1
        if (left > 0) shown.set(key, left)
        else shown.delete(key)
      }
    }
  }

  /**
   * The stream lost events, so what the store holds may be out of date. What is on screen is asked
   * for again at once. Everything else is only marked as not loaded, and is asked for when it is
   * opened: a long session has opened far more than it shows.
   */
  function reloadShown(): void {
    const stale: string[] = []
    failed.clear()
    for (const [key, again] of [...loaders]) {
      if (ALWAYS.has(key) || shown.has(key)) void again()
      else {
        loaders.delete(key)
        stale.push(key)
      }
    }
    app.set((state) => forgetLoads(state, stale))
  }

  /** Asks again for what failed. What is on its way already is not asked for twice. */
  function mend(): void {
    clearTimeout(mending)
    mending = undefined
    for (const key of [...failed]) {
      failed.delete(key)
      void loaders.get(key)?.()
    }
  }
  let mending: ReturnType<typeof setTimeout> | undefined
  let mends = 0
  /** While the stream stands, nothing else would say that it is worth asking again. */
  const mendLater = () => {
    if (app.get().connection.status === "open") mending ??= setTimeout(mend, backoff(Math.min(6, ++mends + 3)))
  }

  /** What the person can press when nothing came: the connection is tried at once, and everything on screen is asked for. */
  function tryAgain(): void {
    stopLive?.now()
    reloadShown()
  }

  async function load<T>(key: string, fetch: () => Promise<Result<T>>, apply: (state: AppState, data: T, newer: ReadonlySet<Id>) => AppState, again = false): Promise<void> {
    const known = app.get().loads[key]
    const running = asked.get(key)
    if (running) return void (running.again ||= again)
    if (known === "ready" && !again) return
    loaders.set(key, () => load(key, fetch, apply, true))
    // A refresh keeps showing what is there; only a first load shows skeleton rows.
    if (known === undefined) app.set((state) => setLoad(state, key, "loading"))
    const current = sameTurn()
    const question = { newer: new Set<Id>(), again: false }
    asked.set(key, question)
    const result = await fetch()
    if (!current()) return
    // What waits to be put into the store came before this answer.
    settle()
    asked.delete(key)
    if (result.ok) {
      failed.delete(key)
      mends = 0
      app.set((state) => setLoad(apply(state, result.data, question.newer), key, "ready"))
      if (ALWAYS.has(key)) land()
    } else if (result.status === 401) return signOut(GONE)
    else {
      failed.add(key)
      if (known !== "ready") app.set((state) => setLoad(state, key, { error: result.error }))
      if (result.status === 0 || result.status >= 500) mendLater()
    }
    if (question.again) await loaders.get(key)?.()
  }

  /** Runs a failed load again. */
  function retry(key: string, run: () => void): void {
    app.set((state) => {
      const { [key]: _gone, ...loads } = state.loads
      return { ...state, loads }
    })
    failed.delete(key)
    run()
  }

  const loadWorkstreams = () => load("workstreams", api.workstreams, setWorkstreams)
  const loadTasks = (ws: Id) => load(`tasks:${ws}`, () => api.tasks(ws), (state, data, newer) => setTasks(state, ws, data, newer))
  const loadAgents = (ws: Id) => load(`agents:${ws}`, () => api.agents(ws), (state, data, newer) => setAgents(state, ws, data, newer))
  const loadAttention = (ws: Id) =>
    load(`attention:${ws}`, () => api.attention(ws, true), (state, data, newer) => setOpenAttention(state, ws, data, newer))
  const loadDecisions = (ws: Id) =>
    load(`decisions:${ws}`, () => api.decisions(ws, Date.now() - WEEK), (state, data, newer) => mergeDecisions(state, ws, data, newer))
  const loadSessions = (ws: Id) =>
    load(`sessions:${ws}`, () => api.chatSessions(ws), (state, data) => setSessions(state, ws, data))
  const loadChat = (session: Id) =>
    load(`chat:${session}`, () => api.chatMessages(session), (state, data, newer) => setChat(state, session, data, newer))
  const loadMessages = (ws: Id, key: string, query: MessageQuery) =>
    load(`messages:${ws}:${key}`, () => api.messages(ws, query), (state, page, newer) => {
      const older = olderKey(ws, key)
      const merged = mergeMessages(state, ws, key, page.items, newer)
      // A refresh after a lost connection must not forget that the start was already reached.
      return merged.older[older] === undefined ? setOlder(merged, older, page.more ? "more" : "end") : merged
    })

  /**
   * Fetches the page before the oldest message a view holds. Does nothing while one is on
   * its way. After a failure only an explicit `again` tries once more, so scrolling does not.
   */
  async function loadOlderMessages(ws: Id, key: string, query: MessageQuery, again = false): Promise<void> {
    const older = olderKey(ws, key)
    const known = app.get().older[older]
    const oldest = dataOf(app.get(), ws)?.messages[key]?.[0]
    if (!oldest || known === undefined || known === "loading" || known === "end") return
    if (typeof known === "object" && !again) return
    app.set((state) => setOlder(state, older, "loading"))
    const current = sameTurn()
    const result = await api.messages(ws, { ...query, before: oldest.id })
    if (!current()) return
    if (result.ok) app.set((state) => setOlder(mergeMessages(state, ws, key, result.data.items), older, result.data.more ? "more" : "end"))
    else if (result.status === 401) signOut(GONE)
    else app.set((state) => setOlder(state, older, { error: result.error }))
  }

  /** Lets go of the earlier messages of a view, unless another pane is reading in it. */
  function dropOlder(ws: Id, key: string, keep: number): void {
    if ((shown.get(`messages:${ws}:${key}`) ?? 0) > 1 || app.get().older[olderKey(ws, key)] === "loading") return
    app.set((state) => dropMessages(state, ws, key, keep))
  }

  /** What the shell needs to show one workstream. Returns the function to call when it no longer shows it. */
  function loadWorkstream(ws: Id): () => void {
    void loadTasks(ws)
    void loadAgents(ws)
    void loadAttention(ws)
    void loadSessions(ws)
    return show(`tasks:${ws}`, `agents:${ws}`, `attention:${ws}`, `sessions:${ws}`)
  }

  /** The Inbox shows every workstream. Returns the function to call when it closes. */
  function loadInbox(workstreams: readonly Workstream[]): () => void {
    for (const { id } of workstreams) {
      void loadAttention(id)
      void loadDecisions(id)
      void loadAgents(id)
    }
    return show(...workstreams.flatMap(({ id }) => [`attention:${id}`, `decisions:${id}`, `agents:${id}`]))
  }

  /** Everything that can be found by its name: the lists of every workstream. Returns the function to call when nobody searches any more. */
  function loadNames(): () => void {
    const { workstreams } = app.get()
    for (const { id: ws } of workstreams) {
      void loadTasks(ws)
      void loadAgents(ws)
      void loadSessions(ws)
      void loadAttention(ws)
    }
    return show(...workstreams.flatMap(({ id: ws }) => [`tasks:${ws}`, `agents:${ws}`, `sessions:${ws}`, `attention:${ws}`]))
  }

  // ── Signing in and the live stream ───────────────────────────────────────────

  let stopLive: ReturnType<typeof startLive> | null = null

  /** Checks a token with the service. Stores it and starts the factory when it is good. */
  async function signIn(token: string): Promise<Failure | null> {
    const result = await createApi(() => token, door).me()
    if (!result.ok) return result
    begin(await keyWith(token))
    meet(result.data)
    setToken(token)
    return null
  }

  /**
   * Checks the token of a link. For the person whose things are on this device it takes the place of the one in use. For
   * another one the person is asked first: a link must not make somebody else of them, or cost them what they typed.
   */
  async function weigh(): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const { offered } = login.get()
      if (!offered) return
      const checked = await createApi(() => offered, door).me()
      const key = checked.ok ? await keyWith(offered) : null
      // Whoever signed in or out meanwhile took the offered one away. That the service refused the one in use did not.
      const { offered: still, token } = login.get()
      if (still !== offered) return
      if (checked.ok) {
        begin(key)
        const known = heldPerson(id)
        if (known !== null && known !== checked.data.user.id) return login.set((state) => ({ ...state, offered: null, asking: { token: offered, me: checked.data } }))
        meet(checked.data)
        return setToken(offered)
      }
      // Nobody is signed in and the service cannot be asked: the link may still be a good one.
      if (!token && (checked.status === 0 || checked.status >= 500)) {
        app.set((state) => setConnection(state, "down", Date.now()))
        await new Promise((resolve) => setTimeout(resolve, backoff(attempt)))
        continue
      }
      return login.set((state) => ({ ...state, offered: null, note: token ? state.note : OLD_LINK }))
    }
  }

  /** A sign-in link that was opened in a window that already runs. Whoever is signed in stays. */
  function offer(token: string): void {
    if (login.get().token) return
    if (heldPerson(id) === null) setToken(token)
    else login.set({ token: null, offered: token, asking: null, note: "" })
  }

  /** The answer to "Sign in as somebody else?". Yes begins afresh with the other person, no keeps everything as it is. */
  function settleOffer(yes: boolean): void {
    const { asking } = login.get()
    if (!asking) return
    if (!yes) return login.set((state) => ({ ...state, asking: null }))
    stop()
    meet(asking.me)
    setToken(asking.token)
  }

  function stop(): void {
    turn += 1
    stopLive?.()
    stopLive = null
    clearTimeout(timer)
    timer = undefined
    clearTimeout(mending)
    mending = undefined
    mends = 0
    waiting = []
    asked.clear()
    failed.clear()
    made.clear()
    loaders.clear()
    shown.clear()
    cache.clear()
    app.set(initialState)
  }

  /**
   * Signs this device out. With a note it was the service that ended it: then what was typed stays for the same person,
   * who can paste a new token. Without one the person did it, and nothing of theirs stays on the device.
   * A token that came with the address and is still being looked at is not the one that was refused, so it stays.
   */
  function signOut(note = ""): void {
    const { offered } = login.get()
    stop()
    if (!note) forget()
    setToken(null, note)
    if (note && offered) login.set((state) => ({ ...state, offered, note: "" }))
  }

  let waiting: Live[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  function settle(): void {
    clearTimeout(timer)
    timer = undefined
    const events = waiting
    waiting = []
    if (!events.length) return
    if (asked.size)
      for (const event of events)
        for (const { key, ids } of changedBy(event)) for (const [question, { newer }] of asked) if (question === key || question.startsWith(`${key}:`)) for (const each of ids) newer.add(each)
    let broken = false
    app.set((state) =>
      events.reduce((before, event) => {
        try {
          return applyLive(before, event)
        } catch (error) {
          // One event that cannot be used costs none of the others. What it was about is asked for again.
          console.error("A live event could not be used.", error)
          broken = true
          return before
        }
      }, state),
    )
    if (broken) reloadShown()
  }

  /** Shows a workstream when none is chosen, or one that is not here: at the first start, and after another person's panes were put away. */
  function land(): void {
    const { workstreams, loads } = app.get()
    if (loads.workstreams !== "ready") return
    bench.know(workstreams.map((each) => each.id))
    if (workstreams.length && !workstreams.some((each) => each.id === bench.store.get().ws)) bench.quietly(() => bench.enter(workstreams[0]!.id))
  }

  /** Starts everything for the stored token. Safe to call again. */
  async function boot(): Promise<void> {
    if (stopLive || weighing) return
    weighing = true
    await weigh().finally(() => (weighing = false))
    if (stopLive || !login.get().token) return
    stopLive = startLive({
      getToken: () => login.get().token,
      onEvent: (event) => {
        waiting.push(event)
        timer ??= setTimeout(settle, TOGETHER_MS)
      },
      onStatus: (status) => {
        if (status === "down") door.lost?.()
        app.set((state) => setConnection(state, status, Date.now()))
        // The service is there again: what could not be loaded meanwhile is asked for, whether or not events were missed.
        if (status === "open") mend()
      },
      onUnauthorized: () => signOut(GONE),
      onRefused: (why) => app.set((state) => setConnection(state, "down", Date.now(), why)),
      onLeft: leftOut,
      onMissed: () => {
        settle()
        reloadShown()
      },
      fetcher: door,
    })
    const current = sameTurn()
    let noted = false
    const me = async () => {
      const result = await api.me()
      if (result.ok && current()) {
        meet(result.data)
        // It knew the sign-in, so it is the one whose things are here. Its key is noted once, for the day another one answers.
        if (!noted && shelf.entry("factory", "key") === null) void keyWith(login.get().token).then((key) => key !== null && current() && shelf.put("factory", "key", key))
        noted = true
      }
      return result
    }
    void load("me", me, setMe)
    await loadWorkstreams()
  }
  let weighing = false

  // ── Chat ─────────────────────────────────────────────────────────────────────

  /**
   * Sends a message to the Orchestrator. Without a session it starts one first, and keeps it when the message
   * does not arrive: the next try goes to the same one and does not leave an empty conversation behind each time.
   * Returns the session on success so the caller can show it.
   */
  const made = new Map<Id, Id>()
  async function sendChat(ws: Id, session: Id | null, text: string): Promise<Result<Id>> {
    const current = sameTurn()
    let target = session ?? made.get(ws) ?? null
    if (!target) {
      const created = await api.newChatSession(ws)
      if (!created.ok || !current()) return created.ok ? LEFT : created
      target = created.data.id
      made.set(ws, target)
      app.set((state) => setLoad(setChat(addSession(state, created.data), created.data.id, []), `chat:${created.data.id}`, "ready"))
    }
    const sent = await api.sendChat(target, text)
    if (!sent.ok && sent.status === 404) made.delete(ws)
    if (!sent.ok || !current()) return sent.ok ? LEFT : sent
    const id = target
    if (made.get(ws) === id) made.delete(ws)
    app.set((state) => putChat(putChat(state, id, sent.data.user), id, sent.data.reply))
    return { ok: true, data: id }
  }

  const stopChat = (session: Id) => api.stopChat(session)

  async function settleProposal(id: Id, choice: "confirm" | "dismiss"): Promise<Failure | null> {
    const current = sameTurn()
    const first = await (choice === "confirm" ? api.confirmProposal(id) : api.dismissProposal(id))
    // After a yes the proposal comes with the events, as it is then.
    const result = await afterYes<Parameters<typeof putProposal>[1] | "done">(first, () => "done")
    if (!result.ok) return result
    if (!current()) return null
    const { data } = result
    if (data !== "done") app.set((state) => putProposal(state, data))
    return null
  }

  // ── Pausing ──────────────────────────────────────────────────────────────────

  /** Pauses a workstream, or lets it go on. The service checks who may, and says why not. */
  async function setPaused(ws: Id, paused: boolean): Promise<Failure | null> {
    const held = app.get().workstreams.find((each) => each.id === ws) as Held | undefined
    const current = sameTurn()
    const first = paused ? await api.pause(ws) : await api.goOn(ws, liftable(held))
    const result = await afterYes<Workstream | "done">(first, () => "done")
    if (!current()) return null
    if (!result.ok) return result.status === 404 && result.code === undefined ? { ...result, error: "This factory cannot do that from here yet." } : result
    const { data } = result
    if (data !== "done") app.set((state) => ({ ...state, workstreams: state.workstreams.map((each) => (each.id === ws ? data : each)) }))
    return null
  }

  // ── Attention ────────────────────────────────────────────────────────────────

  const shiftWaiting = (state: AppState, ws: Id, by: number): AppState => ({
    ...state,
    workstreams: state.workstreams.map((w) => (w.id === ws ? { ...w, waiting: Math.max(0, w.waiting + by) } : w)),
  })

  /**
   * Answers an item that waits on a person. The answer shows at once; if the service
   * refuses it, the item comes back as it was and the failure is returned.
   */
  async function resolveAttention(item: Attention, body: Resolve): Promise<Failure | null> {
    const answer = body.answer ?? item.options.find((option) => option.id === body.option)?.label ?? ""
    const hopeful: Attention = { ...item, resolved: Date.now(), resolvedBy: app.get().me?.user.name ?? "", answer }
    app.set((state) => shiftWaiting(mergeAttention(state, item.workstream, [hopeful]), item.workstream, -1))
    const current = sameTurn()
    const result = await api.resolveAttention(item.id, body)
    if (!current()) return null
    if (result.ok) {
      app.set((state) => mergeAttention(state, item.workstream, [result.data]))
      return null
    }
    app.set((state) => {
      const current = dataOf(state, item.workstream)?.attention.find((a) => a.id === item.id)
      // Only undo our own guess: the service may have said something newer meanwhile.
      return current === hopeful ? shiftWaiting(mergeAttention(state, item.workstream, [item]), item.workstream, 1) : state
    })
    // It waits for a yes. Until then it is open, and after it the events say that it is not.
    const end = await afterYes<typeof item | "done">(result, () => "done")
    return end.ok ? null : end
  }

  const factory = {
    id,
    seat: seatStore,
    app,
    login,
    api,
    /** The one way to this factory. Whoever asks it for anything goes through here, because in the app this is what makes it prove itself. */
    door,
    /** For who is told by the factory that the sign-in no longer holds. */
    ended: (): void => signOut(GONE),
    bench,
    memory,
    cache,
    /** Whether the person may do what this role may. Before the factory said who it is, nobody may do anything. */
    may: (role: Role) => RANK[app.get().me?.user.role ?? "viewer"] >= RANK[role] && !!app.get().me,
    boot,
    signIn,
    signOut,
    stop,
    setToken,
    offer,
    settleOffer,
    show,
    retry,
    tryAgain,
    reloadShown,
    land,
    loadWorkstreams,
    loadTasks,
    loadAgents,
    loadAttention,
    loadDecisions,
    loadSessions,
    loadChat,
    loadMessages,
    loadOlderMessages,
    dropOlder,
    loadWorkstream,
    loadInbox,
    loadNames,
    sendChat,
    stopChat,
    settleProposal,
    setPaused,
    resolveAttention,
  }
  return factory
}
