// A person's yes at the terminal. It shows the request as the factory worded it and reads the person's word from the terminal itself. A program
// that runs commands has mostly no terminal, and does not know the word. Nothing on the command line can take its place, also not --yes.

import type { Ask, Client, Problem, WayContext } from "../../api/contract"
import { CallError } from "../../api/ends"
import { commandsAt, isName, operation, type Output } from "../../api/operations"
import { Stopped } from "../../cli/src/ask"
import { bold, dim, yellow } from "../../cli/src/terminal"
import { signInAnew } from "../src/connections"
import { fetchFor } from "../src/programs"
import { Trouble } from "../src/trouble"
import { instead } from "./after"
import { followJob, nextOf, type Opened, type Outcome } from "./calls"
import type { Written } from "./files"
import { clock, pointed, printData } from "./print"
import { openTyped, type Typed } from "./typed"
import { waitFor } from "./wait"

/** The service refuses a shorter one. */
export const WORD_LEAST = 12

let terminalOf = openTyped
/** Tests give another terminal. */
export const useTyped = (other: typeof openTyped): (() => void) => { const before = terminalOf; terminalOf = other; return () => { terminalOf = before } }

/** Runs `work` with the terminal itself, or says why that cannot be. */
export async function atTerminal<T>(what: string, next: string, work: (typed: Typed) => Promise<T>): Promise<T> {
  const typed = terminalOf()
  if (!typed) throw new Trouble(`${what} needs a terminal with a person at it.`, next, 3)
  try { return await work(typed) } finally { typed.close() }
}

/** What the factory says stands apart from what the program says, because only the first is true for certain. `own`: whoever asked has just typed it here. */
export function showAsk(c: WayContext, ask: Ask, factory: string, own = false): void {
  const { terminal } = c
  if (own) {
    terminal.say(bold("With your yes this happens:"))
    for (const line of pointed(ask.does)) terminal.say(line, 4)
    if (ask.costs) terminal.say(`Costs: ${ask.costs}`, 4)
    return
  }
  const who = `${ask.by.name}${ask.by.for && !ask.by.name.endsWith(` for ${ask.by.for}`) ? ` for ${ask.by.for}` : ""}`
  terminal.say(`${bold(who)} asks ${factory}${ask.project ? `, project ${ask.project}` : ""}. Code ${bold(ask.code)}.`)
  terminal.say()
  terminal.say("What happens after a yes:")
  for (const line of ask.does) terminal.say(line, 4)
  terminal.say(`Costs: ${ask.costs ?? "nothing that is known"}`, 4)
  if (ask.words) {
    terminal.say()
    terminal.say(dim(`${ask.by.kind === "program" ? "The program" : ask.by.name} says about it. The factory has not checked this:`))
    for (const line of ask.words.split("\n")) terminal.say(dim(`| ${line}`), 4)
  }
  terminal.say()
  terminal.say(dim(`Open until ${clock(ask.ends)}.`))
}

const SETTLED: Record<Ask["state"], string> = { open: "It is open.", yes: "It was answered with yes.", no: "It was answered with no.", ended: "Nobody answered in time, so nothing was done.", stale: "The world changed since it was made, so nothing was done. It has to be asked again.", withdrawn: "It was taken back." }

