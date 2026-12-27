// Writing to somebody and reading a room, as one types it. Words behind a name need no quotation marks, and a room can be read while it goes on.

import type { StreamItem, WayCommand } from "../../api/contract"
import { commandName, isBuilt, operation, type Input, type Output } from "../../api/operations"
import { dim } from "../../cli/src/terminal"
import { usage } from "../src/trouble"
import { callIt, withFactory, type Opened } from "./calls"
import { checkInput } from "./input"
import { prepare } from "./made"
import { clock } from "./print"
import { openReader, printMessage, printPage, type Message, type Places } from "./said"

type Run = WayCommand["run"]
/** A project without rooms has only what agents wrote about its tasks. Nobody is told of a room that is not there. */
const rooms = isBuilt(operation("channels.list"))
export const writeExamples: WayCommand["examples"] = ["daychain message mara 'How far are you?' --wait", "daychain message everyone 'The shop opens on Monday.'", "daychain message mara 'Shorter, please.' --thread T41", "daychain message quin - < wish.txt"]
export const readMore = `${rooms ? "The room is a name, such as mara or everyone, or a goal. " : ""}A task or a message shows its thread. Without a word behind it, it is all that was said. The newest stands last.`
export const readExamples: WayCommand["examples"] = [...(rooms ? ["daychain messages mara", "daychain messages G12 --follow"] : ["daychain messages --follow"]), "daychain messages T41", "daychain messages --find 'pickup time'"]

/** "daychain message mara how far are you": everything behind the name is the message. */
export const write: Run = c => withFactory(c, "messages.post", async opened => {
  const [to, ...words] = c.args, text = words.join(" ")
  const input = await prepare({ ...c, args: to === undefined ? [] : text ? [to, text] : [to] }, opened, "messages.post")
  return input ? callIt(c, opened, "messages.post", input) : { code: 1, data: { factory: opened.factory.name, sent: false } }
})

const PAGE = 50
/** A task, a message and one talk with Quin are threads, and everything else is a room. */
const isThread = (word: string): boolean => /^(t\d|m_|ch_)/i.test(word)
/** A room that people made, and a line between two, have an id that nobody can read. Their names stand with the rooms. */
async function placesFor({ client }: Opened, project: string, page: readonly Message[]): Promise<Places> {
  if (!page.some(({ room }) => room?.startsWith("r_"))) return new Map()
  return new Map((await client.call("channels.list", { project, limit: 200 })).items.map(({ id, kind, name }) => [id, `${kind === "direct" ? "with" : "in"} ${name}`]))
}
export const read: Run = c => withFactory(c, "messages.list", async opened => {
  const name = "messages.list" as const, [word, ...more] = c.args, { client } = opened, { terminal } = c
  if (more.length) throw usage("That is more than one room.", `A name with spaces stands in quotation marks: daychain messages ${JSON.stringify(c.args.join(" "))}`)
  const input = await prepare({ ...c, args: word === undefined || isThread(word) ? [] : [word], options: { ...c.options, ...(word !== undefined && isThread(word) ? { thread: word } : {}) } }, opened, name) as Input<"messages.list">
  if (!c.options["follow"]) {
    const everywhere = input.channel === undefined && input.thread === undefined && !c.flags.json && !c.options["fields"]
    if (!everywhere) return callIt(c, opened, name, input)
    checkInput(operation(name), input, commandName(name))
    const page = await client.call(name, input)
    printPage(terminal, page, clock, await placesFor(opened, input.project, page.items))
    return { data: { factory: opened.factory.name, project: input.project, data: page } }
  }
  if (input.after !== undefined || input.around !== undefined) throw usage("--follow begins with the newest ones.", "Leave out --after and --around.")
  checkInput(operation(name), input, commandName(name))
  // The mark is from before the first look, so nothing is lost between the two. What is heard twice is told once.
  const { mark } = await client.call("projects.status", { project: input.project }, { fields: ["mark"] }), told = openReader(c.flags.json)
  const look = async (first = false): Promise<void> => {
    const { items: page } = await client.call(name, { ...input, limit: input.limit ?? PAGE }), items = told(page), everywhere = input.channel === undefined && input.thread === undefined, places = everywhere && !c.flags.json ? await placesFor(opened, input.project, page) : undefined
    for (const { message, fresh, says } of items) {
      if (c.flags.json) { terminal.stdout.write(`${JSON.stringify(message)}\n`); continue }
      if (fresh) { printMessage(terminal, message, clock, { ...(everywhere ? { among: page, places } : {}), ...(message.edited ? { note: "changed" } : {}) }); terminal.say() }
      else for (const line of says) terminal.say(dim(`${clock(Date.now())}  ${line}  ${message.id}`))
    }
    if (first && !c.flags.json) terminal.say(dim(`${items.length ? "" : "Nobody has written here yet. "}From here on you read it as it is written. Ctrl+C ends this.`))
  }
  await look(true)
  const known = new Set<string>()
  for await (const item of client.follow({ project: input.project, after: mark, types: ["message.", "turn.", "wish."] }) as AsyncIterable<StreamItem>) {
    if ("still" in item) continue
    if (!("gap" in item)) {
      const { type, id } = item.data as Output<"events.stream">
      if (type === "message.posted" && id !== null) { if (known.has(id)) continue; known.add(id) }
    }
    await look()
  }
  return { data: { factory: opened.factory.name } }
})
