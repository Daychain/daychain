// The conversations with the Orchestrator. A message is kept, and its answer is written behind it and goes out over the bus as it comes. Messages that
// come while one is being written wait their turn. What the model may do is in hands.ts, and what became a card is done by a person's yes alone.

import { randomUUID } from "node:crypto"
import type { Answer, Api, Caller } from "../../../api/contract"
import { type Name, isName, operation, type Output } from "../../../api/operations"
import type { Crew } from "../../../engine/src/contract"
import { TALK_LIMITS } from "../../../engine/src/talk/types"
import type { EngineAction } from "../adapters/adapter"
import { proposalLine, record } from "../audit"
import type { Bus } from "../bus"
import { no } from "../no"
import type { ChatMessage, ChatSession, Id, Millis, Proposal, Role } from "../protocol"
import type { ChatRow, Store } from "../store"
import { lower } from "../people/roles"
import { openToolDoor } from "./door"
import { isQuoted, type Own } from "./foreign"
import { type Follows, isOffered, openHands, type Hands, type Person, type Wish } from "./hands"
import type { Models, Reply } from "./models"
import { cut, systemText, turnText } from "./prompt"

/** Whoever writes or says yes, as the way in knows them. */
export type By = { id: Id; user: string; role: Role; person: Id; surface?: Caller["surface"] }
export type ChatDeps = {
  store: Store; bus: Bus; models: Models; version: string; now(): Millis; log(line: string): void
  /** The calls of the catalogue. Null while they could not be opened. */
  api(): Pick<Api, "call" | "offered"> | null
  /** The projects that there are now, by name. */
  project(id: Id): { name: string } | null
  /** What the approved factory gives to whoever speaks for it. */
  crew(project: Id): Pick<Crew, "manner"> & { seat: Crew["seats"]["orchestrator"] } | null
  settings(): { name: string; zone: string }
  /** The person as they are now, with what they may do in this project. Null when they left. */
  person(id: Id, project: Id): { name: string; role: Role } | null
  /** Switched off in config.json. */
  off?: boolean
  /** Told of every answer that is finished. */
  answered?(chat: Id, project: Id): void
  /** What one answer to this person may cost today, and setting it aside while it is written. Left out: as much as any answer. */
  purse?: { left(project: Id, person: Id): number; holds(answer: Id, project: Id, person: Id, usd: number): () => void }
  /** What became of a card. `made`: the goal or the task that came of a yes. */
  decided?(card: Id, message: Id, how: "confirmed" | "dismissed", made: { call: Name; id: Id | null } | null): void
}

/** Somebody asked him in a room. What was said there comes from messages/, and it hears what came of the answer. */
export type RoomAsk = {
  chat: Id; project: Id; by: By
  /** Who it counts for: a person, or an outside agent for its person. */
  payer: Id
  /** Everything the person said in this turn, the oldest first, and the last of its messages. */
  text: string; asked: Id
  /** The room before it. `theirs`: ids of those that this person wrote. */
  history: ChatMessage[]; theirs: Set<Id>
  /** Sentences of the service about this one answer. */
  note: string
  /** Others read it too. So he looks at things as everybody may, and changes them with the rights of the person. */
  open: boolean
  /** An outside agent asked. It was given fewer rights than its person, so whatever he would change becomes a card. */
  guest: boolean
  follows?: Follows
  /** In the write that stores the first of it. Until then nobody sees an answer. */
  first(reply: Id): void
  /** `reply` null: he had nothing to say. `aside`: what he said about a wish that cannot be done. */
  over(end: { how: "done" | "stopped" | "failed"; reply: Id | null; aside: string | null; did: boolean; cost: number; model: string }): void
}
export type Answering = { stop(): void; /** Whether he has said or done something, so that it cannot begin again. */ began(): boolean }

const MESSAGE_MAX = 20_000, HISTORY = 20, WAITING = 20, STEP_MAX = 2_000
/** Answers written at the same time: in the whole factory, and for one person. Each is a program with a model behind it. The others wait. */
const AT_ONCE = 4, FOR_ONE = 2
const NEW_TITLE = "New chat", AUTHOR = "Quin", RESUME_MS = 60 * 60_000, FOLLOW_MS = 24 * 60 * 60_000

