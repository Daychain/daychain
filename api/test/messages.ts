// A room as it looks when messages are built: the talk of docs/messages.md, sections 2 and 5, as answers of the catalogue, with every state that a
// message can have. For whoever draws it or answers it before the other side is there: `fakeClient({ all: true, data: talk })`. A test checks each one.

import type { Output } from "../operations"

type Message = Output<"messages.post">
type Turn = NonNullable<Message["turns"]>[number]
export const NOON = 1_798_000_000_000, P = "garden-shop"
const M = 60_000
const person = (id: string, name: string) => ({ kind: "person" as const, id, name, for: null, through: "app" as const })
const agent = (id: string, name: string, on: string | null = null) => ({ kind: "agent" as const, id, name, for: on, through: "factory" as const })
export const eva = person("eva", "Eva"), ben = person("ben", "Ben"), mara = agent("coder-1", "Mara"), hal = agent("reviewer-2", "Hal"), ines = agent("reviewer-3", "Ines"), quin = agent("quin", "Quin", "Eva")
let n = 0
/** Only what differs has to be said. */
export const message = (from: Message["from"], body: string, more: Partial<Message> = {}): Message => ({ id: `m_01J${String(++n).padStart(3, "0")}`, project: P, thread: "general", channel: "G12", room: "G12", kind: "word", from, to: [], body, evidence: [], at: NOON + n * M, ...more })
export const turn = (state: Turn["state"], says: string, more: Partial<Turn> = {}): Turn => ({ id: "t_01J8", who: mara, state, reason: null, says, answer: null, again: false, at: NOON, ...more })

