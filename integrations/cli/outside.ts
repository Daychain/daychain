// Connecting a service and taking something over from elsewhere, for a person at a terminal: first what it is, then what is missing, then the choice, and
// the yes to exactly that. Everybody who gives all of it at once, such as a script or an agent, gets the plain call.

import type { WayCommand, WayContext } from "../../api/contract"
import { commandName, operation, type Input, type Name, type Output } from "../../api/operations"
import { bold } from "../../cli/src/terminal"
import { Trouble, usage } from "../src/trouble"
import { callIt, withFactory, type Opened, type Outcome } from "./calls"
import { atTerminal } from "./confirm"
import { checkInput, inputFrom } from "./input"

type Run = WayCommand["run"]
type Look = Output<"connectors.look">
type Offer = Output<"plugins.look">
type Rule = NonNullable<Input<"connectors.add">["tools"]>[string]
const RULES: readonly Rule[] = ["read", "ask", "goal", "auto"], WAITS_MS = 10 * 60_000
const byHand = (c: WayContext): boolean => c.terminal.interactive && !c.flags.json && !c.flags.yes && !c.options["try"]
const tell = (c: WayContext, ...lines: string[]): void => c.terminal.say(lines.join("\n"))
const nothing = (c: WayContext, opened: Opened, says: string): Outcome => { tell(c, says); return { code: 1, data: { factory: opened.factory.name, changed: false } } }
const inProject = ({ project }: Record<string, unknown>): { project?: string } => (typeof project === "string" ? { project } : {})

/** "1,3" or "find_plants,water=ask". One without a word gets the careful one, unless Daychain knows that it only reads. Null: this cannot be meant. */
export function chosen(typed: string, tools: Look["connector"]["tools"]): Record<string, Rule> | string {
  const out: Record<string, Rule> = {}
  for (const part of typed.split(/[,\s]+/).filter(Boolean)) {
    const [name = "", rule] = part.split("="), found = /^\d+$/.test(name) ? tools[Number(name) - 1] : tools.find(tool => tool.name === name)
    if (!found) return `There is no ${JSON.stringify(name)} in this list.`
    if (rule !== undefined && !RULES.includes(rule as Rule)) return `${JSON.stringify(rule)} is no rule. Write ${RULES.join(", ")}.`
    out[found.name] = (rule as Rule | undefined) ?? (found.rule === "off" ? "ask" : found.rule)
  }
  return out
}