/** One request at the factory where it lies. */
export type Asked = { opened: Opened; ask: Ask }
export type Yes = { yes: boolean; forMinutes?: number; /** Where a file goes that comes of it. */ out?: string; /** Do not wait for what it began. */ leave?: boolean; /** Whoever says yes has just typed the command that needs it. */ own?: boolean; /** Whoever calls this goes on with what came of it. A sign-in for a program is then on no screen. */ quiet?: boolean }
const isThing = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The file that a job or a request has made, written where the person wants it. */
async function fetchFile(c: WayContext, { client }: Opened, of: string, out: string): Promise<Written> {
  const { writeStream } = await import("./files"), written = await writeStream(await client.file("files.get", { of }) as never, { folder: c.folder, file: out }, c.terminal.stdout)
  if (!c.flags.json) c.terminal.say(`${written.file} (${written.bytes.toLocaleString("en")} bytes)`)
  return written
}
/** After a yes: how it ended, what came of it and where a file is. "Done." alone says none of that. */
async function follow(c: WayContext, opened: Opened, after: Ask, o: Yes): Promise<Outcome> {
  const { terminal } = c, { client } = opened, at = opened.at ?? null, tell = (line: string): void => { if (!c.flags.json) terminal.say(commandsAt(line, at)) }
  if (after.carried === "running" && !o.leave) { await waitFor({ ...c, flags: { ...c.flags, json: true } }, client, { of: after.id, until: "done" }, null, at); after = await client.call("asks.get", { ask: after.id }) }
  const result = isThing(after.result) ? after.result : null, problem = isThing(result?.["problem"]) ? result["problem"] as unknown as Problem : null, data = { factory: opened.factory.name, ask: after }
  if (after.carried === "failed" || after.carried === "unknown") {
    if (!c.flags.json) {
      terminal.complain(after.carried === "failed" ? "You said yes, and it could not be done." : "You said yes, and nobody can tell whether it was done. Look at how things stand before you ask again.")
      if (problem) { terminal.complain(problem.detail); terminal.complain(nextOf(problem, isName(after.operation) ? after.operation : null, at)) }
    }
    return { code: 1, data }
  }
  if (after.carried === "running") { tell(`It is being carried out: daychain wait ${after.code}`); return { data } }
  const begun = isThing(result?.["job"]) ? result["job"] as unknown as Output<"jobs.get"> : null
  if (begun) {
    if (o.leave) { tell("Yes. It begins now."); tell(`It goes on by itself: daychain wait ${begun.id}`); return { data } }
    const { code, job } = await followJob({ ...c, options: {} }, opened, begun, { stay: true }), file = job.state === "done" && o.out ? await fetchFile(c, opened, job.id, o.out) : null
    return { code, data: { ...data, job, ...(file ? { file } : {}) } }
  }
  const file = isThing(result?.["file"]) ? result["file"] as { name: string } : null
  if (file) {
    if (o.out) return { data: { ...data, file: await fetchFile(c, opened, after.id, o.out) } }
    tell(`Done. It made the file ${file.name}. Fetch it with: daychain files:get ${after.code} --out ${/^[\w.-]+$/.test(file.name) ? file.name : "<file>"}`)
    return { data }
  }
  const name = isName(after.operation) ? after.operation : null, where = { ...(name ? { name } : {}), factory: at, project: typeof c.options["project"] === "string" ? c.options["project"] : o.own ? null : after.project }, shows = result !== null && name !== null && !o.quiet
  if (!shows || !instead(name, result, where).length) tell("Done.")
  if (!c.flags.json && shows && Object.keys(result).length) printData(terminal, operation(name), result, where)
  return { data }
}

