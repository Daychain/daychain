// Who reads what you type. The field always names somebody, and this decides whom: a name in the text, whoever is at it in a
// thread, whoever you wrote to last, and then Quin. With two or more people in a room nobody is chosen by itself, so that
// people can talk with each other. Pure, so that every rule has a test.

export { listed } from "./listed"

export type Someone = {
  id: string
  name: string
  kind: "person" | "agent"
  /** A word behind the name in a menu, and beside a name that two have: "writes the code". */
  says?: string
}

export const QUIN = "quin"
/** The menu's way to say that nobody has to answer. */
export const PEOPLE = "people"
/** Colleagues in one message at most. */
export const MOST = 3
/** So long whoever you wrote to last stays in the field. */
export const LAST_MS = 30 * 60_000

export type Where = {
  /** Everybody the text can name here: people, colleagues and Quin. In a talk between people no colleague is among them. */
  among: readonly Someone[]
  /** Two or more people read here. */
  crowd: boolean
  /** The colleague whose room this is, or Quin in his own. */
  host?: string
  /** A talk between people: nobody else can be called in it. */
  closed?: boolean
}

export type Now = Where & {
  text: string
  /** Somebody chosen in the menu, or `people`. */
  picked?: string | null
  /** Names that were pressed away while this text was written. */
  away?: readonly string[]
  /** Who wrote the message that this one answers. */
  answers?: string | null
  /** Who answered last in this thread, or works on its task. A person counts too: then it is a talk between people. */
  thread?: string | null
  /** Whom you wrote to last in this room, and when. Null for people. `since`: somebody else wrote after that. */
  last?: { who: string | null; at: number; since?: boolean } | null
  now: number
}

export type Whom =
  /** These answer, the first one first. `by`: what decided it. */
  | { is: "agents"; who: Someone[]; by: "named" | "picked" | "answers" | "thread" | "last" | "room" | "quin" }
  /** Nobody answers by itself. `named` are the people it calls. */
  | { is: "people"; named: Someone[] }
  /** Two have this name, and only the person knows which. */
  | { is: "which"; name: string; of: Someone[] }
  /** More than three. */
  | { is: "many" }

// ── Names in a text ──────────────────────────────────────────────────────────

/** Without capitals and accents, letter for letter, so that a place in it is the same place in the text. */
const plain = (text: string): string => Array.from(text.normalize("NFC"), (sign) => (sign.normalize("NFD").replace(/\p{M}/gu, "") || sign).toLowerCase()).join("")

const LETTER = /[\p{L}\p{N}_]/u
/** Written without spaces between the words, so a name can be followed at once by the next one. */
const CLOSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u
const ends = (text: string, at: number): boolean => at >= text.length || !LETTER.test(text[at]!) || (CLOSE.test(text[at]!) && !CLOSE.test(text[at - 1]!))

/** Whose name stands at this place. "Ada B" is not "Ada". Several, when they have the same name. */
function namedAt(text: string, at: number, names: readonly (readonly [string, Someone])[]): { length: number; who: Someone[] } | null {
  let length = 0
  let who: Someone[] = []
  for (const [name, one] of names) {
    if (name.length < length || !name || !text.startsWith(name, at) || !ends(text, at + name.length)) continue
    if (name.length > length) who = []
    length = name.length
    who.push(one)
  }
  return length ? { length, who } : null
}

const HELLO = /^(?:hi|hey|hello|hallo|hoi|ok|okay|thanks|thank you|danke)[\s,]+/
const AND = /^\s*(?:and|&|\+|und)\s+/
const COMMA = /^\s*,\s*/

/**
 * Everybody whom a text speaks to: at its beginning by name, and anywhere with an "@". A name in the middle of a sentence
 * is only somebody it is about. Each entry holds all who have that name.
 */
export function named(text: string, among: readonly Someone[]): Someone[][] {
  const words = plain(text)
  const names = among.map((one) => [plain(one.name), one] as const)
  const found: Someone[][] = []
  const add = (who: Someone[]) => void (found.some((had) => had[0]!.id === who[0]!.id) || found.push(who))

  let at = words.length - words.trimStart().length
  at += HELLO.exec(words.slice(at))?.[0].length ?? 0
  const first = namedAt(words, at, names)
  // "Mara's page" is about Mara, and not to her.
  if (first && !/^['’]/.test(words.slice(at + first.length))) {
    add(first.who)
    at += first.length
    // "Mara and Hal, are you done?" With commas only when the row of names ends like one: "Mara, Hal said it works" is for Mara.
    for (let rest = words.slice(at); ; rest = words.slice(at)) {
      const and = AND.exec(rest)?.[0]
      const joined = and ?? COMMA.exec(rest)?.[0]
      const next = joined ? namedAt(words, at + joined.length, names) : null
      if (!next || !(and || /^\s*(?:[,:;?!.–-]|and\s|&|$)/.test(words.slice(at + joined!.length + next.length)))) break
      add(next.who)
      at += joined!.length + next.length
    }
  }
  for (const sign of words.matchAll(/(?<![\p{L}\p{N}._%+-])@/gu)) {
    const one = namedAt(words, sign.index + 1, names)
    if (one) add(one.who)
  }
  return found
}

// ── The rules ────────────────────────────────────────────────────────────────

export function receiver({ text, among, crowd, host, closed, picked, away = [], answers, thread, last, now }: Now): Whom {
  const byId = (id: string | null | undefined) => (id == null ? undefined : among.find((one) => one.id === id))
  const one = (id: string | null | undefined, by: Extract<Whom, { is: "agents" }>["by"]): Whom | null => {
    const who = byId(id)
    return who?.kind === "agent" && !away.includes(who.id) ? { is: "agents", who: [who], by } : null
  }
  const forPeople: Whom = { is: "people", named: [] }

  // 1. A name in the text. It counts more than the one in the field.
  const called = named(text, among).map((same) => same.filter(({ id }) => !away.includes(id))).filter((same) => same.length)
  if (closed) return { is: "people", named: called.flat() }
  const which = called.find((same) => same.length > 1 && !same.some(({ id }) => id === picked))
  if (which) return { is: "which", name: which[0]!.name, of: which }
  const chosen = called.map((same) => same.find(({ id }) => id === picked) ?? same[0]!)
  const agents = chosen.filter(({ kind }) => kind === "agent")
  if (agents.length > MOST) return { is: "many" }
  if (agents.length) return { is: "agents", who: agents, by: "named" }
  if (chosen.length) return { is: "people", named: chosen }

  // What somebody chose in the menu stands until it is sent or pressed away.
  if (picked === PEOPLE) return forPeople
  const choice = one(picked, "picked")
  if (choice) return choice

  // 2. In an answer whoever wrote that, and in a thread whoever answered last there.
  for (const [id, by] of [[answers, "answers"], [thread, "thread"]] as const) {
    if (byId(id)?.kind === "person" && crowd) return forPeople
    const it = one(id, by)
    if (it) return it
  }
  const own = one(host, "room")
  if (own) return own

  // 3. Whoever you wrote to last here, as long as nobody else spoke in between.
  if (last && now - last.at < LAST_MS && !(crowd && last.since)) {
    if (last.who === null && crowd) return forPeople
    const it = one(last.who, "last")
    if (it) return it
  }

  // 4. Quin. With two or more people nobody is chosen by itself.
  if (crowd) return forPeople
  return one(QUIN, "quin") ?? (byId(QUIN) ? { is: "agents", who: [byId(QUIN)!], by: "quin" } : forPeople)
}
