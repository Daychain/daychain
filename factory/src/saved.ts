// Lists, saves and fills in the requests of requests.ts, for the app, the command
// and outside agents.

import type { Result, SavedRequest, Tried, Where } from "./contract"
import { read } from "./read"
import { BLANK, FILE, LONGEST, requestsIn } from "./requests"
import { quote, word } from "./text"
import { no, open, tried } from "./tried"

const MOST = 500
const pathOf = (id: string): string => `requests/${id}.md`

/** A title in another script gives no name in plain letters, so it gets a number. */
function idOf(title: string, taken: readonly string[]): string {
  const plain = title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 64).replace(/^-+|-+$/g, "")
  if (plain) return plain
  for (let number = 1; ; number++) if (!taken.includes(`request-${number}`)) return `request-${number}`
}

export async function requests(where: Where): Promise<SavedRequest[]> { const { library } = (await read(where)).draft; return library ? requestsIn(library.tree) : [] }

export async function saveRequest(where: Where, { id: given, title, text }: { id?: string; title: string; text: string }): Promise<Result<Tried & { id: string }>> {
  const opened = await open(where)
  if ("ok" in opened) return opened
  const { reading, library } = opened, all = requestsIn(library.tree), id = given ?? idOf(title, all.map(item => item.id)), path = pathOf(id)
  if (!FILE.test(path)) return no(`the name ${quote(id)} cannot be used`, "Use small letters, digits and single dashes, for example weekly-report.")
  if (!title.trim() || /[\r\n]/.test(title) || title.length > 200) return no("the title cannot be used", "Give one line of at most 200 letters.")
  if (!text.trim() || text.trim().length > LONGEST) return no(text.trim() ? "the words are too long" : "there are no words", `Give at most ${LONGEST} letters.`)
  // By its title alone nobody meant to write over another one.
  if (given === undefined && reading.files.has(path)) return no(`there is a saved request "${id}" already`, "Choose another title, or name this one to change it.", path)
  if (!reading.files.has(path) && all.length >= MOST) return no(`there are ${MOST} saved requests already`, "Take one away first.")
  const made = tried(reading, where, { [path]: `---\ntitle: ${word(title.trim())}\n---\n${text.trim()}\n` }, [`${reading.files.has(path) ? "Changes" : "Saves"} the request ${quote(title.trim())}.`])
  if (!made.ok) return made
  const wrong = made.value.problems.filter(item => item.file === path)
  return wrong.length ? { ok: false, problems: wrong } : { ok: true, value: { ...made.value, id } }
}

export async function fillRequest(where: Where, id: string, blanks: Record<string, string>): Promise<Result<string>> {
  const all = await requests(where), found = all.find(item => item.id === id)
  if (!found) return no(`there is no saved request ${quote(id)}`, `There is: ${all.map(item => item.id).join(", ") || "none"}.`)
  const empty = found.blanks.filter(name => !blanks[name]?.trim()), strange = Object.keys(blanks).filter(name => !found.blanks.includes(name))
  if (strange.length) return no(`${quote(id)} has no blank ${strange.map(quote).join(", ")}`, found.blanks.length ? `It has: ${found.blanks.join(", ")}.` : "It has none.")
  if (empty.length) return no(`${empty.join(", ")} ${empty.length === 1 ? "is" : "are"} still empty`, "Say what stands there.")
  // In one go, so that what fills a blank is never taken for a blank itself.
  return { ok: true, value: found.text.replace(BLANK, (_, name: string) => blanks[name]!) }
}