type Turn = { chat: Id; project: Id; by: By; text: string; asked: Id; reply: ChatMessage; hands: Hands | null; run: Reply | null; stop: AbortController; close(): void; ended: boolean; room: RoomAsk | null; /** Everything the model wrote, with what is not for people. */ raw: string; shown: boolean }
/** What the store keeps of a card. The first protocol had actions of its own. */
type Kept = (Wish & { ask?: string | null }) | { kind: string; text?: string }
/** Words that apps know a card by since the first protocol. Every other card is called like its operation. */
const KINDS: Partial<Record<Name, string>> = { "work.pause": "pause", "work.resume": "resume" }

/** How he signs in to look and to do things. Whoever asks for messages knows by it that a model reads them. */
export const QUIN_SIGN_IN = "orchestrator:"
/** In a room somebody waits beside others. */
const ROOM_MINUTES = TALK_LIMITS.turnMs / 60_000
/** A line of his that is for the program: a wish that cannot be done, and why. */
const ASIDE = /\[not done:([^\]\n]*)\]?\s*$/i
/** What of his words people see. A dash alone means that there is nothing to say. While he writes, a line that may turn out not to be for people waits. */
function forPeople(raw: string, over = false): string {
  const text = raw.replace(over ? ASIDE : /\s*\[[^\]\n]*\]?\s*$/, "")
  return /^\s*[-–—]?\s*$/.test(text) ? "" : text
}
/** The id of what a call made, when it is a goal or a task. */
export const madeBy = (answer: Answer): Id | null => { const id = answer.got === "data" ? (answer.data as { id?: unknown } | null)?.id : null; return typeof id === "string" && /^[GT]\d+$/.test(id) ? id : null }