const addConnector: Run = c => withFactory(c, "connectors.add", async opened => {
  const it = operation("connectors.add"), input = await inputFrom(it, c), { connector } = input
  checkInput(it, input, commandName("connectors.add"))
  if (!byHand(c)) return callIt(c, opened, "connectors.add", input)
  const { client } = opened, filled = (): string[] => Object.entries((input["filled"] ?? {}) as Record<string, string>).map(([name, value]) => `${name}=${value}`)
  const look = (): Promise<Look> => client.call("connectors.look", { ...inProject(input), connector: String(connector), ...(typeof input["name"] === "string" ? { name: input["name"] } : {}), ...(typeof input["like"] === "string" ? { like: input["like"] } : {}), ...(typeof input["secret"] === "string" ? { secret: input["secret"] } : {}), ...(input["filled"] ? { filled: filled() } : {}) })
  let found = await look()
  tell(c, bold(found.connector.name), `  ${found.connector.about}`, ...found.minds.map(line => `  - ${line}`))
  if (found.fill?.length) {
    const given = await atTerminal("What is asked", "Give it as --filled <name>=<value>.", async typed => {
      const all: Record<string, string> = { ...(input["filled"] as Record<string, string> | undefined) }
      for (const { name, about } of found.fill!) if (!all[name]) { const value = (await typed.line(`  ${about}: `))?.trim(); if (!value) return null; all[name] = value }
      return all
    })
    if (!given) return nothing(c, opened, "Nothing was connected.")
    input["filled"] = given
    found = await look()
  }
  if (found.key && input["secret"] !== null) {
    const { name, about, hosts, steps } = found.key
    tell(c, "", `It needs the key ${name}. It is kept in the vault, and goes only to ${hosts.join(", ")}.`, ...steps.map(line => `  - ${line}`))
    const value = await atTerminal("The value", `Put it in with: daychain key:add ${name}`, async typed => (await typed.line(`  The value of ${name} (not shown, Enter stops): `, { hidden: true })) ?? "")
    if (!value) return nothing(c, opened, "Nothing was connected.")
    await client.call("secrets.set", { ...inProject(input), name, value, about, hosts })
    input["secret"] = name
    found = await look()
  }
  if (found.signIn?.length) {
    const signedIn = await signIn(c, opened, input, String(connector), found.signIn[0]!)
    if (!signedIn) return nothing(c, opened, "Nobody has signed in, so nothing was connected.")
    found = await look()
  }
  const { tools } = found.connector
  if (!tools.length) throw new Trouble(found.connector.says || "It offers nothing that agents can use.", "Look at the address, or try again in a moment.")
  if (input["tools"] === undefined) {
    const on = tools.filter(({ rule }) => rule !== "off")
    tell(c, "", "It can do this:", ...tools.map(({ name, about, rule }, index) => `  ${String(index + 1).padStart(2)}  ${name}${rule === "off" ? "" : `  [${rule}]`}  ${about}`), "")
    tell(c, "Which of them may agents use? Give numbers or names. Each asks you every time, unless you write =read, =goal or =auto behind it.")
    const tools_ = await atTerminal("The choice", "Give it as --tools <name>=<rule>.", async typed => {
      for (;;) {
        const line = await typed.line(on.length ? `  Enter takes ${on.map(({ name }) => name).join(", ")}: ` : "  Enter stops: ")
        if (line === null || !line.trim()) return on.length && line !== null ? {} : null
        const got = chosen(line, tools)
        if (typeof got !== "string") return got
        tell(c, `  ${got}`)
      }
    })
    if (tools_ === null) return nothing(c, opened, "Nothing was connected.")
    if (Object.keys(tools_).length) input["tools"] = tools_
  }
  return callIt(c, opened, "connectors.add", input)
})

/** The person signs in at the service itself. This only shows where, and waits. */
async function signIn(c: WayContext, { client }: Opened, input: Record<string, unknown>, connector: string, way: "browser" | "code" | "paste"): Promise<boolean> {
  const begun = await client.call("secrets.sign_in", { ...inProject(input), connector, way })
  tell(c, "", `Somebody signs in at ${new URL(begun.url).hostname}. Look whether the browser shows exactly this name before you type anything.`, `  Open: ${begun.url}`, ...(begun.code ? [`  Type this code there: ${begun.code}`] : []))
  if (way === "paste") {
    const back = await atTerminal("The address", "Give it as --back.", async typed => (await typed.line("  The address at which the browser ended (not shown): ", { hidden: true })) ?? "")
    return back !== "" && (await client.call("secrets.sign_in", { ...inProject(input), connector, way, back })).state === "done"
  }
  tell(c, "  It goes on by itself when you are back.")
  for (const end = Math.min(begun.ends, Date.now() + WAITS_MS); Date.now() < end;) {
    await Bun.sleep(1_500)
    const { state } = await client.call("secrets.sign_in", { ...inProject(input), connector, way })
    if (state !== "waiting") return state === "done"
  }
  return false
}

const sign: Run = c => withFactory(c, "secrets.sign_in", async opened => {
  const it = operation("secrets.sign_in"), input = await inputFrom(it, c)
  checkInput(it, input, commandName("secrets.sign_in"))
  if (!byHand(c) || input["back"] !== undefined) return callIt(c, opened, "secrets.sign_in", input)
  const done = await signIn(c, opened, input, String(input["connector"]), (input["way"] as "browser" | undefined) ?? "browser")
  return done ? { data: { factory: opened.factory.name, signedIn: (tell(c, "The factory is signed in there."), true) } } : nothing(c, opened, "Nobody has signed in.")
})

