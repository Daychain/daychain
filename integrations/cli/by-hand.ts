// Commands that need more than one call, a person at the terminal, or something of this computer. Their names, help and options come from the
// catalogue like all the others; what stands here is only what they do.

import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { hostname, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { Ask, Client, KnownFactory, StreamItem, WayCommand, WayContext } from "../../api/contract"
import { commandName, commandsAt, isBuilt, operation, type Input, type Name, type Output } from "../../api/operations"
import { CallError } from "../../api/ends"
import { bold, dim } from "../../cli/src/terminal"
import { HERE, NoSignIn, openConnections, signInAnew, whereOf, type Desk } from "../src/connections"
import { branchHere, buildsOn, commitsHere, copyBundle, inRepository, makePatch, takeBundle } from "../src/hand-over"
import { knownServers } from "../src/lines"
import { readPlace, serverOf } from "../src/places"
import { down, startedHere, stateFolder, up } from "../src/service"
import { forgetServer, lookAtServer, startBridge, trustServer } from "../src/ssh"
import { Trouble, usage } from "../src/trouble"
import { atMostOf, callIt, projectOf, silent, troubleOf, withFactory, word, type Opened, type Outcome } from "./calls"
import { atTerminal, chooseWord, settle, type Asked } from "./confirm"
import { writeStream } from "./files"
import { checkInput, duration, inputFrom, readInput } from "./input"
import { answerIn, needsWord, optionsFor, prepare, saveFile, shell } from "./made"
import { clock, printData } from "./print"
import { outside } from "./outside"
import { read, readExamples, readMore, write, writeExamples } from "./talk"
import { waitExamples, waitFor, waitMore } from "./wait"

type Run = WayCommand["run"]
type Row = Output<"factories.list">["items"][number]
const desk = (c: WayContext): Desk => openConnections({ env: c.env, surface: "command", timeoutMs: 12_000 })
const say = (c: WayContext, name: Name, data: unknown): void => { if (!c.flags.json) printData(c.terminal, operation(name), data) }

// ── Requests and proofs ──────────────────────────────────────────────────────

/** Where these requests lie. Whoever got a code from an agent does not know from which of their factories it is. */
async function findAsks(c: WayContext, opened: Opened, codes: string[], others: Opened[]): Promise<Asked[]> {
  const found: Asked[] = [], look = async (at: Opened, code: string): Promise<Ask | null> => {
    const answer = await at.client.ask("asks.get", { ask: code })
    if (answer.got === "data") return answer.data
    if (answer.got === "problem" && !["not-found", "wrong"].includes(answer.problem.code)) throw new CallError(answer.problem)
    return null
  }
  for (const code of codes) {
    let ask = await look(opened, code), at = opened
    if (!ask && word(c, "at") === undefined) {
      if (!others.length) for (const factory of await opened.desk.all()) if (!factory.off && factory.id !== opened.factory.id && opened.desk.signInOf(factory, null)) try { others.push({ desk: opened.desk, factory, client: await opened.desk.client(factory, null), at: factory.name }) } catch { /* It cannot be reached now. It is named below. */ }
      for (const other of others) try { if ((ask = await look(other, code))) { at = other; break } } catch { /* The same. */ }
    }
    if (!ask) throw new Trouble(`There is no request ${code} at ${[opened, ...others].map(it => it.factory.name).join(" or ")}.`, others.length ? "It may have ended, or its factory cannot be reached now. daychain asks:list --at <factory> shows what is open there." : commandsAt("daychain asks:list shows what is open.", opened.at ?? null), 1)
    found.push({ opened: at, ask })
  }
  return found
}
const confirm: Run = c => withFactory(c, "asks.settle", async opened => {
  const codes = [...new Set(c.args.flatMap(typed => typed.split(",")).map(typed => typed.trim()).filter(Boolean).map(typed => (typed.toLowerCase().startsWith("ask_") ? typed : typed.toUpperCase())))]
  if (!codes.length) {
    const { items } = await opened.client.call("asks.list", { state: "open" })
    say(c, "asks.list", { items, next: null })
    if (!c.flags.json && items.length) c.terminal.say(commandsAt(`Then: daychain confirm ${items.slice(0, 3).map(item => item.code).join(" ")}`, opened.at ?? null))
    return { data: { factory: opened.factory.name, items } }
  }
  const time = word(c, "for"), minutes = time === undefined ? undefined : /^\d+$/.test(time) ? Number(time) : Math.round(duration(time, "--for") / 60_000)
  if (minutes !== undefined && (minutes < 5 || minutes > 480)) throw usage("--for is between 5m and 8h.", "Leave it out to say yes to this one request.")
  if (word(c, "out") && codes.length > 1) throw usage("--out is for one request at a time.", "Leave it out. What made a file says how to fetch it.")
  const others: Opened[] = []
  try { return await settle(c, await findAsks(c, opened, codes, others), { yes: !c.options["no"], leave: Boolean(c.options["no-wait"]), ...(minutes ? { forMinutes: minutes } : {}), ...(word(c, "out") ? { out: word(c, "out")! } : {}) }) } finally { for (const other of others) other.client.close() }
})

const addProof: Run = c => withFactory(c, "proofs.add", async ({ client, factory }) => {
  const kind = c.args[0]
  if (kind !== "word") {
    const at = factory.place.kind === "https" ? whereOf(factory.place) : null
    throw kind === "passkey" ? new Trouble("A passkey is made in the browser, because it belongs to the factory's address.", at ? `Open ${at} and add it there.` : "Open the factory in the browser and add it there. In the terminal, use a word: daychain proofs:add word") : usage("Which kind? In the terminal it is: daychain proofs:add word", "A passkey is added in the browser.")
  }
  const { items } = await client.call("proofs.list", {}), before = items.some(item => item.kind === "word")
  if (items.length && !before) throw new Trouble("You have a way to say yes already, and it is not a word.", "Add the word in the browser or the app, where you can show that it is you.")
  return atTerminal("Choosing a word", "Nobody but you may know it, so it is typed by hand.", async typed => {
    const proof = before ? (await typed.line("  Your present word (not shown): ", { hidden: true })) ?? "" : null
    if (proof === "") return { code: 1, data: { changed: false } }
    const data = await client.call("proofs.add", { kind: "word", name: c.args[1] ?? "Word for the terminal", answer: await chooseWord(c, typed), ...(proof === null ? {} : { proof }) })
    if (!c.flags.json) c.terminal.say("Your word is set. Do not tell it to an agent.")
    return { data: { factory: factory.name, data } }
  })
})

const signIn: Run = async c => {
  const all = desk(c), factory = await all.need(word(c, "at") ?? null, c.folder), given = c.options["code"]
  if (factory.id === HERE && given === undefined) {
    await signInAnew(all, factory)
    if (!c.flags.json) c.terminal.say("You are signed in at the factory on this computer.")
    return { data: { factory: factory.name, signedIn: true } }
  }
  const { code } = given === undefined ? { code: undefined } : await inputFrom({ in: { type: "object", properties: { code: operation("invites.accept").in.properties!["code"]! } }, command: { args: [] } }, { ...c, args: [] })
  const typed = typeof code === "string" ? code : await atTerminal("The code", "Give it as --code @file, or --code - for standard input.", async line => (await line.line("  The code or link that you were given (not shown): ", { hidden: true })) ?? "")
  return signInWith(c, all, factory, typed, c.args[0])
}
const secretOf = (typed: string): string => { const at = typed.indexOf("#"); if (at < 0) return typed.trim(); const part = new URLSearchParams(typed.slice(at + 1).trim()); return part.get("s") ?? part.get("code") ?? typed.slice(at + 1).trim() }
async function signInWith(c: WayContext, all: Desk, factory: KnownFactory, typed: string, name?: string): Promise<Outcome> {
  if (!typed.trim()) throw usage("The code is missing.", "Whoever runs the factory makes one with daychain invites:create.")
  const client = await all.bare(factory)
  try {
    const { token, device } = await client.call("invites.accept", { code: secretOf(typed), name: name ?? `Command line on ${hostname().replace(/\.local$/, "")}`.slice(0, 120) })
    all.keep(factory, null, token)
    // The sign-in itself is on no screen and in no answer.
    if (!c.flags.json) c.terminal.say(`You are signed in at ${factory.name} as ${device.person}. This device is called ${device.name}.`)
    return { data: { factory: factory.name, signedIn: true, device } }
  } catch (error) { if (error instanceof CallError) throw new Trouble(error.problem.detail, error.problem.next); throw silent(error) ?? error } finally { client.close() }
}

const setSecret: Run = c => withFactory(c, "secrets.set", async opened => {
  const input = await inputFrom(operation("secrets.set"), c)
  if (input["value"] === undefined) input["value"] = c.terminal.stdin.isTTY ? await atTerminal("The value", "Give it as --value @file, or --value - for standard input.", async typed => (await typed.line("  The value (not shown): ", { hidden: true })) ?? "") : (await readInput(c.terminal.stdin)).replace(/\r?\n$/, "")
  checkInput(operation("secrets.set"), input, commandName("secrets.set"))
  return callIt(c, opened, "secrets.set", input)
})

// ── Answering, asking, going on ──────────────────────────────────────────────

/** The question, then the answer as somebody says it: yes, 'no "because …"', or words of their own. */
const answer: Run = c => withFactory(c, "questions.answer", async opened => {
  let [question, ...words] = c.args
  const typed = word(c, "project")
  const { client } = opened, project = c.options["input"] === undefined || typed !== undefined ? await projectOf(c, client) : null, text = word(c, "text")
  if (project && c.terminal.interactive && !c.flags.json && (question === undefined || !/\d/.test(question))) {
    // Whoever does not name the question means the one that is open. It is shown before anything is sent.
    const { items } = await client.call("questions.list", { project, state: "open", limit: 50 })
    if (!items.length) { c.terminal.say("No question waits for an answer."); return { data: { factory: opened.factory.name, sent: false } } }
    if (items.length > 1) throw usage("Which question do you answer?", `Name it first, for example: daychain answer ${items[0]!.id} yes. Open are ${items.slice(0, 12).map(({ id }) => id).join(", ")}.`)
    if (question !== undefined) words = [question, ...words]
    question = items[0]!.id
  }
  if (project && question !== undefined && word(c, "option") === undefined && (words.length || text !== undefined)) {
    const found = await client.ask("questions.get", { project, question }), said = answerIn(found.got === "data" ? found.data.options : [], text === undefined ? words : [...words, text])
    // "--text" beside words that are no option is the same thing twice.
    if (text !== undefined && words.length && said.option === undefined) throw usage("The answer stands there twice.", "Give it behind the question or as --text, and not both.")
    const { text: _, ...rest } = c.options
    c = { ...c, args: [question], options: { ...rest, project, ...(said.option === undefined ? {} : { option: said.option }), ...(said.text === undefined ? {} : { text: said.text }) } }
  } else c = { ...c, args: question === undefined ? [] : [question], options: { ...c.options, ...(words.length ? { text: [...words, ...(text === undefined ? [] : [text])].join(" ") } : {}) } }
  const input = await prepare(c, opened, "questions.answer")
  if (!input) { c.terminal.say("Nothing was sent."); return { code: 1, data: { factory: opened.factory.name, sent: false } } }
  // The project was only filled in here. What comes next names it when somebody had to name it.
  const { project: _, ...rest } = c.options
  return callIt(typed === undefined ? { ...c, options: rest } : c, opened, "questions.answer", input)
})

/** One word is the question. The conversation is then the last one that this person began here, or a new one. */
const ask: Run = c => withFactory(c, "chats.send", async opened => {
  const { client } = opened, [first, second] = c.args, text = second ?? first ?? word(c, "text")
  if (!text) throw usage("What do you want to ask?", "For example: daychain ask \"What held up the search?\"")
  let chat = second === undefined ? undefined : first
  if (chat === undefined) {
    const project = await projectOf(c, client), me = c.options["new"] ? null : (await client.call("me.get", {}, { fields: ["person.id"] })).person?.id, last = me ? (await client.call("chats.list", { project, limit: 50 })).items.filter(item => item.by.id === me).sort((a, b) => b.updated - a.updated)[0] : undefined
    if (c.options["try"]) return callIt(c, opened, "chats.send", { chat: last?.id ?? "a-new-one", text })
    const at = last ?? await client.call("chats.create", { project })
    chat = at.id
    if (!c.flags.json) c.terminal.say(dim(last ? `In the conversation ${JSON.stringify(last.title || last.id)}. --new begins another.` : "This begins a new conversation."))
  }
  const input = { chat, text }
  checkInput(operation("chats.send"), input, "ask")
  if (c.options["try"]) return callIt(c, opened, "chats.send", input)
  const sent = await client.ask("chats.send", input)
  if (sent.got !== "data") { if (sent.got === "problem") throw troubleOf(sent.problem, "chats.send", opened.at); return callIt(c, opened, "chats.get", { chat }) }
  let { reply } = sent.data, code: Outcome["code"] = 0
  if (reply.state === "streaming" && !c.options["no-wait"]) {
    const end = await waitFor({ ...c, flags: { ...c.flags, json: true } }, client, { of: chat, until: "done" }, atMostOf(c), opened.at)
    code = end.code
    reply = (await client.call("chats.get", { chat, limit: 200 })).items.find(item => item.id === reply.id) ?? reply
  }
  if (!c.flags.json) {
    c.terminal.say(reply.state === "streaming" ? commandsAt(`It is being written: daychain wait ${chat}`, opened.at ?? null) : reply.body || reply.error || "It said nothing.")
    for (const item of reply.proposals) if (item.state === "open") { c.terminal.say(); c.terminal.say(`It proposes: ${item.title}`); c.terminal.say(commandsAt(`Say yes with: daychain proposals:confirm ${item.id}`, opened.at ?? null)) }
  }
  return { code: reply.state === "failed" ? 1 : code, data: { factory: opened.factory.name, data: { chat, asked: sent.data.asked, reply } } }
})

/** Every reason has to have been seen, so without them this shows them and asks. */
const resume: Run = c => withFactory(c, "work.resume", async opened => {
  const { client } = opened, named = c.args[0]
  if (c.options["lifts"] !== undefined || c.options["input"] !== undefined) { const input = await prepare(c, opened, "work.resume"); return input ? callIt(c, opened, "work.resume", input) : { code: 1, data: {} } }
  const items = named ? [await client.call("projects.get", { project: named })] : (await client.call("projects.list", { limit: 200 })).items, held = items.filter(item => item.holds.some(hold => hold.liftedBy === "owner")), other = items.filter(item => item.holds.length && !held.includes(item))
  if (!held.length) {
    if (!c.flags.json) { c.terminal.say("Nothing holds the work back that an owner could let go on."); for (const item of other) for (const hold of item.holds) c.terminal.say(`${item.name}: ${hold.says}`, 4) }
    return { code: other.length ? 1 : 0, data: { factory: opened.factory.name, data: { projects: items } } }
  }
  const lifts = [...new Set(held.flatMap(item => item.holds.flatMap(hold => (hold.liftedBy === "owner" ? [hold.reason] : []))))], whole = commandsAt(`daychain resume${named ? ` ${named}` : ""}${lifts.map(reason => ` --lifts ${reason}`).join("")}`, opened.at ?? null)
  if (!c.terminal.interactive || c.flags.json) throw usage(`Say which reasons you saw. ${held.map(item => `${item.name}: ${item.holds.map(hold => hold.says).join(" ")}`).join(" ")}`, whole)
  for (const item of held) { c.terminal.say(bold(item.name)); for (const hold of item.holds) c.terminal.say(`${hold.says}${hold.liftedBy === "owner" ? "" : " This stays."}`, 4) }
  const input = { ...(named ? { project: named } : {}), lifts }
  // Where the factory asks for the word anyway, that is the yes.
  if (!(await needsWord(client, "work.resume", input)) && !(await yesNo("Let the work go on?"))) { c.terminal.say("Nothing was changed."); return { code: 1, data: { factory: opened.factory.name, sent: false } } }
  return callIt(c, opened, "work.resume", input)
})

// ── Following and waiting ────────────────────────────────────────────────────

/** After so long without news, one line says who is still at it. Then after twice as long, up to ten minutes. */
const QUIET_MS = 60_000
const follow: Run = c => withFactory(c, "events.stream", async ({ client, factory, at }) => {
  const input = await inputFrom(operation("events.stream"), c) as Input<"events.stream">, project = word(c, "project"), print = (item: object): void => void c.terminal.stdout.write(`${JSON.stringify(item)}\n`), json = c.flags.json
  const tell = (text: string, more = ""): void => c.terminal.say(`${dim(clock(Date.now()))}  ${text}${more}`), all = c.options["whole"] === true || Boolean(input.types?.length)
  let several = false, heard = Date.now(), quiet = QUIET_MS
  if (!json && input.after === undefined && !input.types?.length) {
    // A story begins with how things stand. What happens from that moment on follows, and nothing in between is lost.
    const now = project ? await client.call("projects.status", { project }) : await client.call("factory.status", {})
    several = "projects" in now && now.projects.length > 1
    for (const line of commandsAt(now.words, at ?? null).split("\n")) c.terminal.say(line)
    c.terminal.say()
    input.after = now.mark
  }
  if (!json) c.terminal.say(dim("From here on it is told as it happens. Ctrl+C ends this, and the work goes on."))
  /** Who is at work now, so that a long silence does not look like a standstill. */
  const still = async (): Promise<string> => {
    const { projects, waiting } = await client.call("factory.status", {}, { fields: ["projects.*.id", "projects.*.state", "projects.*.working", "waiting"] }), busy = (projects ?? []).filter(it => it.working && (!project || it.id === project)).slice(0, 3)
    const agents = (await Promise.all(busy.map(it => client.call("agents.list", { project: it.id!, state: "working", limit: 20 })))).flatMap(({ items }) => items), mine = (waiting ?? []).filter(item => item.you && (!project || item.project === project)).length
    return [agents.map(agent => `${agent.name} is still at ${agent.task ?? agent.goal ?? "it"}, since ${clock(agent.since)}.`).join(" ") || "Nobody works at this moment.", mine > 0 && `${mine === 1 ? "One thing waits" : `${mine} things wait`} for you: ${commandsAt("daychain status", at ?? null)}`].filter(Boolean).join(" ")
  }
  for await (const item of client.follow({ ...input, ...(project ? { project } : {}) }, {}) as AsyncIterable<StreamItem>) {
    if ("still" in item) {
      if (json || Date.now() - heard < quiet) continue
      heard = Date.now(); quiet = Math.min(quiet * 2, 600_000)
      try { tell(dim(await still())) } catch { /* It does not answer now. The stream says so by itself when it breaks. */ }
      continue
    }
    if ("gap" in item) { if (json) print({ gap: true, mark: item.mark }); else c.terminal.say(dim("Some of it was missed. daychain status shows how it stands now.")); continue }
    const event = item.data as Output<"events.stream">
    if (json) { print(event); continue }
    if (event.small && !all) continue
    heard = Date.now(); quiet = QUIET_MS
    c.terminal.say(`${dim(clock(event.at))}  ${event.says}${event.project && several ? dim(`  ${event.project}`) : ""}`)
    const flag = several && event.project ? ` --project ${event.project}` : "", now = event.type === "question.asked" ? `Answer it with: daychain answer ${event.id}${flag}` : event.type === "goal.done" ? `See what it can do now: daychain goals:get ${event.id}${flag}` : null
    if (now) c.terminal.say(commandsAt(now, at ?? null), 9)
  }
  return { data: { factory: factory.name } }
})

const wait: Run = c => withFactory(c, "events.wait", async ({ client, factory, at }) => {
  const input = await inputFrom(operation("events.wait"), c) as Input<"events.wait">, named = word(c, "project"), { seconds: _seconds, ...rest } = input
  checkInput(operation("events.wait"), input, "wait")
  const end = await waitFor(c, client, { ...rest, ...(named ? { project: named } : {}) }, atMostOf(c), at)
  return { code: end.code, data: { factory: factory.name, data: end.data } }
})

// ── Work that goes over and comes back ───────────────────────────────────────

const handOver: Run = c => withFactory(c, "work.hand_over", async opened => {
  const name = "work.hand_over" as const, it = operation(name), input = await inputFrom(it, c), { client } = opened
  input["project"] ??= await projectOf(c, client)
  checkInput(it, input, commandName(name))
  if (input["file"] === undefined && input["branch"] === undefined && !c.options["no-changes"]) {
    const { branch } = await client.call("projects.get", { project: String(input["project"]) }), patch = makePatch(c.env, c.folder, { branch: branch || null })
    if (!c.flags.json) {
      c.terminal.say(patch.files.length ? bold(`These changes go along, compared with ${patch.base.slice(0, 10)}:`) : "There are no changes to take along.")
      for (const file of patch.files) c.terminal.say(`${file.path}  ${file.added === null ? "binary" : `+${file.added} -${file.removed}`}`, 4)
      if (patch.left.length) { c.terminal.say("Left out, because it looks like a secret:"); for (const path of patch.left) c.terminal.say(path, 4) }
    }
    if (c.options["show"]) { if (!c.flags.json) c.terminal.stdout.write(patch.patch); return { data: { changes: patch.files, left: patch.left, base: patch.base, sent: false } } }
    if (patch.files.length) {
      if (!c.flags.yes) {
        if (!c.terminal.interactive) return refuse(c, "Nobody said that these files may be sent.", "Look at the list, then run it again with --yes, or with --no-changes to send only the words.", { changes: patch.files, left: patch.left })
        if (!(await yesNo("Send them to the factory?"))) { c.terminal.say("Nothing was sent."); return { code: 1, data: { sent: false } } }
      }
      if (!c.options["try"]) { input["file"] = (await client.send({ name: "changes.patch", for: "handover" }, new Blob([patch.patch]))).file; input["commit"] = patch.base }
    }
  }
  return callIt(c, opened, name, input)
})
const refuse = (c: WayContext, message: string, next: string, more: object = {}): Outcome => { if (!c.flags.json) { c.terminal.complain(message); c.terminal.complain(next) } return { code: 3, data: { error: { message, next }, ...more } } }
const yesNo = (question: string): Promise<boolean> => atTerminal("This", "Run it again with --yes.", async typed => /^y(es)?$/i.test((await typed.line(`  ${question} y/N: `))?.trim() ?? ""))

const result: Run = c => withFactory(c, "projects.result", async opened => {
  const input = await prepare(c, opened, "projects.result")
  if (!input) return { code: 1, data: {} }
  if (c.options["out"]) return saveFile(c, opened, "projects.result", input)
  input["have"] ??= commitsHere(c.env, c.folder)
  if (!inRepository(c.env, c.folder)) return copyWork(c, opened.client, input as Input<"projects.result">)
  return takeWork(c, opened.client, input as Input<"projects.result">)
})
async function takeWork(c: WayContext, client: Client, input: Input<"projects.result">): Promise<Outcome> {
  let fields: Output<"projects.result"> | null = null
  const branch = await fetchWork(c, client, input, found => { fields = found })
  if (!c.flags.json) { c.terminal.say(`The work is here as the branch ${bold(branch)}. Your files are as they were.`); c.terminal.say(`Look at it: git diff HEAD...${branch}    Take it: git merge ${branch}`) }
  return { data: { data: fields, branch } }
}
/** Brings a branch of the factory into this repository. Its name here. */
async function fetchWork(c: WayContext, client: Client, input: Input<"projects.result">, tell: (fields: Output<"projects.result">) => void = () => {}): Promise<string> {
  const aside = mkdtempSync(join(tmpdir(), "daychain-work-"))
  try {
    const answer = await client.file("projects.result", input), file = await writeStream(answer as never, { folder: aside, file: "work.bundle" }, c.terminal.stdout), fields = answer.fields as Output<"projects.result">
    tell(fields)
    return takeBundle(c.env, c.folder, file.file!, fields)
  } finally { rmSync(aside, { recursive: true, force: true }) }
}

/** Where no repository is, the project comes as a folder of its own, so that somebody can try it. Nothing that is there is written over. */
async function copyWork(c: WayContext, client: Client, input: Input<"projects.result">): Promise<Outcome> {
  const into = join(c.folder, input.project.replaceAll(/[^\w.-]+/g, "-"))
  if (existsSync(into)) throw usage(`There is a folder ${into} already.`, "Run daychain result inside it to get what is new, or in another folder for a new copy.")
  const aside = mkdtempSync(join(tmpdir(), "daychain-work-"))
  try {
    const answer = await client.file("projects.result", input), file = await writeStream(answer as never, { folder: aside, file: "work.bundle" }, c.terminal.stdout), fields = answer.fields as Output<"projects.result">
    const starts = copyBundle(c.env, c.folder, file.file!, fields, into)
    if (!c.flags.json) {
      c.terminal.say(`A copy of the project is here now: ${bold(into)}`)
      if (starts) c.terminal.say(starts === "readme" ? "The file README.md in it says how to start it." : `Start it with: cd ${/^[\w./-]+$/.test(into) ? into : JSON.stringify(into)} && ${starts.command}`)
      c.terminal.say("Outside the factory it runs with your rights on this computer, and not in a closed one.")
    }
    return { data: { data: fields, folder: into } }
  } finally { rmSync(aside, { recursive: true, force: true }) }
}

const take: Run = c => withFactory(c, "work.take", async opened => {
  const input = await prepare(c, opened, "work.take")
  if (!input) return { code: 1, data: {} }
  const taken = await callIt(c, opened, "work.take", input), at = (taken.data["data"] ?? null) as Output<"work.take"> | null
  if (taken.code || !at?.branch || !inRepository(c.env, c.folder)) return taken
  // What this repository has already needs no way over the line.
  const branch = branchHere(c.env, c.folder, at) ?? await fetchWork(c, opened.client, { project: String(input["project"]), branch: at.branch, have: commitsHere(c.env, c.folder) })
  if (!c.flags.json) c.terminal.say(`The work so far is here as the branch ${bold(branch)}. Go on with it: git switch ${branch}\nWhen you are done: daychain work:return ${at.piece}`)
  return { data: { ...taken.data, branch } }
})
const giveBack: Run = c => withFactory(c, "work.return", async opened => {
  const input = await prepare(c, opened, "work.return"), { client } = opened
  if (!input) return { code: 1, data: {} }
  if (input["file"] === undefined && input["branch"] === undefined && !c.options["no-changes"]) {
    const project = String(input["project"]), piece = String(input["piece"]), { branch } = await client.call("projects.get", { project }), { taken } = piece.startsWith("G") ? (await client.call("goals.get", { project, goal: piece })).goal : (await client.call("tasks.get", { project, task: piece })).task
    // Everything since it was taken, when the work here goes on from that. Otherwise everything that the project's branch does not have.
    const patch = makePatch(c.env, c.folder, { branch: branch || null, ...(taken && buildsOn(c.env, c.folder, taken.commit) ? { base: taken.commit } : {}) })
    if (patch.files.length) { input["file"] = (await client.send({ name: "changes.patch", for: "handover" }, new Blob([patch.patch]))).file; input["commit"] = patch.base }
  }
  return callIt(c, opened, "work.return", input)
})

const sendFile: Run = c => withFactory(c, "files.send", async ({ client, factory }) => {
  const path = resolve(c.folder, c.args[0] ?? ""), kind = word(c, "for")
  let size
  try { const found = statSync(path); if (!found.isFile()) throw new Error(); size = found.size } catch { throw usage(`There is no file ${c.args[0] ? path : ""}.`.replace(" .", "."), "daychain files:send <file> --for handover") }
  const input = { name: path.split("/").at(-1)!, for: kind ?? "handover" }
  checkInput(operation("files.send"), input, commandName("files.send"))
  const data = await client.send(input as Input<"files.send">, Bun.file(path))
  if (data.bytes !== size) throw new Trouble("The factory got another number of bytes than the file has.", "It may have changed while it was sent. Send it again.")
  say(c, "files.send", data)
  return { data: { factory: factory.name, data } }
})

// ── The factory on this computer ─────────────────────────────────────────────

/** What systemd starts is not started or stopped by somebody's login. */
async function notOfServer(c: WayContext): Promise<void> {
  const known = await desk(c).all()
  if (!known.some(it => it.id === HERE)) throw new Trouble("The factory of this server is started and stopped by the server itself.", "sudo daychain server:status shows how it is. daychain pause stops new work.")
}
const start: Run = async c => {
  await notOfServer(c)
  const { log, already, ...data } = await up(c.env, { wait: !c.options["no-wait"] })
  if (!c.flags.json) { c.terminal.say(already ? `The factory is on already, at ${data.address}.` : data.running ? `The factory is on, at ${data.address}.` : "The factory is starting."); if (!data.running) c.terminal.say(dim(`Log: ${log}`)); c.terminal.say(data.running ? "How it stands, and what comes next: daychain status" : "See whether it is there: daychain status") }
  return { data: { data } }
}
const stop: Run = async c => {
  await notOfServer(c)
  const home = stateFolder(c.env), all = desk(c), factory = (await all.all()).find(it => it.id === HERE)!
  if (startedHere(c.env, home) !== null && !c.options["now"]) {
    let working = 0
    try { const client = await all.client(factory, null); try { working = (await client.call("factory.status", {}, { fields: ["working"] })).working } finally { client.close() } } catch { /* It does not answer. Then there is nothing to ask it about. */ }
    if (working > 0 && !c.flags.yes) {
      const says = `${working === 1 ? "One agent is" : `${working} agents are`} at work. What they are doing now is lost and done again later.`
      if (!c.terminal.interactive) return refuse(c, says, "daychain pause lets them finish first. --now or --yes stops all the same.", { working })
      c.terminal.say(says)
      if (!(await yesNo("Stop the factory all the same?"))) { c.terminal.say("It goes on."); return { code: 1, data: { data: { running: true } } } }
    }
  }
  const was = await down(c.env)
  if (!c.flags.json) c.terminal.say(was ? "The factory is off." : "The factory was not running.")
  return { data: { data: { running: false } } }
}

// ── The list of factories ────────────────────────────────────────────────────

async function rowOf(all: Desk, factory: KnownFactory, first: string | null): Promise<Row> {
  let state: Row["state"] = "unknown"
  if (factory.off) state = "off"
  else try {
    const signed = all.signInOf(factory, null), client = signed ? await all.client(factory, null) : await all.bare(factory)
    try { const answer = await client.ask(signed ? "factory.about" : "factory.health", {}, { signal: AbortSignal.timeout(15_000) }); state = answer.got === "data" ? signed || factory.place.kind === "here" ? "connected" : "signed-out" : answer.got === "problem" && answer.problem.code === "signed-out" ? "signed-out" : "unknown" } finally { client.close() }
  } catch (error) { state = error instanceof NoSignIn ? "signed-out" : silent(error) || (error as Trouble).code === 5 ? "away" : "unknown" }
  return { name: factory.name, where: whereOf(factory.place), way: factory.place.kind, state, isDefault: factory.id === first }
}
const defaultOf = async (all: Desk, folder: string): Promise<string | null> => (await all.find(null, folder))?.id ?? null
const listFactories: Run = async c => {
  const all = desk(c), first = await defaultOf(all, c.folder), items = await Promise.all((await all.all()).map(factory => rowOf(all, factory, first))), data = { items, next: null, mark: null }
  if (!c.flags.json) for (const item of items) c.terminal.say(`${bold(item.name)}  ${item.state}${item.isDefault ? "  (used when none is named)" : ""}${item.where === "here" ? "" : dim(`  ${item.where}`)}`)
  return { data: { data } }
}
const one = async (c: WayContext, all: Desk, factory: KnownFactory): Promise<Outcome> => { const data = await rowOf(all, factory, await defaultOf(all, c.folder)); return { data: { data } } }

const addFactory: Run = async c => {
  const typed = c.args[0]?.trim() ?? "", all = desk(c), hash = typed.indexOf("#"), bare = (hash < 0 ? typed : typed.slice(0, hash)).replace(/\/join\/?$/, ""), place = readPlace(bare, stateFolder(c.env)), named = word(c, "name")
  if (!typed) throw usage("Where is it?", "For example: daychain factories:add anna@factory.example.com, or an address with https.")
  if (!place) throw usage(`${JSON.stringify(typed.slice(0, 200))} is no place of a factory.`, "Write a login on a server such as anna@factory.example.com, an address such as https://factory.example.com, or here.")
  if (place.kind === "here") return one(c, all, (await all.all())[0]!)
  if (place.kind === "https") {
    if (!(await agreed(c, [`You will reach ${bold(whereOf(place))}. Whoever runs that address gets what you send there.`]))) return { code: 1, data: { added: false } }
  } else {
    const ssh = { env: c.env, known: knownServers(c.env), timeoutMs: 15_000, ...(c.env["DAYCHAIN_SSH"] ? { program: c.env["DAYCHAIN_SSH"] } : {}) }, key = await lookAtServer(place, ssh)
    if (key) {
      if (!(await agreed(c, [`${bold(serverOf(place))} is new to this computer. It shows this key:`, `    ${key.kind}  ${key.fingerprint}`, "Compare it with what whoever runs the server tells you. On the server: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub"]))) return { code: 1, data: { added: false } }
      trustServer(place, key, ssh.known)
    }
    if (!place.factory) {
      const bridge = await startBridge(place, null, ssh), found = "factories" in bridge.hello ? bridge.hello.factories : []
      bridge.close()
      if (found.length !== 1) throw usage(found.length ? `There are ${found.length} factories on ${serverOf(place)}.` : `There is no factory on ${serverOf(place)}.`, found.length ? `Name one: ${found.map(it => `${typed}/${it.short}`).join(", ")}.` : "Whoever runs the server can set one up with daychain server:install.")
      place.factory = found[0]!.short
    }
  }
  const factory = await all.add({ name: named ?? (place.kind === "ssh" ? place.factory : place.host.split(".")[0]!), place, off: false, key: null })
  if (!c.flags.json) c.terminal.say(`${bold(factory.name)} is in your list.`)
  if (hash >= 0) return signInWith(c, all, factory, typed)
  if (!all.signInOf(factory, null) && !c.flags.json) c.terminal.say(`Sign in with a code from there: daychain sign-in --at ${JSON.stringify(factory.name)}`)
  return one(c, all, factory)
}
/** Trusting a place is for a person. Without one at the terminal nothing is added. */
async function agreed(c: WayContext, lines: string[]): Promise<boolean> {
  if (!c.terminal.interactive || c.flags.json) throw new Trouble(`A person has to say that this place is right. ${lines.map(line => line.trim()).join(" ").replace(/\x1b\[[\d;]*m/g, "")}`, "Run the same command in a terminal.", 3)
  for (const line of lines) c.terminal.say(line)
  if (await yesNo("Is that right?")) return true
  c.terminal.say("Nothing was added.")
  return false
}

const changed = (how: (c: WayContext, all: Desk, factory: KnownFactory) => Promise<KnownFactory>): Run => async c => {
  const all = desk(c), factory = await how(c, all, await all.need(c.args[0] ?? null, c.folder)), row = await rowOf(all, factory, await defaultOf(all, c.folder))
  say(c, "factories.use", row)
  return { data: { data: row } }
}
const removeFactory: Run = async c => {
  const all = desk(c), factory = await all.need(c.args[0] ?? null, c.folder)
  if (factory.app) throw new Trouble(`${factory.name} is in the list of the app.`, "Remove it there.")
  if (factory.id === HERE) throw new Trouble("The factory on this computer is always found. It cannot be taken off the list.", "daychain factories:switch home --no-on hides it.")
  let signedOutThere = false
  // Whoever has the server's key file later cannot use what was left behind there. When it does not answer, it is taken off here all the same.
  try {
    const client = await all.client(factory, null)
    try { const me = await client.call("me.get", {}), device = (me as { device?: { id?: string } | null }).device?.id; if (device) signedOutThere = (await client.ask("tokens.revoke", { token: device })).got === "data" } finally { client.close() }
  } catch {}
  await all.remove(factory.id)
  if (factory.place.kind === "ssh" && !(await all.all()).some(it => it.place.kind === "ssh" && serverOf(it.place) === serverOf(factory.place as never))) forgetServer(factory.place, knownServers(c.env))
  if (!c.flags.json) { c.terminal.say(`${factory.name} is off your list.`); if (!signedOutThere) c.terminal.say("The sign-in of this computer may still be known there. It can be ended there with daychain tokens:revoke.") }
  return { data: { data: { signedOutThere } } }
}

// ── The list ─────────────────────────────────────────────────────────────────

const hand: Partial<Record<Name, Partial<WayCommand> & { run: Run }>> = {
  "asks.settle": { run: confirm, takes: "[code...]", more: "It shows what would happen, in the factory's words, and reads your word from the terminal without showing it. An agent cannot do this for you. Several codes are shown together, and one word answers all that lie at the same factory. A code is looked for in every factory of your list. Then it waits for what the yes began, and says what came of it. Without a code it lists what is open.", options: { out: { takes: "<file>", about: "Where to write the file that comes of it. A file that is there is never replaced" }, "no-wait": { about: "Do not wait for what the yes begins" }, no: { about: "Say no. That needs no word" }, for: { takes: "<time>", about: "Say yes to the same request again for so long, 5m to 8h. Only for what can be undone" } }, examples: ["daychain confirm K7QM", "daychain confirm K7QM,AB2D", "daychain confirm K7QM --no", "daychain confirm K7QM --out record.jsonl", "daychain confirm K7QM --for 2h"] },
  "invites.accept": { run: signIn, takes: "[name]", examples: ["daychain sign-in --at garden", "daychain sign-in \"MacBook of Anna\" --at garden --code - < code.txt"] },
  "proofs.add": { run: addProof, takes: "<kind> [name]", options: {}, more: "The word shows that a person is there when something needs your yes. It is typed twice and shown nowhere. A passkey is added in the browser.", examples: ["daychain proofs:add word"] },
  "secrets.set": { run: setSecret, more: "The value is not shown while you type. It can also come from another program, for example: pbpaste | daychain key:add ACME_MODELS", examples: ["daychain key:add ACME_MODELS"] },
  ...outside,
  "questions.answer": { run: answer, takes: "[question] [answer...]", more: "At a terminal it shows the question first. An answer can have a reason or a note behind it. Money, law, promises to customers, data, protection and releases are decided by an owner.", examples: ["daychain answer Q3", "daychain answer Q3 yes", "daychain answer Q3 no 'because the prices are missing'", "daychain answer Q3 Yes --seen <seen>", "daychain answer Q3 'Yes, with a note that it is sold out.' --seen <seen>"] },
  "chats.send": { run: ask, takes: "[chat] <text>", more: "With the question alone it goes on in the last conversation that you began about this project, or begins one. It waits for the answer.", options: { new: { about: "Begin a new conversation" }, "no-wait": { about: "Do not wait for the answer" }, "at-most": { takes: "<time>", about: "How long to wait at most, for example 5m" }, try: { about: "Change nothing and say what would happen" } }, examples: ["daychain ask 'What held up the search?'", "daychain ask ch_2 'And since when?'"] },
  "messages.post": { run: write, takes: "<to> <text...>", examples: writeExamples! },
  "messages.list": { run: read, takes: "[room]", options: { ...optionsFor("messages.list"), follow: { about: "Stay, and show what is written from here on" } }, more: readMore, examples: readExamples! },
  "work.resume": { run: resume, more: "Without --lifts it shows why the work is held and asks you. What a person stopped goes on after your word.", examples: ["daychain resume", "daychain resume garden-shop --lifts person"] },
  "events.stream": { run: follow, examples: ["daychain follow", "daychain follow --types goal. --types question.", "daychain follow --json | jq -r .says"] },
  "events.wait": { run: wait, more: waitMore, examples: waitExamples! },
  "work.hand_over": { run: handOver, more: "It compares your folder with the project's branch, shows every file first, and changes nothing in your folder. Files that look like secrets stay here. The factory's agents begin with these changes.", examples: ["daychain work:hand-over 'Finish the search box' --text 'The box is there. Results are not sorted yet.'"] },
  "work.take": { run: take }, "work.return": { run: giveBack },
  "projects.result": { run: result, about: "Gives you the finished work: a copy of the project to try, or a branch in the repository you are in", more: "In a folder that is in no repository it makes a copy of the project in a folder of its own. In a repository it becomes a branch, and your files and your branch stay as they are.", examples: ["daychain result", "daychain result --out work.bundle"] },
  "files.send": { run: sendFile, takes: "<file>", options: { for: { takes: "<handover|project>", about: "What it is for. Usually handover" } }, examples: ["daychain files:send changes.patch --for handover"] },
  "factory.start": { run: start, examples: ["daychain up", "daychain up --no-wait"] }, "factory.stop": { run: stop, examples: ["daychain down", "daychain down --now"] },
  "factories.list": { run: listFactories, examples: ["daychain factories:list"] }, "factories.add": { run: addFactory, examples: ["daychain factories:add anna@factory.example.com", "daychain factories:add https://factory.example.com --name garden"] },
  "factories.rename": { run: changed((c, all, factory) => all.change(factory.id, it => { it.name = c.args[1] ?? "" })) },
  "factories.use": { run: changed(async (c, all, factory) => { await all.use(factory.id, c.options["here"] ? c.folder : null); return factory }) },
  "factories.switch": { run: changed((c, all, factory) => { if (!c.options["on"] && !c.options["no-on"]) throw usage("On or off?", "daychain factories:switch <factory> --on, or --no-on"); return all.change(factory.id, it => { it.off = !c.options["on"] }) }) },
  "factories.remove": { run: removeFactory },
}
/** Options that only the command has. */
const extra: Partial<Record<Name, WayCommand["options"]>> = { "events.stream": { whole: { about: "Also the small steps, such as what agents write to each other" } }, "work.hand_over": { "no-changes": { about: "Send only the words" }, show: { about: "Only show the changes that would go along" } }, "work.return": { "no-changes": { about: "Give it back without changes" } } }

export const byHand = (built = isBuilt): [Name, WayCommand][] => (Object.entries(hand) as [Name, Partial<WayCommand> & { run: Run }][]).filter(([name]) => built(operation(name))).map(([name, own]) => {
  const made = shell(name), general = Object.fromEntries(Object.entries(made.options ?? {}).filter(([option]) => ["at", "project"].includes(option))), options: WayCommand["options"] = { ...(own.options ?? made.options), ...(own.options ? general : {}), ...extra[name] }
  // The factory holds one call for so many seconds. The command asks again and has a limit of its own.
  if (name === "events.wait") { delete options["seconds"]; options["at-most"] = { takes: "<time>", about: "How long at most, for example 30m" } }
  return [name, { ...made, ...own, options }]
})