export type Chat = ReturnType<typeof openChat>
export function openChat(deps: ChatDeps) {
  const { store, bus, now } = deps, door = openToolDoor({ version: deps.version, name: () => deps.settings().name, now })
  /** Those that are being written, and those that wait, in their order. */
  const running = new Map<Id, Turn>(), waiting: Turn[] = [], followed = new AbortController()
  let closed = false

  const rowOf = (chat: Id): ChatRow => store.chatRow(chat) ?? no("not-found", "There is no chat with that id.")
  const chatOf = (chat: Id): ChatSession => store.chatSession(chat) ?? no("not-found", "There is no chat with that id.")
  const turnOf = (chat: Id): Turn | undefined => [...running.values()].find(turn => turn.chat === chat)
  /** Safe to hand out: later steps do not change it. */
  const copy = (live: ChatMessage, proposals: Proposal[]): ChatMessage => ({ ...live, steps: live.steps.map(step => ({ ...step })), proposals })
  function publish(id: Id): void {
    const stored = store.chatMessage(id), live = running.get(id)?.reply
    if (stored) bus.publish({ type: "chat", session: stored.session, message: live ? copy(live, stored.proposals) : stored })
  }
  function save(turn: Turn): void {
    if (turn.room && !turn.shown) {
      if (!turn.reply.body.trim() && !turn.hands?.cards()) return
      turn.shown = true
      store.chatWrite(() => { store.upsertChatMessage(turn.reply, { person: turn.by.person }); turn.room!.first(turn.reply.id) })
    } else store.upsertChatMessage(turn.reply)
    publish(turn.reply.id)
  }

  // ── One answer ─────────────────────────────────────────────────────────────

  function next(): void {
    if (closed) return
    for (const turn of [...waiting]) {
      if (running.size >= AT_ONCE) return
      // In a room several people can ask him at the same time, each for themselves.
      if ([...running.values()].some(other => other.chat === turn.chat && (!turn.room || other.by.person === turn.by.person)) || [...running.values()].filter(({ by }) => by.person === turn.by.person).length >= FOR_ONE) continue
      waiting.splice(waiting.indexOf(turn), 1)
      running.set(turn.reply.id, turn)
      void write(turn).catch((error: Error) => { deps.log(`An answer broke: ${error.message}`); end(turn, "failed", "Something went wrong in the service. Ask once more.") })
    }
  }

  async function write(turn: Turn): Promise<void> {
    const { project, reply, room } = turn, payer = room?.payer ?? turn.by.person, usd = deps.purse?.left(project, payer), free = usd ? deps.purse!.holds(reply.id, project, payer, usd) : () => {}
    turn.close = free
    const api = deps.api(), here = deps.project(project), found = deps.person(turn.by.person, project), row = rowOf(turn.chat)
    if (!here) return end(turn, "failed", "This project is not here any more.")
    if (!api) return end(turn, "failed", "The calls of the factory could not be opened, so nothing can be looked up. The log of the service says why.")
    // Somebody whose sign-in may do less than they themselves is answered with what the sign-in may do.
    const person = { id: turn.by.person, name: found?.name ?? turn.by.user, role: turn.by.role }, who: Person = { kind: "person", person, signIn: `${QUIN_SIGN_IN}${reply.id}`, surface: "agent" }
    const reader: Person = room?.open ? { ...who, person: { ...person, role: "viewer" } } : who
    const status = await api.call(reader, "projects.status", { project }, { signal: turn.stop.signal }), picture = status.got === "data" ? status.data as { words: string; mark: string; goals?: Output<"projects.status">["goals"] } : null
    if (turn.ended) return
    if (usd === 0) return fromRecord(turn, picture?.words ?? (status.got === "problem" ? status.problem.detail : ""))
    // In a new conversation: since it last spoke with anybody about this project.
    const last = row.mark ? row : row.private ? null : store.chatSpoke(project)
    const since = last?.mark ? await api.call(reader, "events.since", { mark: last.mark, project, limit: 200 }, { signal: turn.stop.signal }) : null
    if (turn.ended) return
    const words = since === null ? null : since.got === "data" ? (since.data as { words: string }).words : "So long ago that not everything since then is kept. The picture shows how things stand."

    const history = room?.history ?? store.chatMessages(turn.chat), at = room ? history.length : history.findIndex(({ id }) => id === turn.asked), earlier = history.slice(0, at < 0 ? undefined : at).filter(({ state }) => state !== "streaming").slice(-HISTORY)
    const theirs = new Set(history.filter(({ id, role }) => role === "user" && (room ? !room.theirs.has(id) : store.chatAsked(id)?.person !== person.id)).map(({ id }) => id)), others = earlier.some(({ id }) => theirs.has(id))
    const own: Own = {
      said: room?.guest ? [] : [turn.text, ...earlier.filter(({ id, role }) => role === "user" && !theirs.has(id)).map(({ body }) => body)],
      known: [here.name, deps.settings().name, person.name, ...(picture?.goals ?? []).filter(({ by }) => by.kind === "person" && by.id === person.id).map(({ title }) => title)],
    }
    const hands = turn.hands = openHands({
      api, who, reader, name: deps.settings().name, own, ...(room?.follows ? { follows: room.follows } : {}), heard: room?.guest || others || [picture?.words, words].some(text => text && isQuoted(text, own)), card: wish => card(turn, wish),
      step({ call, input }) {
        const step = { id: randomUUID().slice(0, 8), tool: call, input: cut(JSON.stringify(input ?? {}), STEP_MAX), done: false, error: false }
        if (turn.ended) return () => {}
        reply.steps.push(step)
        save(turn)
        return ok => { if (turn.ended) return; step.done = true; step.error = !ok; save(turn) }
      },
    })
    const offered = new Set<string>(api.offered(who, project).filter(isOffered)), pass = door.open({ hands, project, who: who.signIn, can: name => offered.has(name), signal: turn.stop.signal })
    turn.close = () => { pass.close(); free() }
    turn.run = deps.models.start(project, {
      system: systemText(deps.crew(project)), tools: { url: door.url, token: pass.token }, did: () => hands.did() > 0, ...(room || usd !== undefined ? { most: { ...(usd ? { usd } : {}), ...(room ? { minutes: ROOM_MINUTES } : {}) } } : {}),
      brief: turnText({
        picture: { now: now(), zone: deps.settings().zone, project: here.name, private: row.private, status: picture?.words ?? (status.got === "problem" ? status.problem.detail : ""), since: words === null ? null : { at: last?.spoke ?? now(), words } },
        history: earlier, text: turn.text, person, ...(room ? { note: room.note } : {}),
      }),
      on({ delta }) {
        if (turn.ended) return
        const before = reply.body
        turn.raw += delta
        reply.body = room ? forPeople(turn.raw) : turn.raw
        if (room && !turn.shown) save(turn)
        else if (reply.body.length > before.length) bus.publish({ type: "chat.delta", session: turn.chat, message: reply.id, text: reply.body.slice(before.length) })
      },
    }, row.model)
    const done = await turn.run.done
    if (turn.ended) return
    reply.cost = done.cost
    if (done.model) reply.model = done.model
    const said = turn.raw.trim() !== ""
    if (done.how === "done" && (said || hands.did())) { if (picture) store.updateChatSession(turn.chat, { mark: picture.mark, spoke: now() }); return end(turn, "done", "") }
    end(turn, done.how === "stopped" ? "stopped" : "failed", done.how === "done" ? "No answer came. Ask once more." : cut(done.says, 2_000))
  }

  /** Closes an answer once: its key stops working, the program is ended if it still runs, and the answer gets its last state. */
  function end(turn: Turn, to: "done" | "stopped" | "failed", error: string): void {
    if (turn.ended) return
    turn.ended = true
    turn.run?.stop()
    turn.close()
    turn.stop.abort()
    const { reply } = turn
    reply.state = to
    reply.error = error
    reply.body = (turn.room ? forPeople(turn.raw, true) : reply.body).trim()
    // A step that the model never heard back from did not finish.
    for (const step of reply.steps) if (!step.done) step.done = step.error = true
    running.delete(reply.id)
    if (turn.room) {
      const { room } = turn, did = (turn.hands?.did() ?? 0) > 0
      if (closed) return
      // Nobody has seen anything of it, so there is nothing that could look broken. What became of it stands under the message that asked.
      if (turn.shown || to === "done") save(turn)
      room.over({ how: to, reply: turn.shown ? reply.id : null, aside: ASIDE.exec(turn.raw)?.[1]?.trim() || null, did, cost: reply.cost, model: reply.model })
    } else if (store.chatSession(turn.chat)) { save(turn); if (!closed) deps.answered?.(turn.chat, turn.project) }
    queueMicrotask(next)
  }

  /** The money for talking is used up. How things stand is known without a model, and nobody is left without an answer. */
  function fromRecord(turn: Turn, words: string): void {
    turn.reply.model = ""
    turn.raw = turn.reply.body = `Today's limit for talking is used, so this comes straight from the record. I can talk again tomorrow, or when somebody raises the limit.\n\n${words.trim() || "The record cannot be read right now."}`
    end(turn, "done", "")
  }

  // ── Cards ──────────────────────────────────────────────────────────────────

  function card(turn: Turn, wish: Wish): { refused: string } | null {
    if (turn.ended) return { refused: "This answer is over." }
    const open = store.openProposals({ chat: turn.chat }).map(({ action }) => action as unknown as Kept)
    if (open.some(other => "call" in other && other.call === wish.call && JSON.stringify(other.input) === JSON.stringify(wish.input))) return { refused: "A card for exactly this is open in this conversation already. Point the person to it." }
    const proposal: Proposal = { id: randomUUID(), kind: KINDS[wish.call] ?? wish.call, ...shown(wish), detail: "", state: "open", note: "" }
    // A card hangs on a message, so there is one from now on.
    if (turn.room && !turn.shown) { turn.shown = true; store.chatWrite(() => { store.upsertChatMessage(turn.reply, { person: turn.by.person }); turn.room!.first(turn.reply.id) }) }
    store.addProposal(turn.reply.id, proposal, { ...wish, text: proposal.text } as unknown as EngineAction)
    record(store, { actor: "orchestrator", via: "orchestrator", action: "proposal.create", target: proposal.id, detail: proposalLine(proposal), person: turn.by.person, for: turn.by.user }, now())
    save(turn)
    return null
  }
  /** What a person reads on a card. All of it are words of the service. */
  const shown = ({ would, costs, call }: Wish): { title: string; text: string } => ({ title: would[0] ?? operation(call).does, text: [...would.slice(1), ...(costs ? [`Costs: ${costs}`] : [])].join("\n") })
  function wishOf(kept: Kept, project: Id): Wish & { ask?: string | null } {
    if ("call" in kept) return kept
    // A card from before: its words were made from its kind, so there is nothing to compare them with.
    const text = kept.text ?? "", call: Name = kept.kind === "pause" ? "work.pause" : kept.kind === "resume" ? "work.resume" : "goals.create"
    return { call, input: call === "goals.create" ? { project, title: cut(text.split("\n")[0]!.trim(), 200), text } : call === "work.resume" ? { project, lifts: ["person"] } : { project }, if: null, would: [], costs: null }
  }
  const openCard = (id: Id) => {
    const found = store.proposal(id) ?? no("not-found", "There is no proposal with that id.")
    if (found.proposal.state !== "open") no("settled", `This proposal is already ${found.proposal.state}.`)
    return { ...found, project: chatOf(found.session).workstream }
  }
  const saidBy = (answer: Answer): string => { const data = answer.got === "data" ? answer.data as { says?: unknown } | null : answer.got === "job" ? answer.job : null; return typeof data?.says === "string" ? data.says : "It is done." }

  /** Does what the card says, as the person who said yes, and tells on the card what came of it. */
  async function confirm(id: Id, by: By): Promise<Proposal> {
    const found = openCard(id), wish = wishOf(found.action as unknown as Kept, found.project), api = deps.api(), who: Person = { kind: "person", person: { id: by.person, name: by.user, role: by.role }, signIn: by.id, surface: by.surface ?? "app" }
    const settle = (state: Proposal["state"], note: string, change?: { title?: string; action?: EngineAction }): Proposal => { const now = store.setProposal(id, state, cut(note, 1_000), change)!; publish(found.message); return now }
    if (!api) return no("not-now", "The calls of the factory could not be opened. The log of the service says why.")
    // Taken before anything is asked, so that a second yes cannot do it again.
    settle("confirmed", "It is being done.")
    const options = wish.if === null ? {} : { if: wish.if }
    try {
      const trial = await api.call(who, wish.call, wish.input, { ...options, try: true })
      if (trial.got === "problem") return settle("failed", trial.problem.detail)
      if (trial.got === "try") {
        if (!trial.trial.possible) return settle("failed", trial.trial.problem?.detail ?? (trial.trial.would.join(" ") || "That is not possible any more."))
        // Something changed in between, so the yes was for something else. The card says now what it would do now.
        if (wish.would.length && JSON.stringify(trial.trial.would) !== JSON.stringify(wish.would)) {
          const fresh: Wish = { ...wish, would: trial.trial.would, costs: trial.trial.costs }, words = shown(fresh)
          const again = settle("open", "Things changed since this card was made. Read it again.", { title: words.title, action: { ...fresh, text: words.text } as unknown as EngineAction })
          return no("changed", "Things changed since this card was made. Read it again, and say yes if it is still right.", { now: again })
        }
      }
      const answer = await api.call(who, wish.call, wish.input, { ...options, key: `proposal:${id}` })
      if (answer.got === "problem") return settle("failed", answer.problem.detail)
      deps.decided?.(id, found.message, "confirmed", { call: wish.call, id: madeBy(answer) })
      if (answer.got === "ask") {
        void follow(id, answer.ask.code, who, now() + FOLLOW_MS)
        return settle("confirmed", `${by.user} said yes. One more step, because this has to be shown to be you: ${answer.ask.ways[0] ?? `daychain confirm ${answer.ask.code}`}`, { action: { ...wish, text: found.proposal.text, ask: answer.ask.code } as unknown as EngineAction })
      }
      return settle("confirmed", `${by.user} said yes. ${saidBy(answer)}`)
    } catch (error) {
      if (store.proposal(id)?.proposal.state === "confirmed") settle("failed", "It is not known whether it was done. Look at how things stand.")
      throw error
    }
  }
  /** Until the last step was taken, the card has to say what became of it. */
  async function follow(id: Id, code: string, who: Person, until: Millis): Promise<void> {
    while (!closed && now() < until) {
      const seen = await deps.api()?.call(who, "events.wait", { of: code, until: "done", seconds: 45 }, { signal: followed.signal }).catch(() => null), data = seen?.got === "data" ? seen.data as { reached: boolean; words: string; state: string } : null
      if (closed) return
      if (data?.reached) { const found = store.proposal(id); if (found) { store.setProposal(id, data.state === "done" ? "confirmed" : "failed", cut(data.words, 1_000)); publish(found.message) } return }
      await Bun.sleep(data ? 500 : 5_000)
    }
  }
  function dismiss(id: Id, by: By): Proposal {
    const found = openCard(id), now = store.setProposal(id, "dismissed", `${by.user} said no.`)!
    deps.decided?.(id, found.message, "dismissed", null)
    publish(found.message)
    return now
  }

  // ── Conversations ──────────────────────────────────────────────────────────

  /** A private conversation is there for one person, and for nobody else, whatever their role. */
  const mayRead = (chat: Id, person: Id): boolean => store.readsChat(chat, person)
  function begin(project: Id, by: Pick<By, "person">, o: { private?: boolean; title?: string } = {}): ChatSession {
    if (!deps.project(project)) no("not-found", "There is no project with that id.")
    const at = now(), chat: ChatSession = { id: store.newChatId("chat"), workstream: project, title: o.title ?? NEW_TITLE, created: at, updated: at }
    store.insertChatSession(chat, { person: by.person, private: o.private ?? false })
    return chat
  }
  /** What somebody may do with a conversation of somebody else. */
  function mine(chat: Id, by: By, what: string): ChatRow {
    const row = rowOf(chat)
    if (row.person !== by.person && (row.private || by.role !== "owner")) no("role", `Only whoever began this conversation${row.private ? "" : ", or an owner,"} can ${what}.`)
    return row
  }
  const newTurn = (chat: ChatSession, by: By, text: string, asked: Id, reply: ChatMessage): Turn => ({ chat: chat.id, project: chat.workstream, by, text, asked, reply: { ...reply, steps: [] }, hands: null, run: null, stop: new AbortController(), close() {}, ended: false, room: null, raw: "", shown: true })

  function send(id: Id, text: string, by: By): { user: ChatMessage; reply: ChatMessage } {
    const chat = chatOf(id), body = text.trim()
    if (!body) no("wrong", "Write a message first.")
    if (body.length > MESSAGE_MAX) no("too-large", `The message is longer than ${MESSAGE_MAX} characters. Shorten it.`)
    if (waiting.filter(turn => turn.chat === id).length >= WAITING) no("slow-down", `${WAITING} messages wait in this conversation already.`)
    const at = now(), blank = { session: id, steps: [], proposals: [], error: "", cost: 0, at }, model = deps.models.of(chat.workstream), row = rowOf(id)
    const mine: ChatMessage = { ...blank, id: store.newChatId("message"), role: "user", author: by.user, body, state: "done", model: "" }
    const says = deps.off ? `Chat is switched off for this factory. To switch it on, take "orchestrator" out of config.json in the folder of the service and start it again.` : "says" in model ? model.says : null
    const reply: ChatMessage = { ...blank, id: store.newChatId("message"), role: "orchestrator", author: AUTHOR, body: says ?? "", state: says === null ? "streaming" : "done", model: says === null && "model" in model ? row.model ?? model.model : "" }
    store.chatWrite(() => {
      store.upsertChatMessage(mine, { person: by.person, may: by.role, ...(by.surface ? { through: by.surface } : {}) })
      store.upsertChatMessage(reply)
      store.updateChatSession(id, { updated: at, title: chat.title === NEW_TITLE ? cut(body.split("\n")[0]!.trim(), 60) : undefined })
    })
    publish(mine.id)
    publish(reply.id)
    if (says === null) { waiting.push(newTurn(chat, by, body, mine.id, reply)); next() }
    return { user: mine, reply: store.chatMessage(reply.id) ?? reply }
  }
  function stop(chat: Id): boolean {
    const turn = turnOf(chat)
    if (turn) end(turn, "stopped", "")
    return turn !== undefined
  }
  /** Takes messages out that wait, with the empty answers behind them. */
  function drop(turns: Turn[]): void {
    for (const turn of turns) { waiting.splice(waiting.indexOf(turn), 1); turn.ended = true; store.removeChatMessages([turn.asked, turn.reply.id]) }
  }

  return {
    listSessions: (project: Id, person?: Id): ChatSession[] => store.chatSessions(project).filter(({ id }) => person === undefined || mayRead(id, person)),
    createSession: begin, send, stop, mayRead,
    isPrivate: (chat: Id): boolean => rowOf(chat).private,
    /** Every message, oldest first. An answer that is being written comes as it stands right now. */
    listMessages(chat: Id): ChatMessage[] { chatOf(chat); return store.chatMessages(chat).map(message => { const live = running.get(message.id)?.reply; return live ? copy(live, message.proposals) : message }) },
    confirmProposal: confirm, dismissProposal: dismiss,

    change(chat: Id, by: By, to: { title?: string; shared?: boolean; model?: string }): ChatSession {
      const row = mine(chat, by, "change it"), { workstream } = chatOf(chat)
      if (to.shared !== undefined && row.person !== by.person) no("role", "Only whoever began this conversation can say who reads it.")
      if (to.model !== undefined && !deps.models.among(workstream).includes(to.model)) no("wrong", `This project's factory names these models for conversations: ${deps.models.among(workstream).join(", ") || "none"}.`, { at: "model" })
      if (to.title !== undefined) store.updateChatSession(chat, { title: to.title.trim() || no("wrong", "Write a title.", { at: "title" }) })
      if (to.shared !== undefined) store.updateChatSession(chat, { private: !to.shared })
      if (to.model !== undefined) store.updateChatSession(chat, { model: to.model })
      return chatOf(chat)
    },
    remove(chat: Id, by: By): void {
      mine(chat, by, "delete it")
      drop(waiting.filter(turn => turn.chat === chat))
      stop(chat)
      store.removeChatSession(chat)
    },
    /** Everything up to one message, in a conversation of its own. Cards stay where they were: a yes counts once. */
    branch(chat: Id, message: Id, by: By): ChatSession {
      const from = chatOf(chat), all = store.chatMessages(chat), at = all.findIndex(({ id }) => id === message)
      if (at < 0) no("not-found", "There is no such message in this conversation.", { at: "message" })
      const made = begin(from.workstream, by, { private: rowOf(chat).private, title: cut(`${from.title} (2)`, 200) }), { model, mark, spoke } = rowOf(chat)
      store.chatWrite(() => {
        for (const said of all.slice(0, at + 1)) if (said.state !== "streaming") store.upsertChatMessage({ ...said, id: store.newChatId("message"), session: made.id, proposals: [] }, { person: said.role === "user" ? store.chatAsked(said.id)?.person ?? null : null })
        store.updateChatSession(made.id, { model, mark, spoke })
      })
      return made
    },
    /** Those that stay, in their new order. The others are taken out. */
    queue(chat: Id, messages: Id[], by: By): ChatSession {
      mine(chat, by, "change what waits in it")
      const here = waiting.filter(turn => turn.chat === chat), stay = messages.map(id => here.find(turn => turn.asked === id || turn.reply.id === id) ?? no("not-found", "One of these messages does not wait any more.", { at: "messages" }))
      if (new Set(stay).size !== stay.length) no("wrong", "Name each message once.", { at: "messages" })
      drop(here.filter(turn => !stay.includes(turn)))
      store.orderChatMessages(stay.flatMap(turn => [turn.asked, turn.reply.id]))
      for (const turn of stay) waiting.splice(waiting.indexOf(turn), 1)
      waiting.push(...stay)
      for (const turn of stay) { publish(turn.asked); publish(turn.reply.id) }
      return chatOf(chat)
    },
    exported(chat: Id): { title: string; text: string } {
      const { title } = chatOf(chat), when = (at: Millis): string => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`
      const text = store.chatMessages(chat).map(said => [`**${said.author}**, ${when(said.at)}`, "", said.body || (said.error ? `(${said.error})` : "(nothing)"), ...said.proposals.map(card => `\n> ${card.title}${card.text ? ` ${card.text.replace(/\n/g, " ")}` : ""} (${{ open: "waits for a yes", confirmed: "yes", dismissed: "no", failed: "yes, and it failed" }[card.state]}) ${card.note}`.trimEnd())].join("\n"))
      return { title, text: `# ${title}\n\n${text.join("\n\n")}\n` }
    },

    /** Somebody asked him in a room. Nothing of it is stored before he says something. */
    answer(ask: RoomAsk): Answering {
      const chat = chatOf(ask.chat), model = deps.models.of(ask.project), reply: ChatMessage = { id: store.newChatId("message"), session: ask.chat, role: "orchestrator", author: AUTHOR, body: "", steps: [], proposals: [], state: "streaming", error: "", cost: 0, model: "model" in model ? store.chatRow(ask.chat)?.model ?? model.model : "", at: now() }
      const turn: Turn = { ...newTurn(chat, ask.by, ask.text, ask.asked, reply), room: ask, shown: false }
      waiting.push(turn)
      queueMicrotask(next)
      return {
        began: () => turn.shown || (turn.hands?.did() ?? 0) > 0,
        stop() {
          if (turn.ended) return
          const at = waiting.indexOf(turn)
          if (at >= 0) { waiting.splice(at, 1); turn.ended = true } else end(turn, "stopped", "")
        },
      }
    },
    /** Why nobody can answer now, before anybody is asked. */
    missing(project: Id): "off" | "no-model" | null { return deps.off ? "off" : "says" in deps.models.of(project) ? "no-model" : null },

    /** After a start: an answer that a stop cut off is written anew if nothing came of it yet. Otherwise it says that it was cut off. */
    resume(): void {
      for (const id of store.openChatAnswers()) {
        if (running.has(id) || waiting.some(({ reply }) => reply.id === id)) continue
        // What he had begun to say in a room stays as far as it came. messages/ asks him again when nothing had come of it.
        const reply = store.chatMessage(id)!, chat = store.chatSession(reply.session)!, asked = store.chatAsked(id)
        const person = asked?.person ? deps.person(asked.person, chat.workstream) : null, touched = reply.proposals.length > 0 || reply.steps.some(({ tool }) => isName(tool) && operation(tool).effect === "changes")
        if (asked?.may && person && !touched && !deps.off && now() - reply.at < RESUME_MS) { const fresh = { ...reply, body: "", steps: [], error: "" }; store.upsertChatMessage(fresh); waiting.push(newTurn(chat, { id: "", user: person.name, role: lower(asked.may as Role, person.role), person: asked.person! }, asked.body, asked.id, fresh)) }
        else { store.upsertChatMessage({ ...reply, state: "stopped", error: "The factory was started again before this answer was finished." }); publish(id) }
      }
      next()
    },
    close(): void { closed = true; followed.abort(); for (const turn of [...running.values()]) { const keep = { ...turn.reply }; end(turn, "stopped", ""); if (turn.shown) store.upsertChatMessage({ ...keep, state: "streaming" }) } waiting.length = 0; void door.close() },
  }
}
