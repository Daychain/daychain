// `daychain connect`: lets one outside program work with the factory. It shows what will change, asks, does it, looks whether it works, and can
// take it back. The program gets a sign-in of its own, and for that a person says yes with their word.

import { FIRST_GRANT, SETS, type Ask, type Grant, type KnownFactory, type WayCommand, type WayContext } from "../../api/contract"
import { CallError } from "../../api/ends"
import { isName } from "../../api/operations"
import { NoAnswer } from "../../api/src/client"
import { Stopped } from "../../cli/src/ask"
import { bold, dim, green, red } from "../../cli/src/terminal"
import { commandPath, connect, disconnect, isDone, type Link, linkOf, links, lookFor, speaks, waysOf } from "../src/connect/index"
import { anyClient, type Step, type Target, targetOf, targets } from "../src/connect/targets"
import { NoSignIn, openConnections, type Desk } from "../src/connections"
import { rootOf } from "../src/files"
import { NAME } from "../src/package"
import { dropAsking, endAsking, fetchAfterYes, isAsking, request } from "../src/programs"
import { up } from "../src/service"
import { Trouble, usage } from "../src/trouble"
import { type Outcome, word } from "./calls"
import { atTerminal, settle } from "./confirm"
import { clock } from "./print"

const DAY = 24 * 3_600_000
const number = (c: WayContext, name: string, otherwise: number | null, whole = false): number | null => {
  const typed = word(c, name)
  if (typed === undefined) return otherwise
  if (typed === "none") return null
  const value = Number(typed)
  if (typed.trim() === "" || !Number.isFinite(value) || value < 0 || (whole && !Number.isInteger(value))) throw usage(`--${name} has to be a ${whole ? "whole " : ""}number, not ${JSON.stringify(typed)}.`, "none stands for no limit.")
  return value
}
const many = (c: WayContext, name: string): string[] | null => { const typed = c.options[name]; return Array.isArray(typed) && typed.length ? typed.flatMap(one => one.split(",")).map(one => one.trim()).filter(Boolean) : null }

/** What the program may do: what is proposed, with what the person changed. */
export function grantOf(c: WayContext, now = Date.now()): Grant {
  const role = word(c, "role") ?? FIRST_GRANT.role, may = many(c, "may") ?? [...FIRST_GRANT.may], days = number(c, "days", FIRST_GRANT.days)
  if (role !== "viewer" && role !== "member" && role !== "owner") throw usage(`--role is viewer, member or owner, not ${JSON.stringify(role)}.`, "A member can start work, a viewer can only look.")
  const strange = may.find(name => !(name in SETS) && !isName(name))
  if (strange) throw usage(`--may does not know ${JSON.stringify(strange)}.`, `It takes ${Object.keys(SETS).join(", ")}, or the name of an operation such as goals.create.`)
  if (!days || days > 366) throw usage("--days is between 1 and 366.", "Every sign-in of a program ends one day.")
  return { role, may, projects: many(c, "only"), limits: { usdPerDay: number(c, "usd-per-day", FIRST_GRANT.limits.usdPerDay), usdPerGoal: number(c, "usd-per-goal", FIRST_GRANT.limits.usdPerGoal), goalsPerDay: number(c, "goals-per-day", FIRST_GRANT.limits.goalsPerDay, true), callsPerMinute: FIRST_GRANT.limits.callsPerMinute, hours: null }, ends: now + days * DAY }
}
const dollars = (value: number | null): string => (value === null ? "no limit" : `$${value}`)
function sayGrant(c: WayContext, grant: Grant): void {
  const { terminal } = c, { limits } = grant
  terminal.say(`As: ${grant.role}. In: ${grant.projects?.join(", ") ?? "every project"}. May: ${grant.may.map(name => (name in SETS ? `${name} (${SETS[name as keyof typeof SETS].replace(/\.$/, "")})` : name)).join("; ")}`, 4)
  terminal.say(`At most ${dollars(limits.usdPerDay)} a day, ${dollars(limits.usdPerGoal)} for one goal, ${limits.goalsPerDay ?? "any number of"} goals a day. Until ${clock(grant.ends)}.`, 4)
}