/** Shows the requests and settles them. `yes: false` needs no proof and no terminal. Several are shown before one word answers them all. */
export async function settle(c: WayContext, asked: Asked[], o: Yes): Promise<Outcome> {
  const { terminal } = c, open = asked.filter(({ ask }) => ask.state === "open"), ends: Outcome[] = []
  /** The exit code of the first that did not end well, and all of them as data. One alone is not a list. */
  const together = (): Outcome => (asked.length === 1 ? ends[0]! : { code: ends.find(end => end.code)?.code ?? 0, data: { asks: ends.map(end => end.data) } })
  const done = async ({ opened, ask }: Asked, after: Ask, yes: boolean): Promise<void> => {
    if (!c.flags.json) { terminal.say(); if (asked.length > 1) terminal.say(bold(ask.code)) }
    if (after.state === "yes") { await fetchFor(opened.desk, opened.factory, opened.client, after.id); if (yes) { ends.push(await follow(c, opened, after, o)); return } }
    if (!c.flags.json) terminal.say(SETTLED[after.state])
    ends.push({ code: after.state === (yes ? "yes" : "no") ? 0 : 1, data: { factory: opened.factory.name, ask: after } })
  }
  for (const [i, { opened, ask }] of asked.entries()) {
    if (c.flags.json) continue
    if (i) { terminal.say(); terminal.say(dim("────")) }
    showAsk(c, ask, opened.factory.name, o.own)
    if (ask.state !== "open") terminal.say(SETTLED[ask.state])
  }
  for (const { opened, ask } of asked) if (ask.state !== "open") ends.push({ code: ask.state === "yes" ? 0 : 1, data: { factory: opened.factory.name, ask } })
  if (!open.length) return together()
  const no = async (): Promise<Outcome> => { for (const it of open) await done(it, await it.opened.client.call("asks.settle", { ask: it.ask.id, seen: it.ask.seen, yes: false }), false); return together() }
  const left = (): Outcome => { for (const { opened, ask } of open) ends.push({ code: 3, data: { factory: opened.factory.name, ask } }); return together() }
  if (!o.yes) return no()
  // With --json nothing is shown, and nobody says yes to something that was not shown.
  if (c.flags.json) return left()
  const codes = asked.map(({ ask }) => ask.code).join(" "), at = asked[0]!.opened.at ?? null
  return atTerminal("A yes", `In a terminal: ${asked.length === 1 && open[0]!.ask.ways.length ? open[0]!.ask.ways.map(way => commandsAt(way, at)).join("   or in the browser: ") : commandsAt(`daychain confirm ${codes}`, at)}`, async typed => {
    // Each factory has a word of its own.
    for (const opened of new Set(open.map(it => it.opened))) {
      const here = open.filter(it => it.opened === opened)
      if (!(await hasWord(opened.client))) await firstWord(c, opened, typed)
      const what = here.length === 1 ? "yes" : `yes to all ${here.length}`
      for (let tries = 1, answer: string | null = null, at = 0; at < here.length;) {
        answer ??= await typed.line(`  Your word${asked.some(it => it.opened !== opened) ? ` for ${opened.factory.name}` : ""} means ${what}, "no" means no, Return alone leaves ${here.length === 1 ? "it" : "them"} open. Nothing is shown while you type: `, { hidden: true })
        if (!answer) { if (!c.flags.json) terminal.say(`Left open. Nothing was done. Until ${clock(Math.min(...here.map(({ ask }) => ask.ends)))} it can still be answered with: ${commandsAt(`daychain confirm ${here.map(({ ask }) => ask.code).join(" ")}`, opened.at ?? null)}`); for (const { ask } of here) ends.push({ code: 3, data: { factory: opened.factory.name, ask } }); break }
        const it = here[at]!, yes = answer.toLowerCase() !== "no"
        try {
          await done(it, await opened.client.call("asks.settle", { ask: it.ask.id, seen: it.ask.seen, yes, ...(yes ? { proof: { kind: "word", answer } } : {}), ...(yes && o.forMinutes ? { for: o.forMinutes } : {}) }), yes)
          at++
        } catch (error) {
          // A wrong word can be a slip of the finger. The factory counts them and locks after five.
          if (!(error instanceof CallError) || !error.problem.at?.startsWith("proof") || tries++ >= 3) throw error
          terminal.complain(error.problem.detail)
          answer = null
        }
      }
    }
    return together()
  })
}
/** The person who asked for it sits here, so the yes can follow at once. */
export const confirmHere = (c: WayContext, opened: Opened, ask: Ask): Promise<Outcome> => settle(c, [{ opened, ask }], { yes: true, own: true, ...(typeof c.options["out"] === "string" ? { out: c.options["out"] } : {}) })

export const hasWord = async (client: Client): Promise<boolean> => (await client.call("proofs.list", {})).items.some(proof => proof.kind === "word")

/** Chooses a word: twice the same, long enough. */
export async function chooseWord(c: WayContext, typed: Typed): Promise<string> {
  for (;;) {
    const first = await typed.line(`  A new word of at least ${WORD_LEAST} characters, several words are best: `, { hidden: true })
    if (!first) throw new Stopped("Stopped. No word was chosen.")
    if ([...first].length < WORD_LEAST) { c.terminal.say(yellow(`That has ${[...first].length} characters. It needs ${WORD_LEAST}.`)); continue }
    if ((await typed.line("  The same again: ", { hidden: true })) === first) return first
    c.terminal.say(yellow("Those were two different ones."))
  }
}
/** For the first word, the factory wants a sign-in that is new. On this computer that is made at once, and `opened` goes on with it. */
async function firstWord(c: WayContext, opened: Opened, typed: Typed): Promise<void> {
  c.terminal.say()
  c.terminal.say("You have no word yet. It shows the factory that a person is there and not a program in your account. Do not use one of your passwords, and do not tell it to an agent.")
  for (let anew = false; ;) {
    const answer = await chooseWord(c, typed)
    for (;;) try { await opened.client.call("proofs.add", { kind: "word", name: "Word for the terminal", answer }); c.terminal.say("Your word is set."); c.terminal.say(); return } catch (error) {
      if (!(error instanceof CallError)) throw error
      if (error.problem.code === "not-now" && opened.factory.place.kind === "here" && !anew) { anew = true; await signInAnew(opened.desk, opened.factory); opened.client = await opened.desk.client(opened.factory, null); continue }
      if (error.problem.at !== "answer") throw error
      c.terminal.complain(error.problem.detail)
      break
    }
  }
}