/** What Eva writes, once for each line that can stand under it. */
export const under: Record<string, Message> = {
  people: message(eva, "Does anybody know the opening hours?", { turns: [turn("people", "For people here. Quin answers when you name him.", { id: null, who: null })] }),
  "next step": message(eva, "How far are you?", { to: ["coder-1"], turns: [turn("waits", "Mara reads this at the next step.", { reason: "next-step" })] }),
  "one model": message(eva, "How far are you?", { to: ["coder-1"], turns: [turn("waits", "There is one model and it is working. The answer comes after this step.", { reason: "one-model" })] }),
  "engine away": message(eva, "How far are you?", { to: ["coder-1"], turns: [turn("waits", "The factory's engine does not answer.", { reason: "engine-away" })] }),
  read: message(eva, "Please keep the old address working.", { to: ["coder-1"], turns: [turn("read", "Read by Mara, 10:32")] }),
  looking: message(eva, "Why does it take so long?", { to: ["coder-1"], turns: [turn("looking", "Mara looks it up.", { reason: "long-step" })] }),
  judging: message(eva, "Is it good?", { to: ["reviewer-2"], turns: [turn("looking", "Hal is judging right now. This is from the record.", { who: hal, reason: "judging" })] }),
  answered: message(eva, "What are you doing?", { to: ["coder-1"], turns: [turn("answered", "", { answer: "m_01J900" })] }),
  left: message(eva, "ok", { to: ["coder-1"], turns: [turn("left", "Read by Mara, 10:35")] }),
  gone: message(eva, "Are you still there?", { to: ["coder-1"], turns: [turn("passed", "Quin answers, because Mara is no longer in the team.", { reason: "gone", answer: "m_01J901" })] }),
  "no money": message(eva, "And the colour?", { to: ["coder-1"], turns: [turn("passed", "Quin answers, because today's limit for talking is used.", { reason: "no-money" })] }),
  failed: message(eva, "Can you hear me?", { to: ["coder-1"], turns: [turn("failed", "Not answered: the model did not reply.", { reason: "no-reply", again: true })] }),
  two: message(eva, "Mara and Hal, are you done?", { to: ["coder-1", "reviewer-2"], turns: [turn("answered", "", { answer: "m_01J902" }), turn("looking", "Hal looks it up.", { id: "t_01J9", who: hal })] }),
}
const wish = { id: "w_01J8", state: "with-quin" as const, line: "a green button in the mail", via: mara, became: null, says: "With Quin: a green button in the mail. Not started.", back: true }
/** What Mara and Quin say, once for each line that can stand under an answer. */
export const answers: Record<string, Message> = {
  plain: message(mara, "The mail goes out with the new time. I still have to stop the one with the old time.", { to: ["eva"], answers: "t_01J8" }),
  "with Quin": message(mara, "There is only a link in it now, so that becomes a real button.", { to: ["eva"], answers: "t_01J8", wish }),
  "a goal now": message(mara, "There is only a link in it now.", { to: ["eva"], answers: "t_01J8", wish: { ...wish, state: "goal", became: { kind: "goal", id: "G14" }, says: "It is a goal now: A green button in the mail.", back: false } }),
  "in the work": message(mara, "That is a small one.", { to: ["eva"], answers: "t_01J8", wish: { ...wish, state: "work", became: { kind: "task", id: "T41" }, says: "In the work now: a green button in the mail.", back: false } }),
  "taken back": message(mara, "Fine, then it stays a link.", { to: ["eva"], answers: "t_01J8", wish: { ...wish, state: "back", says: "Taken back: a green button in the mail.", back: false } }),
  "not done": message(mara, "I pass that on.", { to: ["eva"], answers: "t_01J8", wish: { ...wish, state: "declined", says: "Not done, because the mail has no pictures: a green button in the mail.", back: false } }),
  promise: message(mara, "It is not proven yet. One case is still open.", { to: ["eva"], answers: "t_01J8", promise: { id: "pr_01J8", about: { kind: "task", id: "T41" }, until: "task-in-project", says: "You hear it when the mail works.", kept: null } }),
  held: message(mara, "I stopped. The mail with the new time is done, the other one is half done.", { to: ["eva"], answers: "t_01J8", held: { attempt: 118, agent: "coder-1", state: "held", by: "Eva", since: NOON, until: NOON + 10 * M, says: "Mara waits." } }),
  "put down": message(mara, "I stopped.", { to: ["eva"], answers: "t_01J8", held: { attempt: 118, agent: "coder-1", state: "put-down", by: "Eva", since: NOON, until: NOON + 10 * M, says: "Mara put the work down after ten minutes. It begins again when you let it go on." } }),
  "from the record": message(mara, "Two of three pieces were done when I began with this step.", { to: ["eva"], answers: "t_01J8", record: { asOf: NOON, says: "This is from Mara's record, as of 12:04." } }),
  quin: message(quin, "It is a goal of its own now, after the mail.", { to: ["eva"], links: [{ start: 8, length: 4, kind: "goal", id: "G14", says: "A green button in the mail, not started" }], steps: [{ tool: "goals.create", done: true, error: false }], cards: [] }),
  writing: message(quin, "One moment, I look", { to: ["eva"], writing: true }),
}
export const exchange: Output<"exchanges.stop"> = { id: "x_01J8", project: P, goal: "G12", task: "T41", between: [hal, mara], about: "The old reminder still goes out", state: "talking", by: null, count: 3, says: "Hal and Mara: \"The old reminder still goes out\". Talking.", opened: NOON, ended: null }
export const exchanges: Output<"exchanges.stop">[] = [
  exchange, { ...exchange, state: "settled", ended: NOON + 4 * M, says: "Hal and Mara: \"The old reminder still goes out\". Settled." }, { ...exchange, state: "look-again", by: ines, says: "Hal and Mara: \"The old reminder still goes out\". Ines looks again." },
  { ...exchange, state: "by-quin", count: 6, ended: NOON + 9 * M, says: "Hal and Mara: \"The old reminder still goes out\". Quin settled it." }, { ...exchange, state: "stopped", by: eva, ended: NOON + M, says: "Hal and Mara: \"The old reminder still goes out\". Stopped by Eva." },
]
/** In a room, an exchange is one item: its first message, with the exchange in it. */
export const told: Message[] = exchanges.map(exchange => message(hal, "The mail with the old time still goes out when somebody changes it twice. I tried it with two changes in a row.", { thread: "T41", kind: "finding", to: ["coder-1"], exchange }))
export const others: Record<string, Message> = {
  removed: message(eva, "", { removed: NOON }), changed: message(eva, "Can the button be green? The one in the mail.", { edited: NOON }),
  quoting: message(ben, "I would like that too.", { quotes: { message: "m_01J014", from: eva, body: "Can the button be green?" }, signs: [{ sign: "thanks", who: [eva] }], new: true }),
  files: message(eva, "Like this.", { files: [{ file: "fl_4", name: "mail.png", type: "image/png", bytes: 48_213 }], replies: { count: 2, new: 1, last: NOON + 5 * M } }),
}
const room = (id: string, name: string, kind: Output<"channels.create">["kind"], more: Partial<Output<"channels.create">> = {}): Output<"channels.create"> => ({ id, project: P, name, about: "", kind, members: 2, unread: 0, archived: false, forYou: 0, open: true, may: { write: kind !== "view", change: false }, by: null, last: null, muted: null, ...more })
export const rooms = [
  room("G12", "Customers can change their pickup time", "goal", { unread: 3, forYou: 1, last: { from: mara, body: "The mail goes out with the new time.", at: NOON } }), room("coder-1", "Mara", "colleague"), room("quin", "Quin", "quin", { open: false, members: 1 }),
  room("everyone", "everyone", "channel"), room("checks", "checks", "view", { unread: 12 }), room("r_4kd9", "Ben", "direct", { open: false, who: [eva, ben], unread: 1, forYou: 1 }), room("r_8sq2", "launch", "channel", { about: "Everything for the first of March.", by: eva, may: { write: true, change: true } }),
]
/** For `fakeClient({ all: true, data: talk })`: one room with everything in it. */
export const talk = {
  "messages.list": { items: [...Object.values(under), ...Object.values(answers), ...told, ...Object.values(others)].reverse(), next: null, mark: "ev_1041", newer: null, firstNew: others["quoting"]!.id, threads: [{ id: "T41", title: "The mail with the new time", count: 14, new: 2, forYou: 0, last: NOON }] },
  "messages.post": under["next step"]!, "messages.again": under["looking"]!, "messages.withdraw": answers["taken back"]!, "channels.list": { items: rooms, next: null, mark: "ev_1041" },
  "exchanges.stop": exchanges[4]!, "exchanges.allow": exchanges[0]!, "agents.hold": answers["held"]!.held!, "agents.go_on": { ok: true, says: "Mara goes on." },
} satisfies { "messages.list": Output<"messages.list">; [name: string]: unknown }