/** The lines that differ, with two around them. Settings can hold keys of other programs, so nothing more of the file is shown. */
export function difference(before: string, after: string): string[] {
  const a = before === "" ? [] : before.replace(/\n$/, "").split("\n"), b = after.replace(/\n$/, "").split("\n")
  let start = 0, end = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const hidden = (line: string): string => line.replace(/("(?:[^"\\]|\\.)*"\s*:\s*)"(?:[^"\\]|\\.)*"/, '$1"…"')
  return [...a.slice(Math.max(0, start - 2), start).map(line => `  ${hidden(line)}`), ...a.slice(start, a.length - end).map(line => `- ${line}`), ...b.slice(start, b.length - end).map(line => `+ ${line}`), ...a.slice(a.length - end, a.length - end + 2).map(line => `  ${hidden(line)}`)].filter(line => line.trim())
}
const quoted = (command: string[]): string => command.map(part => (/^[\w@%+=:,./-]+$/.test(part) ? part : `'${part.replaceAll("'", `'\\''`)}'`)).join(" ")
function showSteps(c: WayContext, steps: Step[]): void {
  const { terminal } = c
  steps.forEach((step, index) => {
    terminal.say(`${index + 1}. ${step.says}${step.do === "edit" && step.before === step.after ? ". It is there already" : ""}`)
    switch (step.do) {
      case "put": terminal.say(dim(`${step.folder} (${Object.keys(step.files).length} ${Object.keys(step.files).length === 1 ? "file" : "files"})`), 5); break
      case "run": terminal.say(dim(quoted(step.command)), 5); break
      case "open": terminal.say(dim(step.url), 5); break
      case "edit":
        terminal.say(dim(`${step.file}${step.before === null ? " (new)" : ""}`), 5)
        for (const line of step.before === step.after ? [] : difference(step.before ?? "", step.after)) terminal.say(line.startsWith("+") ? green(line) : line.startsWith("-") ? red(line) : dim(line), 5)
    }
  })
}
/** For --json: what would change, without the rest of anybody's settings. */
const plain = (steps: Step[]): object[] => steps.map(step => (step.do === "edit" ? { do: step.do, says: step.says, file: step.file, changes: step.before === step.after ? [] : difference(step.before ?? "", step.after) } : step.do === "put" ? { do: step.do, says: step.says, folder: step.folder, files: Object.keys(step.files) } : step))

const onlyShown = { message: "Nothing was changed yet.", next: "Run the same command with --yes to do what is shown." }
const yes = (question: string): Promise<boolean> => atTerminal("This", "Look at what is shown above and run the same command with --yes.", async typed => /^(?:y(?:es)?)?$/i.test((await typed.line(`  ${question} [Y/n]: `))?.trim() ?? "no"))
const why = (error: unknown): string => (error instanceof CallError ? `${error.problem.detail} ${error.problem.next}` : error instanceof Trouble ? `${error.message} ${error.next}` : error instanceof NoAnswer ? error.message : "")

type SignIn = { state: "there" | "made" | "asked" | "not"; says: string; ask?: Ask }
/** A sign-in of its own for the program. Whatever is missing for that is said, and the program can still ask for it by itself when it is used. */
async function signIn(c: WayContext, desk: Desk, factory: KnownFactory, target: Target): Promise<SignIn> {
  const { terminal } = c, later = `${target.name} asks for it when it is first used.`
  let client, asked = false
  try {
    if (desk.signInOf(factory, target.id)) {
      client = await desk.client(factory, target.id)
      const me = await client.ask("me.get", {})
      if (me.got === "data" && me.data.program) return { state: "there", says: `${target.name} already has a sign-in at ${factory.name}, until ${clock(me.data.program.grant.ends)}.` }
      if (me.got === "problem" && me.problem.code !== "signed-out") return { state: "not", says: `${me.problem.detail} ${me.problem.next}` }
      client.close()
      desk.forget(factory, target.id)
    }
    const grant = grantOf(c)
    client = await desk.client(factory, null)
    if (terminal.interactive && !c.flags.json) { terminal.say(`What ${target.name} may do at ${factory.name}:`); sayGrant(c, grant); terminal.say(dim("Other limits: stop here with ctrl-c, and see daychain help connect."), 4); terminal.say() }
    const made = await request(desk, factory, client, target.id, { says: target.name, grant })
    if ("problem" in made) return { state: "not", says: `${made.problem.detail} ${later}` }
    asked = true
    if (!terminal.interactive || c.flags.json) return { state: "asked", says: `A person has to say yes: daychain confirm ${made.ask.code}`, ask: made.ask }
    const opened = { desk, factory, client }, end = await settle(c, [{ opened, ask: made.ask }], { yes: true, quiet: true }), state = (end.data["ask"] as Ask).state
    if (state !== "yes") { if (state !== "open") dropAsking(desk, factory, target.id); return { state: state === "open" ? "asked" : "not", says: state === "open" ? `It is open until ${clock(made.ask.ends)}: daychain confirm ${made.ask.code}` : `${target.name} was not let in.`, ask: made.ask } }
    await fetchAfterYes(desk, factory, client = opened.client, target.id)
    return { state: "made", says: `${target.name} has its own sign-in at ${factory.name}, until ${clock(grant.ends)}.` }
  } catch (error) {
    if (error instanceof Stopped || (error instanceof Trouble && error.code === 2)) throw error
    if (!why(error)) throw error
    return { state: asked ? "asked" : "not", says: `${why(error)}${error instanceof NoAnswer ? ` daychain up starts it. ${later}` : error instanceof NoSignIn ? ` ${later}` : ""}` }
  } finally { client?.close() }
}

async function one(c: WayContext, target: Target): Promise<Outcome> {
  const { terminal } = c, ways = waysOf(c.env), desk = openConnections({ env: c.env, surface: "command" }), scope = c.options["project"] ? "project" as const : "me" as const, folder = scope === "project" ? rootOf(c.folder) : c.folder, what = { id: target.id, scope, folder: scope === "project" ? folder : null }
  const wish = { command: commandPath(c.env), as: target.id, scope, folder }, found = await lookFor(target, ways)
  if (!found.found && target.commands.length + (target.apps ? 1 : 0) && scope === "me") throw new Trouble(`${target.name} was not found on this computer.`, `Install it first. If it is somewhere else, daychain connect ${target.id} --print shows what to put into its settings.`)
  let steps = await target.steps(wish, ways, found.path), before = linkOf(c.env, what)
  const about = { target: target.id, name: target.name, version: found.version, scope }
  terminal.say(`${bold(target.name)}${found.version ? ` ${found.version}` : ""}${scope === "project" ? `, for everybody in ${folder}` : ""}`)
  if (!target.tried) terminal.say(dim("Not tried yet with the program itself. The steps follow its documentation."))
  terminal.say()

  const done = isDone(steps, before)
  if (done) terminal.say("It is connected already, and nothing has to change.")
  else {
    showSteps(c, steps)
    terminal.say()
    if (!c.flags.yes) {
      if (c.flags.json || !terminal.interactive) { terminal.say("Nothing was changed. Run it again with --yes to do this."); return { code: 3, data: { ...about, done: false, steps: plain(steps), error: onlyShown } } }
      if (!(await yes("Do this?"))) throw new Stopped("Nothing was changed.")
    }
  }
  const factory = await desk.need(word(c, "at") ?? null, c.folder)
  if (factory.place.kind === "here" && terminal.interactive && !c.flags.json) await startIfOff(c, desk, factory)
  const person = steps.every(step => step.do === "person"), signed = person ? null : await signIn(c, desk, factory, target)
  if (signed) { terminal.say(signed.says); terminal.say() }
  let link: Link | null = before
  if (!done) {
    // Another place of the command, or a newer package: the old one goes first, so that nothing is there twice.
    if (before) { await disconnect(before, ways); steps = await target.steps(wish, ways, found.path); before = null }
    try { link = await connect(target, steps, ways, what, { told: says => terminal.say(`${green("Done")}  ${says}`) }) } catch (error) {
      if (!(error instanceof Trouble) || !signed || signed.state === "not") throw error
      throw new Trouble(error.message, `${error.next} The sign-in stays for the next try. To end it: daychain connect ${target.id} --remove`, error.code)
    }
  }
  const listed = person || scope === "project" ? null : await target.check?.(ways, found.path) ?? null, spoken = person ? null : await speaks(wish.command, target.id, c.env, { look: signed?.state === "made" || signed?.state === "there" })
  if (listed) terminal.say(`${listed.ok ? green("Seen") : red("Not seen")}  ${listed.says}`)
  if (spoken) terminal.say(`${spoken.ok ? green("Works") : red("Does not work")}  ${spoken.ok ? `It answers with ${spoken.says}` : spoken.says}`)
  const works = (listed?.ok ?? true) && (spoken?.ok ?? true)
  if (works && !person) { terminal.say(); terminal.say(`Start ${target.name} anew, then ask it: how is my factory doing?`) }
  for (const hint of target.hints?.({ command: wish.command }) ?? []) { terminal.say(); terminal.say(`${hint.title}:`); terminal.say(hint.text, 4) }
  if (signed?.state === "asked" && signed.ask) terminal.say(signed.ask.code)
  return { code: !works ? 1 : signed?.state === "asked" ? 3 : 0, data: { ...about, done: true, steps: plain(steps), changed: link?.done.length ?? 0, listed, works: spoken, signIn: signed } }
}
async function startIfOff(c: WayContext, desk: Desk, factory: KnownFactory): Promise<void> {
  const client = await desk.bare(factory).catch(() => null)
  try { if (client) { await client.ask("factory.health", {}); return } } catch (error) { if (!(error instanceof NoAnswer)) return } finally { client?.close() }
  if (!(await yes("The factory on this computer is off. Start it?"))) return
  const { address } = await up(c.env, { wait: true })
  c.terminal.say(`It runs${address ? ` at ${address}` : ""}.`)
}

async function remove(c: WayContext, target: Target): Promise<Outcome> {
  const { terminal } = c, all = links(c.env).filter(it => it.id === target.id && (!c.options["project"] || it.folder === rootOf(c.folder))), desk = openConnections({ env: c.env, surface: "command" }), ways = waysOf(c.env)
  const signed = (await desk.all()).filter(factory => desk.programs(factory).includes(target.id) || isAsking(desk, factory, target.id))
  if (!all.length && !signed.length) { terminal.say(`${target.name} is not connected by this command.`); return { data: { target: target.id, removed: false, left: [] } } }
  terminal.say(`This takes back what was changed for ${target.name}${all.length ? `: ${all.map(it => it.folder ?? "in your own settings").join(", ")}` : ""}, and its sign-in.`)
  if (!c.flags.yes) {
    if (c.flags.json || !terminal.interactive) { terminal.say("Nothing was changed. Run it again with --yes to do this."); return { code: 3, data: { target: target.id, removed: false, links: all.map(({ done: _done, ...it }) => it), error: onlyShown } } }
    if (!(await yes("Do this?"))) throw new Stopped("Nothing was changed.")
  }
  const left: string[] = []
  const stays: string[] = []
  for (const link of all) left.push(...await disconnect(link, ways, says => { stays.push(says) }))
  // As long as a project still uses it, its sign-in stays.
  if (!links(c.env).some(it => it.id === target.id)) for (const factory of signed) {
    let client, program = desk.programOf(factory, target.id)
    try {
      client = await desk.client(factory, null)
      if (isAsking(desk, factory, target.id)) { await endAsking(desk, factory, client, target.id); program = desk.programOf(factory, target.id) }
      if (program) await client.call("programs.stop", { program, forGood: true })
    } catch (error) { if (!why(error)) throw error; left.push(`At ${factory.name} it is still in the list: ${why(error)} Then: daychain programs:stop ${program ?? target.id} --for-good`) } finally { client?.close() }
    desk.forget(factory, target.id)
    dropAsking(desk, factory, target.id)
  }
  terminal.say(left.length ? "Done, except for this:" : stays.length ? "Done." : `Done. Nothing of Daychain is left in ${target.name}.`)
  for (const line of stays) terminal.say(line, 4)
  for (const line of left) terminal.say(line, 4)
  return { code: left.length ? 1 : 0, data: { target: target.id, removed: true, left, stays } }
}

async function print(c: WayContext, target: Target | null): Promise<Outcome> {
  const { terminal } = c, command = (() => { try { return commandPath(c.env) } catch { return NAME } })(), as = target?.id ?? "my-agent", server = JSON.parse(anyClient(command, as)) as object
  let steps: Step[] | null = null
  if (target) {
    // What cannot be worked out here, because the program is somewhere else, is shown in the usual form.
    const ways = waysOf(c.env), scope = c.options["project"] ? "project" : "me"
    try { steps = await target.steps({ command, as, scope, folder: rootOf(c.folder) }, ways, (await lookFor(target, ways, { version: false })).path) } catch (error) { if (!(error instanceof Trouble)) throw error }
  }
  terminal.say(steps ? `For ${target!.name}. This is only shown, and nothing is changed:` : target ? `For ${target.name}, the usual form. Some programs call the outer name differently:` : "For any program that can start tools of others. Give it a name of its own after --as:")
  terminal.say()
  if (steps) showSteps(c, steps); else terminal.say(anyClient(command, as), 4)
  terminal.say()
  terminal.say("No sign-in belongs into it. The program asks for one when it is first used, and you say yes with daychain confirm.")
  return { data: { server, ...(target ? { target: target.id } : {}), ...(steps ? { steps: plain(steps) } : {}) } }
}

async function overview(c: WayContext): Promise<Outcome> {
  const { terminal } = c, ways = waysOf(c.env), done = links(c.env), rows: { target: string; name: string; state: "connected" | "here" | "not-here" | "elsewhere"; gives: Target["gives"]; tried: boolean }[] = []
  for (const target of targets) { const found = await lookFor(target, ways, { version: false }), link = done.find(it => it.id === target.id); rows.push({ target: target.id, name: target.name, state: link ? "connected" : found.found ? "here" : target.commands.length || target.apps ? "not-here" : "elsewhere", gives: target.gives, tried: target.tried }) }
  const wide = Math.max(...rows.map(row => row.target.length)) + 2, group = (title: string, state: string): void => { const of = rows.filter(row => row.state === state); if (!of.length) return; terminal.say(bold(title)); for (const row of of) terminal.say(`${row.target.padEnd(wide)}${row.name}${row.gives === "package" ? "" : dim(" (tools only)")}`, 4); terminal.say() }
  group("Connected", "connected"); group("On this computer", "here"); group("Not found here", "not-here"); group("Elsewhere, needs a factory with an address on the internet", "elsewhere")
  terminal.say("daychain connect <program> shows what it would change, and asks. --print shows the entry for any other program.")
  return { data: { programs: rows } }
}

export const connectCommand: WayCommand = {
  name: "connect", takes: "[program]", about: "Let Claude Code, Codex or another program work with your factory",
  more: "It shows every change first, asks, does it and looks whether it works. The program gets a sign-in of its own, with the limits below, and you say yes to that with your word. --remove takes everything back. Without a program it shows which ones there are.",
  options: {
    at: { takes: "<factory>", about: "Which factory of your list" }, project: { about: "In the settings of this project, for everybody who works on it, instead of your own" },
    remove: { about: "Take back what was changed, and end its sign-in" }, print: { about: "Only show the entry, to put it in by hand" },
    role: { takes: "<viewer|member|owner>", about: `What it may at most (usually ${FIRST_GRANT.role})` }, may: { takes: "<name>", many: true, about: "look, work, run, or the name of an operation (usually work)" }, only: { takes: "<project>", many: true, about: "Only in these projects (usually every one)" },
    "usd-per-day": { takes: "<dollars>", about: `What it may spend in a day (usually ${FIRST_GRANT.limits.usdPerDay})` }, "usd-per-goal": { takes: "<dollars>", about: `And for one goal (usually ${FIRST_GRANT.limits.usdPerGoal})` }, "goals-per-day": { takes: "<number>", about: `How many goals it may start in a day (usually ${FIRST_GRANT.limits.goalsPerDay})` }, days: { takes: "<number>", about: `How long its sign-in holds (usually ${FIRST_GRANT.days})` },
  },
  examples: ["daychain connect", "daychain connect claude-code", "daychain connect codex --usd-per-day 5 --only garden-shop", "daychain connect zed --remove"],
  async run(c) {
    const [typed] = c.args, target = typed === undefined ? null : targetOf(typed)
    if (c.options["print"]) return print(c, target)
    if (typed === undefined) return overview(c)
    if (!target) throw usage(`Daychain does not know the program ${JSON.stringify(typed)}.`, `It knows ${targets.map(it => it.id).join(", ")}. For any other: daychain connect --print`)
    return c.options["remove"] ? remove(c, target) : one(c, target)
  },
}