/** What to take over is named by its digest, and nobody types one of those: it is that of what was shown a moment ago. */
const addPlugin: Run = c => withFactory(c, "plugins.install", async opened => {
  const it = operation("plugins.install"), input = await inputFrom(it, c), { client } = opened
  if (input["source"] === undefined) throw usage("From where?", "daychain tool:add <address>. daychain tool:find looks in the lists.")
  if (input["digest"] !== undefined) { checkInput(it, input, commandName("plugins.install")); return callIt(c, opened, "plugins.install", input) }
  const offer: Offer = await client.call("plugins.look", { ...inProject(input), source: String(input["source"]) })
  if (!byHand(c)) {
    if (c.options["try"]) return callIt(c, opened, "plugins.install", { ...input, digest: offer.digest })
    if (!c.flags.json) sayOffer(c, offer)
    throw new Trouble("Nobody is here to say yes to it.", `Read what it is, then take exactly this over: daychain tool:add ${String(input["source"])} --digest ${offer.digest}`)
  }
  sayOffer(c, offer)
  const parts = offer.parts.filter(({ kind }) => kind !== "connector")
  if (!parts.length) return nothing(c, opened, offer.parts.length ? `It names servers and nothing else. Connect each on its own: daychain connectors:add <address>` : "There is nothing in it that a factory can use.")
  if (input["parts"] === undefined && parts.length > 1) {
    const taken = await atTerminal("The choice", "Give it as --parts.", async typed => {
      for (;;) {
        const line = await typed.line("  Which of them? Numbers, or Enter for all: ")
        if (line === null) return null
        const numbers = line.split(/[,\s]+/).filter(Boolean).map(Number)
        if (numbers.every(number => parts[number - 1])) return numbers.map(number => parts[number - 1]!)
        tell(c, "  Give numbers of this list.")
      }
    })
    if (!taken) return nothing(c, opened, "Nothing was taken over.")
    if (taken.length) input["parts"] = taken.map(({ kind, name }) => `${kind} ${name}`)
  }
  return callIt(c, opened, "plugins.install", { ...input, digest: offer.digest })
})
function sayOffer(c: WayContext, { title, by, source, licence, parts, left, reaches, secrets, mind }: Offer): void {
  tell(c, bold(title), `  From ${source}, by ${by}. ${licence}`, "", "It would become:", ...parts.filter(({ kind }) => kind !== "connector").map(({ kind, name, says }, index) => `  ${String(index + 1).padStart(2)}  ${kind} ${name}  ${says}`))
  if (left.length) tell(c, "Left out:", ...left.map(({ what, why }) => `  - ${what}: ${why}`))
  if (reaches.length) tell(c, `It would reach: ${reaches.join(", ")}.`)
  if (secrets.length) tell(c, `It needs: ${secrets.join(", ")}.`)
  if (mind.length) tell(c, "Mind:", ...mind.map(line => `  - ${line}`))
}

export const outside: Partial<Record<Name, Partial<WayCommand> & { run: Run }>> = {
  "connectors.add": { run: addConnector, more: "At a terminal it shows what the service can do, asks for the key that is missing without showing it, and lets you choose what agents may use. Then you say yes to exactly that.", examples: ["daychain connectors:add github", "daychain connectors:add https://mcp.example.com/mcp", "daychain connectors:add github --tools issue_read=read"] },
  "plugins.install": { run: addPlugin, more: "At a terminal it shows first what it would become here and what is left out. Nothing of it runs.", examples: ["daychain tool:add acme/skills"] },
  "secrets.sign_in": { run: sign, examples: ["daychain secrets:sign-in linear", "daychain secrets:sign-in linear --way code"] },
}
